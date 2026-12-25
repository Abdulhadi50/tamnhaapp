// tamnhaapp API — Cloudflare Worker
// كل الطلبات الحساسة (أرصدة، سحب، إيداع) تمر من هون فقط.
// الأسرار (Worker secrets): SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET
// SUPABASE_ANON_KEY متغير عام اختياري. لا مفاتيح بالكود.
// ADMIN_IDS: سر/متغير بيئة على الـ Worker فقط (أرقام تيليجرام مفصولة بفاصلة). لا قيمة افتراضية بالكود.
import { handleAdmin, isAdminProfile } from './admin.js';
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };
const MAX_BODY_CHARS = 16384;

// ---------- HTTP helpers ----------

function allowedOrigin(env) {
  const list = String(env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes('*')) return '*';
  const origin = env.__origin || '';
  return origin && list.includes(origin) ? origin : null;
}

function corsHeaders(env) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  const allow = allowedOrigin(env);
  if (allow) headers['Access-Control-Allow-Origin'] = allow;
  return headers;
}

function securityHeaders(env) {
  return {
    ...corsHeaders(env),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

function json(data, status, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...securityHeaders(env) },
  });
}

const ok = (data, env, status = 200) => json({ ok: true, ...data }, status, env);

const fail = (code, message, env, status = 400, extra = {}) =>
  json({ ok: false, error: { code, message, ...extra } }, status, env);

function tooMany(env, retryAfter = 60) {
  return new Response(
    JSON.stringify({ ok: false, error: { code: 'rate_limited', message: 'طلبات كتير، جرّب بعد شوي.' } }),
    {
      status: 429,
      headers: { ...JSON_HEADERS, ...securityHeaders(env), 'Retry-After': String(retryAfter) },
    },
  );
}

// ---------- Rate limiting ----------
// في الإنتاج: Cloudflare Rate Limiting binding (موزّع على الحواف).
// إذا الربط غير موجود (تطوير/اختبار): نافذة منزلقة بالذاكرة لكل isolate (أفضل جهد).

const RATE_LIMITS = {
  auth: { binding: 'AUTH_RATE_LIMITER', limit: 60, period: 60 },
  write: { binding: 'WRITE_RATE_LIMITER', limit: 30, period: 60 },
  read: { binding: 'READ_RATE_LIMITER', limit: 180, period: 60 },
};

const rateState = new Map();

function resetRateLimits() {
  rateState.clear();
}

async function checkRateLimit(env, bucket, key) {
  const cfg = RATE_LIMITS[bucket];
  if (!cfg) return true;
  const id = `${bucket}:${key}`;

  const binding = env[cfg.binding];
  if (binding && typeof binding.limit === 'function') {
    try {
      const res = await binding.limit({ key: id });
      return Boolean(res && res.success);
    } catch {
      // نكمل بالحماية المحلية بدل تعطيل الخدمة.
    }
  }

  const now = Date.now();
  const windowMs = cfg.period * 1000;
  const hits = (rateState.get(id) || []).filter((t) => now - t < windowMs);
  if (hits.length >= cfg.limit) {
    rateState.set(id, hits);
    return false;
  }
  hits.push(now);
  rateState.set(id, hits);
  if (rateState.size > 5000) {
    const oldest = rateState.keys().next().value;
    rateState.delete(oldest);
  }
  return true;
}

function clientIp(request) {
  const cf = request.headers.get('CF-Connecting-IP');
  if (cf && cf.trim()) return cf.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff && xff.trim()) return xff.split(',')[0].trim();
  return 'unknown';
}

// ---------- Supabase helpers ----------

async function sb(env, path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    Accept: 'application/json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(env.SUPABASE_URL + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { ok: res.ok, status: res.status, data };
}

async function rpc(env, name, args) {
  return sb(env, `/rest/v1/rpc/${name}`, { method: 'POST', body: args });
}

function isConfigured(env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

// ---------- Telegram initData verification ----------

const enc = new TextEncoder();

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSign(keyBytes, message) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, enc.encode(message));
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyTelegramInitData(initData, botToken, options = {}) {
  const maxAgeSeconds = options.maxAgeSeconds ?? 3600;
  const maxFutureSkew = options.maxFutureSkew ?? 300;
  try {
    if (typeof botToken !== 'string' || !botToken) return { ok: false, code: 'not_configured' };
    if (typeof initData !== 'string' || !initData || initData.length > 8192) {
      return { ok: false, code: 'invalid_init_data' };
    }

    const params = new URLSearchParams(initData);
    const seen = new Set();
    for (const [key] of params) {
      if (seen.has(key)) return { ok: false, code: 'invalid_init_data' };
      seen.add(key);
    }

    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, code: 'invalid_init_data' };

    const authDateRaw = params.get('auth_date') || '';
    if (!/^\d{1,12}$/.test(authDateRaw)) return { ok: false, code: 'invalid_init_data' };
    const authDate = Number(authDateRaw);
    const now = Math.floor(Date.now() / 1000);
    if (now - authDate > maxAgeSeconds) return { ok: false, code: 'expired_init_data' };
    if (authDate - now > maxFutureSkew) return { ok: false, code: 'invalid_init_data' };

    const pairs = [];
    for (const [key, value] of params) {
      if (key === 'hash') continue;
      pairs.push([key, value]);
    }
    pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

    const secretKey = await hmacSign(enc.encode('WebAppData'), botToken);
    const signature = toHex(await hmacSign(new Uint8Array(secretKey), dataCheckString));
    if (!timingSafeEqual(signature, hash.toLowerCase())) return { ok: false, code: 'invalid_init_data' };

    let user;
    try {
      user = JSON.parse(params.get('user') || '');
    } catch {
      return { ok: false, code: 'invalid_init_data' };
    }
    if (!user || typeof user !== 'object' || !Number.isSafeInteger(user.id) || user.id <= 0) {
      return { ok: false, code: 'invalid_init_data' };
    }

    const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    return {
      ok: true,
      user: {
        id: user.id,
        first_name: str(user.first_name, 128),
        last_name: str(user.last_name, 128),
        username: str(user.username, 64),
        language_code: str(user.language_code, 16),
        photo_url: str(user.photo_url, 512),
      },
      start_param: typeof params.get('start_param') === 'string' ? params.get('start_param').slice(0, 128) : null,
    };
  } catch {
    return { ok: false, code: 'invalid_init_data' };
  }
}

// ---------- Auth ----------

async function upsertTelegramUser(env, tg, startParam) {
  const ref = typeof startParam === 'string' && /^\d{1,18}$/.test(startParam) ? startParam : null;
  const base = {
    p_id: tg.id,
    p_first: tg.first_name || '',
    p_last: tg.last_name || '',
    p_lang: tg.language_code || 'ar',
    p_photo: tg.photo_url || null,
    p_ref: ref,
  };

  let res = await rpc(env, 'tamnha_upsert_user', { ...base, p_username: tg.username || '' });
  if (!res.ok) return { error: 'db_error' };
  let data = res.data;
  if (data && data.ok === false && data.code === 'username_conflict') {
    res = await rpc(env, 'tamnha_upsert_user', { ...base, p_username: '' });
    if (!res.ok) return { error: 'db_error' };
    data = res.data;
  }
  if (!data || data.ok !== true || !data.user || !data.user.id) return { error: 'db_error' };
  return { profile: data.user, referral: data.referral || null };
}

// إشعار المُحيل عند تسجيل مستخدم جديد عبر رابطه — مرة واحدة (RPC يسجّل الإحالة مرة واحدة).
// يحترم إعداد notify_friend_join للمُحيل، وأي فشل هنا لا يمنع تسجيل الدخول.
async function notifyReferrer(env, tgUserId, referral) {
  try {
    if (!referral || referral.recorded !== true) return;
    const ref = referral.referrer;
    if (!ref || !Number.isSafeInteger(ref.telegram_id) || ref.telegram_id <= 0) return;
    if (ref.telegram_id === tgUserId) return;
    if (ref.notify_friend_join !== true) return;
    const name = typeof ref.first_name === 'string' && ref.first_name.trim() ? ref.first_name.trim().slice(0, 64) : '';
    const text = name
      ? `${name}، انضم صديق جديد إلى تمنّها عبر رابط دعوتك.`
      : 'انضم صديق جديد إلى تمنّها عبر رابط دعوتك.';
    await telegramApi(env, 'sendMessage', { chat_id: ref.telegram_id, text });
  } catch {
    // نتجاهل الفشل: الإشعار ثانوي.
  }
}

async function authUser(request, env) {
  const header = request.headers.get('Authorization') || '';
  const tma = /^tma\s+(.+)$/i.exec(header);
  if (!tma) return { error: 'unauthorized' };
  if (!env.TELEGRAM_BOT_TOKEN) return { error: 'not_configured' };

  const verified = await verifyTelegramInitData(tma[1], env.TELEGRAM_BOT_TOKEN);
  if (!verified.ok) return { error: 'unauthorized' };

  const upserted = await upsertTelegramUser(env, verified.user, verified.start_param);
  if (upserted.error) return { error: 'db_error' };
  if (upserted.referral) await notifyReferrer(env, verified.user.id, upserted.referral);
  return { profile: upserted.profile };
}

function isBanned(profile) {
  return profile.is_banned === true || profile.status === 'banned';
}

function isRestricted(profile) {
  return profile.status === 'restricted';
}

async function requireUser(request, env, { write = false } = {}) {
  const auth = await authUser(request, env);
  if (auth.error) {
    if (auth.error === 'not_configured') return { response: fail('not_configured', 'الخدمة لسا ما اكتمل إعدادها.', env, 503) };
    if (auth.error === 'db_error') return { response: fail('db_error', 'تعذّر قراءة الحساب.', env, 502) };
    if (auth.error === 'unauthorized') {
      const allowed = await checkRateLimit(env, 'auth', clientIp(request));
      if (!allowed) return { response: tooMany(env, RATE_LIMITS.auth.period) };
    }
    return { response: fail('unauthorized', 'لازم تسجّل دخول أول.', env, 401) };
  }

  const profile = auth.profile;
  if (isBanned(profile)) {
    return {
      response: fail('banned', 'هذا الحساب موقوف.', env, 403, profile.status_reason ? { reason: profile.status_reason } : {}),
    };
  }
  if (write && isRestricted(profile)) {
    return {
      response: fail('restricted', 'الحساب تحت المراجعة، ما فيك تنفّذ عمليات حالياً.', env, 403, profile.status_reason ? { reason: profile.status_reason } : {}),
    };
  }
  if (write) {
    const allowed = await checkRateLimit(env, 'write', profile.id);
    if (!allowed) return { response: tooMany(env, RATE_LIMITS.write.period) };
  }
  if (!write) {
    const allowed = await checkRateLimit(env, 'read', profile.id);
    if (!allowed) return { response: tooMany(env, RATE_LIMITS.read.period) };
  }
  return { profile };
}

function publicProfile(profile) {
  const out = {};
  const keys = [
    'id',
    'telegram_id',
    'username',
    'first_name',
    'last_name',
    'photo_url',
    'language_code',
    'balance_syp',
    'diamonds',
    'is_banned',
    'status',
    'status_reason',
    'notify_friend_join',
    'created_at',
  ];
  for (const key of keys) {
    if (profile[key] !== undefined) out[key] = profile[key];
  }
  return out;
}

// ---------- Validation ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v);
}

// يتحقق من المبلغ (أكبر من صفر، منزلتان عشريتان كحد أقصى) ويرجعه رقمًا.
function parseAmount(v, { max = 1e12 } = {}) {
  let cents = null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v <= 0) return null;
    const rawCents = v * 100;
    if (!Number.isFinite(rawCents) || rawCents > Number.MAX_SAFE_INTEGER) return null;
    cents = Math.round(rawCents);
    if (Math.abs(rawCents - cents) > 1e-6) return null;
  } else if (typeof v === 'string') {
    const s = v.trim();
    if (!/^\d{1,13}(\.\d{1,2})?$/.test(s)) return null;
    const [whole, frac = ''] = s.split('.');
    const wholeNum = Number(whole);
    const fracCents = Number((frac + '00').slice(0, 2));
    if (!Number.isSafeInteger(wholeNum)) return null;
    cents = wholeNum * 100 + fracCents;
    if (!Number.isSafeInteger(cents)) return null;
  } else {
    return null;
  }

  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  const maxCents = Math.round(max * 100);
  if (!Number.isFinite(maxCents) || cents > maxCents) return null;
  return cents / 100;
}

async function readJson(request) {
  let text;
  try {
    text = await request.text();
  } catch {
    return { error: 'invalid_json' };
  }
  if (text.length > MAX_BODY_CHARS) return { error: 'payload_too_large' };
  if (!text) return { error: 'invalid_json' };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid_json' };
    return { body };
  } catch {
    return { error: 'invalid_json' };
  }
}

function bodyError(parsed, env) {
  if (parsed.error === 'payload_too_large') return fail('payload_too_large', 'الطلب كبير كتير.', env, 413);
  return fail('invalid_json', 'صيغة الطلب غير صحيحة.', env, 400);
}

function randomRef(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const code = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${prefix}-${code}`;
}

// ---------- إيداع الماسات بنجوم تيليجرام (Telegram Stars — XTR) ----------

// السعر: كل 100 ماسة مقابل 10 نجوم تيليجرام (10 ماسات لكل نجمة واحدة).
const DIAMOND_RATE = 10;
const DIAMOND_PACKS = Object.freeze({ 100: 10, 200: 20, 500: 50, 1000: 100 });
const INVOICE_LINK_RE = /^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_$+/=-]+$/;

// يرجع { diamonds, stars } إذا كانت الكمية إحدى الباقات المسموحة، وإلا null.
function parseDiamondPack(value) {
  let n = null;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^\d{1,6}$/.test(value.trim())) n = Number(value.trim());
  if (n === null || !Number.isSafeInteger(n)) return null;
  if (!Object.prototype.hasOwnProperty.call(DIAMOND_PACKS, n)) return null;
  return { diamonds: n, stars: DIAMOND_PACKS[n] };
}

// نداء Telegram Bot API. لا نسجّل التوكن ولا الرابط (الرابط يحتوي التوكن) في الأخطاء أو الردود.
async function telegramApi(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, code: 'not_configured' };
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, code: 'telegram_unreachable' };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.ok !== true) {
    return {
      ok: false,
      code: 'telegram_error',
      description: data && data.description ? String(data.description).slice(0, 200) : '',
    };
  }
  return { ok: true, result: data.result };
}

// ---------- Handlers ----------

async function handleAuthTelegram(request, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return fail('not_configured', 'تسجيل تيليجرام غير مفعّل.', env, 503);
  const allowed = await checkRateLimit(env, 'auth', clientIp(request));
  if (!allowed) return tooMany(env, RATE_LIMITS.auth.period);
  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const initData = parsed.body.init_data;
  if (typeof initData !== 'string' || !initData) return fail('missing_init_data', 'بيانات تيليجرام مفقودة.', env, 400);

  const verified = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
  if (!verified.ok) {
    const expired = verified.code === 'expired_init_data';
    return fail('unauthorized', expired ? 'انتهت صلاحية بيانات تيليجرام.' : 'بيانات تيليجرام غير صحيحة.', env, 401);
  }

  const upserted = await upsertTelegramUser(env, verified.user, verified.start_param);
  if (upserted.error) return fail('db_error', 'تعذّر تسجيل الدخول.', env, 502);
  if (upserted.referral) await notifyReferrer(env, verified.user.id, upserted.referral);
  if (isBanned(upserted.profile)) {
    return fail('banned', 'هذا الحساب موقوف.', env, 403, upserted.profile.status_reason ? { reason: upserted.profile.status_reason } : {});
  }
  return ok({ user: { ...publicProfile(upserted.profile), is_admin: isAdminProfile(env, upserted.profile) } }, env);
}

async function handleMe(request, env) {
  const { profile, response } = await requireUser(request, env);
  if (response) return response;
  return ok({ profile: { ...publicProfile(profile), is_admin: isAdminProfile(env, profile) } }, env);
}

// POST /api/settings — إعدادات المستخدم (حالياً: إشعار انضمام صديق عبر رابط الإحالة).
async function handleSettings(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  if (typeof body.notify_friend_join !== 'boolean') {
    return fail('invalid_settings', 'قيمة الإعداد غير صحيحة.', env);
  }

  const patch = { notify_friend_join: body.notify_friend_join };
  const updated = await sb(env, `/rest/v1/users?id=eq.${encodeURIComponent(profile.id)}&select=*`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  if (!updated.ok) return fail('db_error', 'تعذّر حفظ الإعدادات.', env, 502);
  const row = Array.isArray(updated.data) ? updated.data[0] : null;
  if (!row) return fail('db_error', 'تعذّر حفظ الإعدادات.', env, 502);
  return ok({ profile: publicProfile(row) }, env);
}

const TASK_SELECT_FIELDS = ['id', 'title', 'description', 'kind', 'url', 'reward_syp', 'reward_diamonds', 'active', 'created_at'];
const TASK_OUTPUT_FIELDS = [...TASK_SELECT_FIELDS, 'reward_gems'];

function shapeTask(t) {
  const out = {};
  for (const key of TASK_OUTPUT_FIELDS) if (t[key] !== undefined) out[key] = t[key];
  return out;
}

async function handleTasks(request, env) {
  let profile = null;
  const hasAuthHeader = Boolean(request.headers.get('Authorization'));
  if (hasAuthHeader) {
    const { profile: p, response } = await requireUser(request, env);
    if (response) return response;
    profile = p;
  }

  const tasksRes = await sb(env, `/rest/v1/tasks?active=eq.true&select=${TASK_SELECT_FIELDS.join(',')}&order=created_at.desc&limit=100`);
  if (!tasksRes.ok) return fail('db_error', 'تعذّر جلب المهام.', env, 502);
  const tasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];

  const statusByTask = {};
  if (profile) {
    const subsRes = await sb(
      env,
      `/rest/v1/task_submissions?user_id=eq.${encodeURIComponent(profile.id)}&select=task_id,status,created_at&order=created_at.desc&limit=500`,
    );
    if (subsRes.ok && Array.isArray(subsRes.data)) {
      for (const s of subsRes.data) {
        if (s && s.task_id && !statusByTask[s.task_id]) statusByTask[s.task_id] = s.status;
      }
    }
  }

  const list = tasks.map((t) => ({
    ...shapeTask(t),
    submission_status: profile ? statusByTask[t.id] || null : null,
  }));
  return ok({ tasks: list }, env);
}

const SUBMIT_ERRORS = {
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  task_not_found: [404, 'المهمة غير متاحة.'],
  already_submitted: [409, 'قدّمت هذه المهمة من قبل.'],
};

async function handleTaskSubmit(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;
  if (!isUuid(body.task_id)) return fail('invalid_task', 'معرّف المهمة غير صحيح.', env);

  let proof = null;
  if (body.proof !== undefined && body.proof !== null) {
    if (typeof body.proof !== 'string') return fail('invalid_proof', 'الإثبات لازم يكون نص.', env);
    proof = body.proof.trim();
    if (proof.length > 2000) return fail('invalid_proof', 'الإثبات طويل كتير.', env);
    proof = proof || null;
  }

  const res = await rpc(env, 'tamnha_submit_task', {
    p_user: profile.id,
    p_task: body.task_id,
    p_proof: proof,
  });
  if (!res.ok) return fail('db_error', 'تعذّر إرسال المهمة.', env, 502);

  const data = res.data || {};
  if (!data.ok) {
    const [status, message] = SUBMIT_ERRORS[data.code] || [400, 'تعذّر إرسال المهمة.'];
    return fail(data.code || 'submit_failed', message, env, status);
  }
  return ok({ submission_id: data.submission_id, status: data.status }, env, 201);
}

const WITHDRAW_ERRORS = {
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  invalid_amount: [400, 'المبلغ غير صحيح.'],
  invalid_address: [400, 'عنوان الاستلام غير صحيح.'],
  method_not_found: [404, 'طريقة السحب غير متاحة.'],
  below_minimum: [400, 'المبلغ أقل من الحد الأدنى للسحب.'],
  insufficient_balance: [409, 'رصيدك غير كافٍ.'],
};

async function handleWithdraw(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  const amount = parseAmount(body.amount_syp, { max: 100000000 });
  if (amount === null) return fail('invalid_amount', 'المبلغ غير صحيح.', env);
  if (!isUuid(body.method_id)) return fail('invalid_method', 'طريقة السحب غير صحيحة.', env);
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (address.length < 3) return fail('invalid_address', 'عنوان الاستلام غير صحيح.', env);
  if (address.length > 500) return fail('invalid_address', 'عنوان الاستلام طويل كتير.', env);

  const res = await rpc(env, 'tamnha_request_withdraw', {
    p_user: profile.id,
    p_method: body.method_id,
    p_address: address,
    p_amount: amount,
  });
  if (!res.ok) return fail('db_error', 'تعذّر تنفيذ طلب السحب.', env, 502);

  const data = res.data || {};
  if (!data.ok) {
    const [status, message] = WITHDRAW_ERRORS[data.code] || [400, 'تعذّر تنفيذ طلب السحب.'];
    return fail(data.code || 'withdraw_failed', message, env, status, data.min_syp ? { min_syp: data.min_syp } : {});
  }
  return ok({ withdrawal: data.withdrawal, balance_syp: data.balance_syp }, env, 201);
}

const DEPOSIT_METHOD_RE = /^[a-z0-9_]{1,40}$/;

async function handleDeposit(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  const amount = parseAmount(body.amount_syp, { max: 100000000 });
  if (amount === null) return fail('invalid_amount', 'المبلغ غير صحيح.', env);

  let method = 'sham_cash';
  if (body.method !== undefined && body.method !== null) {
    if (typeof body.method !== 'string') return fail('invalid_method', 'طريقة الإيداع غير صحيحة.', env);
    const m = body.method.trim().toLowerCase();
    if (m) method = m;
  }
  if (!DEPOSIT_METHOD_RE.test(method)) return fail('invalid_method', 'طريقة الإيداع غير صحيحة.', env);

  const ref = randomRef('DEP');
  const inserted = await sb(env, '/rest/v1/deposits', {
    method: 'POST',
    body: { user_id: profile.id, amount_syp: amount, method, ref, status: 'pending' },
    prefer: 'return=representation',
  });
  if (!inserted.ok) return fail('db_error', 'تعذّر إنشاء طلب الإيداع.', env, 502);

  const deposit = Array.isArray(inserted.data) ? inserted.data[0] : null;
  return ok({ deposit, reference: ref }, env, 201);
}

async function handleWebhook(request, env) {
  if (!env.WEBHOOK_SECRET) return fail('not_configured', 'الويب هوك غير مفعّل.', env, 503);
  const provided = request.headers.get('X-Webhook-Secret') || '';
  if (!timingSafeEqual(provided, env.WEBHOOK_SECRET)) return fail('forbidden', 'التوقيع غير صحيح.', env, 401);

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  if (typeof body.ref !== 'string' || !body.ref.trim() || body.ref.trim().length > 128) {
    return fail('invalid_ref', 'مرجع الإيداع مفقود.', env);
  }
  const ref = body.ref.trim();

  let amount = null;
  if (body.amount_syp !== undefined && body.amount_syp !== null) {
    amount = parseAmount(body.amount_syp, { max: 100000000 });
    if (amount === null) return fail('invalid_amount', 'المبلغ غير صحيح.', env);
  }

  const res = await rpc(env, 'tamnha_confirm_deposit', { p_ref: ref, p_amount: amount });
  if (!res.ok) return fail('db_error', 'تعذّر تأكيد الإيداع.', env, 502);

  const data = res.data || {};
  if (!data.ok) {
    const map = {
      deposit_not_found: [404, 'طلب الإيداع غير موجود.'],
      deposit_not_pending: [409, 'طلب الإيداع مش بحالة انتظار.'],
      amount_mismatch: [400, 'المبلغ لا يطابق طلب الإيداع.'],
      user_not_found: [404, 'الحساب غير موجود.'],
    };
    const [status, message] = map[data.code] || [400, 'تعذّر تأكيد الإيداع.'];
    return fail(data.code || 'confirm_failed', message, env, status);
  }
  return ok({ ref, duplicate: Boolean(data.duplicate), status: 'confirmed' }, env);
}

const DIAMOND_DEPOSIT_ERRORS = {
  invalid_quantity: [400, 'الكمية غير صحيحة. اختر 100 أو 200 أو 500 أو 1000 ماسة.'],
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  duplicate_ref: [409, 'تعذّر إنشاء مرجع فريد للطلب. جرّب مرة أخرى.'],
};

// POST /api/deposit/diamonds — ينشئ طلب إيداع ماسات + فاتورة نجوم (XTR) عبر createInvoiceLink.
async function handleDiamondDeposit(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  const pack = parseDiamondPack(body.diamonds);
  if (!pack) {
    return fail('invalid_quantity', 'الكمية غير صحيحة. اختر 100 أو 200 أو 500 أو 1000 ماسة.', env, 400, {
      allowed: Object.keys(DIAMOND_PACKS).map(Number),
    });
  }
  if (!env.TELEGRAM_BOT_TOKEN) return fail('not_configured', 'الدفع بالنجوم غير مفعّل.', env, 503);

  const ref = randomRef('DIA');
  const created = await rpc(env, 'tamnha_create_diamond_deposit', {
    p_user: profile.id,
    p_diamonds: pack.diamonds,
    p_stars: pack.stars,
    p_ref: ref,
  });
  if (!created.ok) return fail('db_error', 'تعذّر إنشاء طلب إيداع الماسات.', env, 502);
  const createdData = created.data || {};
  if (createdData.ok !== true) {
    const [status, message] = DIAMOND_DEPOSIT_ERRORS[createdData.code] || [400, 'تعذّر إنشاء طلب إيداع الماسات.'];
    return fail(createdData.code || 'deposit_failed', message, env, status);
  }

  const invoice = await telegramApi(env, 'createInvoiceLink', {
    title: `إيداع ${pack.diamonds} ماسة`,
    description: `${pack.diamonds} ماسة في تمنّها مقابل ${pack.stars} نجوم تيليجرام.`,
    payload: ref,
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: `${pack.diamonds} ماسة`, amount: pack.stars }],
  });

  const link = invoice.ok && typeof invoice.result === 'string' ? invoice.result.trim() : '';
  if (!invoice.ok || !INVOICE_LINK_RE.test(link)) {
    await rpc(env, 'tamnha_fail_diamond_deposit', { p_ref: ref });
    return fail('invoice_failed', 'تعذّر إنشاء فاتورة النجوم. جرّب مرة أخرى.', env, 502);
  }

  const saved = await rpc(env, 'tamnha_set_diamond_invoice', { p_ref: ref, p_link: link });
  if (!saved.ok) return fail('db_error', 'تعذّر حفظ فاتورة النجوم.', env, 502);

  return ok(
    {
      reference: ref,
      diamonds: pack.diamonds,
      stars: pack.stars,
      currency: 'XTR',
      rate: DIAMOND_RATE,
      invoice_link: link,
    },
    env,
    201,
  );
}

const TELEGRAM_PAYMENT_ERRORS = {
  invalid_currency: 'عملة الدفع غير مدعومة.',
  invalid_charge: 'معرّف عملية الدفع مفقود.',
  deposit_not_found: 'طلب إيداع الماسات غير موجود.',
  deposit_not_pending: 'طلب إيداع الماسات لم يعد قابلًا للدفع.',
  amount_mismatch: 'عدد النجوم لا يطابق الطلب.',
  charge_conflict: 'معرّف عملية الدفع مستخدم لطلب آخر.',
  user_not_found: 'الحساب غير موجود.',
};

// POST /api/webhook/telegram — يستقبل تحديثات الدفع من البوت (pre_checkout_query / successful_payment).
async function handleTelegramWebhook(request, env) {
  if (!env.WEBHOOK_SECRET) return fail('not_configured', 'الويب هوك غير مفعّل.', env, 503);
  const provided = request.headers.get('X-Webhook-Secret') || request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!timingSafeEqual(provided, env.WEBHOOK_SECRET)) return fail('forbidden', 'التوقيع غير صحيح.', env, 401);
  if (!isConfigured(env)) return fail('not_configured', 'الخدمة لسا ما اكتمل إعدادها.', env, 503);

  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const update = parsed.body;

  // 1) قبل الدفع: الموافقة أو الرفض خلال 10 ثوانٍ
  if (update.pre_checkout_query && typeof update.pre_checkout_query === 'object') {
    const q = update.pre_checkout_query;
    const queryId = typeof q.id === 'string' ? q.id : '';
    if (!queryId) return ok({ handled: false }, env);
    const payload = typeof q.invoice_payload === 'string' ? q.invoice_payload : '';
    const currency = typeof q.currency === 'string' ? q.currency : '';
    const stars = Number.isSafeInteger(q.total_amount) ? q.total_amount : null;

    let answer = { pre_checkout_query_id: queryId, ok: false, error_message: 'تعذّر التحقق من الطلب. جرّب مرة أخرى.' };
    if (payload) {
      const check = await rpc(env, 'tamnha_check_diamond_deposit', {
        p_ref: payload,
        p_stars: stars,
        p_currency: currency,
      });
      if (check.ok) {
        const data = check.data || {};
        if (data.ok === true) answer = { pre_checkout_query_id: queryId, ok: true };
        else answer = { pre_checkout_query_id: queryId, ok: false, error_message: TELEGRAM_PAYMENT_ERRORS[data.code] || 'تعذّر التحقق من الطلب.' };
      }
    }
    await telegramApi(env, 'answerPreCheckoutQuery', answer);
    return ok({ handled: true, answered: true, approved: answer.ok === true }, env);
  }

  // 2) بعد الدفع: تأكيد العملية وإضافة الماسات (idempotent حسب المرجع)
  const message = update.message && typeof update.message === 'object' ? update.message : null;
  const sp = message && message.successful_payment && typeof message.successful_payment === 'object' ? message.successful_payment : null;
  if (!sp) return ok({ handled: false }, env);

  const payload = typeof sp.invoice_payload === 'string' ? sp.invoice_payload : '';
  const charge = typeof sp.telegram_payment_charge_id === 'string' ? sp.telegram_payment_charge_id : '';
  const currency = typeof sp.currency === 'string' ? sp.currency : '';
  const stars = Number.isSafeInteger(sp.total_amount) ? sp.total_amount : null;
  if (!payload) return ok({ handled: false, ignored: true, code: 'deposit_not_found' }, env);

  const res = await rpc(env, 'tamnha_confirm_diamond_deposit', {
    p_ref: payload,
    p_charge: charge,
    p_stars: stars,
    p_currency: currency,
  });
  if (!res.ok) return fail('db_error', 'تعذّر تأكيد إيداع الماسات.', env, 502);

  const data = res.data || {};
  if (data.ok !== true) {
    // أخطاء دائمة (مرجع غير معروف/مبلغ غير مطابق): نرد 200 حتى لا يعيد تيليجرام المحاولة بلا نهاية.
    console.warn('tamnha telegram payment rejected', String(data.code || 'unknown'));
    return ok({ handled: false, credited: false, code: data.code || 'confirm_failed' }, env);
  }

  const duplicate = Boolean(data.duplicate);
  if (!duplicate && message.chat && message.chat.id && data.diamonds) {
    await telegramApi(env, 'sendMessage', {
      chat_id: message.chat.id,
      text: `تمت إضافة ${data.diamonds} ماسة إلى رصيدك في تمنّها.`,
    });
  }
  return ok(
    {
      handled: true,
      credited: !duplicate,
      duplicate,
      diamonds: data.diamonds,
      balance_diamonds: data.balance_diamonds,
      ref: payload,
    },
    env,
  );
}

const LIST_QUERIES = {
  transactions: 'id,user_id,kind,amount_syp,amount_diamonds,note,ref,created_at',
  withdrawals: 'id,user_id,method_id,address,amount_syp,status,created_at,processed_at',
};

const WITHDRAW_METHOD_FIELDS = ['id', 'name', 'icon', 'min_syp'];

async function handleWithdrawMethods(request, env) {
  const { response } = await requireUser(request, env);
  if (response) return response;
  const res = await sb(
    env,
    `/rest/v1/withdraw_methods?active=eq.true&select=${WITHDRAW_METHOD_FIELDS.join(',')}&order=min_syp.asc&limit=50`,
  );
  if (!res.ok) return fail('db_error', 'تعذّر جلب طرق السحب.', env, 502);
  const rows = Array.isArray(res.data) ? res.data : [];
  const items = rows.map((m) => {
    const out = {};
    for (const key of WITHDRAW_METHOD_FIELDS) if (m[key] !== undefined) out[key] = m[key];
    return out;
  });
  return ok({ items }, env);
}

async function handleList(request, env, table) {
  const { profile, response } = await requireUser(request, env);
  if (response) return response;
  const select = LIST_QUERIES[table];
  const res = await sb(
    env,
    `/rest/v1/${table}?user_id=eq.${encodeURIComponent(profile.id)}&select=${select}&order=created_at.desc&limit=50`,
  );
  if (!res.ok) return fail('db_error', 'تعذّر جلب البيانات.', env, 502);
  return ok({ items: Array.isArray(res.data) ? res.data : [] }, env);
}

// ---------- Router ----------

export { verifyTelegramInitData, parseAmount, resetRateLimits, DIAMOND_PACKS, parseDiamondPack };

export default {
  async fetch(request, env) {
    const scopedEnv = { ...env, __origin: request.headers.get('Origin') || '' };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: securityHeaders(scopedEnv) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method;

    try {
      if (path === '/api/health' && method === 'GET') {
        return ok(
          {
            service: 'tamnha-api',
            time: new Date().toISOString(),
            configured: isConfigured(scopedEnv),
          },
          scopedEnv,
        );
      }

      if (path === '/api/webhook' && method === 'POST') return await handleWebhook(request, scopedEnv);
      if (path === '/api/webhook/telegram' && method === 'POST') return await handleTelegramWebhook(request, scopedEnv);

      if (!isConfigured(scopedEnv)) return fail('not_configured', 'الخدمة لسا ما اكتمل إعدادها.', scopedEnv, 503);

      if (path === '/api/auth/telegram' && method === 'POST') return await handleAuthTelegram(request, scopedEnv);
      if (path === '/api/me' && method === 'GET') return await handleMe(request, scopedEnv);
      if (path === '/api/settings' && method === 'POST') return await handleSettings(request, scopedEnv);
      if (path === '/api/tasks' && method === 'GET') return await handleTasks(request, scopedEnv);
      if (path === '/api/tasks/submit' && method === 'POST') return await handleTaskSubmit(request, scopedEnv);
      if (path === '/api/deposit' && method === 'POST') return await handleDeposit(request, scopedEnv);
      if (path === '/api/deposit/diamonds' && method === 'POST') return await handleDiamondDeposit(request, scopedEnv);
      if (path === '/api/withdraw' && method === 'POST') return await handleWithdraw(request, scopedEnv);
      if (path === '/api/transactions' && method === 'GET') return await handleList(request, scopedEnv, 'transactions');
      if (path === '/api/withdrawals' && method === 'GET') return await handleList(request, scopedEnv, 'withdrawals');
      if (path === '/api/withdraw-methods' && method === 'GET') return await handleWithdrawMethods(request, scopedEnv);
      if (path === '/api/admin' || path.startsWith('/api/admin/')) {
        return await handleAdmin(request, scopedEnv, { requireUser, ok, fail, rpc, readJson, bodyError, isUuid });
      }

      return fail('not_found', 'المسار غير موجود.', scopedEnv, 404);
    } catch (err) {
      console.error('tamnha-api error', err && err.name ? err.name : 'unknown');
      return fail('server_error', 'صار خطأ غير متوقع، جرّب مرة تانية.', scopedEnv, 500);
    }
  },
};

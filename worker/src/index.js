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

async function sb(env, path, { method = 'GET', body, prefer, rawBody, contentType } = {}) {
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    Accept: 'application/json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (rawBody !== undefined) headers['Content-Type'] = contentType || 'application/octet-stream';
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(env.SUPABASE_URL + path, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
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

// رابط الإحالة: t.me/tamnhaapp_bot?start=CODE يفتح البوت ويرد بزر web_app يحمل startapp=CODE
// (صيغة startapp المباشرة تحتاج تفعيل Main Mini App من BotFather).
const BOT_USERNAME = 'tamnhaapp_bot';
const DEFAULT_MINI_APP_URL = 'https://abdulhadi50.github.io/tamnhaapp/';
const REF_CODE_RE = /^[A-Za-z0-9]{4,16}$/;
const TELEGRAM_ID_RE = /^\d{1,18}$/;

function miniAppUrl(env) {
  const raw = typeof env.MINI_APP_URL === 'string' ? env.MINI_APP_URL.trim() : '';
  return /^https:\/\//i.test(raw) ? raw : DEFAULT_MINI_APP_URL;
}

// رابط الدعوة بمعرّف تلغرام: startapp=<telegram_id> يفتح التطبيق مباشرة والـ start_param الرقمي يُحلّ في resolveRefTelegramId.
// روابط ?start=<ref_code> القديمة تبقى مدعومة عبر tamnha_resolve_ref_code.
function referralLink(telegramId, code) {
  const id = String(telegramId ?? '').trim();
  if (TELEGRAM_ID_RE.test(id)) return `https://t.me/${BOT_USERNAME}?startapp=${id}`;
  return code ? `https://t.me/${BOT_USERNAME}?start=${encodeURIComponent(code)}` : null;
}

// start_param: رقم = telegram_id المُحيل (الصيغة القديمة)، أو رمز إحالة قصير (ref_code) يُحوَّل عبر tamnha_resolve_ref_code.
// أي قيمة أخرى تُتجاهل. أي فشل هنا لا يمنع تسجيل الدخول.
async function resolveRefTelegramId(env, startParam) {
  if (typeof startParam !== 'string') return null;
  const raw = startParam.trim();
  if (!raw) return null;
  if (TELEGRAM_ID_RE.test(raw)) return raw;
  if (!REF_CODE_RE.test(raw)) return null;
  try {
    const res = await rpc(env, 'tamnha_resolve_ref_code', { p_code: raw.toUpperCase() });
    if (!res.ok) return null;
    const id = res.data;
    if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return String(id);
    if (typeof id === 'string' && TELEGRAM_ID_RE.test(id.trim())) return id.trim();
    return null;
  } catch {
    return null;
  }
}

async function upsertTelegramUser(env, tg, startParam) {
  const ref = await resolveRefTelegramId(env, startParam);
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
    const rewardRaw = referral.reward_referrer_diamonds !== undefined ? referral.reward_referrer_diamonds : referral.reward_referrer;
    const reward = Number(rewardRaw);
    const body = Number.isInteger(reward) && reward > 0
      ? `دخل صديق جديد عبر رابطك: +${reward} ماسة.`
      : 'انضم صديق جديد إلى تمنّها عبر رابط دعوتك.';
    const text = name ? `${name}، ${body}` : body;
    await telegramApi(env, 'sendMessage', {
      chat_id: ref.telegram_id,
      text,
      reply_markup: { inline_keyboard: [[{ text: 'افتح تمنّها', web_app: { url: miniAppUrl(env) } }]] },
    });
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

async function readJson(request, maxChars = MAX_BODY_CHARS) {
  let text;
  try {
    text = await request.text();
  } catch {
    return { error: 'invalid_json' };
  }
  if (text.length > maxChars) return { error: 'payload_too_large' };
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

// السعر: 10 ماسات لكل نجمة واحدة (نجوم تيليجرام — XTR). الباقات المعروضة للواجهة فقط.
const DIAMOND_RATE = 10;
const DIAMOND_PACKS = Object.freeze({ 100: 10, 200: 20, 500: 50, 1000: 100 });
// حدود الكمية المقبولة: أي عدد ماسات من مضاعفات 10 بين 10 و 100000 (النجوم = الماسات / 10).
const DIAMOND_MIN = 10;
const DIAMOND_MAX = 100000;
const DIAMOND_STEP = 10;
const INVOICE_LINK_RE = /^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_$+/=-]+$/;

// يرجع { diamonds, stars } لأي كمية صحيحة من مضاعفات 10 ضمن [10, 100000]، وإلا null.
function parseDiamondPack(value) {
  let n = null;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^\d{1,6}$/.test(value.trim())) n = Number(value.trim());
  if (n === null || !Number.isSafeInteger(n)) return null;
  if (n < DIAMOND_MIN || n > DIAMOND_MAX || n % DIAMOND_STEP !== 0) return null;
  return { diamonds: n, stars: n / DIAMOND_RATE };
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

const TASK_SELECT_FIELDS = ['id', 'title', 'description', 'kind', 'url', 'image_url', 'is_daily', 'reward_syp', 'reward_diamonds', 'active', 'created_at'];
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
  // المهام اليومية تُعتمد فوراً وتُضاف مكافأتها (008): نرجّع الحالة والمكافأة والأرصدة الجديدة.
  const out = { submission_id: data.submission_id, status: data.status };
  if (data.auto_approved === true) {
    out.auto_approved = true;
    out.reward_syp = data.reward_syp;
    out.reward_diamonds = data.reward_diamonds;
    out.balance_syp = data.balance_syp;
    out.balance_diamonds = data.balance_diamonds;
  }
  return ok(out, env, 201);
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
// طرق الإيداع الموقوفة: شام كاش أُزيل من الإيداع (البديل: نجوم تيليجرام و TON).
const DISABLED_DEPOSIT_METHODS = new Set(['sham_cash']);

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
  if (DISABLED_DEPOSIT_METHODS.has(method)) {
    return fail('method_disabled', 'الإيداع عبر شام كاش متوقف حالياً. استخدم النجوم أو TON.', env, 400);
  }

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
  invalid_quantity: [400, 'الكمية غير صحيحة. اختر عدد ماسات من مضاعفات 10 بين 10 و 100000.'],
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
    return fail('invalid_quantity', 'الكمية غير صحيحة. اختر عدد ماسات من مضاعفات 10 بين 10 و 100000.', env, 400, {
      allowed: Object.keys(DIAMOND_PACKS).map(Number),
      min_diamonds: DIAMOND_MIN,
      max_diamonds: DIAMOND_MAX,
      step_diamonds: DIAMOND_STEP,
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

// ---------- إيداع TON (TON Connect-less: عنوان + ميمو خاص بالمستخدم + تحقق عبر toncenter) ----------

// عنوان استلام TON (نفس عنوان Worker الجوائز). يمكن تجاوزه عبر env.TON_RECEIVE_ADDRESS.
const TON_DEFAULT_ADDRESS = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
const TON_DEFAULT_DIAMONDS_PER_TON = 150;
const TON_DEFAULT_MIN_TON = 0.01;
const TON_NANO = 1000000000n;
const TON_TX_WINDOW_SECONDS = 24 * 60 * 60; // نافذة قبول المعاملات (ثانية)
const TON_RECENT_SECONDS = 10 * 60; // معاملة مطابقة حديثة → has_recent
const TON_MAX_TX = 25;
const TONCENTER_TX_URL = 'https://toncenter.com/api/v2/getTransactions';

function tonAddress(env) {
  const a = typeof env.TON_RECEIVE_ADDRESS === 'string' ? env.TON_RECEIVE_ADDRESS.trim() : '';
  return a || TON_DEFAULT_ADDRESS;
}

// إعدادات TON من ton_settings (صف واحد) مع افتراضيات آمنة إذا تعذّر القراءة.
async function tonSettings(env) {
  const out = { diamonds_per_ton: TON_DEFAULT_DIAMONDS_PER_TON, min_ton: TON_DEFAULT_MIN_TON };
  try {
    const res = await sb(env, '/rest/v1/ton_settings?select=diamonds_per_ton,min_ton&id=eq.1&limit=1');
    const row = res.ok && Array.isArray(res.data) ? res.data[0] : null;
    if (row) {
      const dpt = Number(row.diamonds_per_ton);
      const minTon = Number(row.min_ton);
      if (Number.isInteger(dpt) && dpt > 0) out.diamonds_per_ton = dpt;
      if (Number.isFinite(minTon) && minTon >= 0) out.min_ton = minTon;
    }
  } catch {
    // نكمل بالافتراضيات.
  }
  return out;
}

// يستدعي tamnha_ton_intent(p_telegram_id) → memo ثابت للمستخدم (الميمو يولَّد ويُخزَّن أول مرة).
async function tonIntentMemo(env, telegramId) {
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) return { error: 'invalid_user' };
  const res = await rpc(env, 'tamnha_ton_intent', { p_telegram_id: telegramId });
  if (!res.ok) return { error: 'db_error' };
  let memo = '';
  if (Array.isArray(res.data)) {
    const row = res.data[0];
    if (row && typeof row.memo === 'string') memo = row.memo.trim();
  } else if (res.data && typeof res.data.memo === 'string') {
    memo = res.data.memo.trim();
  }
  if (!memo || memo.length > 128) return { error: 'db_error' };
  return { memo };
}

function decodeBase64Utf8(b64) {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

// POST /api/ton/intent — يرجع عنوان الاستلام + الميمو الخاص بالمستخدم + سعر الصرف والحد الأدنى.
async function handleTonIntent(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const intent = await tonIntentMemo(env, Number(profile.telegram_id));
  if (intent.error) return fail('db_error', 'تعذّر تجهيز طلب الإيداع.', env, 502);
  const settings = await tonSettings(env);
  return ok(
    {
      address: tonAddress(env),
      memo: intent.memo,
      diamonds_per_ton: settings.diamonds_per_ton,
      min_ton: settings.min_ton,
      currency: 'TON',
    },
    env,
  );
}

// ---------- جلب معاملات TON: ثلاثة مزوّدين بالتوازي (toncenter v2 + tonapi.io v2 + toncenter v3) على جولات ضمن نافذة 15 ثانية ----------

const TON_HTTP_TIMEOUT_MS = 10000; // أقصى مهلة لطلب واحد
const TON_TOTAL_WINDOW_MS = 15000; // النافذة الكلية قبل الحكم بالفشل (تُضبط عبر env.TON_CHECK_WINDOW_MS للاختبارات)
const TON_ROUND_GAP_MS = 1800; // انتظار بين الجولات لكل مزوّد
const TON_MAX_ATTEMPTS = 8; // أقصى عدد محاولات لكل مزوّد في النافذة (يبقي عدد الطلبات تحت حد Cloudflare)
const TONCENTER_V3_TX_URL = 'https://toncenter.com/api/v3/transactions';
const TONAPI_TX_URL = 'https://tonapi.io/v2/blockchain/accounts';

function tonWindowMs(env) {
  const raw = Number(env && env.TON_CHECK_WINDOW_MS);
  if (Number.isFinite(raw) && raw >= 200) return Math.min(Math.round(raw), 30000);
  return TON_TOTAL_WINDOW_MS;
}

// fetch مع مهلة زمنية (AbortController) — يرمي عند الفشل/المهلة. state اختياري لإلغاء الطلبات المعلّقة عند انتهاء الحاجة إليها.
async function fetchWithTimeout(url, options, ms = TON_HTTP_TIMEOUT_MS, state = null) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  if (state && ctrl) state.controllers.add(ctrl);
  try {
    // حتى لو تجاهل المزوّد إشارة الإلغاء، الـ race يضمن الرجوع بعد المهلة.
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (ctrl) { try { ctrl.abort(); } catch { /* ignore */ } }
        reject(new Error(`timeout after ${ms}ms`));
      }, Math.max(1, ms));
    });
    return await Promise.race([
      fetch(url, { ...options, ...(ctrl ? { signal: ctrl.signal } : {}) }),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (state && ctrl) state.controllers.delete(ctrl);
  }
}

function tonSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// toncenter يعيد hash بصيغة base64 (32 بايت) وtonapi/toncenter v3 يعيدانه hex؛ نوحّد لـ hex حتى لا تُحتسب المعاملة مرتين بين المزوّدين.
// أي قيمة ليست base64 لـ 32 بايت (مثل قيم الاختبارات) تبقى كما هي.
function canonicalTonHash(raw) {
  const h = typeof raw === 'string' ? raw.trim() : '';
  if (!h || h.length > 256) return '';
  if (/^[0-9a-f]{64}$/i.test(h)) return h.toLowerCase();
  if (/^[A-Za-z0-9+/]{43}=$/.test(h)) {
    try {
      const bin = atob(h);
      if (bin.length === 32) {
        let hex = '';
        for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
        return hex;
      }
    } catch {
      return h;
    }
  }
  return h;
}

// استخراج الميمو الموحّد: toncenter v2 (msg_data/@type=msg.dataText أو message) وtoncenter v3 (message_content.decoded.comment) وtonapi (decoded_body.text).
function tonMemoFromMsg(msg) {
  if (!msg || typeof msg !== 'object') return '';
  // tonapi.io v2
  if (msg.decoded_op_name === 'text_comment' && msg.decoded_body && typeof msg.decoded_body.text === 'string') {
    return msg.decoded_body.text.trim();
  }
  // toncenter v3
  const mc = msg.message_content;
  if (mc && typeof mc === 'object') {
    const dec = mc.decoded && typeof mc.decoded === 'object' ? mc.decoded : null;
    if (dec && (dec['@type'] === 'text_comment' || dec.type === 'text_comment') && typeof dec.comment === 'string') {
      return dec.comment.trim();
    }
  }
  // toncenter v2
  const md = msg.msg_data;
  if (md && typeof md === 'object') {
    if (md['@type'] === 'msg.dataText' && typeof md.text === 'string') return decodeBase64Utf8(md.text).trim();
    return '';
  }
  return typeof msg.message === 'string' ? msg.message.trim() : '';
}

function tonLtNumber(raw) {
  const s = raw !== undefined && raw !== null ? String(raw).trim() : '';
  if (!/^\d{1,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

function tonSourceString(src) {
  if (typeof src === 'string') return src.trim();
  if (src && typeof src === 'object' && typeof src.address === 'string') return src.address.trim();
  return '';
}

// toncenter v2 getTransactions → معاملات موحّدة { hash, lt, utime, valueNano, source, memo } أو null عند الفشل.
async function fetchToncenterV2Tx(env, timeoutMs = TON_HTTP_TIMEOUT_MS, state = null) {
  const url = `${TONCENTER_TX_URL}?address=${encodeURIComponent(tonAddress(env))}&limit=${TON_MAX_TX}`;
  const headers = { Accept: 'application/json' };
  if (env.TONCENTER_API_KEY) headers['X-API-Key'] = env.TONCENTER_API_KEY;
  let res;
  try {
    res = await fetchWithTimeout(url, { headers }, timeoutMs, state);
  } catch (e) {
    return { ok: false, reason: `network ${e && e.message ? e.message : e}` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) return { ok: false, reason: `http ${res.status}` };
  if (!data || data.ok !== true || !Array.isArray(data.result)) return { ok: false, reason: 'malformed' };
  const out = [];
  for (const tx of data.result) {
    if (!tx || typeof tx !== 'object') continue;
    const msg = tx.in_msg;
    if (!msg || typeof msg !== 'object') continue;
    const tid = tx.transaction_id && typeof tx.transaction_id === 'object' ? tx.transaction_id : {};
    out.push({
      hash: canonicalTonHash(tid.hash),
      lt: tonLtNumber(tid.lt),
      utime: Number(tx.utime),
      valueNano: typeof msg.value === 'string' ? msg.value.trim() : '',
      source: tonSourceString(msg.source),
      memo: tonMemoFromMsg(msg),
    });
  }
  return { ok: true, txs: out };
}

// toncenter v3 transactions → نفس البنية الموحّدة أو { ok:false, reason }.
async function fetchToncenterV3Tx(env, timeoutMs = TON_HTTP_TIMEOUT_MS, state = null) {
  const url = `${TONCENTER_V3_TX_URL}?account=${encodeURIComponent(tonAddress(env))}&limit=${TON_MAX_TX}&sort=desc`;
  const headers = { Accept: 'application/json' };
  if (env.TONCENTER_API_KEY) headers['X-API-Key'] = env.TONCENTER_API_KEY;
  let res;
  try {
    res = await fetchWithTimeout(url, { headers }, timeoutMs, state);
  } catch (e) {
    return { ok: false, reason: `network ${e && e.message ? e.message : e}` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) return { ok: false, reason: `http ${res.status}` };
  if (!data || !Array.isArray(data.transactions)) return { ok: false, reason: 'malformed' };
  const out = [];
  for (const tx of data.transactions) {
    if (!tx || typeof tx !== 'object') continue;
    const msg = tx.in_msg;
    if (!msg || typeof msg !== 'object') continue;
    const valRaw = msg.value !== undefined && msg.value !== null ? String(msg.value).trim() : '';
    out.push({
      hash: canonicalTonHash(tx.hash),
      lt: tonLtNumber(tx.lt),
      utime: Number(tx.now),
      valueNano: valRaw,
      source: tonSourceString(msg.source),
      memo: tonMemoFromMsg(msg),
    });
  }
  return { ok: true, txs: out };
}

// tonapi.io v2 blockchain/accounts/{address}/transactions → نفس البنية الموحّدة أو { ok:false, reason }.
async function fetchTonapiTx(env, timeoutMs = TON_HTTP_TIMEOUT_MS, state = null) {
  const url = `${TONAPI_TX_URL}/${encodeURIComponent(tonAddress(env))}/transactions?limit=${TON_MAX_TX}`;
  const headers = { Accept: 'application/json' };
  if (env.TONAPI_KEY) headers.Authorization = `Bearer ${env.TONAPI_KEY}`;
  let res;
  try {
    res = await fetchWithTimeout(url, { headers }, timeoutMs, state);
  } catch (e) {
    return { ok: false, reason: `network ${e && e.message ? e.message : e}` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) return { ok: false, reason: `http ${res.status}` };
  if (!data || !Array.isArray(data.transactions)) return { ok: false, reason: 'malformed' };
  const out = [];
  for (const tx of data.transactions) {
    if (!tx || typeof tx !== 'object') continue;
    const msg = tx.in_msg;
    if (!msg || typeof msg !== 'object') continue;
    const valRaw = msg.value !== undefined && msg.value !== null ? String(msg.value).trim() : '';
    out.push({
      hash: canonicalTonHash(tx.hash),
      lt: tonLtNumber(tx.lt),
      utime: Number(tx.utime),
      valueNano: valRaw,
      source: tonSourceString(msg.source),
      memo: tonMemoFromMsg(msg),
    });
  }
  return { ok: true, txs: out };
}

const TON_PROVIDERS = [
  { name: 'toncenter_v2', fn: fetchToncenterV2Tx },
  { name: 'tonapi_v2', fn: fetchTonapiTx },
  { name: 'toncenter_v3', fn: fetchToncenterV3Tx },
];

// مزوّد واحد: جولات متتالية حتى النافذة الكلية (محاولة، ثم انتظار ~1.8s، ثم محاولة أخرى...).
// state.stopped يُوقف الحلقة فورًا، وstate.controllers تُلغي أي طلب معلّق.
async function tonProviderLoop(provider, env, deadline, state) {
  let last = { ok: false, reason: 'no_attempt' };
  for (let attempt = 1; attempt <= TON_MAX_ATTEMPTS; attempt++) {
    if (state.stopped) break;
    const remaining = deadline - Date.now();
    if (remaining < 250) break;
    const timeoutMs = Math.min(TON_HTTP_TIMEOUT_MS, remaining);
    try {
      last = await provider.fn(env, timeoutMs, state);
    } catch (e) {
      last = { ok: false, reason: `network ${e && e.message ? e.message : e}` };
    }
    if (state.stopped) break;
    if (last && last.ok === true) return last;
    const remainingAfter = deadline - Date.now();
    // لا فائدة من انتظار جولة أخرى إن لم يتبقَّ في النافذة ما يكفي لها.
    if (attempt === TON_MAX_ATTEMPTS || remainingAfter <= TON_ROUND_GAP_MS) break;
    await tonSleep(TON_ROUND_GAP_MS);
  }
  return last;
}

// نافذة سماح بعد أول مزوّد ناجح لجمع نتائج بقية المزوّدين في نفس الجولة (تفاوت فهرسة بسيط بين الفهارس).
const TON_GRACE_MS = 600;

function tonTxKey(tx) {
  if (tx.hash) return `h:${tx.hash}`;
  return `l:${tx.lt}|${tx.utime}|${tx.valueNano}|${tx.memo}`;
}

// يجلب المعاملات من المزوّدين الثلاثة بالتوازي على جولات ضمن نافذة كلية (15 ثانية افتراضيًا).
// أول مزوّد ينجح يفتح نافذة سماح 600ms لتجميع بقية النتائج، ثم تُلغى الطلبات المعلّقة وتُدمج النتائج بلا تكرار.
// إذا انتهت النافذة بلا أي نجاح تُسجَّل أسباب الفشل في console.error ويُرجع null.
async function fetchTonTransactions(env) {
  const deadline = Date.now() + tonWindowMs(env);
  const state = { stopped: false, controllers: new Set() };
  const stopAll = () => {
    state.stopped = true;
    for (const c of state.controllers) {
      try { c.abort(); } catch { /* ignore */ }
    }
    state.controllers.clear();
  };
  const outcomes = new Array(TON_PROVIDERS.length).fill(null);
  const errors = new Array(TON_PROVIDERS.length).fill('');
  let finish = null;
  const done = new Promise((resolve) => { finish = resolve; });
  let graceTimer = null;
  const endGrace = () => {
    if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
    if (finish) { const f = finish; finish = null; f(); }
  };
  let pending = TON_PROVIDERS.length;
  TON_PROVIDERS.forEach((provider, i) => {
    tonProviderLoop(provider, env, deadline, state)
      .then((r) => {
        if (r && r.ok === true && Array.isArray(r.txs)) {
          outcomes[i] = r.txs;
          if (!graceTimer && !state.stopped) graceTimer = setTimeout(endGrace, TON_GRACE_MS);
        } else {
          errors[i] = `${provider.name}: ${(r && r.reason) || 'failed'}`;
        }
      })
      .catch((e) => {
        errors[i] = `${provider.name}: ${(e && e.message) || e}`;
      })
      .finally(() => {
        pending--;
        if (pending === 0) endGrace();
      });
  });
  await done;
  stopAll();

  const merged = [];
  const seen = new Set();
  for (const list of outcomes) {
    if (!list) continue;
    for (const tx of list) {
      if (!tx || typeof tx !== 'object') continue;
      const key = tonTxKey(tx);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(tx);
    }
  }
  if (!outcomes.some((x) => x !== null)) {
    console.error('ton_unreachable', errors.filter(Boolean).join(' | '));
    return null;
  }
  return merged;
}

// POST /api/ton/check — يفحص معاملات المحفظة (toncenter v2 + tonapi + toncenter v3 بالتوازي) ويضيف الماسات مرة واحدة لكل tx (idempotent بالميمو + tx_hash).
async function handleTonCheck(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;

  const telegramId = Number(profile.telegram_id);
  const intent = await tonIntentMemo(env, telegramId);
  if (intent.error) return fail('db_error', 'تعذّر قراءة طلب الإيداع.', env, 502);
  const memo = intent.memo;
  const settings = await tonSettings(env);
  const minNano = BigInt(Math.max(0, Math.round(settings.min_ton * 1e9)));

  // نثبّت الوقت قبل الجلب حتى لا يؤثر زمن انتظار المزوّدين في نافذة القبول.
  const now = Math.floor(Date.now() / 1000);
  const txs = await fetchTonTransactions(env);
  if (txs === null) {
    return fail('ton_unreachable', 'تعذّر الاتصال بشبكة TON حالياً. جرّب بعد شوي.', env, 502);
  }

  const credited = [];
  let balance = Number.isFinite(Number(profile.diamonds)) ? Number(profile.diamonds) : 0;
  let hasRecent = false;

  for (const tx of txs) {
    if (!tx || typeof tx !== 'object') continue;
    if (!tx.source) continue; // رسالة خارجية بلا مرسل — ليست إيداع مستخدم
    if (!tx.memo || tx.memo !== memo) continue;
    const valueStr = typeof tx.valueNano === 'string' ? tx.valueNano.trim() : '';
    if (!/^\d{1,30}$/.test(valueStr)) continue;
    const valueNano = BigInt(valueStr);
    if (valueNano <= 0n || valueNano < minNano) continue;
    const utime = tx.utime;
    if (!Number.isSafeInteger(utime) || utime <= 0) continue;
    if (utime > now + 300) continue; // ساعة العقد متقدمة علينا
    if (now - utime > TON_TX_WINDOW_SECONDS) continue; // معاملة قديمة خارج النافذة
    if (now - utime <= TON_RECENT_SECONDS) hasRecent = true;

    const txHash = tx.hash;
    if (!txHash || txHash.length > 256) continue;
    const lt = Number.isSafeInteger(tx.lt) ? tx.lt : null;

    // diamonds = floor(amount_ton * diamonds_per_ton) — حساب صحيح بالـ nano لتفادي أخطاء العشريات.
    const diamondsBig = (valueNano * BigInt(settings.diamonds_per_ton)) / TON_NANO;
    const diamonds = Number(diamondsBig);
    if (!Number.isSafeInteger(diamonds) || diamonds <= 0 || diamonds > 1000000000) continue;

    const res = await rpc(env, 'tamnha_ton_credit', {
      p_tx_hash: txHash,
      p_lt: lt,
      p_utime: utime,
      p_from_addr: tx.source,
      p_amount_nano: valueStr,
      p_memo: memo,
      p_telegram_id: telegramId,
      p_diamonds: diamonds,
    });
    if (!res.ok) return fail('db_error', 'تعذّر إضافة الماسات.', env, 502);
    const data = res.data && typeof res.data === 'object' ? res.data : {};
    if (typeof data.balance === 'number' && Number.isFinite(data.balance)) balance = data.balance;
    if (data.credited === true) {
      credited.push({ tx_hash: txHash, diamonds, amount_ton: Number(valueNano) / 1e9 });
    }
  }

  return ok({ credited, balance, has_recent: hasRecent }, env);
}

// ---------- الإحالة (008/010) ----------

// GET/POST /api/referral — رمز الإحالة الثابت + الرابط + عدد المدعوين + الأرباح (ماسات) + مكافآت الطرفين.
async function handleReferral(request, env) {
  const write = request.method === 'POST';
  const { profile, response } = await requireUser(request, env, { write });
  if (response) return response;

  const res = await rpc(env, 'tamnha_referral_stats', { p_telegram_id: profile.telegram_id });
  if (!res.ok) return fail('db_error', 'تعذّر جلب بيانات الإحالة.', env, 502);
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  const code = typeof data.code === 'string' && data.code.trim() ? data.code.trim().toUpperCase() : null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0);
  const rewardReferrer = num(data.reward_referrer_diamonds !== undefined ? data.reward_referrer_diamonds : data.reward_amount);
  const rewardReferred = num(data.reward_referred_diamonds);
  return ok(
    {
      code,
      link: referralLink(profile.telegram_id, code),
      invited_count: num(data.invited_count),
      earnings: num(data.earnings),
      reward_amount: rewardReferrer,
      reward_referrer_diamonds: rewardReferrer,
      reward_referred_diamonds: rewardReferred,
    },
    env,
  );
}

// ---------- القسائم وأكواد الاسترداد (009) ----------

const VOUCHER_FIELDS = ['id', 'title_ar', 'title_en', 'image_url', 'amount_syp', 'price_syp', 'available_count', 'active', 'sort_order'];
const MY_VOUCHER_FIELDS = ['id', 'code', 'title_ar', 'title_en', 'image_url', 'amount_syp', 'price_syp', 'created_at', 'status'];

function pickFields(row, fields) {
  const out = {};
  if (!row || typeof row !== 'object') return out;
  for (const key of fields) if (row[key] !== undefined) out[key] = row[key];
  return out;
}

function rpcItems(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.vouchers)) return data.vouchers;
  if (Array.isArray(data.users)) return data.users;
  return [];
}

// GET /api/vouchers — القسائم الفعّالة مع عدد الرموز المتاحة.
async function handleVouchers(request, env) {
  const { response } = await requireUser(request, env);
  if (response) return response;
  const res = await rpc(env, 'tamnha_vouchers_list', {});
  if (!res.ok) return fail('db_error', 'تعذّر جلب القسائم.', env, 502);
  const items = rpcItems(res.data).map((v) => pickFields(v, VOUCHER_FIELDS));
  return ok({ items, vouchers: items }, env);
}

// GET /api/my-vouchers — قسائم المستخدم مع رموزها.
async function handleMyVouchers(request, env) {
  const { profile, response } = await requireUser(request, env);
  if (response) return response;
  const res = await rpc(env, 'tamnha_my_vouchers', { p_telegram_id: profile.telegram_id });
  if (!res.ok) return fail('db_error', 'تعذّر جلب قسائمك.', env, 502);
  const items = rpcItems(res.data).map((v) => pickFields(v, MY_VOUCHER_FIELDS));
  return ok({ items, vouchers: items }, env);
}

const VOUCHER_BUY_ERRORS = {
  invalid_request: [400, 'الطلب غير مكتمل.'],
  voucher_not_found: [404, 'القسيمة غير متاحة.'],
  out_of_stock: [409, 'القسيمة غير متوفرة حاليًا.'],
  insufficient_balance: [409, 'رصيدك غير كافٍ.'],
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  restricted: [403, 'الحساب تحت المراجعة.'],
};

// POST /api/vouchers/buy {voucher_id}
async function handleVoucherBuy(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;
  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const voucherId = parsed.body.voucher_id;
  if (!isUuid(voucherId)) return fail('invalid_voucher', 'معرّف القسيمة غير صحيح.', env);
  const res = await rpc(env, 'tamnha_voucher_buy', { p_user: profile.id, p_voucher: voucherId });
  if (!res.ok) return fail('db_error', 'تعذّر شراء القسيمة.', env, 502);
  const data = res.data || {};
  if (!data.ok) {
    const [status, message] = VOUCHER_BUY_ERRORS[data.code] || [400, 'تعذّر شراء القسيمة.'];
    const extra = {};
    if (data.balance_syp !== undefined) extra.balance_syp = data.balance_syp;
    if (data.price_syp !== undefined) extra.price_syp = data.price_syp;
    return fail(data.code || 'voucher_buy_failed', message, env, status, extra);
  }
  return ok(
    {
      code: data.code,
      balance: data.balance,
      balance_syp: data.balance,
      voucher: pickFields(data.voucher, VOUCHER_FIELDS),
    },
    env,
    201,
  );
}

const REDEEM_ERRORS = {
  invalid_code: [400, 'الكود غير صحيح.'],
  expired: [400, 'انتهت صلاحية الكود.'],
  already_used: [409, 'استعملت هذا الكود من قبل.'],
  used_up: [409, 'انتهى عدد استخدامات الكود.'],
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  restricted: [403, 'الحساب تحت المراجعة.'],
};

// POST /api/redeem {code} — إضافة مبلغ الكود للرصيد (ليرة).
async function handleRedeem(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;
  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const raw = parsed.body.code;
  if (typeof raw !== 'string') return fail('invalid_code', 'الكود غير صحيح.', env);
  const code = raw.trim();
  if (!code || code.length > 200) return fail('invalid_code', 'الكود غير صحيح.', env);
  const res = await rpc(env, 'tamnha_redeem_code', { p_user: profile.id, p_code: code });
  if (!res.ok) return fail('db_error', 'تعذّر استرداد الكود.', env, 502);
  const data = res.data || {};
  if (!data.ok) {
    const [status, message] = REDEEM_ERRORS[data.code] || [400, 'تعذّر استرداد الكود.'];
    return fail(data.code || 'redeem_failed', message, env, status);
  }
  return ok({ amount_syp: data.amount_syp, balance: data.balance, balance_syp: data.balance }, env);
}

// ---------- البحث عن المستخدمين والتحويل (009/010) ----------

const SEARCH_USER_FIELDS = ['telegram_id', 'username', 'first_name', 'name', 'photo_url'];

// GET /api/users/search?q= — بحث جزئي باليوزرنيم أو telegram_id، بدون أي بيانات حساسة، بدون نفس المستخدم.
async function handleUsersSearch(request, env) {
  const { profile, response } = await requireUser(request, env);
  if (response) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  if (!q) return ok({ items: [], users: [] }, env);
  if (q.length > 64) return fail('invalid_query', 'نص البحث طويل كتير.', env);
  const res = await rpc(env, 'tamnha_users_search', { p_telegram_id: profile.telegram_id, p_q: q });
  if (!res.ok) return fail('db_error', 'تعذّر البحث.', env, 502);
  const items = rpcItems(res.data)
    .filter((u) => u && String(u.telegram_id) !== String(profile.telegram_id))
    .slice(0, 10)
    .map((u) => pickFields(u, SEARCH_USER_FIELDS));
  return ok({ items, users: items }, env);
}

const TRANSFER_ERRORS = {
  user_not_found: [404, 'المستخدم غير موجود.'],
  self: [400, 'ما فيك تحوّل لحسابك.'],
  invalid_amount: [400, 'المبلغ غير صحيح.'],
  insufficient: [409, 'رصيدك غير كافٍ.'],
  banned: [403, 'هذا الحساب موقوف.'],
  restricted: [403, 'الحساب تحت المراجعة.'],
};

// POST /api/transfer {to_telegram_id | telegram_id | username, amount_syp} — تحويل بالليرة فقط.
async function handleTransfer(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;
  const parsed = await readJson(request);
  if (parsed.error) return bodyError(parsed, env);
  const body = parsed.body;

  const amount = parseAmount(body.amount_syp, { max: 100000000 });
  if (amount === null) return fail('invalid_amount', 'المبلغ غير صحيح.', env);

  let target = null;
  const tgRaw = body.to_telegram_id !== undefined && body.to_telegram_id !== null ? body.to_telegram_id : body.telegram_id;
  if (tgRaw !== undefined && tgRaw !== null && tgRaw !== '') {
    const s = typeof tgRaw === 'number' && Number.isSafeInteger(tgRaw) ? String(tgRaw) : typeof tgRaw === 'string' ? tgRaw.trim() : '';
    if (!TELEGRAM_ID_RE.test(s)) return fail('user_not_found', 'المستخدم غير موجود.', env, 404);
    target = s;
  } else if (typeof body.username === 'string') {
    const u = body.username.trim().replace(/^@/, '');
    if (!u || !/^[A-Za-z0-9_]{3,32}$/.test(u)) return fail('user_not_found', 'المستخدم غير موجود.', env, 404);
    target = u;
  } else {
    return fail('user_not_found', 'المستخدم غير موجود.', env, 404);
  }

  const res = await rpc(env, 'tamnha_transfer', { p_from: profile.id, p_to_username: target, p_amount: amount });
  if (!res.ok) return fail('db_error', 'تعذّر تنفيذ التحويل.', env, 502);
  const data = res.data || {};
  if (!data.ok) {
    const [status, message] = TRANSFER_ERRORS[data.code] || [400, 'تعذّر تنفيذ التحويل.'];
    const extra = data.balance_syp !== undefined ? { balance_syp: data.balance_syp } : {};
    return fail(data.code || 'transfer_failed', message, env, status, extra);
  }
  const to = data.to && typeof data.to === 'object' ? data.to : {};
  const toName = to.name || data.to_name || to.username || data.to_username || 'مستخدم';
  return ok(
    {
      to: {
        telegram_id: to.telegram_id !== undefined ? to.telegram_id : null,
        name: toName,
        username: to.username !== undefined ? to.username : data.to_username || null,
        photo_url: to.photo_url !== undefined ? to.photo_url : null,
      },
      amount_syp: data.amount_syp,
      balance: data.balance,
      balance_syp: data.balance,
    },
    env,
  );
}

// ---------- عجلة الحظ (012) ----------

const WHEEL_PRIZE_FIELDS = ['id', 'kind', 'amount', 'weight', 'sort_order'];
const WHEEL_SPIN_ERRORS = {
  no_spins: [400, 'جرّبت حظك اليوم — رجّع غدًا.'],
  user_not_found: [404, 'الحساب غير موجود.'],
  banned: [403, 'هذا الحساب موقوف.'],
  restricted: [403, 'الحساب تحت المراجعة.'],
  no_prizes: [503, 'العجلة غير جاهزة حاليًا.'],
};

function wheelNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// GET /api/wheel — حالة العجلة: الجوائز المتاحة + المحاولات المتبقية اليوم.
async function handleWheel(request, env) {
  const { profile, response } = await requireUser(request, env);
  if (response) return response;
  const res = await rpc(env, 'tamnha_wheel_state', { p_telegram_id: profile.telegram_id });
  if (!res.ok) return fail('db_error', 'تعذّر جلب عجلة الحظ.', env, 502);
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  const rawPrizes = Array.isArray(data.prizes) ? data.prizes : [];
  // 'none' = بطاقة فارغة (013): تُعرض على العجلة بجائزتها 0.
  const prizes = rawPrizes
    .filter((p) => p && (p.kind === 'diamonds' || p.kind === 'syp' || p.kind === 'none') && (p.kind === 'none' || wheelNum(p.amount) > 0))
    .map((p) => pickFields(p, WHEEL_PRIZE_FIELDS));
  const daily = wheelNum(data.daily_spins);
  return ok(
    {
      prizes,
      spins_left: wheelNum(data.spins_left),
      daily_spins: daily,
      balance_syp: wheelNum(profile.balance_syp),
      diamonds: wheelNum(profile.diamonds),
    },
    env,
  );
}

// POST /api/wheel/spin — محاولة واحدة ذرية؛ تختار الجائزة بالوزن وتضيفها للرصيد.
async function handleWheelSpin(request, env) {
  const { profile, response } = await requireUser(request, env, { write: true });
  if (response) return response;
  const res = await rpc(env, 'tamnha_wheel_spin', { p_telegram_id: profile.telegram_id });
  if (!res.ok) return fail('db_error', 'تعذّر تدوير العجلة.', env, 502);
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  if (data.ok !== true) {
    const code = typeof data.code === 'string' && data.code ? data.code : 'spin_failed';
    const [status, message] = WHEEL_SPIN_ERRORS[code] || [400, 'تعذّر تدوير العجلة.'];
    const extra = data.spins_left !== undefined ? { spins_left: wheelNum(data.spins_left) } : {};
    return fail(code, message, env, status, extra);
  }
  const prize = data.prize && typeof data.prize === 'object' ? data.prize : {};
  const kind = prize.kind === 'syp' ? 'syp' : prize.kind === 'none' ? 'none' : 'diamonds';
  return ok(
    {
      prize: { kind, amount: kind === 'none' ? 0 : wheelNum(prize.amount) },
      spins_left: wheelNum(data.spins_left),
      daily_spins: wheelNum(data.daily_spins),
      balance_syp: wheelNum(data.balance_syp),
      diamonds: wheelNum(data.diamonds),
    },
    env,
  );
}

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
  let items = Array.isArray(res.data) ? res.data : [];
  // سجل المعاملات: لا نكشف المراجع الداخلية (ref) للواجهة.
  if (table === 'transactions') items = items.map((row) => { const { ref, ...rest } = row || {}; return rest; });
  return ok({ items }, env);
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
      if (path === '/api/ton/intent' && method === 'POST') return await handleTonIntent(request, scopedEnv);
      if (path === '/api/ton/check' && method === 'POST') return await handleTonCheck(request, scopedEnv);
      if (path === '/api/withdraw' && method === 'POST') return await handleWithdraw(request, scopedEnv);
      if (path === '/api/transactions' && method === 'GET') return await handleList(request, scopedEnv, 'transactions');
      if (path === '/api/withdrawals' && method === 'GET') return await handleList(request, scopedEnv, 'withdrawals');
      if (path === '/api/withdraw-methods' && method === 'GET') return await handleWithdrawMethods(request, scopedEnv);
      if (path === '/api/referral' && (method === 'GET' || method === 'POST')) return await handleReferral(request, scopedEnv);
      if (path === '/api/vouchers' && method === 'GET') return await handleVouchers(request, scopedEnv);
      if (path === '/api/vouchers/buy' && method === 'POST') return await handleVoucherBuy(request, scopedEnv);
      if (path === '/api/my-vouchers' && method === 'GET') return await handleMyVouchers(request, scopedEnv);
      if (path === '/api/redeem' && method === 'POST') return await handleRedeem(request, scopedEnv);
      if (path === '/api/users/search' && method === 'GET') return await handleUsersSearch(request, scopedEnv);
      if (path === '/api/transfer' && method === 'POST') return await handleTransfer(request, scopedEnv);
      if (path === '/api/wheel' && method === 'GET') return await handleWheel(request, scopedEnv);
      if (path === '/api/wheel/spin' && method === 'POST') return await handleWheelSpin(request, scopedEnv);
      if (path === '/api/admin' || path.startsWith('/api/admin/')) {
        return await handleAdmin(request, scopedEnv, { requireUser, ok, fail, rpc, sb, readJson, bodyError, isUuid });
      }

      return fail('not_found', 'المسار غير موجود.', scopedEnv, 404);
    } catch (err) {
      console.error('tamnha-api error', err && err.name ? err.name : 'unknown');
      return fail('server_error', 'صار خطأ غير متوقع، جرّب مرة تانية.', scopedEnv, 500);
    }
  },
};

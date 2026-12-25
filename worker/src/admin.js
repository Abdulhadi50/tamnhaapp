// tamnhaapp — Admin API (وحدة مستقلة تُستدعى من index.js)
// الحماية: كل مسار تحت /api/admin/* يتحقق أولاً من Telegram initData (requireUser)
// ثم يطابق معرّف تيليجرام الرقمي مع ADMIN_IDS القادم من بيئة الـ Worker فقط.
// لا يوجد أي معرّف افتراضي في الكود، ولا يُعتمد على username إطلاقاً.
// كل عملية كتابة تنفّذ عبر دالة SQL ذرية في migrations/004_admin.sql.

export const ADMIN_PREFIX = '/api/admin';

export function parseAdminIds(env) {
  const raw = env && env.ADMIN_IDS;
  const parts = Array.isArray(raw) ? raw : String(raw || '').split(',');
  const ids = new Set();
  for (const part of parts) {
    const s = String(part).trim();
    if (/^\d{1,18}$/.test(s)) ids.add(s);
  }
  return ids;
}

export function isAdminProfile(env, profile) {
  if (!profile || profile.telegram_id === null || profile.telegram_id === undefined) return false;
  return parseAdminIds(env).has(String(profile.telegram_id));
}

const ADMIN_ERRORS = {
  user_not_found: [404, 'المستخدم غير موجود.'],
  task_not_found: [404, 'المهمة غير موجودة.'],
  submission_not_found: [404, 'طلب المهمة غير موجود.'],
  withdrawal_not_found: [404, 'طلب السحب غير موجود.'],
  deposit_not_found: [404, 'طلب الإيداع غير موجود.'],
  method_not_found: [404, 'طريقة السحب غير موجودة.'],
  already_reviewed: [409, 'تمت مراجعة هذا الطلب مسبقاً.'],
  already_processed: [409, 'تمت معالجة هذا الطلب مسبقاً.'],
  insufficient_balance: [409, 'الرصيد لا يكفي للخصم.'],
  insufficient_diamonds: [409, 'رصيد الماسات لا يكفي للخصم.'],
  admin_protected: [403, 'لا يمكن حظر حساب إداري.'],
  invalid_amount: [400, 'المبلغ غير صحيح.'],
  invalid_diamonds: [400, 'عدد الماسات غير صحيح.'],
  invalid_reward: [400, 'المكافأة غير صحيحة.'],
  invalid_title: [400, 'عنوان المهمة مطلوب (1–200 حرف).'],
  invalid_url: [400, 'الرابط لازم يبدأ بـ http:// أو https://.'],
  invalid_name: [400, 'اسم الطريقة مطلوب (1–100 حرف).'],
  invalid_min: [400, 'الحد الأدنى غير صحيح.'],
  invalid_key: [400, 'مفتاح الإعداد غير صحيح (a-z و 0-9 و _ . - فقط).'],
  invalid_value: [400, 'قيمة الإعداد مفقودة.'],
  invalid_action: [400, 'الإجراء غير صحيح.'],
  invalid_request: [400, 'الطلب غير مكتمل.'],
  invalid_voucher: [400, 'معرّف القسيمة غير صحيح.'],
  invalid_code: [400, 'الكود غير صحيح.'],
  invalid_image: [400, 'صورة المهمة غير صحيحة.'],
  voucher_not_found: [404, 'القسيمة غير موجودة.'],
  redeem_code_not_found: [404, 'كود الاسترداد غير موجود.'],
  code_not_found: [404, 'الرمز غير موجود.'],
  code_sold: [409, 'الرمز مباع ولا يمكن حذفه.'],
  code_exists: [409, 'الكود موجود من قبل.'],
};

function rpcFail(h, env, data) {
  const code = (data && data.code) || 'admin_failed';
  const [status, message] = ADMIN_ERRORS[code] || [400, 'تعذّر تنفيذ العملية.'];
  const extra = {};
  if (data && data.status !== undefined) extra.status = data.status;
  if (data && data.balance_syp !== undefined) extra.balance_syp = data.balance_syp;
  if (data && data.balance_diamonds !== undefined) extra.balance_diamonds = data.balance_diamonds;
  return h.fail(code, message, env, status, extra);
}

async function callAdminRpc(h, env, name, args) {
  const res = await h.rpc(env, name, args);
  if (!res.ok) return { error: h.fail('db_error', 'تعذّر تنفيذ العملية.', env, 502) };
  const data = res.data;
  if (!data || typeof data !== 'object') return { error: h.fail('db_error', 'تعذّر تنفيذ العملية.', env, 502) };
  if (data.ok === false) return { error: rpcFail(h, env, data) };
  return { data };
}

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function intParam(v, def, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n)) return def;
  return Math.min(Math.max(n, min), max);
}

// مبلغ غير سالب (0 مسموح) بمنزلتين عشريتين كحد أقصى.
function parseNonNegAmount(v, max) {
  let cents = null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    cents = Math.round(v * 100);
    if (Math.abs(v * 100 - cents) > 1e-6) return null;
  } else if (typeof v === 'string') {
    const s = v.trim();
    if (!/^\d{1,13}(\.\d{1,2})?$/.test(s)) return null;
    const [whole, frac = ''] = s.split('.');
    cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  } else if (v === undefined || v === null || v === '') {
    return 0;
  } else {
    return null;
  }
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  if (cents > Math.round(max * 100)) return null;
  return cents / 100;
}

// مبلغ موجب أو سالب (لتعديل الرصيد اليدوي).
function parseSignedAmount(v, max) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v === 0) return null;
    const cents = Math.round(v * 100);
    if (Math.abs(v * 100 - cents) > 1e-6 || cents === 0) return null;
    if (Math.abs(cents) > Math.round(max * 100)) return null;
    return cents / 100;
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (!/^[+-]?\d{1,13}(\.\d{1,2})?$/.test(s)) return null;
    const sign = s.startsWith('-') ? -1 : 1;
    const body = s.replace(/^[+-]/, '');
    const [whole, frac = ''] = body.split('.');
    const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
    if (!Number.isSafeInteger(cents) || cents === 0) return null;
    if (cents > Math.round(max * 100)) return null;
    return (sign * cents) / 100;
  }
  return null;
}

// صور المهام المرفقة (data URL) قد تصل ~1.5MB؛ بقية طلبات الأدمن تبقى على الحد الافتراضي.
const ADMIN_IMAGE_MAX_CHARS = 3000000;
const TASK_IMAGE_MAX_BYTES = 1000000;
const TASK_IMAGE_BUCKET = 'task-images';
const TASK_IMAGE_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

function decodeDataImage(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  let bytes;
  try {
    const bin = atob(m[2].replace(/\s+/g, ''));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch {
    return null;
  }
  if (!bytes.length || bytes.length > TASK_IMAGE_MAX_BYTES) return null;
  return { mime, bytes };
}

// يرفع صورة data URL إلى Supabase Storage (bucket عام task-images) ويرجع رابطها العام.
async function uploadTaskImage(h, env, dataUrl) {
  const img = decodeDataImage(dataUrl);
  if (!img) return { error: h.fail('invalid_image', 'صورة المهمة غير صحيحة أو أكبر من 1MB.', env, 400) };
  const ext = TASK_IMAGE_MIME[img.mime];
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  const name = `${Date.now().toString(36)}-${Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')}.${ext}`;
  const res = await h.sb(env, `/storage/v1/object/${TASK_IMAGE_BUCKET}/${name}`, {
    method: 'POST',
    rawBody: img.bytes,
    contentType: img.mime,
    prefer: 'return=minimal',
  });
  if (!res.ok) return { error: h.fail('upload_failed', 'تعذّر رفع صورة المهمة.', env, 502) };
  return { url: `${env.SUPABASE_URL}/storage/v1/object/public/${TASK_IMAGE_BUCKET}/${name}` };
}

async function readBody(h, request, env, maxChars) {
  const parsed = await h.readJson(request, maxChars || undefined);
  if (parsed.error) return { error: h.bodyError(parsed, env) };
  return { body: parsed.body };
}

function listPayload(data, limit, offset) {
  const items = Array.isArray(data.items) ? data.items : [];
  return {
    items,
    total: data.total !== undefined ? data.total : items.length,
    limit: data.limit !== undefined ? data.limit : limit,
    offset: data.offset !== undefined ? data.offset : offset,
  };
}

export async function handleAdmin(request, env, h) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;
  const write = method !== 'GET';

  const { profile, response } = await h.requireUser(request, env, { write });
  if (response) return response;

  // الفحص الأمني الوحيد: telegram_id الرقمي ضمن ADMIN_IDS. غير الأدمن 403 دائماً.
  if (!isAdminProfile(env, profile)) {
    return h.fail('forbidden', 'هذا المسار للإدارة فقط.', env, 403);
  }

  const sub = path.slice(ADMIN_PREFIX.length) || '/';
  const q = url.searchParams;
  const limit = intParam(q.get('limit'), 30, 1, 100);
  const offset = intParam(q.get('offset'), 0, 0, 1000000);

  // ---------- GET ----------
  if (method === 'GET') {
    if (sub === '/stats') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_stats', {});
      if (r.error) return r.error;
      return h.ok({ stats: r.data }, env);
    }
    if (sub === '/users') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_users', {
        p_query: str(q.get('q'), 100) || null,
        p_limit: limit,
        p_offset: offset,
      });
      if (r.error) return r.error;
      return h.ok(listPayload(r.data, limit, offset), env);
    }
    if (sub === '/tasks') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_tasks', {});
      if (r.error) return r.error;
      return h.ok({ items: Array.isArray(r.data.items) ? r.data.items : [] }, env);
    }
    if (sub === '/submissions') {
      const status = str(q.get('status'), 20) || null;
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_submissions', {
        p_status: status,
        p_limit: limit,
        p_offset: offset,
      });
      if (r.error) return r.error;
      return h.ok(listPayload(r.data, limit, offset), env);
    }
    if (sub === '/withdrawals') {
      const status = str(q.get('status'), 20) || null;
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_withdrawals', {
        p_status: status,
        p_limit: limit,
        p_offset: offset,
      });
      if (r.error) return r.error;
      return h.ok(listPayload(r.data, limit, offset), env);
    }
    if (sub === '/deposits') {
      const status = str(q.get('status'), 20) || null;
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_deposits', {
        p_status: status,
        p_limit: limit,
        p_offset: offset,
      });
      if (r.error) return r.error;
      return h.ok(listPayload(r.data, limit, offset), env);
    }
    if (sub === '/settings') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_settings', {});
      if (r.error) return r.error;
      return h.ok({ items: Array.isArray(r.data.items) ? r.data.items : [] }, env);
    }
    if (sub === '/methods') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_methods', {});
      if (r.error) return r.error;
      return h.ok({ items: Array.isArray(r.data.items) ? r.data.items : [] }, env);
    }
    if (sub === '/vouchers') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_vouchers', {});
      if (r.error) return r.error;
      const items = Array.isArray(r.data.items) ? r.data.items : [];
      return h.ok({ items, vouchers: items }, env);
    }
    if (sub === '/redeem-codes') {
      const r = await callAdminRpc(h, env, 'tamnha_admin_list_redeem_codes', {});
      if (r.error) return r.error;
      const items = Array.isArray(r.data.items) ? r.data.items : [];
      return h.ok({ items, codes: items }, env);
    }
    return h.fail('not_found', 'المسار غير موجود.', env, 404);
  }

  // ---------- POST ----------
  if (method !== 'POST') return h.fail('method_not_allowed', 'الطريقة غير مدعومة.', env, 405);

  const parsed = await readBody(h, request, env, sub === '/tasks' ? ADMIN_IMAGE_MAX_CHARS : 0);
  if (parsed.error) return parsed.error;
  const body = parsed.body;

  if (sub === '/users/ban') {
    if (!h.isUuid(body.user_id)) return h.fail('invalid_user', 'معرّف المستخدم غير صحيح.', env, 400);
    if (typeof body.banned !== 'boolean') return h.fail('invalid_request', 'قيمة الحظر غير صحيحة.', env, 400);
    // حماية الحسابات الإدارية: لا يُسمح بحظر أي حساب موجود في ADMIN_IDS (فحص بالـ Worker قبل النداء، والدالة تفحص أيضاً).
    if (body.banned) {
      const target = await h.sb(env, `/rest/v1/users?id=eq.${encodeURIComponent(body.user_id)}&select=id,telegram_id&limit=1`);
      if (!target.ok) return h.fail('db_error', 'تعذّر تنفيذ العملية.', env, 502);
      const row = Array.isArray(target.data) ? target.data[0] : null;
      if (row && row.telegram_id !== null && row.telegram_id !== undefined && isAdminProfile(env, row)) {
        return h.fail('admin_protected', 'لا يمكن حظر حساب إداري.', env, 403);
      }
    }
    const r = await callAdminRpc(h, env, 'tamnha_admin_set_ban', {
      p_user: body.user_id,
      p_banned: body.banned,
      p_reason: str(body.reason, 200) || null,
    });
    if (r.error) return r.error;
    return h.ok({ user: r.data.user }, env);
  }

  if (sub === '/users/balance') {
    if (!h.isUuid(body.user_id)) return h.fail('invalid_user', 'معرّف المستخدم غير صحيح.', env, 400);
    const hasSyp = body.delta !== undefined && body.delta !== null && body.delta !== '' && body.delta !== 0 && body.delta !== '0';
    const hasDiamonds =
      body.delta_diamonds !== undefined && body.delta_diamonds !== null && body.delta_diamonds !== '' && body.delta_diamonds !== 0 && body.delta_diamonds !== '0';
    if (!hasSyp && !hasDiamonds) return h.fail('invalid_amount', 'المبلغ غير صحيح.', env, 400);
    const note = str(body.note, 200) || null;

    let delta = null;
    if (hasSyp) {
      delta = parseSignedAmount(body.delta, 100000000);
      if (delta === null) return h.fail('invalid_amount', 'المبلغ غير صحيح.', env, 400);
    }
    let deltaDiamonds = null;
    if (hasDiamonds) {
      const raw = typeof body.delta_diamonds === 'string' ? body.delta_diamonds.trim() : body.delta_diamonds;
      const n = typeof raw === 'number' ? raw : /^[+-]?\d{1,10}$/.test(String(raw)) ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 1000000000) {
        return h.fail('invalid_diamonds', 'عدد الماسات غير صحيح.', env, 400);
      }
      deltaDiamonds = n;
    }

    let balanceSyp;
    let diamonds;
    let transaction = null;
    if (delta !== null) {
      const r = await callAdminRpc(h, env, 'tamnha_admin_adjust_balance', {
        p_user: body.user_id,
        p_delta: delta,
        p_note: note,
      });
      if (r.error) return r.error;
      balanceSyp = r.data.balance_syp;
      transaction = r.data.transaction || null;
    }
    if (deltaDiamonds !== null) {
      const r = await callAdminRpc(h, env, 'tamnha_admin_adjust_diamonds', {
        p_user: body.user_id,
        p_delta: deltaDiamonds,
        p_note: note,
      });
      if (r.error) return r.error;
      diamonds = r.data.balance_diamonds;
      if (!transaction) transaction = r.data.transaction || null;
    }

    // إذا عُدّل جانب واحد فقط، نجيب القيمة الأخرى من صف المستخدم حتى يكون الرد كاملاً للواجهة.
    if (balanceSyp === undefined || diamonds === undefined) {
      const cur = await h.sb(env, `/rest/v1/users?id=eq.${encodeURIComponent(body.user_id)}&select=balance_syp,diamonds&limit=1`);
      const row = cur.ok && Array.isArray(cur.data) ? cur.data[0] : null;
      if (row) {
        if (balanceSyp === undefined) balanceSyp = row.balance_syp;
        if (diamonds === undefined) diamonds = row.diamonds;
      }
    }
    return h.ok({ balance_syp: balanceSyp, diamonds, balance_diamonds: diamonds, transaction }, env);
  }

  if (sub === '/tasks') {
    let id = null;
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (!h.isUuid(body.id)) return h.fail('invalid_task', 'معرّف المهمة غير صحيح.', env, 400);
      id = body.id;
    }
    const title = str(body.title, 500);
    if (title.length < 1 || title.length > 200) return h.fail('invalid_title', 'عنوان المهمة مطلوب (1–200 حرف).', env, 400);
    const description = str(body.description, 4000) || null;
    if (description && description.length > 2000) return h.fail('invalid_description', 'الوصف طويل كتير.', env, 400);
    const kindRaw = str(body.kind, 40).toLowerCase() || 'visit';
    const kind = /^[a-z_]{1,30}$/.test(kindRaw) ? kindRaw : 'visit';
    const taskUrl = str(body.url, 2000) || null;
    if (taskUrl && (taskUrl.length > 1000 || !/^https?:\/\//i.test(taskUrl))) {
      return h.fail('invalid_url', 'الرابط لازم يبدأ بـ http:// أو https://.', env, 400);
    }
    const rewardSyp = parseNonNegAmount(body.reward_syp, 100000000);
    if (rewardSyp === null) return h.fail('invalid_reward', 'المكافأة غير صحيحة.', env, 400);
    const gemsNum = body.reward_diamonds === undefined || body.reward_diamonds === null || body.reward_diamonds === ''
      ? 0
      : Number(body.reward_diamonds);
    if (!Number.isInteger(gemsNum) || gemsNum < 0 || gemsNum > 1000000) {
      return h.fail('invalid_reward', 'المكافأة غير صحيحة.', env, 400);
    }
    // صورة المهمة: رابط https/http (حتى 1000 حرف حسب قيد 008) أو مرفق data:image صغير يُرفع لـ Supabase Storage.
    let imageUrl = body.image_url === undefined || body.image_url === null ? '' : body.image_url;
    if (typeof imageUrl !== 'string') return h.fail('invalid_image', 'صورة المهمة غير صحيحة.', env, 400);
    imageUrl = imageUrl.trim();
    if (imageUrl) {
      if (/^data:image\//i.test(imageUrl)) {
        const uploaded = await uploadTaskImage(h, env, imageUrl);
        if (uploaded.error) return uploaded.error;
        imageUrl = uploaded.url;
      } else if (imageUrl.length > 1000 || !/^https?:\/\/[^\s]+$/i.test(imageUrl)) {
        return h.fail('invalid_url', 'الرابط لازم يبدأ بـ http:// أو https://.', env, 400);
      }
    }
    const active = body.active === undefined ? true : body.active === true;
    const isDaily = body.is_daily === true;
    const r = await callAdminRpc(h, env, 'tamnha_admin_task_upsert', {
      p_id: id,
      p_title: title,
      p_description: description,
      p_kind: kind,
      p_url: taskUrl,
      p_reward_syp: rewardSyp,
      p_reward_diamonds: gemsNum,
      p_active: active,
      p_image_url: imageUrl || null,
      p_is_daily: isDaily,
    });
    if (r.error) return r.error;
    return h.ok({ task: r.data.task }, env);
  }

  if (sub === '/tasks/toggle') {
    if (!h.isUuid(body.id)) return h.fail('invalid_task', 'معرّف المهمة غير صحيح.', env, 400);
    if (typeof body.active !== 'boolean') return h.fail('invalid_request', 'القيمة غير صحيحة.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_task_toggle', { p_id: body.id, p_active: body.active });
    if (r.error) return r.error;
    return h.ok({ task: r.data.task }, env);
  }

  if (sub === '/submissions/review') {
    if (!h.isUuid(body.id)) return h.fail('invalid_submission', 'معرّف الطلب غير صحيح.', env, 400);
    if (typeof body.approve !== 'boolean') return h.fail('invalid_request', 'القرار غير صحيح.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_review_submission', {
      p_submission: body.id,
      p_approve: body.approve,
      p_note: str(body.note, 300) || null,
    });
    if (r.error) return r.error;
    return h.ok(
      {
        status: r.data.status,
        reward_syp: r.data.reward_syp,
        reward_diamonds: r.data.reward_diamonds,
        balance_syp: r.data.balance_syp,
      },
      env,
    );
  }

  if (sub === '/withdrawals/action') {
    if (!h.isUuid(body.id)) return h.fail('invalid_withdrawal', 'معرّف الطلب غير صحيح.', env, 400);
    const action = str(body.action, 20).toLowerCase();
    if (action !== 'paid' && action !== 'reject') return h.fail('invalid_action', 'الإجراء غير صحيح.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_withdraw_action', {
      p_withdrawal: body.id,
      p_action: action,
      p_note: str(body.note, 300) || null,
    });
    if (r.error) return r.error;
    return h.ok(
      {
        status: r.data.status,
        refunded_syp: r.data.refunded_syp,
        balance_syp: r.data.balance_syp,
      },
      env,
    );
  }

  if (sub === '/deposits/action') {
    if (!h.isUuid(body.id)) return h.fail('invalid_deposit', 'معرّف الطلب غير صحيح.', env, 400);
    const action = str(body.action, 20).toLowerCase();
    if (action !== 'confirm' && action !== 'reject') return h.fail('invalid_action', 'الإجراء غير صحيح.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_deposit_action', {
      p_deposit: body.id,
      p_action: action,
      p_note: str(body.note, 300) || null,
    });
    if (r.error) return r.error;
    return h.ok(
      {
        status: r.data.status,
        credited_syp: r.data.credited_syp,
        balance_syp: r.data.balance_syp,
      },
      env,
    );
  }

  if (sub === '/settings') {
    const key = str(body.key, 100).toLowerCase();
    if (!/^[a-z0-9_.-]{1,60}$/.test(key)) {
      return h.fail('invalid_key', 'مفتاح الإعداد غير صحيح (a-z و 0-9 و _ . - فقط).', env, 400);
    }
    if (body.value === undefined || body.value === null) return h.fail('invalid_value', 'قيمة الإعداد مفقودة.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_set_setting', { p_key: key, p_value: body.value });
    if (r.error) return r.error;
    return h.ok({ setting: r.data.setting }, env);
  }

  if (sub === '/settings/delete') {
    const key = str(body.key, 100).toLowerCase();
    if (!key) return h.fail('invalid_key', 'مفتاح الإعداد مفقود.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_delete_setting', { p_key: key });
    if (r.error) return r.error;
    return h.ok({ deleted: Boolean(r.data.deleted) }, env);
  }

  if (sub === '/methods') {
    let id = null;
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (!h.isUuid(body.id)) return h.fail('invalid_method', 'معرّف الطريقة غير صحيح.', env, 400);
      id = body.id;
    }
    const name = str(body.name, 200);
    if (name.length < 1 || name.length > 100) return h.fail('invalid_name', 'اسم الطريقة مطلوب (1–100 حرف).', env, 400);
    const icon = str(body.icon, 100) || null;
    const minSyp = parseNonNegAmount(body.min_syp, 100000000);
    if (minSyp === null) return h.fail('invalid_min', 'الحد الأدنى غير صحيح.', env, 400);
    const active = body.active === undefined ? true : body.active === true;
    const r = await callAdminRpc(h, env, 'tamnha_admin_method_upsert', {
      p_id: id,
      p_name: name,
      p_icon: icon,
      p_min_syp: minSyp,
      p_active: active,
    });
    if (r.error) return r.error;
    return h.ok({ method: r.data.method }, env);
  }

  if (sub === '/methods/delete') {
    if (!h.isUuid(body.id)) return h.fail('invalid_method', 'معرّف الطريقة غير صحيح.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_method_delete', { p_id: body.id });
    if (r.error) return r.error;
    return h.ok({ deleted: Boolean(r.data.deleted), deactivated: Boolean(r.data.deactivated) }, env);
  }

  // ---------- القسائم (009) ----------
  if (sub === '/vouchers') {
    let id = null;
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (!h.isUuid(body.id)) return h.fail('invalid_voucher', 'معرّف القسيمة غير صحيح.', env, 400);
      id = body.id;
    }
    const titleAr = str(body.title_ar, 200);
    if (titleAr.length < 1) return h.fail('invalid_title', 'الاسم بالعربية مطلوب.', env, 400);
    const titleEn = str(body.title_en, 200) || null;
    const imageUrl = str(body.image_url, 2000) || null;
    if (imageUrl && (imageUrl.length > 1000 || !/^https?:\/\//i.test(imageUrl))) {
      return h.fail('invalid_url', 'الرابط لازم يبدأ بـ http:// أو https://.', env, 400);
    }
    const amountSyp = parseNonNegAmount(body.amount_syp, 100000000);
    const priceSyp = parseNonNegAmount(body.price_syp, 100000000);
    if (amountSyp === null || priceSyp === null) return h.fail('invalid_amount', 'المبلغ أو السعر غير صحيح.', env, 400);
    const sortRaw = body.sort_order === undefined || body.sort_order === null || body.sort_order === '' ? 0 : Number(body.sort_order);
    if (!Number.isInteger(sortRaw) || sortRaw < -100000 || sortRaw > 100000) {
      return h.fail('invalid_request', 'الترتيب غير صحيح.', env, 400);
    }
    const active = body.active === undefined ? true : body.active === true;
    const r = await callAdminRpc(h, env, 'tamnha_admin_voucher_upsert', {
      p_id: id,
      p_title_ar: titleAr,
      p_title_en: titleEn,
      p_image_url: imageUrl,
      p_amount_syp: amountSyp,
      p_price_syp: priceSyp,
      p_active: active,
      p_sort_order: sortRaw,
    });
    if (r.error) return r.error;
    return h.ok({ voucher: r.data.voucher }, env);
  }
  if (sub === '/vouchers/toggle') {
    if (!h.isUuid(body.id)) return h.fail('invalid_voucher', 'معرّف القسيمة غير صحيح.', env, 400);
    if (typeof body.active !== 'boolean') return h.fail('invalid_request', 'القيمة غير صحيحة.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_voucher_toggle', { p_id: body.id, p_active: body.active });
    if (r.error) return r.error;
    return h.ok({ voucher: r.data.voucher }, env);
  }
  if (sub === '/vouchers/codes') {
    if (!h.isUuid(body.voucher_id)) return h.fail('invalid_voucher', 'معرّف القسيمة غير صحيح.', env, 400);
    const rawList = Array.isArray(body.codes) ? body.codes : typeof body.codes === 'string' ? body.codes.split(/\r?\n/) : [];
    const codes = [];
    for (const item of rawList) {
      if (typeof item !== 'string') continue;
      const c = item.trim().slice(0, 200);
      if (c) codes.push(c);
      if (codes.length >= 500) break;
    }
    if (!codes.length) return h.fail('invalid_code', 'أدخل رمزًا واحدًا على الأقل.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_voucher_codes_add', { p_voucher: body.voucher_id, p_codes: codes });
    if (r.error) return r.error;
    return h.ok({ added: r.data.added, skipped: r.data.skipped }, env);
  }
  if (sub === '/vouchers/codes/delete') {
    // الواجهة ترسل voucher_id + id أو code؛ الدالة تحذف بـ id فقط، فنبحث عن الرمز ضمن رموز القسيمة إذا لزم.
    // id الرمز قد يكون uuid أو نصاً قصيراً (بيانات قديمة/اختبارات)؛ نمرّره كما هو إن كان نصاً غير فارغ.
    const rawId = typeof body.id === 'number' && Number.isSafeInteger(body.id) ? String(body.id) : typeof body.id === 'string' ? body.id.trim() : '';
    let codeId = rawId && rawId.length <= 200 ? rawId : null;
    if (!codeId) {
      if (!h.isUuid(body.voucher_id)) return h.fail('invalid_voucher', 'معرّف القسيمة غير صحيح.', env, 400);
      const wanted = str(body.code, 200);
      if (!wanted) return h.fail('invalid_code', 'الرمز غير موجود.', env, 404);
      const list = await h.sb(
        env,
        `/rest/v1/voucher_codes?voucher_id=eq.${encodeURIComponent(body.voucher_id)}&code=eq.${encodeURIComponent(wanted)}&select=id,status&limit=1`,
      );
      if (!list.ok) return h.fail('db_error', 'تعذّر تنفيذ العملية.', env, 502);
      const row = Array.isArray(list.data) ? list.data[0] : null;
      if (!row) return h.fail('code_not_found', 'الرمز غير موجود.', env, 404);
      codeId = row.id;
    }
    const r = await callAdminRpc(h, env, 'tamnha_admin_voucher_code_delete', { p_code: codeId });
    if (r.error) return r.error;
    return h.ok({ deleted: Boolean(r.data.deleted) }, env);
  }

  // ---------- أكواد الاسترداد (009) ----------
  if (sub === '/redeem-codes') {
    let id = null;
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (!h.isUuid(body.id)) return h.fail('invalid_request', 'معرّف الكود غير صحيح.', env, 400);
      id = body.id;
    }
    const code = str(body.code, 200);
    if (!code) return h.fail('invalid_code', 'الكود مطلوب.', env, 400);
    const amountSyp = parseNonNegAmount(body.amount_syp, 100000000);
    if (amountSyp === null || amountSyp <= 0) return h.fail('invalid_amount', 'المبلغ غير صحيح.', env, 400);
    // 0 في الواجهة = غير محدود؛ الدالة تقبل 1..1000000 فقط (سقف عملي).
    const maxRaw = body.max_uses === undefined || body.max_uses === null || body.max_uses === '' ? 1 : Number(body.max_uses);
    if (!Number.isInteger(maxRaw) || maxRaw < 0 || maxRaw > 1000000) return h.fail('invalid_request', 'عدد الاستخدامات غير صحيح.', env, 400);
    const maxUses = maxRaw === 0 ? 1000000 : maxRaw;
    let expiresAt = null;
    if (body.expires_at !== undefined && body.expires_at !== null && body.expires_at !== '') {
      if (typeof body.expires_at !== 'string' || body.expires_at.length > 40) return h.fail('invalid_request', 'تاريخ الانتهاء غير صحيح.', env, 400);
      const ts = Date.parse(body.expires_at);
      if (!Number.isFinite(ts) || ts <= Date.now()) return h.fail('invalid_request', 'تاريخ الانتهاء غير صحيح.', env, 400);
      expiresAt = new Date(ts).toISOString();
    }
    const active = body.active === undefined ? true : body.active === true;
    if (id) {
      // تعديل كود موجود: الدالة المتوفرة إضافة/تفعيل فقط، فنحدّث الصف مباشرة (service_role) بلا تغيير الاستخدامات.
      const patch = { code: code.toUpperCase(), amount_syp: amountSyp, max_uses: maxUses, expires_at: expiresAt, active };
      const updated = await h.sb(env, `/rest/v1/redeem_codes?id=eq.${encodeURIComponent(id)}&select=*`, {
        method: 'PATCH',
        body: patch,
        prefer: 'return=representation',
      });
      if (!updated.ok) {
        if (updated.status === 409) return h.fail('code_exists', 'الكود موجود من قبل.', env, 409);
        return h.fail('db_error', 'تعذّر تنفيذ العملية.', env, 502);
      }
      const row = Array.isArray(updated.data) ? updated.data[0] : null;
      if (!row) return h.fail('redeem_code_not_found', 'كود الاسترداد غير موجود.', env, 404);
      return h.ok({ redeem_code: row }, env);
    }
    const r = await callAdminRpc(h, env, 'tamnha_admin_redeem_code_add', {
      p_code: code,
      p_amount_syp: amountSyp,
      p_max_uses: maxUses,
      p_expires_at: expiresAt,
      p_active: active,
    });
    if (r.error) return r.error;
    return h.ok({ redeem_code: r.data.redeem_code }, env);
  }
  if (sub === '/redeem-codes/toggle') {
    if (!h.isUuid(body.id)) return h.fail('invalid_request', 'معرّف الكود غير صحيح.', env, 400);
    if (typeof body.active !== 'boolean') return h.fail('invalid_request', 'القيمة غير صحيحة.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_redeem_code_toggle', { p_id: body.id, p_active: body.active });
    if (r.error) return r.error;
    return h.ok({ redeem_code: r.data.redeem_code }, env);
  }

  return h.fail('not_found', 'المسار غير موجود.', env, 404);
}

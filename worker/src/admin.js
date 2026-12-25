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
  invalid_amount: [400, 'المبلغ غير صحيح.'],
  invalid_reward: [400, 'المكافأة غير صحيحة.'],
  invalid_title: [400, 'عنوان المهمة مطلوب (1–200 حرف).'],
  invalid_url: [400, 'الرابط لازم يبدأ بـ http:// أو https://.'],
  invalid_name: [400, 'اسم الطريقة مطلوب (1–100 حرف).'],
  invalid_min: [400, 'الحد الأدنى غير صحيح.'],
  invalid_key: [400, 'مفتاح الإعداد غير صحيح (a-z و 0-9 و _ . - فقط).'],
  invalid_value: [400, 'قيمة الإعداد مفقودة.'],
  invalid_action: [400, 'الإجراء غير صحيح.'],
  invalid_request: [400, 'الطلب غير مكتمل.'],
};

function rpcFail(h, env, data) {
  const code = (data && data.code) || 'admin_failed';
  const [status, message] = ADMIN_ERRORS[code] || [400, 'تعذّر تنفيذ العملية.'];
  const extra = {};
  if (data && data.status !== undefined) extra.status = data.status;
  if (data && data.balance_syp !== undefined) extra.balance_syp = data.balance_syp;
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

async function readBody(h, request, env) {
  const parsed = await h.readJson(request);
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
    return h.fail('not_found', 'المسار غير موجود.', env, 404);
  }

  // ---------- POST ----------
  if (method !== 'POST') return h.fail('method_not_allowed', 'الطريقة غير مدعومة.', env, 405);

  const parsed = await readBody(h, request, env);
  if (parsed.error) return parsed.error;
  const body = parsed.body;

  if (sub === '/users/ban') {
    if (!h.isUuid(body.user_id)) return h.fail('invalid_user', 'معرّف المستخدم غير صحيح.', env, 400);
    if (typeof body.banned !== 'boolean') return h.fail('invalid_request', 'قيمة الحظر غير صحيحة.', env, 400);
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
    const delta = parseSignedAmount(body.delta, 100000000);
    if (delta === null) return h.fail('invalid_amount', 'المبلغ غير صحيح.', env, 400);
    const r = await callAdminRpc(h, env, 'tamnha_admin_adjust_balance', {
      p_user: body.user_id,
      p_delta: delta,
      p_note: str(body.note, 200) || null,
    });
    if (r.error) return r.error;
    return h.ok({ balance_syp: r.data.balance_syp, transaction: r.data.transaction }, env);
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
    const active = body.active === undefined ? true : body.active === true;
    const r = await callAdminRpc(h, env, 'tamnha_admin_task_upsert', {
      p_id: id,
      p_title: title,
      p_description: description,
      p_kind: kind,
      p_url: taskUrl,
      p_reward_syp: rewardSyp,
      p_reward_diamonds: gemsNum,
      p_active: active,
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

  return h.fail('not_found', 'المسار غير موجود.', env, 404);
}

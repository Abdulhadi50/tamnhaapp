import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { resetRateLimits } from '../src/index.js';

const BOT_TOKEN = '123456:TEST_BOT_TOKEN';
const USER_UUID = '11111111-1111-4111-8111-111111111111';
const ADMIN_UUID = '55555555-5555-4555-8555-555555555555';
const VOUCHER_UUID = '44444444-4444-4444-8444-444444444444';
const CODE_UUID = '77777777-7777-4777-8777-777777777777';
const realFetch = globalThis.fetch;

function signInitData(fields, token = BOT_TOKEN) {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
function initData(overrides = {}, user = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signInitData({
    auth_date: String(now),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify({
      id: 777000111,
      first_name: 'عبود',
      last_name: 'تست',
      username: 'abboud',
      language_code: 'ar',
      photo_url: 'https://t.me/i/userpic/320/x.jpg',
      ...user,
    }),
    ...overrides,
  });
}
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
function env(overrides = {}) {
  return {
    SUPABASE_URL: 'https://sb.test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    SUPABASE_ANON_KEY: 'anon-test',
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    WEBHOOK_SECRET: 'webhook-test-secret',
    ...overrides,
  };
}
function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    let body = null;
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    } else if (init.body !== undefined) {
      body = init.body;
    }
    const call = { url, init, body };
    calls.push(call);
    return handler(call, calls.length);
  };
  return calls;
}
function profile(overrides = {}) {
  return {
    id: USER_UUID,
    telegram_id: 777000111,
    username: 'abboud',
    first_name: 'عبود',
    last_name: 'تست',
    photo_url: 'https://t.me/i/userpic/320/x.jpg',
    language_code: 'ar',
    balance_syp: 5000,
    diamonds: 30,
    is_banned: false,
    status: 'active',
    status_reason: null,
    created_at: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}
function authHeaders(data = initData()) {
  return { Authorization: `tma ${data}`, 'Content-Type': 'application/json' };
}
function api(path, { method = 'GET', body, data } = {}) {
  return new Request(`https://api.test${path}`, {
    method,
    headers: authHeaders(data),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
afterEach(() => {
  globalThis.fetch = realFetch;
  resetRateLimits();
});

// ---------- /api/referral ----------

test('GET /api/referral returns code, link, invited_count, earnings and rewards from tamnha_referral_stats', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_referral_stats')) {
      return jsonResponse({ code: 'ab12cd', invited_count: 3, earnings: 60, reward_amount: 20, reward_referrer_diamonds: 20, reward_referred_diamonds: 10 });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/referral'), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.code, 'AB12CD');
  assert.equal(body.link, 'https://t.me/tamnhaapp_bot?startapp=777000111');
  assert.equal(body.invited_count, 3);
  assert.equal(body.earnings, 60);
  assert.equal(body.reward_amount, 20);
  assert.equal(body.reward_referrer_diamonds, 20);
  assert.equal(body.reward_referred_diamonds, 10);
  const stats = calls.find((c) => c.url.endsWith('/rpc/tamnha_referral_stats'));
  assert.equal(stats.body.p_telegram_id, 777000111);
});

test('POST /api/referral works, and restricted users are blocked on POST only', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile({ status: 'restricted' }) });
    if (url.endsWith('/rpc/tamnha_referral_stats')) return jsonResponse({ code: null, invited_count: 0, earnings: 0 });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const post = await worker.fetch(api('/api/referral', { method: 'POST', body: {} }), env());
  assert.equal(post.status, 403);
  assert.equal((await post.json()).error.code, 'restricted');
  const get = await worker.fetch(api('/api/referral'), env());
  assert.equal(get.status, 200);
  const body = await get.json();
  assert.equal(body.code, null);
  assert.equal(body.link, 'https://t.me/tamnhaapp_bot?startapp=777000111');
  assert.equal(body.reward_amount, 0);
});

// ---------- تسجيل الدخول عبر رمز إحالة نصي ----------

test('start_param with a ref code resolves via tamnha_resolve_ref_code and passes p_ref to tamnha_upsert_user', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_resolve_ref_code')) return jsonResponse(777000222);
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      return jsonResponse({
        ok: true,
        user: profile({ notify_friend_join: true }),
        referral: {
          recorded: true,
          referrer: { telegram_id: 777000222, first_name: 'المحيل', notify_friend_join: true },
          reward_referrer_diamonds: 20,
        },
      });
    }
    if (url.includes('api.telegram.org') && url.endsWith('/sendMessage')) return jsonResponse({ ok: true, result: {} });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${initData({ start_param: 'ab12cd' })}` } }),
    env({ MINI_APP_URL: 'https://app.example/mini' }),
  );
  assert.equal(res.status, 200);
  const resolve = calls.find((c) => c.url.endsWith('/rpc/tamnha_resolve_ref_code'));
  assert.equal(resolve.body.p_code, 'AB12CD');
  const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_upsert_user'));
  assert.equal(upsert.body.p_ref, '777000222');
  const send = calls.find((c) => c.url.endsWith('/sendMessage'));
  assert.ok(send.body.text.includes('+20 ماسة'), send.body.text);
  assert.equal(send.body.reply_markup.inline_keyboard[0][0].web_app.url, 'https://app.example/mini');
});

test('unknown ref code or failing resolve never breaks login (p_ref stays null)', async () => {
  for (const resolveReply of [() => jsonResponse(null), () => jsonResponse({ message: 'boom' }, 500)]) {
    const calls = mockFetch(({ url }) => {
      if (url.endsWith('/rpc/tamnha_resolve_ref_code')) return resolveReply();
      if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
      return jsonResponse({ error: `unexpected ${url}` }, 500);
    });
    const res = await worker.fetch(
      new Request('https://api.test/api/me', { headers: { Authorization: `tma ${initData({ start_param: 'ZZ99ZZ' })}` } }),
      env(),
    );
    assert.equal(res.status, 200);
    const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_upsert_user'));
    assert.equal(upsert.body.p_ref, null);
  }
});

// ---------- المهام: image_url / is_daily / auto_approved ----------

test('GET /api/tasks exposes image_url and is_daily and hides internal fields', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.includes('/rest/v1/tasks?')) {
      assert.ok(url.includes('image_url') && url.includes('is_daily'));
      return jsonResponse([
        { id: VOUCHER_UUID, title: 'مهمة', kind: 'daily', url: 'https://x.test', image_url: 'https://img.test/a.png', is_daily: true, reward_syp: 0, reward_diamonds: 5, active: true, secret_admin_note: 'x' },
      ]);
    }
    if (url.includes('/rest/v1/task_submissions?')) return jsonResponse([]);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/tasks'), env());
  assert.equal(res.status, 200);
  const [task] = (await res.json()).tasks;
  assert.equal(task.image_url, 'https://img.test/a.png');
  assert.equal(task.is_daily, true);
  assert.equal(task.secret_admin_note, undefined);
});

test('POST /api/tasks/submit returns reward and balances when auto_approved', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_submit_task')) {
      return jsonResponse({ ok: true, submission_id: CODE_UUID, status: 'approved', auto_approved: true, reward_syp: 100, reward_diamonds: 5, balance_syp: 5100, balance_diamonds: 35 });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/tasks/submit', { method: 'POST', body: { task_id: VOUCHER_UUID } }), env());
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.auto_approved, true);
  assert.equal(body.reward_diamonds, 5);
  assert.equal(body.balance_syp, 5100);
  assert.equal(body.balance_diamonds, 35);
});

// ---------- القسائم ----------

test('GET /api/vouchers lists active vouchers via RPC with whitelisted fields', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_vouchers_list')) {
      return jsonResponse({ ok: true, items: [{ id: VOUCHER_UUID, title_ar: 'قسيمة', title_en: 'Voucher', image_url: 'https://img.test/v.png', amount_syp: 10000, price_syp: 8000, sort_order: 1, available_count: 4, cost_price: 1 }] });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/vouchers'), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.vouchers.length, 1);
  assert.equal(body.items[0].available_count, 4);
  assert.equal(body.items[0].cost_price, undefined);
  assert.equal(calls.filter((c) => c.url.includes('/rest/v1/') && !c.url.includes('/rest/v1/rpc/')).length, 0);
});

test('POST /api/vouchers/buy returns 201 with code, and maps RPC errors', async () => {
  let reply = { ok: true, code: 'ABC-123', balance: 1200, voucher: { id: VOUCHER_UUID, title_ar: 'قسيمة', amount_syp: 10000, price_syp: 8000 } };
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_voucher_buy')) return jsonResponse(reply);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const ok = await worker.fetch(api('/api/vouchers/buy', { method: 'POST', body: { voucher_id: VOUCHER_UUID } }), env());
  assert.equal(ok.status, 201);
  const okBody = await ok.json();
  assert.equal(okBody.code, 'ABC-123');
  assert.equal(okBody.balance, 1200);
  assert.equal(okBody.balance_syp, 1200);
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_voucher_buy'));
  assert.equal(call.body.p_user, USER_UUID);
  assert.equal(call.body.p_voucher, VOUCHER_UUID);

  const bad = await worker.fetch(api('/api/vouchers/buy', { method: 'POST', body: { voucher_id: 'not-a-uuid' } }), env());
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'invalid_voucher');

  reply = { ok: false, code: 'out_of_stock' };
  const oos = await worker.fetch(api('/api/vouchers/buy', { method: 'POST', body: { voucher_id: VOUCHER_UUID } }), env());
  assert.equal(oos.status, 409);
  assert.equal((await oos.json()).error.code, 'out_of_stock');

  reply = { ok: false, code: 'insufficient_balance', balance_syp: 50 };
  const poor = await worker.fetch(api('/api/vouchers/buy', { method: 'POST', body: { voucher_id: VOUCHER_UUID } }), env());
  assert.equal(poor.status, 409);
  assert.equal((await poor.json()).error.balance_syp, 50);
});

test('GET /api/my-vouchers returns user vouchers with codes', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_my_vouchers')) {
      return jsonResponse({ ok: true, items: [{ id: CODE_UUID, voucher_id: VOUCHER_UUID, title_ar: 'قسيمة', code: 'XYZ-9', amount_syp: 10000, price_syp: 8000, created_at: '2026-12-25T00:00:00Z', user_id: 'hidden' }] });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/my-vouchers'), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.vouchers[0].code, 'XYZ-9');
  assert.equal(body.vouchers[0].user_id, undefined);
});

// ---------- أكواد الاسترداد ----------

test('POST /api/redeem credits via RPC and maps errors', async () => {
  let reply = { ok: true, amount_syp: 5000, balance: 10000 };
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_redeem_code')) return jsonResponse(reply);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const ok = await worker.fetch(api('/api/redeem', { method: 'POST', body: { code: '  hello-2026 ' } }), env());
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.amount_syp, 5000);
  assert.equal(body.balance, 10000);
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_redeem_code'));
  assert.equal(call.body.p_code, 'hello-2026');
  assert.equal(call.body.p_user, USER_UUID);

  const empty = await worker.fetch(api('/api/redeem', { method: 'POST', body: { code: '   ' } }), env());
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, 'invalid_code');

  reply = { ok: false, code: 'already_used' };
  const dup = await worker.fetch(api('/api/redeem', { method: 'POST', body: { code: 'x' } }), env());
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error.code, 'already_used');

  reply = { ok: false, code: 'used_up' };
  const usedUp = await worker.fetch(api('/api/redeem', { method: 'POST', body: { code: 'x' } }), env());
  assert.equal(usedUp.status, 409);
});

// ---------- البحث والتحويل ----------

test('GET /api/users/search: empty q short-circuits, results exclude self, cap 10, no balance leaked', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_users_search')) {
      const rows = [{ telegram_id: 777000111, username: 'abboud', first_name: 'عبود', photo_url: null }];
      for (let i = 1; i <= 12; i++) {
        rows.push({ telegram_id: 900000000 + i, username: `user${i}`, first_name: `مستخدم ${i}`, photo_url: 'https://p.test/x.jpg', balance_syp: 99999, diamonds: 50 });
      }
      return jsonResponse({ ok: true, items: rows });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const empty = await worker.fetch(api('/api/users/search?q='), env());
  assert.equal(empty.status, 200);
  assert.deepEqual((await empty.json()).items, []);
  assert.equal(calls.some((c) => c.url.endsWith('/rpc/tamnha_users_search')), false);

  const res = await worker.fetch(api('/api/users/search?q=user'), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 10);
  assert.equal(body.items.some((u) => u.telegram_id === 777000111), false);
  for (const u of body.items) {
    assert.equal(u.balance_syp, undefined);
    assert.equal(u.diamonds, undefined);
  }
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_users_search'));
  assert.equal(call.body.p_telegram_id, 777000111);
  assert.equal(call.body.p_q, 'user');

  const long = await worker.fetch(api(`/api/users/search?q=${'a'.repeat(65)}`), env());
  assert.equal(long.status, 400);
  assert.equal((await long.json()).error.code, 'invalid_query');
});

test('POST /api/transfer sends p_from/p_to_username/p_amount and maps success + errors', async () => {
  let reply = {
    ok: true,
    to: { telegram_id: 777000222, name: 'محمد', username: 'mhmd', photo_url: 'https://p.test/m.jpg' },
    amount_syp: 2500,
    balance: 2500,
  };
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_transfer')) return jsonResponse(reply);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const ok = await worker.fetch(api('/api/transfer', { method: 'POST', body: { username: '@mhmd', amount_syp: '2500' } }), env());
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual(body.to, { telegram_id: 777000222, name: 'محمد', username: 'mhmd', photo_url: 'https://p.test/m.jpg' });
  assert.equal(body.amount_syp, 2500);
  assert.equal(body.balance, 2500);
  let call = calls.filter((c) => c.url.endsWith('/rpc/tamnha_transfer')).pop();
  assert.deepEqual(call.body, { p_from: USER_UUID, p_to_username: 'mhmd', p_amount: 2500 });

  const byId = await worker.fetch(api('/api/transfer', { method: 'POST', body: { telegram_id: '777000222', amount_syp: 100 } }), env());
  assert.equal(byId.status, 200);
  call = calls.filter((c) => c.url.endsWith('/rpc/tamnha_transfer')).pop();
  assert.equal(call.body.p_to_username, '777000222');

  for (const [payload, code, status] of [
    [{ username: 'mhmd', amount_syp: 0 }, 'invalid_amount', 400],
    [{ username: 'mhmd', amount_syp: -5 }, 'invalid_amount', 400],
    [{ username: 'mhmd', amount_syp: '1e3' }, 'invalid_amount', 400],
    [{ username: 'mhmd' }, 'invalid_amount', 400],
    [{ amount_syp: 100 }, 'user_not_found', 404],
    [{ username: '@', amount_syp: 100 }, 'user_not_found', 404],
  ]) {
    const r = await worker.fetch(api('/api/transfer', { method: 'POST', body: payload }), env());
    assert.equal(r.status, status, JSON.stringify(payload));
    assert.equal((await r.json()).error.code, code);
  }

  for (const [rpcCode, status] of [['user_not_found', 404], ['self', 400], ['invalid_amount', 400], ['insufficient', 409], ['banned', 403], ['restricted', 403]]) {
    reply = { ok: false, code: rpcCode, balance_syp: 10 };
    const r = await worker.fetch(api('/api/transfer', { method: 'POST', body: { username: 'mhmd', amount_syp: 100 } }), env());
    assert.equal(r.status, status, rpcCode);
    const err = (await r.json()).error;
    assert.equal(err.code, rpcCode);
    if (rpcCode === 'insufficient') assert.equal(err.balance_syp, 10);
  }
});

// ---------- الأدمن: القسائم وأكواد الاسترداد ----------

function adminInit() {
  return initData({}, { id: 1199298908, first_name: 'أدمن', username: 'admin' });
}
function adminEnv(overrides = {}) {
  return env({ ADMIN_IDS: '1199298908', ...overrides });
}
function adminApi(path, body) {
  return new Request(`https://api.test${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: authHeaders(adminInit()),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
function adminProfile() {
  return profile({ id: ADMIN_UUID, telegram_id: 1199298908, username: 'admin' });
}

test('admin: GET vouchers/redeem-codes and non-admin gets 403', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.endsWith('/rpc/tamnha_admin_list_vouchers')) return jsonResponse({ ok: true, items: [{ id: VOUCHER_UUID, title_ar: 'قسيمة' }] });
    if (url.endsWith('/rpc/tamnha_admin_list_redeem_codes')) return jsonResponse({ ok: true, items: [{ id: CODE_UUID, code: 'SAVE10', amount_syp: 1000 }] });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const v = await worker.fetch(adminApi('/api/admin/vouchers'), adminEnv());
  assert.equal(v.status, 200);
  assert.equal((await v.json()).items[0].title_ar, 'قسيمة');
  const r = await worker.fetch(adminApi('/api/admin/redeem-codes'), adminEnv());
  assert.equal(r.status, 200);
  assert.equal((await r.json()).codes[0].code, 'SAVE10');

  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const denied = await worker.fetch(adminApi('/api/admin/vouchers'), adminEnv());
  assert.equal(denied.status, 403);
});

test('admin: POST /api/admin/vouchers validates and upserts; toggle; codes add; codes delete lookup', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.endsWith('/rpc/tamnha_admin_voucher_upsert')) return jsonResponse({ ok: true, voucher: { id: VOUCHER_UUID, title_ar: 'قسيمة' } });
    if (url.endsWith('/rpc/tamnha_admin_voucher_toggle')) return jsonResponse({ ok: true, voucher: { id: VOUCHER_UUID, active: false } });
    if (url.endsWith('/rpc/tamnha_admin_voucher_codes_add')) return jsonResponse({ ok: true, added: 2, skipped: 0 });
    if (url.includes('/rest/v1/voucher_codes?voucher_id=eq.')) return jsonResponse([{ id: CODE_UUID, status: 'available' }]);
    if (url.endsWith('/rpc/tamnha_admin_voucher_code_delete')) return jsonResponse({ ok: true, deleted: true });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const missing = await worker.fetch(adminApi('/api/admin/vouchers', { title_ar: '  ', amount_syp: 100, price_syp: 50 }), adminEnv());
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.code, 'invalid_title');
  const badImg = await worker.fetch(adminApi('/api/admin/vouchers', { title_ar: 'قسيمة', amount_syp: 100, price_syp: 50, image_url: 'javascript:alert(1)' }), adminEnv());
  assert.equal(badImg.status, 400);

  const created = await worker.fetch(
    adminApi('/api/admin/vouchers', { title_ar: 'قسيمة', title_en: 'V', amount_syp: 10000, price_syp: 8000, image_url: 'https://img.test/v.png', sort_order: 2 }),
    adminEnv(),
  );
  assert.equal(created.status, 200);
  const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_voucher_upsert'));
  assert.deepEqual(upsert.body, {
    p_id: null,
    p_title_ar: 'قسيمة',
    p_title_en: 'V',
    p_image_url: 'https://img.test/v.png',
    p_amount_syp: 10000,
    p_price_syp: 8000,
    p_active: true,
    p_sort_order: 2,
  });

  const toggled = await worker.fetch(adminApi('/api/admin/vouchers/toggle', { id: VOUCHER_UUID, active: false }), adminEnv());
  assert.equal(toggled.status, 200);
  assert.equal((await toggled.json()).voucher.active, false);

  const codes = await worker.fetch(adminApi('/api/admin/vouchers/codes', { voucher_id: VOUCHER_UUID, codes: 'A1\n B2 \n\n' }), adminEnv());
  assert.equal(codes.status, 200);
  const addCall = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_voucher_codes_add'));
  assert.deepEqual(addCall.body, { p_voucher: VOUCHER_UUID, p_codes: ['A1', 'B2'] });

  const del = await worker.fetch(adminApi('/api/admin/vouchers/codes/delete', { voucher_id: VOUCHER_UUID, code: 'A1' }), adminEnv());
  assert.equal(del.status, 200);
  assert.equal((await del.json()).deleted, true);
  const delCall = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_voucher_code_delete'));
  assert.deepEqual(delCall.body, { p_code: CODE_UUID });
});

test('admin: POST /api/admin/redeem-codes adds via RPC, edits via PATCH, toggles; validates input', async () => {
  const calls = mockFetch(({ url, init }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.endsWith('/rpc/tamnha_admin_redeem_code_add')) return jsonResponse({ ok: true, redeem_code: { id: CODE_UUID, code: 'SAVE10', max_uses: 1000000 } });
    if (url.includes('/rest/v1/redeem_codes?id=eq.') && init.method === 'PATCH') return jsonResponse([{ id: CODE_UUID, code: 'SAVE20', amount_syp: 2000, max_uses: 5, active: false }]);
    if (url.endsWith('/rpc/tamnha_admin_redeem_code_toggle')) return jsonResponse({ ok: true, redeem_code: { id: CODE_UUID, active: true } });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const add = await worker.fetch(
    adminApi('/api/admin/redeem-codes', { code: 'save10', amount_syp: 1000, max_uses: 0, expires_at: '2030-01-01T00:00:00Z' }),
    adminEnv(),
  );
  assert.equal(add.status, 200);
  const addCall = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_redeem_code_add'));
  assert.deepEqual(addCall.body, {
    p_code: 'save10',
    p_amount_syp: 1000,
    p_max_uses: 1000000,
    p_expires_at: '2030-01-01T00:00:00.000Z',
    p_active: true,
  });

  for (const bad of [{ amount_syp: 1000 }, { code: 'x', amount_syp: 0 }, { code: 'x', amount_syp: 100, max_uses: -1 }, { code: 'x', amount_syp: 100, expires_at: '2000-01-01T00:00:00Z' }]) {
    const r = await worker.fetch(adminApi('/api/admin/redeem-codes', bad), adminEnv());
    assert.equal(r.status, 400, JSON.stringify(bad));
  }

  const edit = await worker.fetch(
    adminApi('/api/admin/redeem-codes', { id: CODE_UUID, code: 'save20', amount_syp: 2000, max_uses: 5, active: false }),
    adminEnv(),
  );
  assert.equal(edit.status, 200);
  const patch = calls.find((c) => c.init.method === 'PATCH');
  assert.equal(patch.init.headers.Prefer, 'return=representation');
  assert.deepEqual(patch.body, { code: 'SAVE20', amount_syp: 2000, max_uses: 5, expires_at: null, active: false });
  assert.equal((await edit.json()).redeem_code.code, 'SAVE20');

  const toggle = await worker.fetch(adminApi('/api/admin/redeem-codes/toggle', { id: CODE_UUID, active: true }), adminEnv());
  assert.equal(toggle.status, 200);
});

// ---------- الأدمن: مهام بصورة و is_daily ----------

test('admin: POST /api/admin/tasks passes image_url and is_daily to tamnha_admin_task_upsert', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.endsWith('/rpc/tamnha_admin_task_upsert')) return jsonResponse({ ok: true, task: { id: VOUCHER_UUID } });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة يومية', kind: 'visit', url: 'https://x.test', reward_syp: 0, reward_diamonds: 5, image_url: 'https://img.test/a.png', is_daily: true }),
    adminEnv(),
  );
  assert.equal(res.status, 200);
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_task_upsert'));
  assert.equal(call.body.p_image_url, 'https://img.test/a.png');
  assert.equal(call.body.p_is_daily, true);

  const bad = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة', kind: 'visit', url: 'https://x.test', reward_syp: 0, image_url: 'ftp://bad.test/a.png' }),
    adminEnv(),
  );
  assert.equal(bad.status, 400);

  const nonString = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة', kind: 'visit', url: 'https://x.test', reward_syp: 0, image_url: 123 }),
    adminEnv(),
  );
  assert.equal(nonString.status, 400);
  assert.equal((await nonString.json()).error.code, 'invalid_image');
});

test('admin: data:image task image is uploaded to Supabase Storage and public URL is saved', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const calls = mockFetch(({ url, init }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.includes('/storage/v1/object/task-images/')) return jsonResponse({ Key: 'task-images/x.png' });
    if (url.endsWith('/rpc/tamnha_admin_task_upsert')) return jsonResponse({ ok: true, task: { id: VOUCHER_UUID } });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة', kind: 'visit', url: 'https://x.test', reward_syp: 0, image_url: `data:image/png;base64,${png}` }),
    adminEnv(),
  );
  assert.equal(res.status, 200);
  const upload = calls.find((c) => c.url.includes('/storage/v1/object/task-images/'));
  assert.ok(upload, 'should upload image');
  assert.equal(upload.init.method, 'POST');
  assert.equal(upload.init.headers['Content-Type'], 'image/png');
  assert.ok(upload.url.endsWith('.png'));
  const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_admin_task_upsert'));
  assert.ok(upsert.body.p_image_url.startsWith('https://sb.test/storage/v1/object/public/task-images/'));
  assert.ok(upsert.body.p_image_url.endsWith('.png'));
});

test('admin: bad data image is rejected and storage failure maps to 502 upload_failed', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const bad = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة', kind: 'visit', url: 'https://x.test', reward_syp: 0, image_url: 'data:image/svg+xml;base64,AAAA' }),
    adminEnv(),
  );
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'invalid_image');

  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: adminProfile() });
    if (url.includes('/storage/v1/object/task-images/')) return jsonResponse({ message: 'Bucket not found' }, 404);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const failed = await worker.fetch(
    adminApi('/api/admin/tasks', { title: 'مهمة', kind: 'visit', url: 'https://x.test', reward_syp: 0, image_url: `data:image/png;base64,${png}` }),
    adminEnv(),
  );
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error.code, 'upload_failed');
});

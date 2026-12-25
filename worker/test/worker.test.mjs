import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { verifyTelegramInitData, parseAmount, resetRateLimits } from '../src/index.js';

const BOT_TOKEN = '123456:TEST_BOT_TOKEN';
const USER_UUID = '11111111-1111-4111-8111-111111111111';
const METHOD_UUID = '22222222-2222-4222-8222-222222222222';
const TASK_UUID = '33333333-3333-4333-8333-333333333333';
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

function validInitData(overrides = {}) {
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
    const call = { url, init, body: init.body ? JSON.parse(init.body) : null };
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
    balance_syp: 0,
    diamonds: 0,
    is_banned: false,
    status: 'active',
    status_reason: null,
    created_at: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  globalThis.fetch = realFetch;
  resetRateLimits();
});

test('verifyTelegramInitData accepts valid signed data', async () => {
  const result = await verifyTelegramInitData(validInitData(), BOT_TOKEN);
  assert.equal(result.ok, true);
  assert.equal(result.user.id, 777000111);
  assert.equal(result.user.username, 'abboud');
});

test('verifyTelegramInitData rejects tampered, malformed, duplicate, wrong-token and expired data', async () => {
  const valid = new URLSearchParams(validInitData());
  valid.set('user', JSON.stringify({ id: 1, first_name: 'X' }));
  assert.equal((await verifyTelegramInitData(valid.toString(), BOT_TOKEN)).ok, false);
  assert.equal((await verifyTelegramInitData('', BOT_TOKEN)).ok, false);
  assert.equal((await verifyTelegramInitData('auth_date=1&user=%7B%7D&hash=abc', BOT_TOKEN)).ok, false);
  assert.equal((await verifyTelegramInitData('hash=abc&hash=def&user=%7B%7D&auth_date=1', BOT_TOKEN)).ok, false);
  assert.equal((await verifyTelegramInitData(validInitData(), '999:OTHER_TOKEN')).ok, false);
  const old = validInitData({ auth_date: String(Math.floor(Date.now() / 1000) - 7200) });
  assert.equal((await verifyTelegramInitData(old, BOT_TOKEN, { maxAgeSeconds: 3600 })).ok, false);
  const future = validInitData({ auth_date: String(Math.floor(Date.now() / 1000) + 3600) });
  assert.equal((await verifyTelegramInitData(future, BOT_TOKEN)).ok, false);
  assert.equal((await verifyTelegramInitData(validInitData(), '')).ok, false);
});

test('parseAmount returns exact numeric amounts and rejects bad values', () => {
  assert.equal(parseAmount('100'), 100);
  assert.equal(parseAmount('1500.5'), 1500.5);
  assert.equal(parseAmount(12.34), 12.34);
  assert.equal(parseAmount(0.1 + 0.2), 0.3);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('0.00'), null);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount('1e3'), null);
  assert.equal(parseAmount('10.001'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount(null), null);
  assert.equal(parseAmount(Infinity), null);
  assert.equal(parseAmount(NaN), null);
  assert.equal(parseAmount('100000001', { max: 100000000 }), null);
});

test('protected routes require tma auth and call no upstream without it', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  for (const [method, path] of [
    ['GET', '/api/me'],
    ['POST', '/api/tasks/submit'],
    ['POST', '/api/withdraw'],
    ['POST', '/api/deposit'],
    ['GET', '/api/transactions'],
    ['GET', '/api/withdrawals'],
  ]) {
    for (const headers of [{}, { Authorization: 'Bearer some-token' }, { Authorization: 'tma not-signed' }]) {
      const res = await worker.fetch(new Request(`https://api.test${path}`, { method, headers }), env());
      assert.equal(res.status, 401, `${method} ${path}`);
    }
  }
  assert.equal(calls.length, 0);
});

test('tma header authenticates via Telegram initData and upserts user', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rest/v1/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.profile.id, USER_UUID);
  assert.equal(body.profile.telegram_id, 777000111);
  const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_upsert_user'));
  assert.equal(upsert.body.p_id, 777000111);
  assert.equal(upsert.body.p_first, 'عبود');
  assert.equal(upsert.body.p_username, 'abboud');
  assert.equal(upsert.body.p_photo, 'https://t.me/i/userpic/320/x.jpg');
  assert.equal(upsert.init.headers.Authorization, 'Bearer service-role-test');
});

test('tma header with tampered initData is rejected before touching Supabase', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  const tampered = new URLSearchParams(validInitData());
  tampered.set('user', JSON.stringify({ id: 1, first_name: 'هكر' }));
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${tampered.toString()}` } }),
    env(),
  );
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error.code, 'unauthorized');
  assert.equal(calls.length, 0);
});

test('missing TELEGRAM_BOT_TOKEN fails closed for tma auth', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData()}` } }),
    env({ TELEGRAM_BOT_TOKEN: '' }),
  );
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

test('username conflict retries upsert without username', async () => {
  let attempts = 0;
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      attempts += 1;
      if (attempts === 1) return jsonResponse({ ok: false, code: 'username_conflict' });
      return jsonResponse({ ok: true, user: profile({ username: null }) });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  const upserts = calls.filter((c) => c.url.endsWith('/rpc/tamnha_upsert_user'));
  assert.equal(upserts.length, 2);
  assert.equal(upserts[1].body.p_username, '');
});

test('banned telegram user gets 403 on read and write endpoints', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      return jsonResponse({ ok: true, user: profile({ is_banned: true, status: 'banned', status_reason: 'مخالفة' }) });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  const me = await worker.fetch(new Request('https://api.test/api/me', { headers }), env());
  assert.equal(me.status, 403);
  assert.equal((await me.json()).error.code, 'banned');
  const dep = await worker.fetch(
    new Request('https://api.test/api/deposit', { method: 'POST', headers, body: JSON.stringify({ amount_syp: '5000' }) }),
    env(),
  );
  assert.equal(dep.status, 403);
});

test('restricted user can read but cannot write', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile({ status: 'restricted', status_reason: 'مراجعة' }) });
    if (url.includes('/rest/v1/transactions?')) return jsonResponse([], 200);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  const read = await worker.fetch(new Request('https://api.test/api/transactions', { headers }), env());
  assert.equal(read.status, 200);
  const write = await worker.fetch(
    new Request('https://api.test/api/tasks/submit', { method: 'POST', headers, body: JSON.stringify({ task_id: TASK_UUID, proof: 'x' }) }),
    env(),
  );
  assert.equal(write.status, 403);
  assert.equal((await write.json()).error.code, 'restricted');
  assert.equal(calls.some((c) => c.url.includes('tamnha_submit_task')), false);
});

test('POST /api/auth/telegram verifies initData and returns sanitized profile', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rest/v1/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/auth/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ init_data: validInitData() }),
    }),
    env(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.user.id, USER_UUID);
  assert.equal(body.user.telegram_id, 777000111);
  assert.equal('phone' in body.user, false);
  assert.equal(calls.filter((c) => c.url.endsWith('/rpc/tamnha_upsert_user')).length, 1);
});

test('POST /api/auth/telegram rejects expired or missing initData without calling Supabase', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  const old = validInitData({ auth_date: String(Math.floor(Date.now() / 1000) - 7200) });
  for (const body of [JSON.stringify({ init_data: old }), JSON.stringify({}), 'not-json']) {
    const res = await worker.fetch(
      new Request('https://api.test/api/auth/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }),
      env(),
    );
    assert.equal(res.status === 401 || res.status === 400, true);
  }
  assert.equal(calls.length, 0);
});

test('anonymous /api/tasks returns whitelisted active tasks only', async () => {
  mockFetch(({ url }) => {
    if (url.includes('/rest/v1/tasks?')) {
      return jsonResponse([
        { id: TASK_UUID, title: 'مهمة', description: 'وصف', kind: 'visit', url: 'https://x.test', reward_syp: 100, reward_diamonds: 1, active: true, created_at: '2026-12-25T00:00:00.000Z', secret_admin_note: 'do not leak' },
      ]);
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(new Request('https://api.test/api/tasks'), env());
  assert.equal(res.status, 200);
  const { tasks } = await res.json();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].submission_status, null);
  assert.equal('secret_admin_note' in tasks[0], false);
});

test('authenticated /api/tasks scopes submission status to caller', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.includes('/rest/v1/tasks?')) {
      return jsonResponse([{ id: TASK_UUID, title: 'مهمة', active: true, created_at: '2026-12-25T00:00:00.000Z' }]);
    }
    if (url.includes('/rest/v1/task_submissions?')) {
      return jsonResponse([{ task_id: TASK_UUID, status: 'pending', created_at: '2026-12-25T00:00:00.000Z' }]);
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/tasks', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).tasks[0].submission_status, 'pending');
  const subs = calls.find((c) => c.url.includes('/task_submissions?'));
  assert.ok(subs.url.includes(`user_id=eq.${USER_UUID}`));
});

test('task submit validates input and forwards only own user id to RPC', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_submit_task')) return jsonResponse({ ok: true, submission_id: 'sub-1', status: 'pending' });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  const bad = await worker.fetch(
    new Request('https://api.test/api/tasks/submit', { method: 'POST', headers, body: JSON.stringify({ task_id: 'nope' }) }),
    env(),
  );
  assert.equal(bad.status, 400);
  const okRes = await worker.fetch(
    new Request('https://api.test/api/tasks/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify({ task_id: TASK_UUID, proof: '  screenshot  ', user_id: '44444444-4444-4444-8444-444444444444' }),
    }),
    env(),
  );
  assert.equal(okRes.status, 201);
  const rpc = calls.find((c) => c.url.endsWith('/rpc/tamnha_submit_task'));
  assert.equal(rpc.body.p_user, USER_UUID);
  assert.equal(rpc.body.p_proof, 'screenshot');
});

test('withdraw validates amount/address and forwards exact number to RPC', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_request_withdraw')) {
      return jsonResponse({ ok: true, withdrawal: { id: 'w1', status: 'pending' }, balance_syp: 500 });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  for (const body of [
    { amount_syp: '10.001', method_id: METHOD_UUID, address: 'addr-123' },
    { amount_syp: '-5', method_id: METHOD_UUID, address: 'addr-123' },
    { amount_syp: '100', method_id: 'bad', address: 'addr-123' },
    { amount_syp: '100', method_id: METHOD_UUID, address: 'ab' },
  ]) {
    const res = await worker.fetch(new Request('https://api.test/api/withdraw', { method: 'POST', headers, body: JSON.stringify(body) }), env());
    assert.equal(res.status, 400);
  }
  assert.equal(calls.some((c) => c.url.includes('tamnha_request_withdraw')), false);
  const res = await worker.fetch(
    new Request('https://api.test/api/withdraw', {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount_syp: '1500.5', method_id: METHOD_UUID, address: '  addr-123  ' }),
    }),
    env(),
  );
  assert.equal(res.status, 201);
  const rpc = calls.find((c) => c.url.includes('tamnha_request_withdraw'));
  assert.equal(rpc.body.p_amount, 1500.5);
  assert.equal(rpc.body.p_user, USER_UUID);
  assert.equal(rpc.body.p_address, 'addr-123');
});

test('deposit validates amount and method, creates pending deposit for own user', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rest/v1/deposits')) return jsonResponse([{ id: 'dep-1', ref: 'DEP-X', status: 'pending' }], 201);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  for (const body of [
    { amount_syp: '0' },
    { amount_syp: '100000001' },
    { amount_syp: '10', method: 'evil<script>' },
  ]) {
    const res = await worker.fetch(new Request('https://api.test/api/deposit', { method: 'POST', headers, body: JSON.stringify(body) }), env());
    assert.equal(res.status, 400);
  }
  const res = await worker.fetch(
    new Request('https://api.test/api/deposit', {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount_syp: '5000', method: 'sham_cash', user_id: '44444444-4444-4444-8444-444444444444', status: 'confirmed' }),
    }),
    env(),
  );
  assert.equal(res.status, 201);
  const inserted = calls.find((c) => c.url.endsWith('/rest/v1/deposits'));
  assert.equal(inserted.body.user_id, USER_UUID);
  assert.equal(inserted.body.amount_syp, 5000);
  assert.equal(inserted.body.status, 'pending');
  assert.equal(inserted.body.method, 'sham_cash');
});

test('webhook requires secret and confirms via RPC with exact amount', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.includes('/rest/v1/rpc/tamnha_confirm_deposit')) return jsonResponse({ ok: true, duplicate: false }, 200);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const payload = JSON.stringify({ ref: 'DEP-ABC123', amount_syp: '5000' });
  const denied = await worker.fetch(new Request('https://api.test/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload }), env());
  assert.equal(denied.status, 401);
  const wrong = await worker.fetch(
    new Request('https://api.test/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'nope' }, body: payload }),
    env(),
  );
  assert.equal(wrong.status, 401);
  assert.equal(calls.length, 0);
  const okRes = await worker.fetch(
    new Request('https://api.test/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'webhook-test-secret' }, body: payload }),
    env(),
  );
  assert.equal(okRes.status, 200);
  assert.equal((await okRes.json()).status, 'confirmed');
  assert.equal(calls[0].body.p_amount, 5000);
});

test('webhook returns 503 when secret is not configured', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  const res = await worker.fetch(
    new Request('https://api.test/api/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    env({ WEBHOOK_SECRET: '' }),
  );
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

test('list endpoints scope queries to the authenticated user and whitelist columns', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.includes('/rest/v1/transactions?')) return jsonResponse([{ id: 't1', user_id: USER_UUID, kind: 'deposit', amount_syp: 10 }]);
    if (url.includes('/rest/v1/withdrawals?')) return jsonResponse([]);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}` };
  const tx = await worker.fetch(new Request('https://api.test/api/transactions?user_id=eq.44444444-4444-4444-8444-444444444444', { headers }), env());
  assert.equal(tx.status, 200);
  assert.equal((await tx.json()).items.length, 1);
  const wd = await worker.fetch(new Request('https://api.test/api/withdrawals', { headers }), env());
  assert.equal(wd.status, 200);
  const txCall = calls.find((c) => c.url.includes('/transactions?'));
  assert.ok(txCall.url.includes(`user_id=eq.${USER_UUID}`));
  assert.equal(txCall.url.includes('select=*'), false);
  const wdCall = calls.find((c) => c.url.includes('/withdrawals?'));
  assert.ok(wdCall.url.includes(`user_id=eq.${USER_UUID}`));
  assert.equal(wdCall.url.includes('select=*'), false);
});

test('oversized and malformed JSON bodies are rejected', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    return jsonResponse({}, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  const big = await worker.fetch(
    new Request('https://api.test/api/tasks/submit', { method: 'POST', headers, body: JSON.stringify({ task_id: TASK_UUID, proof: 'a'.repeat(30000) }) }),
    env(),
  );
  assert.equal(big.status, 413);
  const bad = await worker.fetch(new Request('https://api.test/api/tasks/submit', { method: 'POST', headers, body: '{bad' }), env());
  assert.equal(bad.status, 400);
  assert.equal(calls.some((c) => c.url.includes('tamnha_submit_task')), false);
});

test('responses include no-store, nosniff, vary and CORS does not expose webhook header', async () => {
  mockFetch(() => jsonResponse({ ok: true }));
  const res = await worker.fetch(new Request('https://api.test/api/health', { headers: { Origin: 'https://tamnha.test' } }), env({ ALLOWED_ORIGIN: 'https://tamnha.test,https://other.test' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Vary'), 'Origin');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://tamnha.test');
  assert.equal((res.headers.get('Access-Control-Allow-Headers') || '').toLowerCase().includes('x-webhook-secret'), false);
  const foreign = await worker.fetch(new Request('https://api.test/api/health', { headers: { Origin: 'https://evil.test' } }), env({ ALLOWED_ORIGIN: 'https://tamnha.test' }));
  assert.equal(foreign.headers.get('Access-Control-Allow-Origin'), null);
});

test('preflight OPTIONS from disallowed origin gets no allow-origin header', async () => {
  const res = await worker.fetch(new Request('https://api.test/api/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.test' } }), env({ ALLOWED_ORIGIN: 'https://tamnha.test' }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('rate limit: repeated writes from one user return 429 and stop before RPC', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_request_withdraw')) {
      return jsonResponse({ ok: true, withdrawal: { id: 'w1', status: 'pending' }, balance_syp: 500 });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  const body = JSON.stringify({ amount_syp: '100', method_id: METHOD_UUID, address: 'addr-123' });
  let last;
  for (let i = 0; i < 31; i++) {
    last = await worker.fetch(new Request('https://api.test/api/withdraw', { method: 'POST', headers, body }), env());
    if (i < 30) assert.equal(last.status, 201, `call ${i + 1}`);
  }
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error.code, 'rate_limited');
  assert.equal(last.headers.get('Retry-After'), '60');
  assert.equal(calls.filter((c) => c.url.includes('tamnha_request_withdraw')).length, 30);
});

test('rate limit: failed auth attempts are throttled per IP', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  let last;
  for (let i = 0; i < 61; i++) {
    last = await worker.fetch(
      new Request('https://api.test/api/me', { headers: { Authorization: 'tma bogus', 'CF-Connecting-IP': '203.0.113.9' } }),
      env(),
    );
    if (i < 60) assert.equal(last.status, 401, `call ${i + 1}`);
  }
  assert.equal(last.status, 429);
  assert.equal(calls.length, 0);
});

test('rate limit: Cloudflare binding is used when present', async () => {
  const seen = [];
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.includes('/rest/v1/transactions?')) return jsonResponse([], 200);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const binding = {
    async limit({ key }) {
      seen.push(key);
      return { success: false };
    },
  };
  const res = await worker.fetch(
    new Request('https://api.test/api/transactions', { headers: { Authorization: `tma ${validInitData()}` } }),
    env({ READ_RATE_LIMITER: binding }),
  );
  assert.equal(res.status, 429);
  assert.equal(seen[0], `read:${USER_UUID}`);
  assert.equal(calls.some((c) => c.url.includes('/rest/v1/transactions')), false);
});

test('withdraw-methods requires auth and returns only active methods with whitelisted fields', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.includes('/rest/v1/withdraw_methods?')) {
      return jsonResponse([{ id: METHOD_UUID, name: 'شام كاش', icon: 'wallet', min_syp: '5000.00', active: true, secret_note: 'x' }]);
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const anon = await worker.fetch(new Request('https://api.test/api/withdraw-methods'), env());
  assert.equal(anon.status, 401);
  assert.equal(calls.length, 0);

  const res = await worker.fetch(
    new Request('https://api.test/api/withdraw-methods', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].id, METHOD_UUID);
  assert.equal(body.items[0].name, 'شام كاش');
  assert.equal(body.items[0].min_syp, '5000.00');
  assert.equal('secret_note' in body.items[0], false);
  assert.equal('active' in body.items[0], false);
  const query = calls.find((c) => c.url.includes('/rest/v1/withdraw_methods?')).url;
  assert.ok(query.includes('active=eq.true'));
  assert.equal(query.includes('select=*'), false);
});

test('withdraw-methods blocks banned users', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile({ is_banned: true, status: 'banned' }) });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/withdraw-methods', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'banned');
});

function profileWithNotify(overrides = {}) {
  return profile({ notify_friend_join: true, ...overrides });
}

test('GET /api/me includes notify_friend_join in profile', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profileWithNotify({ notify_friend_join: false }) });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData()}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.profile.notify_friend_join, false);
});

test('POST /api/settings requires auth and validates notify_friend_join boolean', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profileWithNotify() });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const anon = await worker.fetch(
    new Request('https://api.test/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notify_friend_join: false }) }),
    env(),
  );
  assert.equal(anon.status, 401);
  assert.equal(calls.length, 0);

  const headers = { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' };
  for (const body of [{}, { notify_friend_join: 'false' }, { notify_friend_join: 0 }, { notify_friend_join: null }, 'not-json']) {
    const res = await worker.fetch(
      new Request('https://api.test/api/settings', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }),
      env(),
    );
    assert.equal(res.status, 400);
  }
  assert.equal(calls.some((c) => c.url.includes('/rest/v1/users?') && c.init.method === 'PATCH'), false);
});

test('POST /api/settings updates only own row and returns updated profile', async () => {
  const calls = mockFetch(({ url, init }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profileWithNotify() });
    if (url.includes('/rest/v1/users?id=eq.') && init.method === 'PATCH') {
      return jsonResponse([profileWithNotify({ notify_friend_join: false })], 200);
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/settings', {
      method: 'POST',
      headers: { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notify_friend_join: false, user_id: '44444444-4444-4444-8444-444444444444' }),
    }),
    env(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.profile.notify_friend_join, false);
  const patch = calls.find((c) => c.init.method === 'PATCH');
  assert.ok(patch.url.includes(`/rest/v1/users?id=eq.${USER_UUID}`));
  assert.equal(patch.url.includes('44444444'), false);
  assert.deepEqual(patch.body, { notify_friend_join: false });
});

test('POST /api/settings rejects restricted and banned users', async () => {
  for (const p of [profileWithNotify({ status: 'restricted' }), profileWithNotify({ is_banned: true, status: 'banned' })]) {
    mockFetch(({ url }) => {
      if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: p });
      return jsonResponse({ error: `unexpected ${url}` }, 500);
    });
    const res = await worker.fetch(
      new Request('https://api.test/api/settings', {
        method: 'POST',
        headers: { Authorization: `tma ${validInitData()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ notify_friend_join: false }),
      }),
      env(),
    );
    assert.equal(res.status, 403);
  }
});

test('new user with referral sends Telegram notice to referrer once when notify enabled', async () => {
  const initData = validInitData({ start_param: '777000222' });
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      return jsonResponse({
        ok: true,
        user: profileWithNotify(),
        referral: { recorded: true, referrer: { telegram_id: 777000222, first_name: 'المحيل', notify_friend_join: true } },
      });
    }
    if (url.includes('api.telegram.org') && url.endsWith('/sendMessage')) return jsonResponse({ ok: true, result: {} });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${initData}` } }),
    env(),
  );
  assert.equal(res.status, 200);
  const upsert = calls.find((c) => c.url.endsWith('/rpc/tamnha_upsert_user'));
  assert.equal(upsert.body.p_ref, '777000222');
  const send = calls.find((c) => c.url.endsWith('/sendMessage'));
  assert.ok(send, 'referrer notice should be sent');
  assert.equal(send.body.chat_id, 777000222);
  assert.equal(typeof send.body.text, 'string');
  assert.ok(send.body.text.length > 0);
});

test('referral notice is skipped when referrer disabled notify, when not newly recorded, or when self-referral', async () => {
  const scenarios = [
    { label: 'notify off', referral: { recorded: true, referrer: { telegram_id: 777000222, first_name: 'x', notify_friend_join: false } } },
    { label: 'not recorded', referral: { recorded: false, referrer: { telegram_id: 777000222, first_name: 'x', notify_friend_join: true } } },
    { label: 'no referral', referral: undefined },
    { label: 'self referral', referral: { recorded: true, referrer: { telegram_id: 777000111, first_name: 'x', notify_friend_join: true } } },
  ];
  for (const s of scenarios) {
    const calls = mockFetch(({ url }) => {
      if (url.endsWith('/rpc/tamnha_upsert_user')) {
        const payload = { ok: true, user: profileWithNotify() };
        if (s.referral) payload.referral = s.referral;
        return jsonResponse(payload);
      }
      return jsonResponse({ error: `unexpected ${url}` }, 500);
    });
    const res = await worker.fetch(
      new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData({ start_param: '777000222' })}` } }),
      env(),
    );
    assert.equal(res.status, 200, s.label);
    assert.equal(calls.some((c) => c.url.endsWith('/sendMessage')), false, s.label);
  }
});

test('referral notice failure does not break login', async () => {
  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      return jsonResponse({
        ok: true,
        user: profileWithNotify(),
        referral: { recorded: true, referrer: { telegram_id: 777000222, first_name: 'المحيل', notify_friend_join: true } },
      });
    }
    if (url.endsWith('/sendMessage')) return jsonResponse({ ok: false, description: 'blocked by user' }, 403);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/me', { headers: { Authorization: `tma ${validInitData({ start_param: '777000222' })}` } }),
    env(),
  );
  assert.equal(res.status, 200);
});

test('POST /api/auth/telegram also sends referral notice once', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) {
      return jsonResponse({
        ok: true,
        user: profileWithNotify(),
        referral: { recorded: true, referrer: { telegram_id: 777000222, first_name: 'المحيل', notify_friend_join: true } },
      });
    }
    if (url.endsWith('/sendMessage')) return jsonResponse({ ok: true, result: {} });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(
    new Request('https://api.test/api/auth/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ init_data: validInitData({ start_param: '777000222' }) }),
    }),
    env(),
  );
  assert.equal(res.status, 200);
  const sends = calls.filter((c) => c.url.endsWith('/sendMessage'));
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body.chat_id, 777000222);
});

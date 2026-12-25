import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  TG_IDS,
  initDataFor,
  installFakeNetwork,
  callWorker,
  validInitData,
  resetRateLimits,
} from './helpers/workerHarness.mjs';

let db;
let restoreNetwork;

beforeEach(() => {
  resetRateLimits();
  db = new FakeSupabase();
  db.seed();
  restoreNetwork = installFakeNetwork(db);
});

afterEach(() => {
  restoreNetwork();
});

const ADMIN_ENV = Object.freeze({ ...TEST_ENV, ADMIN_IDS: String(TG_IDS.userA) });

test('Security: admin routes require auth first, then a telegram_id listed in ADMIN_IDS', async () => {
  const anon = await callWorker('/api/admin/stats');
  assert.equal(anon.status, 401);
  assert.equal(anon.json.error.code, 'unauthorized');

  const nonAdmin = await callWorker('/api/admin/stats', { initData: initDataFor('b'), env: ADMIN_ENV });
  assert.equal(nonAdmin.status, 403);
  assert.equal(nonAdmin.json.error.code, 'forbidden');

  const forgedAdminHeader = await callWorker('/api/admin/stats', {
    initData: initDataFor('b'),
    headers: { 'X-Admin': '1', 'X-Admin-Id': String(TG_IDS.userB) },
    env: ADMIN_ENV,
  });
  assert.equal(forgedAdminHeader.status, 403, 'client headers must never grant admin');
  assert.equal(db.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_admin_')).length, 0);
});

test('Security: admin is closed when ADMIN_IDS is missing, empty, or only whitespace', async () => {
  for (const adminIds of [undefined, '', '   ', ', ,', 'not-a-number', null]) {
    const env = { ...TEST_ENV, ADMIN_IDS: adminIds };
    const res = await callWorker('/api/admin/stats', { initData: initDataFor('a'), env });
    assert.equal(res.status, 403, `ADMIN_IDS=${JSON.stringify(adminIds)}`);
    assert.equal(db.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_admin_')).length, 0);
  }
});

test('Security: ADMIN_IDS matches numeric telegram_id only, not username or a partial id', async () => {
  const byUsername = await callWorker('/api/admin/stats', {
    initData: initDataFor('b'),
    env: { ...TEST_ENV, ADMIN_IDS: 'user_b_fake' },
  });
  assert.equal(byUsername.status, 403);

  const partial = await callWorker('/api/admin/stats', {
    initData: initDataFor('b'),
    env: { ...TEST_ENV, ADMIN_IDS: String(TG_IDS.userB).slice(0, 5) },
  });
  assert.equal(partial.status, 403);

  const otherAdmin = await callWorker('/api/admin/stats', {
    initData: initDataFor('b'),
    env: { ...TEST_ENV, ADMIN_IDS: `${TG_IDS.userA}, ${TG_IDS.userB}` },
  });
  assert.equal(otherAdmin.status, 200, 'comma-separated list works and trims spaces');
});

test('Security: banned admin is still blocked from admin routes', async () => {
  const env = { ...TEST_ENV, ADMIN_IDS: `${TG_IDS.userA},${TG_IDS.banned}` };
  const res = await callWorker('/api/admin/stats', { initData: initDataFor('banned'), env });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'banned');
});

test('Security: /api/me exposes is_admin only to configured admins', async () => {
  const normal = await callWorker('/api/me', { initData: initDataFor('b'), env: ADMIN_ENV });
  assert.equal(normal.status, 200);
  assert.equal(normal.json.profile.is_admin, false);

  const admin = await callWorker('/api/me', { initData: initDataFor('a'), env: ADMIN_ENV });
  assert.equal(admin.status, 200);
  assert.equal(admin.json.profile.is_admin, true);

  const noList = await callWorker('/api/me', { initData: initDataFor('a') });
  assert.equal(noList.json.profile.is_admin, false);
});

test('Security: admin POST validates body before any RPC (ban, balance, task, withdraw action)', async () => {
  const cases = [
    ['/api/admin/users/ban', { user_id: 'not-uuid', banned: true }, 'invalid_user'],
    ['/api/admin/users/ban', { user_id: FIXTURES.userB, banned: 'yes' }, 'invalid_request'],
    ['/api/admin/users/balance', { user_id: FIXTURES.userB, delta: 0 }, 'invalid_amount'],
    ['/api/admin/users/balance', { user_id: FIXTURES.userB, delta: 'abc' }, 'invalid_amount'],
    ['/api/admin/users/balance', { user_id: FIXTURES.userB, delta: 1.234 }, 'invalid_amount'],
    ['/api/admin/users/balance', { user_id: FIXTURES.userB, delta: 100000001 }, 'invalid_amount'],
    ['/api/admin/tasks', { title: '' }, 'invalid_title'],
    ['/api/admin/tasks', { title: 'x'.repeat(201) }, 'invalid_title'],
    ['/api/admin/tasks', { title: 'مهمة', url: 'javascript:alert(1)' }, 'invalid_url'],
    ['/api/admin/tasks', { title: 'مهمة', reward_syp: -5 }, 'invalid_reward'],
    ['/api/admin/tasks', { title: 'مهمة', reward_diamonds: 1.5 }, 'invalid_reward'],
    ['/api/admin/submissions/review', { id: FIXTURES.userA, approve: 'yes' }, 'invalid_request'],
    ['/api/admin/withdrawals/action', { id: FIXTURES.userA, action: 'refund' }, 'invalid_action'],
    ['/api/admin/deposits/action', { id: FIXTURES.userA, action: 'delete' }, 'invalid_action'],
    ['/api/admin/settings', { key: 'Bad Key!', value: 1 }, 'invalid_key'],
    ['/api/admin/settings', { key: 'min_withdraw' }, 'invalid_value'],
    ['/api/admin/methods', { name: '' }, 'invalid_name'],
    ['/api/admin/methods', { name: 'شام كاش', min_syp: -1 }, 'invalid_min'],
  ];
  for (const [path, body, code] of cases) {
    const res = await callWorker(path, { method: 'POST', initData: initDataFor('a'), env: ADMIN_ENV, body });
    assert.equal(res.status, 400, `${path} ${JSON.stringify(body)}`);
    assert.equal(res.json.error.code, code, `${path} ${JSON.stringify(body)}`);
  }
  assert.equal(db.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_admin_')).length, 0);
});

test('Security: non-admin POST to admin write routes returns 403 and never calls admin RPC', async () => {
  const res = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: initDataFor('b'),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta: 1000000, note: 'hack' },
  });
  assert.equal(res.status, 403);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
  assert.equal(db.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_admin_')).length, 0);
});

test('Rate limit: repeated failed auth attempts from one IP return 429 with Retry-After', async () => {
  const bad = validInitData({}, '123456789:WRONG_BOT_TOKEN');
  let last;
  for (let i = 0; i < 60; i++) {
    last = await callWorker('/api/auth/telegram', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
      body: { init_data: bad },
    });
    assert.equal(last.status, 401, `attempt ${i + 1}`);
  }
  const limited = await callWorker('/api/auth/telegram', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.10' },
    body: { init_data: bad },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(limited.response.headers.get('retry-after'), '60');

  // IP آخر ما يتأثر بنافذة الأول.
  const otherIp = await callWorker('/api/auth/telegram', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.11' },
    body: { init_data: initDataFor('a') },
  });
  assert.equal(otherIp.status, 200);
});

test('Rate limit: repeated writes from one user return 429 and stop before the RPC', async () => {
  for (let i = 0; i < 30; i++) {
    const res = await callWorker('/api/deposit', {
      method: 'POST',
      initData: initDataFor('a'),
      body: { amount_syp: 1000, method: 'binance' },
    });
    assert.equal(res.status, 201, `write ${i + 1}`);
  }
  const rpcCountBefore = db.calls.filter((c) => c.path === '/rest/v1/deposits').length;
  const limited = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: 1000, method: 'binance' },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(db.calls.filter((c) => c.path === '/rest/v1/deposits').length, rpcCountBefore, 'no insert after limit');

  // مستخدم آخر له نافذته المستقلة.
  const otherUser = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('b'),
    body: { amount_syp: 1000, method: 'binance' },
  });
  assert.equal(otherUser.status, 201);
});

test('Rate limit: Cloudflare binding is used when present and a binding failure falls back safely', async () => {
  let calls = 0;
  const denyAll = {
    limit: async ({ key }) => {
      calls += 1;
      return { success: false, key };
    },
  };
  const env = { ...TEST_ENV, READ_RATE_LIMITER: denyAll };
  const res = await callWorker('/api/me', { initData: initDataFor('a'), env });
  assert.equal(res.status, 429);
  assert.equal(res.json.error.code, 'rate_limited');
  assert.equal(calls, 1);

  const brokenBinding = {
    limit: async () => {
      throw new Error('binding down');
    },
  };
  const fallback = await callWorker('/api/me', { initData: initDataFor('a'), env: { ...TEST_ENV, READ_RATE_LIMITER: brokenBinding } });
  assert.equal(fallback.status, 200, 'a broken binding must not take the service down');
});

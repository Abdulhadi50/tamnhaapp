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

test('Security: protected routes reject missing, malformed, forged, and non-tma authorization', async () => {
  const protectedRoutes = [
    ['GET', '/api/me'],
    ['POST', '/api/tasks/submit'],
    ['POST', '/api/deposit'],
    ['POST', '/api/withdraw'],
    ['GET', '/api/transactions'],
    ['GET', '/api/withdrawals'],
  ];

  const authCases = [
    { label: 'missing', initData: undefined },
    { label: 'malformed', initData: 'not-a-signed-init-data' },
    { label: 'no hash', initData: 'auth_date=1&user=%7B%22id%22%3A777000111%7D' },
    { label: 'bearer token', authorization: 'Bearer some-token' },
  ];

  for (const [method, path] of protectedRoutes) {
    for (const auth of authCases) {
      const res = await callWorker(path, {
        method,
        ...auth,
        body: method === 'POST' ? {} : undefined,
      });
      assert.equal(res.status, 401, `${method} ${path} (${auth.label})`);
      assert.equal(res.json.ok, false, `${method} ${path} (${auth.label})`);
      assert.equal(res.json.error.code, 'unauthorized', `${method} ${path} (${auth.label})`);
    }
  }
  assert.equal(db.calls.length, 0, 'unauthenticated requests must not reach Supabase');
});

test('Security: initData signed by another bot, tampered, expired, or future-dated is rejected', async () => {
  const now = Math.floor(Date.now() / 1000);
  const forged = [
    ['wrong bot token', validInitData({}, '999999:WRONG_BOT_TOKEN')],
    ['expired', validInitData({ auth_date: String(now - 7200) })],
    ['future', validInitData({ auth_date: String(now + 3600) })],
    ['zero auth_date', validInitData({ auth_date: '0' })],
  ];

  // Tamper with a correctly signed payload after signing.
  const original = new URLSearchParams(initDataFor('a'));
  original.set('user', JSON.stringify({ id: TG_IDS.userB, first_name: 'مستخدم ب', username: 'user_b_fake' }));
  forged.push(['tampered user', original.toString()]);

  for (const [label, initData] of forged) {
    const res = await callWorker('/api/me', { initData });
    assert.equal(res.status, 401, label);
    assert.equal(res.json.error.code, 'unauthorized', label);
  }
  assert.equal(db.calls.length, 0, 'rejected initData must never reach Supabase');
});

test('Security: /api/me returns only the authenticated user and isolates user A from user B', async () => {
  const resA = await callWorker('/api/me', { initData: initDataFor('a') });
  assert.equal(resA.status, 200);
  assert.equal(resA.json.ok, true);
  assert.equal(resA.json.profile.id, FIXTURES.userA);
  assert.equal(resA.json.profile.telegram_id, TG_IDS.userA);
  assert.equal(resA.json.profile.balance_syp, 50000);

  const resB = await callWorker('/api/me', { initData: initDataFor('b') });
  assert.equal(resB.status, 200);
  assert.equal(resB.json.profile.id, FIXTURES.userB);
  assert.equal(resB.json.profile.balance_syp, 90000);

  const upsertCalls = db.calls.filter((c) => c.path === '/rest/v1/rpc/tamnha_upsert_user');
  assert.equal(upsertCalls.length, 2);
  assert.equal(upsertCalls[0].body.p_id, TG_IDS.userA);
  assert.equal(upsertCalls[1].body.p_id, TG_IDS.userB);
  assert.equal(resA.json.profile.id !== resB.json.profile.id, true);
});

test('Acceptance: first login creates a profile for the new Telegram user only', async () => {
  const before = db.users.size;
  const first = await callWorker('/api/me', { initData: initDataFor('ghost') });
  assert.equal(first.status, 200);
  assert.equal(first.json.profile.telegram_id, TG_IDS.ghost);
  assert.equal(first.json.profile.balance_syp, 0);
  assert.equal(db.users.size, before + 1);

  const second = await callWorker('/api/me', { initData: initDataFor('ghost') });
  assert.equal(second.status, 200);
  assert.equal(second.json.profile.id, first.json.profile.id);
  assert.equal(db.users.size, before + 1, 'second login must not create a duplicate user');
});

test('Security: banned account is blocked from profile, withdrawal, task submission, and list endpoints', async () => {
  const me = await callWorker('/api/me', { initData: initDataFor('banned') });
  assert.equal(me.status, 403);
  assert.equal(me.json.error.code, 'banned');

  const withdraw = await callWorker('/api/withdraw', {
    method: 'POST',
    initData: initDataFor('banned'),
    body: { amount_syp: 1000, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' },
  });
  assert.equal(withdraw.status, 403);
  assert.equal(withdraw.json.error.code, 'banned');

  const deposit = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('banned'),
    body: { amount_syp: 5000 },
  });
  assert.equal(deposit.status, 403);
  assert.equal(deposit.json.error.code, 'banned');

  const submit = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('banned'),
    body: { task_id: FIXTURES.taskOpen2 },
  });
  assert.equal(submit.status, 403);
  assert.equal(submit.json.error.code, 'banned');

  const list = await callWorker('/api/transactions', { initData: initDataFor('banned') });
  assert.equal(list.status, 403);
  assert.equal(db.users.get(FIXTURES.bannedUser).balance_syp, 100000);
});

test('Acceptance: /api/tasks returns active tasks only and scopes submission status to caller', async () => {
  const anonymous = await callWorker('/api/tasks');
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.json.tasks.length, 2, 'inactive task must not be returned');
  assert.equal(anonymous.json.tasks.some((t) => t.id === FIXTURES.taskInactive), false);
  assert.equal(anonymous.json.tasks.every((t) => t.submission_status === null), true);

  const resA = await callWorker('/api/tasks', { initData: initDataFor('a') });
  const taskA = resA.json.tasks.find((t) => t.id === FIXTURES.taskOpen);
  const taskA2 = resA.json.tasks.find((t) => t.id === FIXTURES.taskOpen2);
  assert.equal(taskA.submission_status, 'pending');
  assert.equal(taskA2.submission_status, null);

  const resB = await callWorker('/api/tasks', { initData: initDataFor('b') });
  const taskB = resB.json.tasks.find((t) => t.id === FIXTURES.taskOpen);
  assert.equal(taskB.submission_status, null, 'user B must not see user A submission status');

  const subCalls = db.calls.filter((c) => c.path === '/rest/v1/task_submissions' && c.method === 'GET');
  assert.equal(subCalls.some((c) => c.query.includes(FIXTURES.userA)), true);
  assert.equal(subCalls.some((c) => c.query.includes(FIXTURES.userB)), true);
  assert.equal(subCalls.every((c) => /user_id=eq\./.test(c.query)), true);
});

test('Acceptance: task submission validates input and rejects duplicate or inactive submissions', async () => {
  const invalid = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: 'not-a-uuid' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'invalid_task');

  const invalidProof = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: FIXTURES.taskOpen2, proof: { text: 'not a string' } },
  });
  assert.equal(invalidProof.status, 400);
  assert.equal(invalidProof.json.error.code, 'invalid_proof');

  const duplicate = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: FIXTURES.taskOpen, proof: 'again' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.json.error.code, 'already_submitted');

  const inactive = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: FIXTURES.taskInactive },
  });
  assert.equal(inactive.status, 404);
  assert.equal(inactive.json.error.code, 'task_not_found');

  const ok = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: FIXTURES.taskOpen2, proof: '  برهان تجريبي  ' },
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.ok, true);
  assert.equal(ok.json.status, 'pending');
  const saved = db.submissions.find((s) => s.task_id === FIXTURES.taskOpen2 && s.user_id === FIXTURES.userA);
  assert.equal(saved.proof, 'برهان تجريبي');
  assert.equal(saved.user_id, FIXTURES.userA);
});

test('Security: withdrawals enforce amount, method, minimum, address, and balance rules', async () => {
  const cases = [
    [{ amount_syp: 0, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' }, 400, 'invalid_amount'],
    [{ amount_syp: -500, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' }, 400, 'invalid_amount'],
    [{ amount_syp: 'abc', method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' }, 400, 'invalid_amount'],
    [{ amount_syp: 1000, method_id: 'not-a-uuid', address: 'عنوان تجريبي' }, 400, 'invalid_method'],
    [{ amount_syp: 1000, method_id: FIXTURES.methodActive, address: ' ab ' }, 400, 'invalid_address'],
    [{ amount_syp: 1000, method_id: FIXTURES.methodActive, address: 'x'.repeat(501) }, 400, 'invalid_address'],
    [{ amount_syp: 500, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' }, 400, 'below_minimum'],
    [{ amount_syp: 5000, method_id: FIXTURES.methodInactive, address: 'عنوان تجريبي' }, 404, 'method_not_found'],
    [{ amount_syp: 50001, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' }, 409, 'insufficient_balance'],
  ];

  for (const [body, status, code] of cases) {
    const res = await callWorker('/api/withdraw', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(res.status, status, JSON.stringify(body));
    assert.equal(res.json.error.code, code, JSON.stringify(body));
  }

  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, 90000);
  assert.equal(db.withdrawals.filter((w) => w.user_id === FIXTURES.userA).length, 1);
});

test('Acceptance: a valid withdrawal debits only the caller once and records one transaction', async () => {
  const res = await callWorker('/api/withdraw', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: 12000.5, method_id: FIXTURES.methodActive, address: '  عنوان الاستلام التجريبي  ' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.balance_syp, 37999.5);
  assert.equal(res.json.withdrawal.status, 'pending');
  assert.equal(res.json.withdrawal.user_id, FIXTURES.userA);
  assert.equal(res.json.withdrawal.address, 'عنوان الاستلام التجريبي');
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 37999.5);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, 90000, 'other user wallet must stay untouched');
  const tx = db.transactions.filter((t) => t.user_id === FIXTURES.userA && t.kind === 'withdraw');
  assert.equal(tx.length, 1);
  assert.equal(tx[0].amount_syp, -12000.5);

  const rpc = db.calls.find((c) => c.path === '/rest/v1/rpc/tamnha_request_withdraw');
  assert.equal(rpc.body.p_user, FIXTURES.userA, 'withdraw must use authenticated user id, not a client-supplied id');
  assert.equal(rpc.body.p_amount, 12000.5);
});

test('Security: list endpoints only return rows belonging to the authenticated user', async () => {
  const txA = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(txA.status, 200);
  assert.equal(txA.json.items.length, 1);
  assert.equal(txA.json.items[0].user_id, FIXTURES.userA);
  assert.equal(txA.json.items.some((t) => t.user_id === FIXTURES.userB), false);

  const txB = await callWorker('/api/transactions', { initData: initDataFor('b') });
  assert.equal(txB.status, 200);
  assert.equal(txB.json.items.length, 1);
  assert.equal(txB.json.items[0].user_id, FIXTURES.userB);

  const wdA = await callWorker('/api/withdrawals', { initData: initDataFor('a') });
  assert.equal(wdA.status, 200);
  assert.equal(wdA.json.items.length, 1);
  assert.equal(wdA.json.items[0].user_id, FIXTURES.userA);

  const txCalls = db.calls.filter((c) => c.path === '/rest/v1/transactions' && c.method === 'GET');
  assert.equal(txCalls.every((c) => /user_id=eq\./.test(c.query)), true);
  assert.equal(txCalls[0].query.includes(FIXTURES.userA), true);
  assert.equal(txCalls[1].query.includes(FIXTURES.userB), true);
});

test('Acceptance: deposit is pending-only, rejects invalid amounts, and never credits balance directly', async () => {
  for (const amount of [0, -1, 'abc', 100000001]) {
    const res = await callWorker('/api/deposit', {
      method: 'POST',
      initData: initDataFor('a'),
      body: { amount_syp: amount },
    });
    assert.equal(res.status, 400, `amount ${amount}`);
    assert.equal(res.json.error.code, 'invalid_amount');
  }

  // شام كاش معطّل للإيداع (007): 400 method_disabled وبلا أي نداء Supabase.
  const inserts = () => db.calls.filter((c) => c.path === '/rest/v1/deposits' && c.method === 'POST').length;
  const insertsBefore = inserts();
  for (const body of [{ amount_syp: 2500.75, method: 'sham_cash' }, { amount_syp: 2500.75 }, { amount_syp: 100, method: ' Sham_Cash ' }]) {
    const disabled = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(disabled.status, 400, JSON.stringify(body));
    assert.equal(disabled.json.error.code, 'method_disabled');
    assert.equal(disabled.json.ok, false);
  }
  assert.equal(inserts(), insertsBefore, 'no deposit insert for disabled method');
  const res = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: '2500.75', method: 'binance' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.deposit.status, 'pending');
  assert.equal(res.json.deposit.user_id, FIXTURES.userA);
  assert.equal(res.json.deposit.amount_syp, 2500.75);
  assert.equal(res.json.deposit.method, 'binance');
  assert.match(res.json.reference, /^DEP-[0-9A-F]{16}$/);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000, 'pending deposit must not credit balance');
});

test('Security: webhook requires the exact secret and rejects forged or missing signatures', async () => {
  const noSecret = await callWorker('/api/webhook', {
    method: 'POST',
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 5000 },
  });
  assert.equal(noSecret.status, 401);
  assert.equal(noSecret.json.error.code, 'forbidden');

  const wrong = await callWorker('/api/webhook', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': 'wrong-secret' },
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 5000 },
  });
  assert.equal(wrong.status, 401);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
  assert.equal(db.deposits.get('DEP-FIXTURE-A').status, 'pending');
});

test('Acceptance: valid webhook confirms deposit idempotently and rejects amount mismatch', async () => {
  const mismatch = await callWorker('/api/webhook', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': TEST_ENV.WEBHOOK_SECRET },
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 4999 },
  });
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.json.error.code, 'amount_mismatch');
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);

  const ok = await callWorker('/api/webhook', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': TEST_ENV.WEBHOOK_SECRET },
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 5000 },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.duplicate, false);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 55000);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, 90000);

  const replay = await callWorker('/api/webhook', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': TEST_ENV.WEBHOOK_SECRET },
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 5000 },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.duplicate, true);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 55000, 'replay must not credit twice');
});

test('Security: responses do not leak secrets or stack traces', async () => {
  const res = await callWorker('/api/me', { initData: initDataFor('a') });
  const text = res.text;
  assert.equal(text.includes(TEST_ENV.SUPABASE_SERVICE_ROLE_KEY), false);
  assert.equal(text.includes(TEST_ENV.WEBHOOK_SECRET), false);
  assert.equal(text.includes(TEST_ENV.BOT_TOKEN), false);

  const invalid = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: '{"task_id":',
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'invalid_json');
  assert.equal(invalid.text.includes('stack'), false);
});

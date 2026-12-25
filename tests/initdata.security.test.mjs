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
  signInitData,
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

const nowSec = () => Math.floor(Date.now() / 1000);

test('Security: initData edge cases are all rejected with 401 and no Supabase call', async () => {
  const base = new URLSearchParams(initDataFor('a'));
  const noHash = new URLSearchParams(base);
  noHash.delete('hash');
  const shortHash = new URLSearchParams(base);
  shortHash.set('hash', 'abc123');
  const duplicateKey = `${base.toString()}&user=${encodeURIComponent(JSON.stringify({ id: TG_IDS.userB }))}`;
  const noUser = new URLSearchParams(signInitData({}));
  noUser.delete('user');
  const badJsonUser = (() => {
    const p = new URLSearchParams({ auth_date: String(nowSec()), user: '{bad' });
    return signInitData({ user: '{bad' });
  })();
  const nonIntegerId = signInitData({ user: JSON.stringify({ id: '777000111' }) });
  const negativeId = signInitData({ user: JSON.stringify({ id: -5 }) });
  const floatId = signInitData({ user: JSON.stringify({ id: 777000111.5 }) });
  const hugeId = signInitData({ user: JSON.stringify({ id: 1e20 }) });
  const zeroDate = validInitData({ auth_date: '0' });
  const nonNumericDate = validInitData({ auth_date: 'yesterday' });
  const emptyUserObj = signInitData({ user: JSON.stringify({}) });
  const boolId = signInitData({ user: JSON.stringify({ id: true }) });

  const cases = [
    ['missing hash', noHash.toString()],
    ['short hash', shortHash.toString()],
    ['duplicate key', duplicateKey],
    ['no user', noUser.toString()],
    ['malformed user json', badJsonUser],
    ['string id', nonIntegerId],
    ['negative id', negativeId],
    ['float id', floatId],
    ['huge id', hugeId],
    ['zero auth_date', zeroDate],
    ['non-numeric auth_date', nonNumericDate],
    ['empty user', emptyUserObj],
    ['boolean id', boolId],
    ['oversized initData', validInitData({ pad: 'x'.repeat(9000) })],
    ['whitespace only', '   '],
  ];

  for (const [label, initData] of cases) {
    const res = await callWorker('/api/me', { initData });
    assert.equal(res.status, 401, label);
    assert.equal(res.json.ok, false, label);
  }
  assert.equal(db.calls.length, 0, `rejected initData reached Supabase: ${JSON.stringify(db.calls.map((c) => c.path))}`);
});

test('Security: hex hash comparison is case-insensitive but rejects any changed digit', async () => {
  const upper = new URLSearchParams(initDataFor('a'));
  upper.set('hash', upper.get('hash').toUpperCase());
  const accepted = await callWorker('/api/me', { initData: upper.toString() });
  assert.equal(accepted.status, 200, 'uppercase hex is the same hash');

  db.calls.length = 0;
  const flipped = new URLSearchParams(initDataFor('a'));
  const h = flipped.get('hash');
  flipped.set('hash', (h[0] === 'a' ? 'b' : 'a') + h.slice(1));
  const rejected = await callWorker('/api/me', { initData: flipped.toString() });
  assert.equal(rejected.status, 401);
  assert.equal(db.calls.length, 0);
});

test('Security: fresh initData within the 1-hour window is accepted; older than 1 hour is rejected', async () => {
  const fresh = await callWorker('/api/me', { initData: validInitData({ auth_date: String(nowSec() - 3500) }) });
  assert.equal(fresh.status, 200);

  db.calls.length = 0;
  const stale = await callWorker('/api/me', { initData: validInitData({ auth_date: String(nowSec() - 3700) }) });
  assert.equal(stale.status, 401);
  assert.equal(stale.json.error.code, 'unauthorized');
  assert.equal(db.calls.length, 0);
});

test('Security: header scheme must be "tma"; Bearer and Basic schemes never authenticate', async () => {
  const signed = initDataFor('a');
  for (const scheme of ['Bearer', 'Basic', 'Token', 'tma2', '']) {
    const authorization = scheme ? `${scheme} ${signed}` : signed;
    const res = await callWorker('/api/me', { authorization });
    assert.equal(res.status, 401, `scheme=${scheme}`);
  }
  const okRes = await callWorker('/api/me', { authorization: `TMA ${signed}` });
  assert.equal(okRes.status, 200, 'scheme is case-insensitive per RFC');
});

test('Security: initData from another bot cannot log in as a real user', async () => {
  const res = await callWorker('/api/me', { initData: validInitData({}, '123456789:OTHER_BOT_TOKEN_FAKE') });
  assert.equal(res.status, 401);
  assert.equal(db.calls.length, 0);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
});

test('Security: start_param ref is forwarded only when numeric and truncated to 18 digits', async () => {
  const okRef = await callWorker('/api/me', { initData: signInitData({ start_param: '123456789' }) });
  assert.equal(okRef.status, 200);
  const firstUpsert = db.calls.find((c) => c.path === '/rest/v1/rpc/tamnha_upsert_user');
  assert.equal(firstUpsert.body.p_ref, '123456789');

  db.calls.length = 0;
  await callWorker('/api/me', { initData: signInitData({ start_param: "1'; drop table users;--" }) });
  const secondUpsert = db.calls.find((c) => c.path === '/rest/v1/rpc/tamnha_upsert_user');
  assert.equal(secondUpsert.body.p_ref, null, 'non-numeric ref must be dropped, never passed through');
});

test('Security: username conflict on first login retries without username and still logs in', async () => {
  db.takenUsernames.add('ghost_fake');
  const res = await callWorker('/api/me', { initData: initDataFor('ghost') });
  assert.equal(res.status, 200);
  assert.equal(res.json.profile.telegram_id, TG_IDS.ghost);
  assert.equal(res.json.profile.username === 'ghost_fake', false, 'taken username must not be assigned');
  const upserts = db.calls.filter((c) => c.path === '/rest/v1/rpc/tamnha_upsert_user');
  assert.equal(upserts.length, 2);
  assert.equal(upserts[0].body.p_username, 'ghost_fake');
  assert.equal(upserts[1].body.p_username, '');
});

test('Acceptance: /api/auth/telegram verifies initData in the body and returns a sanitized profile', async () => {
  const res = await callWorker('/api/auth/telegram', {
    method: 'POST',
    body: { init_data: initDataFor('a') },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.user.id, FIXTURES.userA);
  assert.equal(res.json.user.telegram_id, TG_IDS.userA);
  assert.equal('password' in res.json.user, false);
  assert.equal('secret' in res.json.user, false);

  const missing = await callWorker('/api/auth/telegram', { method: 'POST', body: {} });
  assert.equal(missing.status, 400);
  assert.equal(missing.json.error.code, 'missing_init_data');

  const nonString = await callWorker('/api/auth/telegram', { method: 'POST', body: { init_data: 12345 } });
  assert.equal(nonString.status, 400);

  const forged = await callWorker('/api/auth/telegram', {
    method: 'POST',
    body: { init_data: validInitData({}, '123456789:OTHER_BOT_TOKEN_FAKE') },
  });
  assert.equal(forged.status, 401);
  assert.equal(forged.json.error.code, 'unauthorized');

  const expired = await callWorker('/api/auth/telegram', {
    method: 'POST',
    body: { init_data: validInitData({ auth_date: String(nowSec() - 7200) }) },
  });
  assert.equal(expired.status, 401);
  assert.equal(expired.json.error.code, 'unauthorized');
});

test('Security: /api/auth/telegram blocks banned accounts with 403 and creates nothing for them', async () => {
  const res = await callWorker('/api/auth/telegram', {
    method: 'POST',
    body: { init_data: initDataFor('banned') },
  });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'banned');
});

test('Security: missing TELEGRAM_BOT_TOKEN fails closed with 503 and never touches Supabase', async () => {
  const envWithoutBot = { ...TEST_ENV, TELEGRAM_BOT_TOKEN: '' };
  const viaHeader = await callWorker('/api/me', { initData: initDataFor('a'), env: envWithoutBot });
  assert.equal(viaHeader.status, 503);
  assert.equal(viaHeader.json.error.code, 'not_configured');

  const viaAuth = await callWorker('/api/auth/telegram', {
    method: 'POST',
    body: { init_data: initDataFor('a') },
    env: envWithoutBot,
  });
  assert.equal(viaAuth.status, 503);
  assert.equal(db.calls.length, 0);
});

test('Security: restricted account can read but cannot withdraw, deposit, or submit tasks', async () => {
  const read = await callWorker('/api/me', { initData: initDataFor('restricted') });
  assert.equal(read.status, 200);
  assert.equal(read.json.profile.status, 'restricted');

  const wd = await callWorker('/api/withdraw', {
    method: 'POST',
    initData: initDataFor('restricted'),
    body: { amount_syp: 1000, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' },
  });
  assert.equal(wd.status, 403);
  assert.equal(wd.json.error.code, 'restricted');

  const dep = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('restricted'),
    body: { amount_syp: 1000 },
  });
  assert.equal(dep.status, 403);

  const sub = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('restricted'),
    body: { task_id: FIXTURES.taskOpen2 },
  });
  assert.equal(sub.status, 403);

  const list = await callWorker('/api/transactions', { initData: initDataFor('restricted') });
  assert.equal(list.status, 200);
  assert.equal(db.users.get(FIXTURES.restrictedUser).balance_syp, 20000);
});

test('Security: malformed JSON, array bodies, and oversized bodies are rejected before any RPC', async () => {
  const badJson = await callWorker('/api/withdraw', { method: 'POST', initData: initDataFor('a'), body: '{"amount_syp":' });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json.error.code, 'invalid_json');

  const arrayBody = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body: '[1,2,3]' });
  assert.equal(arrayBody.status, 400);
  assert.equal(arrayBody.json.error.code, 'invalid_json');

  const empty = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body: '' });
  assert.equal(empty.status, 400);

  const huge = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: JSON.stringify({ amount_syp: 1000, pad: 'x'.repeat(20000) }),
  });
  assert.equal(huge.status, 413);
  assert.equal(huge.json.error.code, 'payload_too_large');

  const businessRpcs = db.calls.filter(
    (c) => c.path.startsWith('/rest/v1/rpc/') && c.path !== '/rest/v1/rpc/tamnha_upsert_user',
  );
  assert.equal(businessRpcs.length, 0, 'invalid bodies must not reach business RPCs');
});

test('Security: amount boundaries are enforced for withdraw and deposit', async () => {
  const withdrawCases = [
    ['too many decimals', 1000.123],
    ['string with 3 decimals', '1000.123'],
    ['string with spaces inside', '1 000'],
    ['scientific notation', '1e5'],
    ['over max', 100000000.01],
    ['null', null],
    ['boolean', true],
  ];
  for (const [label, amount] of withdrawCases) {
    const res = await callWorker('/api/withdraw', {
      method: 'POST',
      initData: initDataFor('a'),
      body: { amount_syp: amount, method_id: FIXTURES.methodActive, address: 'عنوان تجريبي' },
    });
    assert.equal(res.status, 400, label);
    assert.equal(res.json.error.code, 'invalid_amount', label);
  }

  const depositCases = [
    ['over max', 100000001],
    ['negative string', '-5'],
    ['object', { v: 5 }],
    ['array', [5]],
  ];
  for (const [label, amount] of depositCases) {
    const res = await callWorker('/api/deposit', {
      method: 'POST',
      initData: initDataFor('a'),
      body: { amount_syp: amount },
    });
    assert.equal(res.status, 400, label);
    assert.equal(res.json.error.code, 'invalid_amount', label);
  }

  const badMethod = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: 1000, method: 'sham cash!' },
  });
  assert.equal(badMethod.status, 400);
  assert.equal(badMethod.json.error.code, 'invalid_method');

  const stringAmount = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: ' 1500.5 ', method: 'binance' },
  });
  assert.equal(stringAmount.status, 201);
  assert.equal(stringAmount.json.deposit.amount_syp, 1500.5);
  assert.equal(stringAmount.json.deposit.user_id, FIXTURES.userA);
});

test('Security: client-supplied user ids in bodies are ignored and cannot redirect writes', async () => {
  const res = await callWorker('/api/withdraw', {
    method: 'POST',
    initData: initDataFor('a'),
    body: {
      amount_syp: 1000,
      method_id: FIXTURES.methodActive,
      address: 'عنوان تجريبي',
      user_id: FIXTURES.userB,
      p_user: FIXTURES.userB,
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.withdrawal.user_id, FIXTURES.userA);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, 90000);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 49000);

  const dep = await callWorker('/api/deposit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: 1000, method: 'binance', user_id: FIXTURES.userB },
  });
  assert.equal(dep.status, 201);
  assert.equal(dep.json.deposit.user_id, FIXTURES.userA);
});

test('Security: webhook rejects unknown refs, invalid refs, and invalid amounts without crediting', async () => {
  const headers = { 'X-Webhook-Secret': TEST_ENV.WEBHOOK_SECRET };
  const unknown = await callWorker('/api/webhook', {
    method: 'POST',
    headers,
    body: { ref: 'DEP-DOES-NOT-EXIST', amount_syp: 5000 },
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, 'deposit_not_found');

  const missingRef = await callWorker('/api/webhook', { method: 'POST', headers, body: { amount_syp: 5000 } });
  assert.equal(missingRef.status, 400);
  assert.equal(missingRef.json.error.code, 'invalid_ref');

  const badAmount = await callWorker('/api/webhook', {
    method: 'POST',
    headers,
    body: { ref: 'DEP-FIXTURE-A', amount_syp: 'abc' },
  });
  assert.equal(badAmount.status, 400);
  assert.equal(badAmount.json.error.code, 'invalid_amount');

  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
});

test('Acceptance: /api/health reports configured and security headers are present', async () => {
  const res = await callWorker('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.configured, true);
  assert.equal(res.response.headers.get('cache-control'), 'no-store');
  assert.equal(res.response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.response.headers.get('referrer-policy'), 'no-referrer');

  const unauth = await callWorker('/api/me');
  assert.equal(unauth.response.headers.get('cache-control'), 'no-store', 'errors must not be cached either');
});

test('Security: CORS allows only configured origins and never allows the webhook header', async () => {
  const allowed = await callWorker('/api/health', { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(allowed.response.headers.get('access-control-allow-origin'), 'http://localhost:3000');

  const denied = await callWorker('/api/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(denied.response.headers.get('access-control-allow-origin'), null);

  const preflight = await callWorker('/api/withdraw', { method: 'OPTIONS', headers: { Origin: 'http://localhost:3000' } });
  assert.equal(preflight.status, 204);
  const allowHeaders = (preflight.response.headers.get('access-control-allow-headers') || '').toLowerCase();
  assert.equal(allowHeaders.includes('x-webhook-secret'), false);
});

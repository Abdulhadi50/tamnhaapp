// اختبارات 007: إيداع TON (intent/check)، حماية الأدمن من الحظر، تعديل ماسات الأدمن، وطرق السحب الثلاث، وتعطيل إيداع شام كاش.
// كل شيء وهمي (FakeSupabase + شبكة Telegram + شبكة toncenter وهمية داخل workerHarness) — بلا أي اتصال حقيقي.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  TG_IDS,
  initDataFor,
  signInitData,
  installFakeNetwork,
  callWorker,
  resetRateLimits,
} from './helpers/workerHarness.mjs';

const ADMIN_TG = 777999001;
const ADMIN2_TG = 777999002;
const ADMIN_ENV = { ...TEST_ENV, ADMIN_IDS: `${ADMIN_TG},${ADMIN2_TG}` };
const REAL_ADMIN_TG = 1199298908;
const TON_ADDRESS = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
const SENDER = 'EQD8SoAkD1P5wwaEL5d-YN8i9-vhnYXFzxzS-6vialu065R8';
const OTHER_SENDER = 'EQBvW8Z5huBkMJYdnfAEM5JqTNkuWX3diqYENkWsIL0XggGG';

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

function nowSec() {
  return Math.floor(Date.now() / 1000);
}
function b64(s) {
  return Buffer.from(s, 'utf8').toString('base64');
}
function rpcCalls(name) {
  return db.calls.filter((c) => c.path === `/rest/v1/rpc/${name}`);
}
function tonTx({
  hash,
  lt = '121675239000012',
  utime = nowSec(),
  value = '15000000000', // 15 TON
  source = SENDER,
  memo,
  plain = false,
  raw = false,
} = {}) {
  const msg = { '@type': 'ext.message', source, destination: TON_ADDRESS, value };
  if (raw) msg.msg_data = { '@type': 'msg.dataRaw', body: b64('encrypted') };
  else if (plain) msg.message = memo;
  else msg.msg_data = { '@type': 'msg.dataText', text: b64(memo ?? '') };
  return { utime, transaction_id: { '@type': 'internal.transactionId', lt, hash }, in_msg: msg };
}
async function intentFor(kind = 'a', env = TEST_ENV) {
  const res = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor(kind), env });
  assert.equal(res.status, 200);
  return res.json;
}
function adminInit(tg = ADMIN_TG) {
  return signInitData({
    user: JSON.stringify({ id: tg, first_name: 'أدمن تجريبي', username: `admin_${tg}`, language_code: 'ar' }),
  });
}
function addAdminUser(tg = ADMIN_TG) {
  const id = `aaaaaaaa-0000-4000-8000-${String(tg).padStart(12, '0')}`;
  db.users.set(id, {
    id,
    telegram_id: tg,
    username: `admin_${tg}`,
    first_name: 'أدمن تجريبي',
    balance_syp: 0,
    diamonds: 0,
    is_banned: false,
    status: 'active',
    status_reason: null,
    photo_url: null,
    created_at: '2026-12-25T00:00:00.000Z',
  });
  return id;
}

// ---------------------------------------------------------------------------
// 1) POST /api/ton/intent
// ---------------------------------------------------------------------------
test('TON intent: requires auth, blocks banned and restricted, no Supabase or toncenter call', async () => {
  const anon = await callWorker('/api/ton/intent', { method: 'POST' });
  assert.equal(anon.status, 401);
  assert.equal(anon.json.error.code, 'unauthorized');
  const banned = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('restricted') });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(rpcCalls('tamnha_ton_intent').length, 0);
  assert.equal(db.toncenterCalls.length, 0);
});

test('TON intent: returns address, fixed per-user memo, rate and minimum; memo is stable and distinct per user', async () => {
  const first = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('a') });
  assert.equal(first.status, 200);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.address, TON_ADDRESS);
  assert.equal(first.json.diamonds_per_ton, 150);
  assert.equal(first.json.min_ton, 0.01);
  assert.equal(first.json.currency, 'TON');
  assert.match(first.json.memo, /^TM[0-9A-F]{8}$/);
  const calls = rpcCalls('tamnha_ton_intent');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { p_telegram_id: TG_IDS.userA }, 'uses Telegram id from initData, not the DB user id');
  assert.equal(db.toncenterCalls.length, 0);

  const second = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('a') });
  assert.equal(second.json.memo, first.json.memo, 'memo is fixed for the same user');

  const other = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('b') });
  assert.notEqual(other.json.memo, first.json.memo, 'different user gets a different memo');
  assert.equal(rpcCalls('tamnha_ton_intent')[2].body.p_telegram_id, TG_IDS.userB);
});

test('TON intent: ignores client-supplied identity fields and uses env override + ton_settings values', async () => {
  db.tonSettings = { diamonds_per_ton: 300, min_ton: 0.05 };
  const env = { ...TEST_ENV, TON_RECEIVE_ADDRESS: 'UQOverrideAddressForTestsOnly0000000000000000000000' };
  const res = await callWorker('/api/ton/intent', {
    method: 'POST',
    initData: initDataFor('a'),
    env,
    body: { user_id: FIXTURES.userB, telegram_id: TG_IDS.userB, p_telegram_id: TG_IDS.userB, memo: 'HACKED' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.address, 'UQOverrideAddressForTestsOnly0000000000000000000000');
  assert.equal(res.json.diamonds_per_ton, 300);
  assert.equal(res.json.min_ton, 0.05);
  assert.notEqual(res.json.memo, 'HACKED');
  assert.equal(rpcCalls('tamnha_ton_intent').length, 1);
  assert.deepEqual(rpcCalls('tamnha_ton_intent')[0].body, { p_telegram_id: TG_IDS.userA });
});

test('TON intent: RPC failure returns 502 db_error; ton_settings failure falls back to safe defaults', async () => {
  db.rpcFailures.set('tamnha_ton_intent', 500);
  const failed = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('a') });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
  db.rpcFailures.clear();

  db.dbFailures.set('ton_settings', 500);
  const res = await callWorker('/api/ton/intent', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.diamonds_per_ton, 150);
  assert.equal(res.json.min_ton, 0.01);
});

// ---------------------------------------------------------------------------
// 2) POST /api/ton/check
// ---------------------------------------------------------------------------
test('TON check: requires auth, blocks banned and restricted, never calls toncenter', async () => {
  const anon = await callWorker('/api/ton/check', { method: 'POST' });
  assert.equal(anon.status, 401);
  const banned = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('restricted') });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(db.toncenterCalls.length, 0);
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
});

test('TON check: no matching transactions returns empty credited, unchanged balance, has_recent=false', async () => {
  const intent = await intentFor('a');
  db.toncenterResult = [];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, credited: [], balance: 0, has_recent: false });
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
  const v2calls = db.toncenterCalls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/getTransactions'));
  assert.equal(v2calls.length, 1);
  const u = new URL(v2calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://toncenter.com/api/v2/getTransactions');
  assert.equal(u.searchParams.get('address'), TON_ADDRESS);
  assert.equal(u.searchParams.get('limit'), '25');
  assert.equal(u.searchParams.get('address'), intent.address);
});

test('TON check: valid payment is credited once with floor(ton*rate) diamonds, TON transaction, and is idempotent', async () => {
  const intent = await intentFor('a');
  const tx = tonTx({ hash: 'HASH-VALID-1', value: '15000000000', memo: intent.memo }); // 15 TON → 2250
  db.toncenterResult = [tx];
  const first = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.credited, [{ tx_hash: 'HASH-VALID-1', diamonds: 2250, amount_ton: 15 }]);
  assert.equal(first.json.balance, 2250);
  assert.equal(first.json.has_recent, true);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 2250);
  assert.equal(db.users.get(FIXTURES.userB).diamonds, 0);
  const credit = rpcCalls('tamnha_ton_credit');
  assert.equal(credit.length, 1);
  assert.deepEqual(credit[0].body, {
    p_tx_hash: 'HASH-VALID-1',
    p_lt: 121675239000012,
    p_utime: tx.utime,
    p_from_addr: SENDER,
    p_amount_nano: '15000000000',
    p_memo: intent.memo,
    p_telegram_id: TG_IDS.userA,
    p_diamonds: 2250,
  });
  const txs = db.transactions.filter((t) => t.user_id === FIXTURES.userA && t.kind === 'diamond_deposit');
  assert.equal(txs.length, 1);
  assert.equal(txs[0].amount_diamonds, 2250);
  assert.equal(txs[0].note, 'TON');
  assert.equal(txs[0].ref, 'HASH-VALID-1');
  assert.equal(txs[0].amount_syp, 0);

  // إعادة الفحص لنفس المعاملة: لا إضافة ثانية، has_recent يبقى true.
  const second = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(second.status, 200);
  assert.deepEqual(second.json.credited, []);
  assert.equal(second.json.has_recent, true);
  assert.equal(second.json.balance, 2250);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 2250);
  assert.equal(db.transactions.filter((t) => t.kind === 'diamond_deposit').length, 1);
});

test('TON check: memo mismatch, missing source, raw/encrypted body, and another user memo are all ignored', async () => {
  const a = await intentFor('a');
  const b = await intentFor('b');
  db.toncenterResult = [
    tonTx({ hash: 'H-MISMATCH', memo: 'TM00000000', value: '50000000000' }),
    tonTx({ hash: 'H-NO-MEMO', memo: '', value: '50000000000' }),
    tonTx({ hash: 'H-RAW', raw: true, value: '50000000000' }),
    tonTx({ hash: 'H-EXTERNAL', source: '', memo: a.memo, value: '50000000000' }),
    tonTx({ hash: 'H-OTHER-USER', memo: b.memo, value: '50000000000' }),
  ];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.credited, []);
  assert.equal(res.json.has_recent, false);
  assert.equal(res.json.balance, 0);
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
  assert.equal(db.users.get(FIXTURES.userB).diamonds, 0);
});

test('TON check: minimum amount, window, future timestamps, and malformed values are enforced', async () => {
  const intent = await intentFor('a');
  const now = nowSec();
  db.toncenterResult = [
    tonTx({ hash: 'H-BELOW-MIN', memo: intent.memo, value: '9999999' }), // 0.009999999 TON < 0.01
    tonTx({ hash: 'H-ZERO', memo: intent.memo, value: '0' }),
    tonTx({ hash: 'H-OLD', memo: intent.memo, value: '50000000000', utime: now - 24 * 3600 - 5 }),
    tonTx({ hash: 'H-FUTURE', memo: intent.memo, value: '50000000000', utime: now + 301 }),
    tonTx({ hash: 'H-BAD-VALUE', memo: intent.memo, value: '1e9' }),
    tonTx({ hash: 'H-NEG-VALUE', memo: intent.memo, value: '-5' }),
    tonTx({ hash: '', memo: intent.memo, value: '50000000000' }),
    { utime: now, transaction_id: { lt: '1', hash: 'H-NO-MSG' }, in_msg: null },
  ];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.credited, []);
  assert.equal(res.json.balance, 0);
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
});

test('TON check: exact minimum 0.01 TON credits 1 diamond and fractional amounts round down', async () => {
  const intent = await intentFor('a');
  db.toncenterResult = [
    tonTx({ hash: 'H-MIN', memo: intent.memo, value: '10000000' }), // 0.01 TON → 1.5 → 1
    tonTx({ hash: 'H-FRAC', memo: intent.memo, value: '19999999' }), // 0.019999999 TON → 2.99 → 2
    tonTx({ hash: 'H-ONE', memo: intent.memo, value: '1000000000' }), // 1 TON → 150
  ];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.credited.map((c) => [c.tx_hash, c.diamonds]),
    [['H-MIN', 1], ['H-FRAC', 2], ['H-ONE', 150]],
  );
  assert.equal(res.json.balance, 153);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 153);
});

test('TON check: accepts plain message memo and uses ton_settings rate and min_ton', async () => {
  db.tonSettings = { diamonds_per_ton: 300, min_ton: 0.05 };
  const intent = await intentFor('a');
  db.toncenterResult = [
    tonTx({ hash: 'H-PLAIN', memo: intent.memo, plain: true, value: '50000000' }), // 0.05 TON → 15
    tonTx({ hash: 'H-BELOW-CUSTOM', memo: intent.memo, value: '49000000' }), // 0.049 < 0.05
    tonTx({ hash: 'H-ONE-TON', memo: intent.memo, value: '1000000000' }), // 1 TON → 300
  ];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.credited.map((c) => [c.tx_hash, c.diamonds]),
    [['H-PLAIN', 15], ['H-ONE-TON', 300]],
  );
  assert.equal(res.json.balance, 315);
});

test('TON check: old matching transaction (12h) is credited but has_recent stays false; fresh one sets it true', async () => {
  const intent = await intentFor('a');
  const now = nowSec();
  db.toncenterResult = [tonTx({ hash: 'H-12H', memo: intent.memo, value: '1000000000', utime: now - 12 * 3600 })];
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.credited.length, 1);
  assert.equal(res.json.credited[0].diamonds, 150);
  assert.equal(res.json.has_recent, false, '12h old payment is credited but not recent');
});

test('TON check: toncenter failures and malformed responses return 502 ton_unreachable without crediting', async () => {
  await intentFor('a');
  const plans = ['throw', 'http500', { ok: false, error: 'boom' }, { ok: true, result: 'not-an-array' }, { result: [] }];
  for (const plan of plans) {
    db.toncenterPlan = plan;
    const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
    assert.equal(res.status, 502, JSON.stringify(plan));
    assert.equal(res.json.error.code, 'ton_unreachable');
    assert.equal(res.json.ok, false);
  }
  db.toncenterPlan = null;
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
});

test('TON check: sends X-API-Key only when TONCENTER_API_KEY is set and uses TON_RECEIVE_ADDRESS', async () => {
  await intentFor('a');
  db.toncenterResult = [];
  const env = { ...TEST_ENV, TON_RECEIVE_ADDRESS: 'UQCustomAddr000000000000000000000000000000000000' };
  await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a'), env });
  const v2calls = db.toncenterCalls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/getTransactions'));
  assert.equal(v2calls.length, 1);
  const first = v2calls[0];
  assert.equal(new URL(first.url).searchParams.get('address'), 'UQCustomAddr000000000000000000000000000000000000');
  const h1 = new Headers(first.headers);
  assert.equal(h1.has('X-API-Key'), false);

  await callWorker('/api/ton/check', {
    method: 'POST',
    initData: initDataFor('a'),
    env: { ...env, TONCENTER_API_KEY: 'test-toncenter-key-not-real' },
  });
  const v2after = db.toncenterCalls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/getTransactions'));
  assert.equal(v2after.length, 2);
  const h2 = new Headers(v2after[1].headers);
  assert.equal(h2.get('X-API-Key'), 'test-toncenter-key-not-real');
});

test('TON check: auto-creates the memo when none exists yet and does not leak it into other users', async () => {
  db.toncenterResult = [tonTx({ hash: 'H-AUTO', memo: 'TMDEADBEEF', value: '2000000000' })];
  // المستخدم أ لم يطلب intent بعد؛ الـ Worker ينشئ ميمو تلقائيًا (ليس TMDEADBEEF) فلا تُضاف الماسات.
  const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.credited, []);
  assert.equal(rpcCalls('tamnha_ton_intent').length, 1);
  assert.equal(db.tonIntents.get(TG_IDS.userA) !== undefined, true);
  assert.notEqual(db.tonIntents.get(TG_IDS.userA), 'TMDEADBEEF');
});

test('TON check: RPC failures return 502 db_error (intent and credit)', async () => {
  db.rpcFailures.set('tamnha_ton_intent', 500);
  const noIntent = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(noIntent.status, 502);
  assert.equal(noIntent.json.error.code, 'db_error');
  assert.equal(db.toncenterCalls.length, 0, 'toncenter is not called when the memo cannot be loaded');
  db.rpcFailures.clear();

  const intent = await intentFor('a');
  db.toncenterResult = [tonTx({ hash: 'H-RPC-FAIL', memo: intent.memo, value: '1000000000' })];
  db.rpcFailures.set('tamnha_ton_credit', 500);
  const failed = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
});

test('TON check: a tx credited for user A is never credited to user B, and ton_credit always uses the caller telegram id', async () => {
  const a = await intentFor('a');
  db.toncenterResult = [tonTx({ hash: 'H-SHARED', memo: a.memo, value: '1000000000' })];
  const resB = await callWorker('/api/ton/check', {
    method: 'POST',
    initData: initDataFor('b'),
    body: { telegram_id: TG_IDS.userA, user_id: FIXTURES.userA },
  });
  assert.equal(resB.status, 200);
  assert.deepEqual(resB.json.credited, []);
  assert.equal(db.users.get(FIXTURES.userB).diamonds, 0);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
  assert.equal(rpcCalls('tamnha_ton_credit').length, 0);
});

// ---------------------------------------------------------------------------
// 3) Admin: ban protection
// ---------------------------------------------------------------------------
test('Admin ban: banning an ADMIN_IDS account returns 403 admin_protected before any ban RPC', async () => {
  const adminId = addAdminUser(ADMIN_TG);
  addAdminUser(ADMIN2_TG);
  const res = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(ADMIN_TG),
    env: ADMIN_ENV,
    body: { user_id: adminId, banned: true, reason: 'خطأ' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.error.code, 'admin_protected');
  assert.equal(rpcCalls('tamnha_admin_set_ban').length, 0, 'ban RPC is never called for a protected admin');
  const row = db.users.get(adminId);
  assert.equal(row.is_banned, false);
  assert.equal(row.status, 'active');
  // ADMIN_IDS المتغير (ليس 1199298908) محمي أيضًا: الأدمن الأول لا يستطيع حظر الأدمن الثاني.
  const other = db.users.values().next().value;
  const second = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(ADMIN_TG),
    env: ADMIN_ENV,
    body: { user_id: [...db.users.values()].find((u) => u.telegram_id === ADMIN2_TG).id, banned: true },
  });
  assert.equal(second.status, 403);
  assert.equal(second.json.error.code, 'admin_protected');
  assert.equal(rpcCalls('tamnha_admin_set_ban').length, 0);
  assert.ok(other);
});

test('Admin ban: DB-level protection (admin 1199298908 not in ADMIN_IDS) still yields 403 admin_protected', async () => {
  const realAdminId = addAdminUser(REAL_ADMIN_TG);
  const res = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(ADMIN_TG),
    env: ADMIN_ENV, // لا يحتوي 1199298908
    body: { user_id: realAdminId, banned: true },
  });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'admin_protected');
  assert.equal(rpcCalls('tamnha_admin_set_ban').length, 1, 'worker pre-check passes, RPC refuses');
  assert.equal(db.users.get(realAdminId).is_banned, false);
});

test('Admin ban: normal users can still be banned and unbanned; unbanning an admin is allowed', async () => {
  const adminId = addAdminUser(ADMIN_TG);
  const ban = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, banned: true, reason: 'مخالفة' },
  });
  assert.equal(ban.status, 200);
  assert.equal(db.users.get(FIXTURES.userB).is_banned, true);
  assert.equal(db.users.get(FIXTURES.userB).status, 'banned');
  const unban = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, banned: false },
  });
  assert.equal(unban.status, 200);
  assert.equal(db.users.get(FIXTURES.userB).is_banned, false);
  const unbanAdmin = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: adminId, banned: false },
  });
  assert.equal(unbanAdmin.status, 200, 'unban is not blocked');
  assert.equal(rpcCalls('tamnha_admin_set_ban').length, 3);
});

test('Admin ban: target lookup failure returns 502; non-admin gets 403; admin_protected requires auth', async () => {
  const adminId = addAdminUser(ADMIN_TG);
  const anon = await callWorker('/api/admin/users/ban', { method: 'POST', env: ADMIN_ENV, body: { user_id: adminId, banned: true } });
  assert.equal(anon.status, 401);
  const regular = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: initDataFor('a'),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, banned: true },
  });
  assert.equal(regular.status, 403);
  assert.equal(regular.json.error.code, 'forbidden');
  db.dbFailures.set('users', 500);
  const failed = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: adminId, banned: true },
  });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
  assert.equal(rpcCalls('tamnha_admin_set_ban').length, 0);
});

// ---------------------------------------------------------------------------
// 4) Admin: diamonds adjustment
// ---------------------------------------------------------------------------
test('Admin diamonds: delta_diamonds alone credits diamonds and records an admin_adjust transaction with zero SYP', async () => {
  const before = db.users.get(FIXTURES.userA).balance_syp;
  const res = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: 75, note: 'تعويض' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.balance_syp, before, 'SYP balance untouched');
  assert.equal(res.json.diamonds, 75);
  assert.equal(res.json.balance_diamonds, 75);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 75);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, before);
  const adj = rpcCalls('tamnha_admin_adjust_diamonds');
  assert.equal(adj.length, 1);
  assert.deepEqual(adj[0].body, { p_user: FIXTURES.userA, p_delta: 75, p_note: 'تعويض' });
  assert.equal(rpcCalls('tamnha_admin_adjust_balance').length, 0, 'no SYP RPC when delta is absent');
  assert.equal(res.json.transaction.kind, 'admin_adjust');
  assert.equal(res.json.transaction.amount_syp, 0);
  assert.equal(res.json.transaction.amount_diamonds, 75);
  assert.equal(res.json.transaction.note, 'تعويض');
});

test('Admin diamonds: negative delta deducts, over-deduction returns 409 insufficient_diamonds, and zero/invalid values are rejected', async () => {
  await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: 100 },
  });
  const minus = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: -40 },
  });
  assert.equal(minus.status, 200);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 60);

  const tooMuch = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: -61 },
  });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.json.error.code, 'insufficient_diamonds');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 60);

  const bad = [1.5, 'abc', '1.5', true, [], {}, 1000000001, -1000000001, '+', '1e3'];
  for (const value of bad) {
    const res = await callWorker('/api/admin/users/balance', {
      method: 'POST',
      initData: adminInit(),
      env: ADMIN_ENV,
      body: { user_id: FIXTURES.userA, delta_diamonds: value },
    });
    assert.equal(res.status, 400, JSON.stringify(value));
    assert.equal(res.json.error.code, 'invalid_diamonds', JSON.stringify(value));
  }
  const neither = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA },
  });
  assert.equal(neither.status, 400);
  assert.equal(neither.json.error.code, 'invalid_amount');
  const zeros = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta: 0, delta_diamonds: 0 },
  });
  assert.equal(zeros.status, 400);
  assert.equal(zeros.json.error.code, 'invalid_amount');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 60);
});

test('Admin diamonds: accepts numeric strings, combines with SYP delta, and keeps the SYP RPC payload intact', async () => {
  const res = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, delta: '1500.5', delta_diamonds: ' 25 ', note: 'مكافأة' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.balance_syp, 91500.5);
  assert.equal(res.json.diamonds, 25);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, 91500.5);
  assert.equal(db.users.get(FIXTURES.userB).diamonds, 25);
  const syp = rpcCalls('tamnha_admin_adjust_balance');
  assert.equal(syp.length, 1);
  assert.deepEqual(syp[0].body, { p_user: FIXTURES.userB, p_delta: 1500.5, p_note: 'مكافأة' });
  const dia = rpcCalls('tamnha_admin_adjust_diamonds');
  assert.equal(dia.length, 1);
  assert.deepEqual(dia[0].body, { p_user: FIXTURES.userB, p_delta: 25, p_note: 'مكافأة' });
});

test('Admin diamonds: permissions, unknown user, and RPC failure', async () => {
  const anon = await callWorker('/api/admin/users/balance', { method: 'POST', env: ADMIN_ENV, body: { user_id: FIXTURES.userA, delta_diamonds: 5 } });
  assert.equal(anon.status, 401);
  const regular = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: initDataFor('a'),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: 5 },
  });
  assert.equal(regular.status, 403);
  assert.equal(regular.json.error.code, 'forbidden');
  const missing = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', delta_diamonds: 5 },
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'user_not_found');
  const badUuid = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: 'not-a-uuid', delta_diamonds: 5 },
  });
  assert.equal(badUuid.status, 400);
  assert.equal(badUuid.json.error.code, 'invalid_user');
  db.rpcFailures.set('tamnha_admin_adjust_diamonds', 500);
  const failed = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta_diamonds: 5 },
  });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
});

// ---------------------------------------------------------------------------
// 5) Withdrawal methods (007 seed: شام كاش + بايننس نشطتان، ليرتك معطّلة) + deposit sham_cash disabled
// ---------------------------------------------------------------------------
test('Withdraw methods: seed returns شام كاش and بايننس only, ordered, and ليرتك stays hidden', async () => {
  db.withdrawMethods = [
    { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', active: true, name: 'شام كاش', icon: 'wallet', min_syp: 5000 },
    { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', active: true, name: 'بايننس', icon: 'exchange', min_syp: 5000 },
    { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', active: false, name: 'ليرتك', icon: 'coin', min_syp: 5000 },
  ];
  const res = await callWorker('/api/withdraw-methods', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.items.map((m) => m.name), ['شام كاش', 'بايننس']);
  assert.deepEqual(res.json.items.map((m) => m.icon), ['wallet', 'exchange']);
  assert.equal(res.json.items.every((m) => m.min_syp === 5000), true);
  assert.equal(res.json.items.some((m) => m.name === 'ليرتك'), false);
  // السحب عبر طريقة معطّلة (ليرتك) مرفوض من RPC.
  const wd = await callWorker('/api/withdraw', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { amount_syp: 5000, method_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', address: 'عنوان تجريبي' },
  });
  assert.equal(wd.status, 404);
  assert.equal(wd.json.error.code, 'method_not_found');
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);
});

test('Deposit: sham_cash (explicit, default, or mixed case) is rejected with 400 method_disabled before any insert; other methods still work', async () => {
  for (const body of [{ amount_syp: 1000, method: 'sham_cash' }, { amount_syp: 1000 }, { amount_syp: 1000, method: ' SHAM_CASH ' }]) {
    const res = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.json.error.code, 'method_disabled');
    assert.equal(res.json.ok, false);
  }
  assert.equal(db.calls.filter((c) => c.path === '/rest/v1/deposits' && c.method === 'POST').length, 0);
  // التحقق من صحة المبلغ يسبق فحص الطريقة.
  const badAmount = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body: { amount_syp: 0, method: 'sham_cash' } });
  assert.equal(badAmount.status, 400);
  assert.equal(badAmount.json.error.code, 'invalid_amount');
  const banned = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('banned'), body: { amount_syp: 1000, method: 'sham_cash' } });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const ok = await callWorker('/api/deposit', { method: 'POST', initData: initDataFor('a'), body: { amount_syp: 1000, method: 'binance' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.deposit.method, 'binance');
  assert.equal(ok.json.deposit.status, 'pending');
});

test('TON: write rate limit (30/min) returns 429 before toncenter or RPC', async () => {
  await intentFor('a');
  db.toncenterResult = [];
  // 29 نداء إضافيًا (المجموع 30 مع intent) يستهلك نافذة الكتابة.
  for (let i = 0; i < 29; i++) {
    const res = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
    assert.equal(res.status, 200, `check ${i + 1}`);
  }
  const callsBefore = db.toncenterCalls.length;
  const limited = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('a') });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(db.toncenterCalls.length, callsBefore, 'no toncenter call after limit');
  // مستخدم آخر له نافذته المستقلة.
  const other = await callWorker('/api/ton/check', { method: 'POST', initData: initDataFor('b') });
  assert.equal(other.status, 200);
});

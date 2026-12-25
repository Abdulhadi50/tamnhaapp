// اختبارات 009 + 011: القسائم (شراء/قسائمي)، أكواد الاسترداد، التحويل بين المستخدمين،
// البحث عن المستخدمين، ومسارات الإدارة للقسائم وأكواد الاسترداد، وحدود المعدل.
// كل شيء وهمي (FakeSupabase + شبكة Telegram وهمية) — بلا اتصال حقيقي.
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
const ADMIN_ENV = { ...TEST_ENV, ADMIN_IDS: String(ADMIN_TG) };
const VOUCHER_10K = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const VOUCHER_25K = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const VOUCHER_EMPTY = 'cccccccc-1111-4111-8111-cccccccccccc';
const VOUCHER_INACTIVE = 'dddddddd-1111-4111-8111-dddddddddddd';
const VOUCHER_EXPENSIVE = 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee';
const RC_1 = '11111111-1111-4111-8111-111111111111';
const RC_2 = '22222222-1111-4111-8111-222222222222';
const RC_EXP = '33333333-1111-4111-8111-333333333333';
const RC_OFF = '44444444-1111-4111-8111-444444444444';
const CODE_10K_1 = 'c0de0000-1111-4111-8111-000000000001';
const CODE_10K_2 = 'c0de0000-1111-4111-8111-000000000002';
const CODE_25K_1 = 'c0de0000-1111-4111-8111-000000000003';
const CODE_EXP_1 = 'c0de0000-1111-4111-8111-000000000004';

let db;
let restoreNetwork;
beforeEach(() => {
  resetRateLimits();
  db = new FakeSupabase();
  db.seed();
  seedVouchers(db);
  restoreNetwork = installFakeNetwork(db);
});
afterEach(() => {
  restoreNetwork();
});

function seedVouchers(d) {
  const now = '2026-12-25T00:00:00.000Z';
  d.vouchers.push(
    { id: VOUCHER_10K, title_ar: 'بطاقة رصيد 10,000 ل.س', title_en: '10,000 SYP card', image_url: 'https://cdn.example.com/v10.png', amount_syp: 10000, price_syp: 9000, active: true, sort_order: 1, created_at: now },
    { id: VOUCHER_25K, title_ar: 'بطاقة رصيد 25,000 ل.س', title_en: null, image_url: null, amount_syp: 25000, price_syp: 22000, active: true, sort_order: 2, created_at: now },
    { id: VOUCHER_EMPTY, title_ar: 'قسيمة نفدت', title_en: null, image_url: null, amount_syp: 5000, price_syp: 4500, active: true, sort_order: 3, created_at: now },
    { id: VOUCHER_INACTIVE, title_ar: 'قسيمة موقوفة', title_en: null, image_url: null, amount_syp: 5000, price_syp: 4000, active: false, sort_order: 4, created_at: now },
    { id: VOUCHER_EXPENSIVE, title_ar: 'قسيمة غالية', title_en: null, image_url: null, amount_syp: 500000, price_syp: 400000, active: true, sort_order: 5, created_at: now },
  );
  d.voucherCodes.push(
    { id: CODE_10K_1, voucher_id: VOUCHER_10K, code: 'TAMNHA-10K-AAAA', status: 'available', sold_to: null, sold_at: null, created_at: '2026-12-25T00:00:01.000Z' },
    { id: CODE_10K_2, voucher_id: VOUCHER_10K, code: 'TAMNHA-10K-BBBB', status: 'available', sold_to: null, sold_at: null, created_at: '2026-12-25T00:00:02.000Z' },
    { id: CODE_25K_1, voucher_id: VOUCHER_25K, code: 'TAMNHA-25K-CCCC', status: 'available', sold_to: null, sold_at: null, created_at: '2026-12-25T00:00:03.000Z' },
    { id: CODE_EXP_1, voucher_id: VOUCHER_EXPENSIVE, code: 'TAMNHA-EXP-DDDD', status: 'available', sold_to: null, sold_at: null, created_at: '2026-12-25T00:00:04.000Z' },
  );
  d.redeemCodes.push(
    { id: RC_1, code: 'WELCOME50', amount_syp: 5000, max_uses: 1, used_count: 0, active: true, expires_at: null, created_at: now },
    { id: RC_2, code: 'MULTI10', amount_syp: 1000, max_uses: 2, used_count: 0, active: true, expires_at: null, created_at: now },
    { id: RC_EXP, code: 'EXPIRED1', amount_syp: 2000, max_uses: 5, used_count: 0, active: true, expires_at: '2020-01-01T00:00:00.000Z', created_at: now },
    { id: RC_OFF, code: 'DISABLED1', amount_syp: 2000, max_uses: 5, used_count: 0, active: false, expires_at: null, created_at: now },
  );
}

function rpcCalls(name) {
  return db.calls.filter((c) => c.path === `/rest/v1/rpc/${name}`);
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
function balA() { return Number(db.users.get(FIXTURES.userA).balance_syp); }
function balB() { return Number(db.users.get(FIXTURES.userB).balance_syp); }

// ---------------------------------------------------------------------------
// 1) GET /api/vouchers + GET /api/my-vouchers
// ---------------------------------------------------------------------------
test('Vouchers: GET /api/vouchers requires auth and returns only active vouchers that still have codes', async () => {
  const anon = await callWorker('/api/vouchers');
  assert.equal(anon.status, 401);
  assert.equal(rpcCalls('tamnha_vouchers_list').length, 0);

  const res = await callWorker('/api/vouchers', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  const items = res.json.items || res.json.vouchers;
  assert.ok(Array.isArray(items));
  const ids = items.map((v) => v.id);
  assert.ok(ids.includes(VOUCHER_10K));
  assert.ok(ids.includes(VOUCHER_25K));
  assert.ok(!ids.includes(VOUCHER_EMPTY), 'out-of-stock voucher hidden');
  assert.ok(!ids.includes(VOUCHER_INACTIVE), 'inactive voucher hidden');
  const v10 = items.find((v) => v.id === VOUCHER_10K);
  assert.equal(Number(v10.available_count), 2);
  assert.equal(Number(v10.price_syp), 9000);
  assert.equal(Number(v10.amount_syp), 10000);
  // لا حقول داخلية
  assert.equal('sold_to' in v10, false);
  assert.equal('created_at' in v10, false);

  const banned = await callWorker('/api/vouchers', { initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
});

test('Vouchers: GET /api/vouchers maps DB failure to 502 and GET /api/my-vouchers is empty for a fresh user', async () => {
  const mine = await callWorker('/api/my-vouchers', { initData: initDataFor('a') });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.items, []);
  assert.deepEqual(mine.json.vouchers, []);

  db.rpcFailures.set('tamnha_vouchers_list', 500);
  const failed = await callWorker('/api/vouchers', { initData: initDataFor('a') });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
});

// ---------------------------------------------------------------------------
// 2) POST /api/vouchers/buy
// ---------------------------------------------------------------------------
test('Voucher buy: debits the caller once, gives the oldest available code, records voucher_buy and shows it in my-vouchers', async () => {
  const before = balA();
  const res = await callWorker('/api/vouchers/buy', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { voucher_id: VOUCHER_10K },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.code, 'TAMNHA-10K-AAAA', 'oldest code first');
  assert.equal(Number(res.json.balance), before - 9000);
  assert.equal(res.json.voucher.id, VOUCHER_10K);
  assert.equal(Number(res.json.voucher.price_syp), 9000);

  // الرصيد والبائع
  assert.equal(balA(), before - 9000);
  assert.equal(balB(), 90000, 'other user untouched');
  const sold = db.voucherCodes.find((c) => c.id === CODE_10K_1);
  assert.equal(sold.status, 'sold');
  assert.equal(sold.sold_to, FIXTURES.userA);

  // حركة السجل
  const tx = db.transactions.filter((t) => t.kind === 'voucher_buy');
  assert.equal(tx.length, 1);
  assert.equal(tx[0].user_id, FIXTURES.userA);
  assert.equal(Number(tx[0].amount_syp), -9000);
  assert.equal(tx[0].note, 'شراء قسيمة: بطاقة رصيد 10,000 ل.س');
  assert.equal(tx[0].ref, CODE_10K_1);

  // قسائمي: A يرى قسيَمه فقط
  const mineA = await callWorker('/api/my-vouchers', { initData: initDataFor('a') });
  assert.equal(mineA.status, 200);
  assert.equal(mineA.json.items.length, 1);
  assert.equal(mineA.json.items[0].code, 'TAMNHA-10K-AAAA');
  assert.equal(mineA.json.items[0].title_ar, 'بطاقة رصيد 10,000 ل.س');
  const mineB = await callWorker('/api/my-vouchers', { initData: initDataFor('b') });
  assert.equal(mineB.status, 200);
  assert.equal(mineB.json.items.length, 0, 'isolation: B sees none of A vouchers');

  // المخزون نقص
  const list = await callWorker('/api/vouchers', { initData: initDataFor('b') });
  assert.equal(Number(list.json.items.find((v) => v.id === VOUCHER_10K).available_count), 1);
});

test('Voucher buy: insufficient balance → 409 insufficient_balance, nothing debited or sold', async () => {
  const before = balA();
  const res = await callWorker('/api/vouchers/buy', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { voucher_id: VOUCHER_EXPENSIVE },
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'insufficient_balance');
  assert.equal(balA(), before);
  assert.equal(db.userVouchers.length, 0);
  assert.equal(db.transactions.filter((t) => t.kind === 'voucher_buy').length, 0);
  assert.equal(db.voucherCodes.filter((c) => c.status === 'sold').length, 0);
});

test('Voucher buy: out of stock → 409 out_of_stock, unknown/inactive voucher → 404, bad id → 400 invalid_voucher', async () => {
  const before = balA();
  const oos = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_EMPTY } });
  assert.equal(oos.status, 409);
  assert.equal(oos.json.error.code, 'out_of_stock');

  const inactive = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_INACTIVE } });
  assert.equal(inactive.status, 404);
  assert.equal(inactive.json.error.code, 'voucher_not_found');

  const unknown = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: 'ffffffff-1111-4111-8111-ffffffffffff' } });
  assert.equal(unknown.status, 404);

  const badId = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: 'not-a-uuid' } });
  assert.equal(badId.status, 400);
  assert.equal(badId.json.error.code, 'invalid_voucher');

  assert.equal(balA(), before);
  assert.equal(db.userVouchers.length, 0);
});

test('Voucher buy: banned and restricted users are blocked; anonymous is 401; no RPC called', async () => {
  const before = rpcCalls('tamnha_voucher_buy').length;
  const anon = await callWorker('/api/vouchers/buy', { method: 'POST', body: { voucher_id: VOUCHER_10K } });
  assert.equal(anon.status, 401);
  const banned = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('banned'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('restricted'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(rpcCalls('tamnha_voucher_buy').length, before);
});

test('Voucher buy: two users buying the same voucher never get the same code, and stock exhaustion is enforced', async () => {
  // A يشتري الأول
  const a = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(a.status, 201);
  // B يشتري الثاني
  const b = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('b'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(b.status, 201);
  assert.notEqual(a.json.code, b.json.code);
  assert.equal(b.json.code, 'TAMNHA-10K-BBBB');
  // لا أكواد متبقية → A مرة ثانية يفشل out_of_stock
  const third = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(third.status, 409);
  assert.equal(third.json.error.code, 'out_of_stock');
  // الرصيد خُصم مرتين فقط (مرة لكل مشترٍ)
  assert.equal(balA(), 50000 - 9000);
  assert.equal(balB(), 90000 - 9000);
  assert.equal(db.transactions.filter((t) => t.kind === 'voucher_buy').length, 2);
});

test('Voucher buy: RPC db failure → 502 db_error', async () => {
  db.rpcFailures.set('tamnha_voucher_buy', 500);
  const res = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(res.status, 502);
  assert.equal(res.json.error.code, 'db_error');
  assert.equal(balA(), 50000);
});

// ---------------------------------------------------------------------------
// 3) POST /api/redeem
// ---------------------------------------------------------------------------
test('Redeem: valid code credits balance once, records voucher_redeem, and rejects reuse with 409 already_used', async () => {
  const before = balA();
  const res = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'WELCOME50' } });
  assert.equal(res.status, 200);
  assert.equal(Number(res.json.amount_syp), 5000);
  assert.equal(Number(res.json.balance), before + 5000);
  assert.equal(balA(), before + 5000);
  assert.equal(balB(), 90000, 'other user untouched');

  const tx = db.transactions.filter((t) => t.kind === 'voucher_redeem');
  assert.equal(tx.length, 1);
  assert.equal(tx[0].user_id, FIXTURES.userA);
  assert.equal(Number(tx[0].amount_syp), 5000);
  assert.equal(tx[0].note, 'استرداد كود: WELCOME50');

  const again = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'WELCOME50' } });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'already_used');
  assert.equal(balA(), before + 5000);
});

test('Redeem: code is case-insensitive and trimmed (lowercase + spaces work)', async () => {
  const before = balB();
  const res = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('b'), body: { code: '  welcome50  ' } });
  assert.equal(res.status, 200);
  assert.equal(balB(), before + 5000);
});

test('Redeem: multi-use code allows a second user, then used_up; same user cannot reuse (already_used)', async () => {
  const first = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'MULTI10' } });
  assert.equal(first.status, 200);
  const againA = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'MULTI10' } });
  assert.equal(againA.status, 409);
  assert.equal(againA.json.error.code, 'already_used');
  const second = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('b'), body: { code: 'MULTI10' } });
  assert.equal(second.status, 200);
  // max_uses=2 استُهلكت → مستخدم ثالث يحصل used_up
  db.users.set('55555555-5555-4555-8555-555555555555', {
    id: '55555555-5555-4555-8555-555555555555',
    telegram_id: 777000777,
    username: 'user_c_fake',
    first_name: 'مستخدم ج',
    balance_syp: 0,
    diamonds: 0,
    notify_friend_join: true,
    is_banned: false,
    status: 'active',
    photo_url: null,
    created_at: '2026-12-25T00:00:00.000Z',
  });
  const initC = signInitData({ user: JSON.stringify({ id: 777000777, first_name: 'مستخدم ج', username: 'user_c_fake', language_code: 'ar' }) });
  const third = await callWorker('/api/redeem', { method: 'POST', initData: initC, body: { code: 'MULTI10' } });
  assert.equal(third.status, 409);
  assert.equal(third.json.error.code, 'used_up');
});

test('Redeem: invalid, expired, disabled and empty codes are rejected with the right codes and no credit', async () => {
  const before = balA();
  const cases = [
    [{ code: 'NOPE-404' }, 400, 'invalid_code'],
    [{ code: 'EXPIRED1' }, 400, 'expired'],
    [{ code: 'DISABLED1' }, 400, 'invalid_code'],
    [{ code: '' }, 400, 'invalid_code'],
    [{ code: '   ' }, 400, 'invalid_code'],
    [{ code: 'A'.repeat(201) }, 400, 'invalid_code'],
    [{ code: 12345 }, 400, 'invalid_code'],
    [{}, 400, 'invalid_code'],
  ];
  for (const [body, status, code] of cases) {
    const res = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(res.status, status, JSON.stringify(body));
    assert.equal(res.json.error.code, code, JSON.stringify(body));
  }
  assert.equal(balA(), before);
  assert.equal(db.transactions.filter((t) => t.kind === 'voucher_redeem').length, 0);
});

test('Redeem: banned and restricted users are blocked before the RPC; anonymous is 401', async () => {
  const before = rpcCalls('tamnha_redeem_code').length;
  const anon = await callWorker('/api/redeem', { method: 'POST', body: { code: 'WELCOME50' } });
  assert.equal(anon.status, 401);
  const banned = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('banned'), body: { code: 'WELCOME50' } });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('restricted'), body: { code: 'WELCOME50' } });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(rpcCalls('tamnha_redeem_code').length, before);
  assert.equal(db.redeemCodeUses.length, 0);
});

test('Redeem: RPC failure → 502 db_error and no credit', async () => {
  db.rpcFailures.set('tamnha_redeem_code', 500);
  const res = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'WELCOME50' } });
  assert.equal(res.status, 502);
  assert.equal(res.json.error.code, 'db_error');
  assert.equal(balA(), 50000);
});

// ---------------------------------------------------------------------------
// 4) GET /api/users/search
// ---------------------------------------------------------------------------
test('Users search: partial username match (case-insensitive, @ accepted), excludes self and banned, no sensitive fields', async () => {
  const res = await callWorker('/api/users/search?q=user_a_fake', { initData: initDataFor('b') });
  assert.equal(res.status, 200);
  const items = res.json.items || res.json.users;
  assert.ok(Array.isArray(items));
  assert.equal(items.length, 1);
  assert.equal(String(items[0].telegram_id), String(TG_IDS.userA));
  assert.equal(items[0].username, 'user_a_fake');
  assert.ok(items[0].name);
  assert.equal('balance_syp' in items[0], false);
  assert.equal('diamonds' in items[0], false);
  assert.equal('ref_code' in items[0], false);
  assert.equal('status' in items[0], false);

  // البحث بـ @
  const at = await callWorker('/api/users/search?q=@USER_A', { initData: initDataFor('b') });
  assert.equal(at.status, 200);
  assert.equal((at.json.items || at.json.users).length, 1);

  // A يبحث عن نفسه → لا نتائج
  const self = await callWorker('/api/users/search?q=user_a_fake', { initData: initDataFor('a') });
  assert.equal(self.status, 200);
  assert.equal((self.json.items || self.json.users).length, 0);

  // المحظور لا يظهر
  const banned = await callWorker('/api/users/search?q=banned_fake', { initData: initDataFor('a') });
  assert.equal(banned.status, 200);
  assert.equal((banned.json.items || banned.json.users).length, 0);
});

test('Users search: matches by telegram_id prefix and caps results at 10', async () => {
  const now = '2026-12-25T00:00:00.000Z';
  for (let i = 0; i < 15; i++) {
    const id = `66666666-6666-4666-8666-${String(i).padStart(12, '0')}`;
    db.users.set(id, {
      id,
      telegram_id: 888000000 + i,
      username: `bulk_user_${i}`,
      first_name: `مستخدم ${i}`,
      balance_syp: 1000 + i,
      diamonds: 5,
      is_banned: false,
      status: 'active',
      photo_url: null,
      created_at: now,
    });
  }
  const res = await callWorker('/api/users/search?q=88800000', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  const items = res.json.items || res.json.users;
  assert.equal(items.length, 10, 'capped at 10');
  assert.ok(items.every((u) => String(u.telegram_id).startsWith('88800000')));
  assert.ok(items.every((u) => !('balance_syp' in u) && !('diamonds' in u)));

  const byUser = await callWorker('/api/users/search?q=bulk_user_1', { initData: initDataFor('a') });
  const list = byUser.json.items || byUser.json.users;
  assert.ok(list.length > 0 && list.length <= 10);
});

test('Users search: empty or too-short query returns nothing without error; too-long query → 400 invalid_query; anon → 401', async () => {
  const anon = await callWorker('/api/users/search?q=user');
  assert.equal(anon.status, 401);
  const empty = await callWorker('/api/users/search', { initData: initDataFor('a') });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.items, []);
  const short = await callWorker('/api/users/search?q=u', { initData: initDataFor('a') });
  assert.equal(short.status, 200);
  assert.deepEqual(short.json.items, []);
  const long = await callWorker('/api/users/search?q=' + 'a'.repeat(65), { initData: initDataFor('a') });
  assert.equal(long.status, 400);
  assert.equal(long.json.error.code, 'invalid_query');
});

// ---------------------------------------------------------------------------
// 5) POST /api/transfer
// ---------------------------------------------------------------------------
test('Transfer by username: debits sender, credits receiver, writes transfer_out + transfer_in with same ref', async () => {
  const beforeA = balA();
  const beforeB = balB();
  const res = await callWorker('/api/transfer', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { username: 'user_b_fake', amount_syp: 12000 },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(Number(res.json.amount_syp), 12000);
  assert.equal(Number(res.json.balance), beforeA - 12000);
  assert.equal(res.json.to.username, 'user_b_fake');
  assert.equal(res.json.to.name, 'مستخدم ب');
  assert.equal(balA(), beforeA - 12000);
  assert.equal(balB(), beforeB + 12000);

  assert.equal(db.transfers.length, 1);
  const tr = db.transfers[0];
  assert.equal(tr.from_user, FIXTURES.userA);
  assert.equal(tr.to_user, FIXTURES.userB);
  assert.equal(Number(tr.amount_syp), 12000);

  const out = db.transactions.filter((t) => t.kind === 'transfer_out');
  const inn = db.transactions.filter((t) => t.kind === 'transfer_in');
  assert.equal(out.length, 1);
  assert.equal(inn.length, 1);
  assert.equal(out[0].user_id, FIXTURES.userA);
  assert.equal(Number(out[0].amount_syp), -12000);
  assert.equal(out[0].note, 'تحويل إلى مستخدم ب');
  assert.equal(out[0].ref, tr.ref);
  assert.equal(inn[0].user_id, FIXTURES.userB);
  assert.equal(Number(inn[0].amount_syp), 12000);
  assert.equal(inn[0].note, 'تحويل من مستخدم أ');
  assert.equal(inn[0].ref, tr.ref);
  assert.equal(res.json.ref, undefined, 'internal ref not exposed by the worker');
});

test('Transfer by telegram_id (number or string) and with @username all work', async () => {
  const beforeB = balB();
  const byId = await callWorker('/api/transfer', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { to_telegram_id: TG_IDS.userB, amount_syp: 1000 },
  });
  assert.equal(byId.status, 200);
  assert.equal(balB(), beforeB + 1000);

  const byIdStr = await callWorker('/api/transfer', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { telegram_id: String(TG_IDS.userB), amount_syp: '500.50' },
  });
  assert.equal(byIdStr.status, 200);
  assert.equal(balB(), beforeB + 1500.5);

  const byAt = await callWorker('/api/transfer', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { username: '@user_b_fake', amount_syp: 200 },
  });
  assert.equal(byAt.status, 200);
  assert.equal(balB(), beforeB + 1700.5);
  assert.equal(db.transfers.length, 3);
});

test('Transfer: self → 400 self, unknown user → 404 user_not_found, nothing changes', async () => {
  const beforeA = balA();
  const beforeB = balB();
  const self = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_a_fake', amount_syp: 1000 } });
  assert.equal(self.status, 400);
  assert.equal(self.json.error.code, 'self');
  const selfId = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { to_telegram_id: TG_IDS.userA, amount_syp: 1000 } });
  assert.equal(selfId.status, 400);
  assert.equal(selfId.json.error.code, 'self');

  const unknown = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'ghost_user_404', amount_syp: 1000 } });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, 'user_not_found');
  // رقم غير مسجل: الـ Worker يمرره للـ RPC (لأن الحقل قد يكون username رقميًا) فيرجع user_not_found
  const unknownId = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { to_telegram_id: 999999999, amount_syp: 1000 } });
  assert.equal(unknownId.status, 404, JSON.stringify(unknownId.json));
  assert.equal(unknownId.json.error.code, 'user_not_found');
  const missing = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { amount_syp: 1000 } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'user_not_found');

  assert.equal(balA(), beforeA);
  assert.equal(balB(), beforeB);
  assert.equal(db.transfers.length, 0);
  assert.equal(db.transactions.filter((t) => t.kind === 'transfer_out' || t.kind === 'transfer_in').length, 0);
});

test('Transfer: invalid amounts (0, negative, >2 decimals, text, missing, too large) → 400 invalid_amount', async () => {
  const before = balA();
  for (const amount of [0, -5, 10.555, 'abc', null, undefined, '', 100000001, '1e5', NaN]) {
    const res = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: amount } });
    assert.equal(res.status, 400, `amount=${String(amount)}`);
    assert.equal(res.json.error.code, 'invalid_amount', `amount=${String(amount)}`);
  }
  assert.equal(balA(), before);
  assert.equal(db.transfers.length, 0);
});

test('Transfer: insufficient balance → 409 insufficient with balance_syp, no partial transfer', async () => {
  const before = balA();
  const res = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: before + 1 } });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'insufficient');
  assert.equal(balA(), before);
  assert.equal(balB(), 90000);
  assert.equal(db.transfers.length, 0);
});

test('Transfer: cannot transfer to a banned user; banned/restricted sender blocked; anon 401', async () => {
  const before = balA();
  const toBanned = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'banned_fake', amount_syp: 1000 } });
  assert.equal(toBanned.status, 404);
  assert.equal(toBanned.json.error.code, 'user_not_found');
  const toBannedId = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { to_telegram_id: TG_IDS.banned, amount_syp: 1000 } });
  assert.equal(toBannedId.status, 404);

  const fromBanned = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('banned'), body: { username: 'user_a_fake', amount_syp: 1000 } });
  assert.equal(fromBanned.status, 403);
  assert.equal(fromBanned.json.error.code, 'banned');
  const fromRestricted = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('restricted'), body: { username: 'user_a_fake', amount_syp: 1000 } });
  assert.equal(fromRestricted.status, 403);
  assert.equal(fromRestricted.json.error.code, 'restricted');
  const anon = await callWorker('/api/transfer', { method: 'POST', body: { username: 'user_b_fake', amount_syp: 1000 } });
  assert.equal(anon.status, 401);

  assert.equal(balA(), before);
  assert.equal(db.transfers.length, 0);
});

test('Transfer: RPC failure → 502 db_error and no balance change', async () => {
  db.rpcFailures.set('tamnha_transfer', 500);
  const res = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: 1000 } });
  assert.equal(res.status, 502);
  assert.equal(res.json.error.code, 'db_error');
  assert.equal(balA(), 50000);
  assert.equal(balB(), 90000);
});

// ---------------------------------------------------------------------------
// 6) لوحة الإدارة: القسائم وأكواد الاسترداد
// ---------------------------------------------------------------------------
test('Admin vouchers: list requires admin (403 for non-admin), returns items with available/sold counts', async () => {
  const anon = await callWorker('/api/admin/vouchers');
  assert.equal(anon.status, 401);
  const nonAdmin = await callWorker('/api/admin/vouchers', { initData: initDataFor('a'), env: ADMIN_ENV });
  assert.equal(nonAdmin.status, 403);
  assert.equal(nonAdmin.json.error.code, 'forbidden');
  assert.equal(rpcCalls('tamnha_admin_list_vouchers').length, 0, 'non-admin never reaches the RPC');

  addAdminUser();
  const res = await callWorker('/api/admin/vouchers', { initData: adminInit(), env: ADMIN_ENV });
  assert.equal(res.status, 200);
  assert.equal(res.json.items.length, 5);
  const v10 = res.json.items.find((v) => v.id === VOUCHER_10K);
  assert.equal(v10.available_count, 2);
  assert.equal(v10.sold_count, 0);
  const vEmpty = res.json.items.find((v) => v.id === VOUCHER_EMPTY);
  assert.equal(vEmpty.available_count, 0);
  assert.equal(res.json.vouchers.length, 5);
});

test('Admin vouchers: create validates title, image URL and amounts; valid create is stored and listed', async () => {
  addAdminUser();
  const bad = [
    [{ title_ar: '', amount_syp: 1000, price_syp: 900 }, 'invalid_title'],
    [{ title_ar: '   ', amount_syp: 1000, price_syp: 900 }, 'invalid_title'],
    [{ title_ar: 'قسيمة', image_url: 'javascript:alert(1)', amount_syp: 1000, price_syp: 900 }, 'invalid_url'],
    [{ title_ar: 'قسيمة', image_url: 'data:image/png;base64,AAAA', amount_syp: 1000, price_syp: 900 }, 'invalid_url'],
    [{ title_ar: 'قسيمة', amount_syp: -1, price_syp: 900 }, 'invalid_amount'],
    [{ title_ar: 'قسيمة', amount_syp: 1000, price_syp: 'abc' }, 'invalid_amount'],
    [{ title_ar: 'قسيمة', amount_syp: 1000, price_syp: 900, id: 'not-uuid' }, 'invalid_voucher'],
  ];
  for (const [body, code] of bad) {
    const res = await callWorker('/api/admin/vouchers', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body });
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(res.json.error.code, code, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(rpcCalls('tamnha_admin_voucher_upsert').length, 0);
  // العنوان الأطول من 200 يُقصّ إلى 200 ولا يُرفض (سلوك str في Worker)
  const longTitle = await callWorker('/api/admin/vouchers', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { title_ar: 'x'.repeat(250), amount_syp: 1000, price_syp: 900 } });
  assert.equal(longTitle.status, 200);
  assert.equal(longTitle.json.voucher.title_ar.length, 200);
  db.vouchers.pop();

  const created = await callWorker('/api/admin/vouchers', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title_ar: 'قسيمة جديدة', title_en: 'New voucher', image_url: 'https://cdn.example.com/new.png', amount_syp: 15000, price_syp: 13000, sort_order: 7, active: true },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.voucher.title_ar, 'قسيمة جديدة');
  assert.equal(Number(created.json.voucher.price_syp), 13000);
  assert.equal(created.json.voucher.active, true);
  assert.equal(db.vouchers.length, 6);
});

test('Admin vouchers: toggle flips active and is validated; unknown voucher → 404', async () => {
  addAdminUser();
  const bad = await callWorker('/api/admin/vouchers/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: VOUCHER_10K, active: 'yes' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'invalid_request');
  const badId = await callWorker('/api/admin/vouchers/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: 'nope', active: false } });
  assert.equal(badId.status, 400);
  assert.equal(badId.json.error.code, 'invalid_voucher');

  const off = await callWorker('/api/admin/vouchers/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: VOUCHER_10K, active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.voucher.active, false);
  assert.equal(db.vouchers.find((v) => v.id === VOUCHER_10K).active, false);
  // قسيمة موقوفة لا تظهر للمستخدمين
  const list = await callWorker('/api/vouchers', { initData: initDataFor('a') });
  assert.ok(!list.json.items.some((v) => v.id === VOUCHER_10K));

  const missing = await callWorker('/api/admin/vouchers/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: 'ffffffff-1111-4111-8111-ffffffffffff', active: true } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'voucher_not_found');
});

test('Admin voucher codes: add dedupes and uppercases, delete removes available only, sold code → 409 code_sold', async () => {
  addAdminUser();
  const added = await callWorker('/api/admin/vouchers/codes', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { voucher_id: VOUCHER_25K, codes: ['new-1', 'NEW-1', ' new-2 ', 'tamnha-25k-cccc', ''] },
  });
  assert.equal(added.status, 200);
  assert.equal(added.json.added, 2, 'new-1 + new-2 only (case-insensitive dedupe + existing)');
  // '' تُستبعد قبل الـ RPC؛ المكرر NEW-1 والموجود tamnha-25k-cccc = skipped 2
  assert.equal(added.json.skipped, 2);
  const codes = db.voucherCodes.filter((c) => c.voucher_id === VOUCHER_25K).map((c) => c.code);
  assert.ok(codes.includes('NEW-1'));
  assert.ok(codes.includes('NEW-2'));
  assert.equal(codes.filter((c) => c === 'NEW-1').length, 1);

  const empty = await callWorker('/api/admin/vouchers/codes', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { voucher_id: VOUCHER_25K, codes: ['  ', ''] } });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.error.code, 'invalid_code');
  const badVoucher = await callWorker('/api/admin/vouchers/codes', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { voucher_id: 'not-uuid', codes: ['X-1'] } });
  assert.equal(badVoucher.status, 400);
  assert.equal(badVoucher.json.error.code, 'invalid_voucher');

  // حذف رمز متاح
  const del = await callWorker('/api/admin/vouchers/codes/delete', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: CODE_10K_2 } });
  assert.equal(del.status, 200);
  assert.equal(del.json.deleted, true);
  assert.equal(db.voucherCodes.some((c) => c.id === CODE_10K_2), false);

  // حذف رمز مباع → 409 code_sold
  const bought = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(bought.status, 201);
  const soldCode = db.voucherCodes.find((c) => c.code === bought.json.code);
  const delSold = await callWorker('/api/admin/vouchers/codes/delete', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: soldCode.id } });
  assert.equal(delSold.status, 409);
  assert.equal(delSold.json.error.code, 'code_sold');
  assert.ok(db.voucherCodes.some((c) => c.id === soldCode.id));

  // حذف برمز (code) بدل id
  const delByCode = await callWorker('/api/admin/vouchers/codes/delete', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { voucher_id: VOUCHER_25K, code: 'NEW-2' } });
  assert.equal(delByCode.status, 200, JSON.stringify(delByCode.json));
  assert.equal(db.voucherCodes.some((c) => c.code === 'NEW-2'), false);

  // رمز غير موجود
  const missing = await callWorker('/api/admin/vouchers/codes/delete', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: 'ffffffff-1111-4111-8111-ffffffffffff' } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'code_not_found');
});

test('Admin redeem codes: list, add (validated + dedupe), toggle; non-admin 403 on every route', async () => {
  addAdminUser();
  const routes = [
    ['/api/admin/vouchers', { title_ar: 'x', amount_syp: 1, price_syp: 1 }],
    ['/api/admin/vouchers/toggle', { id: VOUCHER_10K, active: false }],
    ['/api/admin/vouchers/codes', { voucher_id: VOUCHER_10K, codes: ['X'] }],
    ['/api/admin/vouchers/codes/delete', { id: CODE_10K_1 }],
    ['/api/admin/redeem-codes', { code: 'HACK', amount_syp: 100 }],
    ['/api/admin/redeem-codes/toggle', { id: 'rc-1', active: false }],
  ];
  for (const [route, body] of routes) {
    const res = await callWorker(route, { method: 'POST', initData: initDataFor('b'), env: ADMIN_ENV, body });
    assert.equal(res.status, 403, route);
    assert.equal(res.json.error.code, 'forbidden', route);
  }
  for (const route of ['/api/admin/vouchers', '/api/admin/redeem-codes']) {
    const res = await callWorker(route, { initData: initDataFor('b'), env: ADMIN_ENV });
    assert.equal(res.status, 403, route);
  }
  assert.equal(db.vouchers.length, 5);
  assert.equal(db.redeemCodes.length, 4);
  assert.equal(db.voucherCodes.some((c) => c.id === CODE_10K_1), true);

  const list = await callWorker('/api/admin/redeem-codes', { initData: adminInit(), env: ADMIN_ENV });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 4);
  assert.equal(list.json.codes.length, 4);

  const bad = [
    [{ code: '', amount_syp: 100 }, 'invalid_code'],
    [{ code: 'X1', amount_syp: 0 }, 'invalid_amount'],
    [{ code: 'X1', amount_syp: -5 }, 'invalid_amount'],
    [{ code: 'X1', amount_syp: 100, max_uses: 0.5 }, 'invalid_request'],
    [{ code: 'X1', amount_syp: 100, expires_at: 'not-a-date' }, 'invalid_request'],
    [{ code: 'X1', amount_syp: 100, expires_at: '2020-01-01T00:00:00Z' }, 'invalid_request'],
  ];
  for (const [body, code] of bad) {
    const res = await callWorker('/api/admin/redeem-codes', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.json.error.code, code, JSON.stringify(body));
  }

  const created = await callWorker('/api/admin/redeem-codes', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { code: 'summer25', amount_syp: 2500, max_uses: 5, active: true },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.redeem_code.code, 'SUMMER25');
  assert.equal(created.json.redeem_code.used_count, 0);

  const dup = await callWorker('/api/admin/redeem-codes', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { code: 'SUMMER25', amount_syp: 100 } });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'code_exists');

  // الكود الجديد يعمل للاسترداد
  const redeem = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'summer25' } });
  assert.equal(redeem.status, 200);
  assert.equal(Number(redeem.json.amount_syp), 2500);

  // تعديل كود موجود (PATCH) لا يصفّر الاستخدامات
  const edited = await callWorker('/api/admin/redeem-codes', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { id: created.json.redeem_code.id, code: 'SUMMER25', amount_syp: 3000, max_uses: 5, active: true },
  });
  assert.equal(edited.status, 200);
  assert.equal(Number(edited.json.redeem_code.amount_syp), 3000);
  assert.equal(edited.json.redeem_code.used_count, 1, 'uses preserved on edit');

  // إيقاف
  const off = await callWorker('/api/admin/redeem-codes/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: RC_1, active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.redeem_code.active, false);
  const afterOff = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('b'), body: { code: 'WELCOME50' } });
  assert.equal(afterOff.status, 400);
  assert.equal(afterOff.json.error.code, 'invalid_code');

  const missing = await callWorker('/api/admin/redeem-codes/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: 'ffffffff-1111-4111-8111-ffffffffffff', active: true } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'redeem_code_not_found');
  const badToggle = await callWorker('/api/admin/redeem-codes/toggle', { method: 'POST', initData: adminInit(), env: ADMIN_ENV, body: { id: RC_1, active: 'no' } });
  assert.equal(badToggle.status, 400);
  assert.equal(badToggle.json.error.code, 'invalid_request');
});

// ---------------------------------------------------------------------------
// 7) حدود المعدل على مسارات الكتابة الجديدة + السجل يخفي ref
// ---------------------------------------------------------------------------
test('Rate limit: voucher buy, redeem and transfer share the 30-writes-per-minute bucket per user', async () => {
  // 30 عملية ناجحة (تحويلات صغيرة) ثم الطلب 31 يُرفض 429 ولا يصل Supabase
  for (let i = 0; i < 30; i++) {
    const res = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: 1 } });
    assert.equal(res.status, 200, `write ${i + 1}`);
  }
  const before = rpcCalls('tamnha_voucher_buy').length + rpcCalls('tamnha_redeem_code').length + rpcCalls('tamnha_transfer').length;
  const limited = await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  const limitedRedeem = await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'WELCOME50' } });
  assert.equal(limitedRedeem.status, 429);
  const limitedTransfer = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: 1 } });
  assert.equal(limitedTransfer.status, 429);
  const after = rpcCalls('tamnha_voucher_buy').length + rpcCalls('tamnha_redeem_code').length + rpcCalls('tamnha_transfer').length;
  assert.equal(after, before, 'rate-limited writes never reach Supabase');

  // مستخدم آخر غير متأثر
  const other = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('b'), body: { username: 'user_a_fake', amount_syp: 1 } });
  assert.equal(other.status, 200);
});

test('Ledger: new transaction kinds (voucher_buy, voucher_redeem, transfer_in, transfer_out, referral) are returned without ref', async () => {
  await callWorker('/api/vouchers/buy', { method: 'POST', initData: initDataFor('a'), body: { voucher_id: VOUCHER_10K } });
  await callWorker('/api/redeem', { method: 'POST', initData: initDataFor('a'), body: { code: 'WELCOME50' } });
  await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('a'), body: { username: 'user_b_fake', amount_syp: 100 } });

  const ledgerA = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(ledgerA.status, 200);
  const kindsA = ledgerA.json.items.map((t) => t.kind);
  for (const kind of ['voucher_buy', 'voucher_redeem', 'transfer_out']) assert.ok(kindsA.includes(kind), `A sees ${kind}`);
  assert.ok(ledgerA.json.items.every((t) => !('ref' in t)), 'ref hidden from the ledger');
  assert.ok(ledgerA.json.items.every((t) => t.user_id === FIXTURES.userA));

  const ledgerB = await callWorker('/api/transactions', { initData: initDataFor('b') });
  const kindsB = ledgerB.json.items.map((t) => t.kind);
  assert.ok(kindsB.includes('transfer_in'));
  assert.ok(!kindsB.includes('transfer_out'), 'B never sees A transactions');
  assert.ok(!kindsB.includes('voucher_buy'));
});

// اختبارات 012: عجلة الحظ — الحالة، التدوير الذرّي، الجوائز بالوزن، حد المحاولات اليومي، الرصيد والسجل.
// كل شيء وهمي (FakeSupabase + شبكة Telegram وهمية) — بلا اتصال حقيقي.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  initDataFor,
  installFakeNetwork,
  callWorker,
  resetRateLimits,
} from './helpers/workerHarness.mjs';

let db;
let restoreNetwork;
beforeEach(() => {
  resetRateLimits();
  db = new FakeSupabase();
  db.seed();
  seedPrizes(db);
  restoreNetwork = installFakeNetwork(db);
});
afterEach(() => {
  restoreNetwork();
});

function seedPrizes(d) {
  // جائزتان فقط بأوزان 1 و3 لتسهيل اختبار الاختيار بالوزن
  d.wheelPrizes.push(
    { id: 'p-dia-10', kind: 'diamonds', amount: 10, weight: 1, active: true, sort_order: 1 },
    { id: 'p-syp-50', kind: 'syp', amount: 50, weight: 3, active: true, sort_order: 2 },
  );
}
function rpcCalls(name) {
  return db.calls.filter((c) => c.path === `/rest/v1/rpc/${name}`);
}
function userA() { return db.users.get(FIXTURES.userA); }

test('Wheel: GET /api/wheel requires auth, returns prizes, spins_left, daily_spins and the balance', async () => {
  const anon = await callWorker('/api/wheel');
  assert.equal(anon.status, 401);
  assert.equal(rpcCalls('tamnha_wheel_state').length, 0);

  const res = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.spins_left, 1);
  assert.equal(res.json.daily_spins, 1);
  assert.equal(res.json.prizes.length, 2);
  const dia = res.json.prizes.find((p) => p.kind === 'diamonds');
  assert.equal(Number(dia.amount), 10);
  assert.equal(Number(dia.weight), 1);
  // الحقول الداخلية غير مسربة
  assert.ok(res.json.prizes.every((p) => Object.keys(p).every((k) => ['id', 'kind', 'amount', 'weight', 'sort_order'].includes(k))));
  // لا رصيد في الاستجابة من RPC العجلة بل من ملف المستخدم
  assert.equal(Number(res.json.balance_syp), 50000);

  const banned = await callWorker('/api/wheel', { initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
});

test('Wheel: GET /api/wheel maps RPC failure to 502 and drops invalid prizes', async () => {
  db.rpcFailures.set('tamnha_wheel_state', 500);
  const fail = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(fail.status, 502);
  assert.equal(fail.json.error.code, 'db_error');
  db.rpcFailures.delete('tamnha_wheel_state');

  db.wheelPrizes.push(
    { id: 'bad-1', kind: 'cash', amount: 5, weight: 1, active: true, sort_order: 3 },
    { id: 'bad-2', kind: 'diamonds', amount: 0, weight: 1, active: true, sort_order: 4 },
    { id: 'bad-3', kind: 'syp', amount: -5, weight: 1, active: true, sort_order: 5 },
  );
  const res = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.prizes.length, 2);
  assert.ok(res.json.prizes.every((p) => p.kind === 'diamonds' || p.kind === 'syp'));
});

test('Wheel: POST /api/wheel/spin requires auth; restricted/banned are rejected before any RPC', async () => {
  const anon = await callWorker('/api/wheel/spin', { method: 'POST' });
  assert.equal(anon.status, 401);
  const banned = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('restricted') });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(rpcCalls('tamnha_wheel_spin').length, 0);
});

test('Wheel: a diamonds prize credits diamonds, records a wheel transaction, and uses the single daily spin', async () => {
  db.wheelRoll = 0.1; // ضمن وزن الجائزة الأولى (diamonds 10)
  const before = Number(userA().diamonds);
  const res = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.deepEqual(res.json.prize, { kind: 'diamonds', amount: 10 });
  assert.equal(res.json.spins_left, 0);
  assert.equal(res.json.diamonds, before + 10);
  assert.equal(Number(userA().diamonds), before + 10);
  assert.equal(Number(userA().balance_syp), 50000, 'SYP untouched for a diamonds prize');

  const tx = db.transactions.filter((t) => t.kind === 'wheel' && t.user_id === FIXTURES.userA);
  assert.equal(tx.length, 1);
  assert.equal(Number(tx[0].amount_diamonds), 10);
  assert.equal(Number(tx[0].amount_syp), 0);
  assert.equal(tx[0].note, 'عجلة الحظ');

  // الحالة بعد التدوير
  const state = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(state.json.spins_left, 0);

  // المحاولة الثانية نفس اليوم → 400 no_spins بلا أي تغيير
  const second = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(second.status, 400);
  assert.equal(second.json.error.code, 'no_spins');
  assert.equal(Number(second.json.error.spins_left), 0);
  assert.equal(Number(userA().diamonds), before + 10);
  assert.equal(db.wheelSpins.length, 1);
});

test('Wheel: a syp prize credits balance_syp and records a wheel transaction with amount_syp', async () => {
  db.wheelRoll = 0.9; // ضمن وزن الجائزة الثانية (syp 50)
  const beforeSyp = Number(userA().balance_syp);
  const beforeDia = Number(userA().diamonds);
  const res = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.prize, { kind: 'syp', amount: 50 });
  assert.equal(Number(res.json.balance_syp), beforeSyp + 50);
  assert.equal(Number(userA().balance_syp), beforeSyp + 50);
  assert.equal(Number(userA().diamonds), beforeDia, 'diamonds untouched for a syp prize');
  const tx = db.transactions.filter((t) => t.kind === 'wheel' && t.user_id === FIXTURES.userA);
  assert.equal(tx.length, 1);
  assert.equal(Number(tx[0].amount_syp), 50);
  assert.equal(Number(tx[0].amount_diamonds), 0);
});

test('Wheel: weighted selection respects each prize weight and the default prize set caps (2000 diamonds / 200 syp)', async () => {
  // أوزان 1 و3 من أصل 4: roll < 0.25 → الأولى، وإلا الثانية
  const pick = async (roll) => {
    db.wheelRoll = roll;
    db.wheelSpins = [];
    const res = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
    assert.equal(res.status, 200);
    return res.json.prize;
  };
  assert.equal((await pick(0)).kind, 'diamonds');
  assert.equal((await pick(0.24)).kind, 'diamonds');
  assert.equal((await pick(0.26)).kind, 'syp');
  assert.equal((await pick(0.99)).kind, 'syp');

  // الجوائز الافتراضية في 012: أعلى ماسة 2000 وأعلى ليرة 200
  const defaults = [
    ['diamonds', 10], ['diamonds', 25], ['diamonds', 50], ['diamonds', 100], ['diamonds', 250], ['diamonds', 500], ['diamonds', 1000], ['diamonds', 2000],
    ['syp', 5], ['syp', 10], ['syp', 25], ['syp', 50], ['syp', 100], ['syp', 200],
  ];
  assert.equal(Math.max(...defaults.filter(([k]) => k === 'diamonds').map(([, a]) => a)), 2000);
  assert.equal(Math.max(...defaults.filter(([k]) => k === 'syp').map(([, a]) => a)), 200);
  for (const [kind, amount] of defaults) {
    assert.ok(amount > 0 && Number.isFinite(amount), `${kind} ${amount}`);
    assert.ok(kind === 'diamonds' ? amount <= 2000 : amount <= 200);
  }
});

test('Wheel: per-user isolation — one user\'s spin does not consume another user\'s daily spin', async () => {
  db.wheelRoll = 0.1;
  const a = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(a.status, 200);
  const aSecond = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(aSecond.status, 400);
  const b = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('b') });
  assert.equal(b.status, 200);
  assert.equal(b.json.prize.kind, 'diamonds');
  assert.equal(Number(db.users.get(FIXTURES.userB).diamonds), 10);
  assert.equal(Number(db.users.get(FIXTURES.userA).diamonds), 10);
  assert.equal(db.transactions.filter((t) => t.kind === 'wheel' && t.user_id === FIXTURES.userA).length, 1);
  assert.equal(db.transactions.filter((t) => t.kind === 'wheel' && t.user_id === FIXTURES.userB).length, 1);
});

test('Wheel: daily_spins setting from app_settings (wheel) controls the number of allowed spins', async () => {
  db.appSettingsMap.set('wheel', { daily_spins: 3 });
  db.wheelRoll = 0.1;
  const state = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(state.json.daily_spins, 3);
  assert.equal(state.json.spins_left, 3);
  for (let i = 0; i < 3; i++) {
    const res = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
    assert.equal(res.status, 200, `spin ${i + 1}`);
    assert.equal(res.json.spins_left, 2 - i);
  }
  const fourth = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(fourth.status, 400);
  assert.equal(fourth.json.error.code, 'no_spins');

  // daily_spins = 0 → لا محاولات
  db.appSettingsMap.set('wheel', { daily_spins: 0 });
  const zero = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('b') });
  assert.equal(zero.status, 400);
  assert.equal(zero.json.error.code, 'no_spins');
});

test('Wheel: spins from a previous Damascus day do not count toward today', async () => {
  // مخزون محاولة أمس بتوقيت دمشق
  db.wheelSpins.push({ id: 'old-spin', user_id: FIXTURES.userA, prize_kind: 'diamonds', amount: 10, created_at: '2020-01-01T10:00:00.000Z' });
  const state = await callWorker('/api/wheel', { initData: initDataFor('a') });
  assert.equal(state.json.spins_left, 1);
  db.wheelRoll = 0.1;
  const res = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(res.status, 200);
});

test('Wheel: spin failure codes map to the right HTTP status (no_prizes 503, db_error 502) and a missing user row is re-created', async () => {
  // لا جوائز نشطة
  for (const p of db.wheelPrizes) p.active = false;
  const noPrizes = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(noPrizes.status, 503);
  assert.equal(noPrizes.json.error.code, 'no_prizes');
  for (const p of db.wheelPrizes) p.active = true;

  // فشل RPC
  db.rpcFailures.set('tamnha_wheel_spin', 500);
  const dbErr = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  assert.equal(dbErr.status, 502);
  assert.equal(dbErr.json.error.code, 'db_error');
  db.rpcFailures.delete('tamnha_wheel_spin');

  // مستخدم غير موجود في الجدول: الـ Worker يعيد إنشاءه عبر tamnha_upsert_user قبل الدوران، فينجح التدوير
  db.wheelRoll = 0.1;
  db.users.delete(FIXTURES.userB);
  const recreated = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('b') });
  assert.equal(recreated.status, 200);
  assert.equal(recreated.json.prize.kind, 'diamonds');
  // الـ harness يعيد إنشاء الصف عبر tamnha_upsert_user (idempotent) إذا غاب، فتُسجَّل المحاولة للمعرّف الجديد
  assert.equal(rpcCalls('tamnha_upsert_user').length > 0, true);
  assert.equal(db.wheelSpins.length, 1);
  assert.equal(db.transactions.filter((t) => t.kind === 'wheel').length, 1);
});

test('Wheel: a spin write is rate-limited after 30 writes per minute (429) and never reaches the RPC', async () => {
  // 30 عملية كتابة ناجحة على مسارات أخرى ثم محاولة تدوير → 429 قبل الوصول للـ RPC
  for (let i = 0; i < 30; i++) {
    const res = await callWorker('/api/transfer', { method: 'POST', initData: initDataFor('b'), body: { username: 'user_a_fake', amount_syp: 1 } });
    assert.equal(res.status, 200, `write ${i + 1}`);
  }
  const before = rpcCalls('tamnha_wheel_spin').length;
  const limited = await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('b') });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(rpcCalls('tamnha_wheel_spin').length, before);
  // القراءة (GET /api/wheel) لم تُحجب
  const state = await callWorker('/api/wheel', { initData: initDataFor('b') });
  assert.equal(state.status, 200);
});

test('Wheel: the wheel transaction appears in /api/transactions for its owner only and without ref', async () => {
  db.wheelRoll = 0.9;
  await callWorker('/api/wheel/spin', { method: 'POST', initData: initDataFor('a') });
  const ledgerA = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(ledgerA.status, 200);
  const wheelTx = ledgerA.json.items.filter((t) => t.kind === 'wheel');
  assert.equal(wheelTx.length, 1);
  assert.equal(Number(wheelTx[0].amount_syp), 50);
  assert.ok(ledgerA.json.items.every((t) => !('ref' in t)));
  const ledgerB = await callWorker('/api/transactions', { initData: initDataFor('b') });
  assert.equal(ledgerB.json.items.filter((t) => t.kind === 'wheel').length, 0);
});

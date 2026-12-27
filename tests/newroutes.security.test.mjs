// اختبارات المسارات الجديدة: settings، الإحالة والإشعار، withdraw-methods، إيداع الماسات بالنجوم، وwebhook الدفع.
// كل شيء وهمي (FakeSupabase + شبكة Telegram وهمية داخل workerHarness) — بلا أي اتصال حقيقي.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  TG_IDS,
  REF_TG_IDS,
  initDataFor,
  installFakeNetwork,
  callWorker,
  signInitData,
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

function signAs(tgId, fields = {}) {
  return signInitData({
    user: JSON.stringify({
      id: tgId,
      first_name: `ضيف ${tgId}`,
      last_name: '',
      username: `guest_${tgId}`,
      language_code: 'ar',
      photo_url: '',
    }),
    ...fields,
  });
}

function rpcCalls(name) {
  return db.calls.filter((c) => c.path === `/rest/v1/rpc/${name}`);
}

function userPatchCalls() {
  return db.calls.filter((c) => c.path === '/rest/v1/users' && c.method === 'PATCH');
}

// ---------------------------------------------------------------------------
// 1) POST /api/settings
// ---------------------------------------------------------------------------
test('Settings: requires auth, blocks banned and restricted, and never touches Supabase for them', async () => {
  const anon = await callWorker('/api/settings', { method: 'POST', body: { notify_friend_join: false } });
  assert.equal(anon.status, 401);
  assert.equal(anon.json.error.code, 'unauthorized');

  const banned = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('banned'),
    body: { notify_friend_join: false },
  });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');

  const restricted = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('restricted'),
    body: { notify_friend_join: false },
  });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');

  assert.equal(userPatchCalls().length, 0, 'no PATCH for rejected requests');
  assert.equal(db.users.get(FIXTURES.bannedUser).notify_friend_join, true);
  assert.equal(db.users.get(FIXTURES.restrictedUser).notify_friend_join, true);
});

test('Settings: rejects every non-boolean notify_friend_join with 400 invalid_settings and no PATCH', async () => {
  const badValues = ['true', 'false', 1, 0, null, undefined, [], [true], {}, { value: true }, '', 'yes'];
  for (const value of badValues) {
    const body = value === undefined ? {} : { notify_friend_join: value };
    const res = await callWorker('/api/settings', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(res.status, 400, `value=${JSON.stringify(value)}`);
    assert.equal(res.json.error.code, 'invalid_settings', `value=${JSON.stringify(value)}`);
  }
  // جسم غير JSON أو مصفوفة → invalid_json
  for (const raw of ['{bad json', '', '[]', '"str"', 'null']) {
    const res = await callWorker('/api/settings', { method: 'POST', initData: initDataFor('a'), body: raw });
    assert.equal(res.status, 400, `raw=${raw}`);
    assert.equal(res.json.error.code, 'invalid_json', `raw=${raw}`);
  }
  assert.equal(userPatchCalls().length, 0);
  assert.equal(db.users.get(FIXTURES.userA).notify_friend_join, true);
});

test('Settings: updates only the caller row, ignores forged ids/balance, and is reflected in /api/me', async () => {
  const before = await callWorker('/api/me', { initData: initDataFor('a') });
  assert.equal(before.json.profile.notify_friend_join, true, '/api/me exposes notify_friend_join');

  const res = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('a'),
    body: {
      notify_friend_join: false,
      user_id: FIXTURES.userB,
      id: FIXTURES.userB,
      telegram_id: TG_IDS.userB,
      balance_syp: 999999,
      is_banned: false,
      status: 'active',
      diamonds: 5000,
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.profile.id, FIXTURES.userA);
  assert.equal(res.json.profile.notify_friend_join, false);
  assert.equal(res.json.profile.balance_syp, 50000, 'balance cannot be changed through settings');

  const patches = userPatchCalls();
  assert.equal(patches.length, 1);
  assert.match(patches[0].query, new RegExp(`id=eq\\.${FIXTURES.userA}`));
  assert.deepEqual(patches[0].body, { notify_friend_join: false }, 'only notify_friend_join is sent');

  const rowA = db.users.get(FIXTURES.userA);
  const rowB = db.users.get(FIXTURES.userB);
  assert.equal(rowA.notify_friend_join, false);
  assert.equal(rowA.balance_syp, 50000);
  assert.equal(rowB.notify_friend_join, true, 'user B is untouched');
  assert.equal(rowB.balance_syp, 90000);
  assert.equal(rowB.diamonds, 0);

  const after = await callWorker('/api/me', { initData: initDataFor('a') });
  assert.equal(after.json.profile.notify_friend_join, false);
  const meB = await callWorker('/api/me', { initData: initDataFor('b') });
  assert.equal(meB.json.profile.notify_friend_join, true);

  // إعادة التشغيل true تعمل أيضًا
  const back = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { notify_friend_join: true },
  });
  assert.equal(back.status, 200);
  assert.equal(back.json.profile.notify_friend_join, true);
  assert.equal(db.users.get(FIXTURES.userA).notify_friend_join, true);
});

test('Settings: returns 502 db_error when the database fails or returns no row', async () => {
  db.rpcFailures.clear();
  // فشل HTTP من PATCH
  const origHandle = db.handle.bind(db);
  db.handle = async (url, init = {}) => {
    if (url.pathname === '/rest/v1/users' && (init.method || '').toUpperCase() === 'PATCH') {
      db.recordCall(url, init);
      return new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    return origHandle(url, init);
  };
  const failed = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { notify_friend_join: false },
  });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.error.code, 'db_error');
  assert.equal(db.users.get(FIXTURES.userA).notify_friend_join, true);

  // نجاح HTTP بلا صف مُحدَّث
  db.handle = async (url, init = {}) => {
    if (url.pathname === '/rest/v1/users' && (init.method || '').toUpperCase() === 'PATCH') {
      db.recordCall(url, init);
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return origHandle(url, init);
  };
  const empty = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { notify_friend_join: false },
  });
  assert.equal(empty.status, 502);
  assert.equal(empty.json.error.code, 'db_error');
});

test('Settings: write rate limit returns 429 with Retry-After after 30 writes', async () => {
  for (let i = 0; i < 30; i++) {
    const res = await callWorker('/api/settings', {
      method: 'POST',
      initData: initDataFor('a'),
      body: { notify_friend_join: i % 2 === 0 ? false : true },
    });
    assert.equal(res.status, 200, `write #${i + 1}`);
  }
  const limited = await callWorker('/api/settings', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { notify_friend_join: false },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error.code, 'rate_limited');
  assert.equal(limited.response.headers.get('Retry-After'), '60');
  assert.equal(userPatchCalls().length, 30, 'the 31st write never reaches Supabase');
});

// ---------------------------------------------------------------------------
// 2) الإحالة والإشعار
// ---------------------------------------------------------------------------
test('Referral: first login via an invite records the referral and notifies the referrer once', async () => {
  const init = signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) });
  const res = await callWorker('/api/me', { initData: init });
  assert.equal(res.status, 200);
  assert.equal(res.json.profile.telegram_id, REF_TG_IDS.friend1);

  const upserts = rpcCalls('tamnha_upsert_user');
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].body.p_ref, String(TG_IDS.userA));
  assert.equal(db.referrals.length, 1);
  assert.equal(db.referrals[0].referrer_id, FIXTURES.userA);
  assert.equal(db.referrals[0].referred_id, res.json.profile.id);
  assert.equal(Number(db.referrals[0].ref), TG_IDS.userA);

  const sent = db.telegramCalls.filter((c) => c.method === 'sendMessage');
  assert.equal(sent.length, 1, 'exactly one notification');
  assert.equal(sent[0].payload.chat_id, TG_IDS.userA);
  assert.equal(sent[0].payload.text, 'مستخدم أ، دخل صديق جديد عبر رابطك: +20 ماسة.');

  // لا يُسرَّب توكن البوت في أي استدعاء مسجَّل
  assert.equal(JSON.stringify(db.telegramCalls).includes(TEST_ENV.TELEGRAM_BOT_TOKEN), false);

  // تسجيل دخول ثانٍ لنفس المستخدم: لا إحالة جديدة ولا إشعار ثانٍ
  const second = await callWorker('/api/me', { initData: init });
  assert.equal(second.status, 200);
  assert.equal(second.json.profile.id, res.json.profile.id);
  assert.equal(db.referrals.length, 1);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 1);
});

test('Referral: /api/auth/telegram records the referral and notifies the referrer as well', async () => {
  const init = signAs(REF_TG_IDS.friend2, { start_param: String(TG_IDS.userB) });
  const res = await callWorker('/api/auth/telegram', { method: 'POST', body: { init_data: init } });
  assert.equal(res.status, 200);
  assert.equal(res.json.user.telegram_id, REF_TG_IDS.friend2);
  assert.equal(db.referrals.length, 1);
  assert.equal(db.referrals[0].referrer_id, FIXTURES.userB);
  const sent = db.telegramCalls.filter((c) => c.method === 'sendMessage');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.chat_id, TG_IDS.userB);
  assert.equal(sent[0].payload.text, 'مستخدم ب، دخل صديق جديد عبر رابطك: +20 ماسة.');
});

test('Referral: no notification when the referrer disabled notify_friend_join, but the referral is still recorded', async () => {
  db.users.get(FIXTURES.userA).notify_friend_join = false;
  const res = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) }),
  });
  assert.equal(res.status, 200);
  assert.equal(db.referrals.length, 1, 'referral is still recorded');
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0, 'no notification when preference is off');
});

test('Referral: self-referral, unknown referrer, non-numeric ref, and non-new logins never notify', async () => {
  // إحالة ذاتية
  const self = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend1, { start_param: String(REF_TG_IDS.friend1) }),
  });
  assert.equal(self.status, 200);
  assert.equal(db.referrals.length, 0, 'self-referral is not recorded');
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0);

  // مُحيل غير موجود
  const unknown = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend2, { start_param: '999999999' }),
  });
  assert.equal(unknown.status, 200);
  assert.equal(db.referrals.length, 0);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0);

  // ref غير رقمي يُتجاهل ولا يصل RPC
  const nonNumeric = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend3, { start_param: 'abc123' }),
  });
  assert.equal(nonNumeric.status, 200);
  const lastUpsert = rpcCalls('tamnha_upsert_user').at(-1);
  assert.equal(lastUpsert.body.p_ref, null);
  assert.equal(db.referrals.length, 0);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0);

  // مستخدم موجود (ليس جديدًا) مع start_param لمُحيل موجود: لا تسجيل ولا إشعار
  const existing = await callWorker('/api/me', {
    initData: signAs(TG_IDS.userB, { start_param: String(TG_IDS.userA) }),
  });
  assert.equal(existing.status, 200);
  assert.equal(db.referrals.length, 0, 'existing users are not attributed');
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0);
});

test('Referral: a failing Telegram sendMessage never breaks login and no notification is retried on next login', async () => {
  db.telegramPlan.sendMessage = 'throw';
  const init = signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) });
  const res = await callWorker('/api/me', { initData: init });
  assert.equal(res.status, 200, 'login still succeeds when Telegram is unreachable');
  assert.equal(res.json.profile.telegram_id, REF_TG_IDS.friend1);
  assert.equal(db.referrals.length, 1);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 1);

  // ok:false من تيليجرام أيضًا لا يكسر الدخول
  db.telegramPlan.sendMessage = { ok: false, description: 'Forbidden: bot was blocked by the user' };
  const res2 = await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend2, { start_param: String(TG_IDS.userB) }) });
  assert.equal(res2.status, 200);
  assert.equal(db.referrals.length, 2);

  // إعادة الدخول للضيف الأول: لا إرسال جديد
  const again = await callWorker('/api/me', { initData: init });
  assert.equal(again.status, 200);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 2, 'one attempt per new user only');
});

test('Referral: username_conflict retry records the referral once and sends one notification', async () => {
  db.takenUsernames.add(`guest_${REF_TG_IDS.friend1}`);
  const res = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) }),
  });
  assert.equal(res.status, 200);
  const upserts = rpcCalls('tamnha_upsert_user');
  assert.equal(upserts.length, 2, 'first attempt conflicts, second without username');
  assert.equal(upserts[1].body.p_username, '');
  assert.equal(upserts[1].body.p_ref, String(TG_IDS.userA));
  assert.equal(db.referrals.length, 1);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 1);
});

test('Referral: notification omits the name prefix when the referrer has no first name', async () => {
  db.users.get(FIXTURES.userA).first_name = '   ';
  const res = await callWorker('/api/me', {
    initData: signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) }),
  });
  assert.equal(res.status, 200);
  const sent = db.telegramCalls.filter((c) => c.method === 'sendMessage');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.text, 'دخل صديق جديد عبر رابطك: +20 ماسة.');
});

// ---------------------------------------------------------------------------
// 3) GET /api/withdraw-methods
// ---------------------------------------------------------------------------
test('Withdraw methods: auth required, banned blocked, restricted allowed (read)', async () => {
  const anon = await callWorker('/api/withdraw-methods');
  assert.equal(anon.status, 401);
  assert.equal(db.calls.length, 0);

  const banned = await callWorker('/api/withdraw-methods', { initData: initDataFor('banned') });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');

  const restricted = await callWorker('/api/withdraw-methods', { initData: initDataFor('restricted') });
  assert.equal(restricted.status, 200);
  assert.equal(restricted.json.ok, true);
});

test('Withdraw methods: returns only active methods, minimal fields, sorted by min_syp ascending', async () => {
  // طريقة ثالثة نشطة بحد أدنى أعلى للتحقق من الترتيب
  db.withdrawMethods.push({ id: FIXTURES.methodActive2, active: true, name: 'تحويل بنكي', icon: 'bank', min_syp: 5000, internal_note: 'secret' });
  const res = await callWorker('/api/withdraw-methods', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.items.map((m) => m.id),
    [FIXTURES.methodActive, FIXTURES.methodActive2],
    'active only, ascending min_syp',
  );
  for (const item of res.json.items) {
    assert.deepEqual(Object.keys(item).sort(), ['icon', 'id', 'min_syp', 'name']);
    assert.equal('active' in item, false);
    assert.equal('internal_note' in item, false);
  }
  assert.equal(res.json.items[0].name, 'Sham Cash');
  assert.equal(res.json.items[0].icon, 'wallet');
  assert.equal(res.json.items[0].min_syp, 1000);

  const query = db.calls.filter((c) => c.path === '/rest/v1/withdraw_methods');
  assert.equal(query.length, 1);
  assert.match(query[0].query, /active=eq\.true/);
  assert.match(query[0].query, /order=min_syp\.asc/);
  assert.match(query[0].query, /select=id,name,icon,min_syp/);
  assert.equal(query[0].query.includes('select=*'), false);
});

test('Withdraw methods: database failure returns 502 db_error', async () => {
  db.dbFailures.set('withdraw_methods', 500);
  const res = await callWorker('/api/withdraw-methods', { initData: initDataFor('a') });
  assert.equal(res.status, 502);
  assert.equal(res.json.error.code, 'db_error');
  assert.equal(res.json.ok, false);
});

// ---------------------------------------------------------------------------
// 4) POST /api/deposit/diamonds
// ---------------------------------------------------------------------------
test('Diamond deposit: auth required, banned and restricted blocked, nothing sent to Telegram', async () => {
  const anon = await callWorker('/api/deposit/diamonds', { method: 'POST', body: { diamonds: 100 } });
  assert.equal(anon.status, 401);
  const banned = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('banned'), body: { diamonds: 100 } });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('restricted'), body: { diamonds: 100 } });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(rpcCalls('tamnha_create_diamond_deposit').length, 0);
  assert.equal(db.telegramCalls.length, 0);
});

test('Diamond deposit: invalid quantities are rejected with 400 invalid_quantity and allowed packs', async () => {
  // الباقات المرنة: أي مضاعف لـ10 بين 10 و100000 مقبول (300/750/2000/5000 صارت مسموحة)
  const badValues = [0, -100, 5, 15, 99, 101, 100.5, 1e9, 100005, 'abc', '', '100.5', '1e3', '0', '-100', '101', '1000000', '15', null, undefined, {}, [], [100], true, false];
  for (const value of badValues) {
    const body = value === undefined ? {} : { diamonds: value };
    const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body });
    assert.equal(res.status, 400, `diamonds=${JSON.stringify(value)}`);
    assert.equal(res.json.error.code, 'invalid_quantity', `diamonds=${JSON.stringify(value)}`);
    assert.deepEqual(res.json.error.allowed, [100, 200, 500, 1000]);
    assert.equal(res.json.error.min_diamonds, 10);
    assert.equal(res.json.error.max_diamonds, 100000);
    assert.equal(res.json.error.step_diamonds, 10);
  }
  assert.equal(rpcCalls('tamnha_create_diamond_deposit').length, 0);
  assert.equal(db.telegramCalls.length, 0);
});

test('Diamond deposit: all four packs create a pending deposit, a Stars invoice, and return 201', async () => {
  const packs = [
    [100, 10],
    [200, 20],
    [500, 50],
    [1000, 100],
  ];
  for (const [diamonds, stars] of packs) {
    const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds } });
    assert.equal(res.status, 201, `pack ${diamonds}`);
    assert.equal(res.json.ok, true);
    assert.match(res.json.reference, /^DIA-[0-9A-F]{16}$/);
    assert.equal(res.json.diamonds, diamonds);
    assert.equal(res.json.stars, stars);
    assert.equal(res.json.currency, 'XTR');
    assert.equal(res.json.rate, 10);
    assert.equal(res.json.invoice_link, `https://t.me/$fake_invoice_${res.json.reference.replace(/[^A-Za-z0-9_]/g, '_')}`);

    const dep = db.diamondDeposits.get(res.json.reference);
    assert.ok(dep, 'deposit row exists');
    assert.equal(dep.status, 'pending');
    assert.equal(dep.user_id, FIXTURES.userA);
    assert.equal(dep.diamonds, diamonds);
    assert.equal(dep.stars, stars);
    assert.equal(dep.invoice_link, res.json.invoice_link);
  }
  // RPC create ثم telegram ثم set_invoice بالترتيب
  const sequence = db.calls
    .filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_') || c.path === '/rest/v1/rpc/tamnha_create_diamond_deposit')
    .map((c) => c.path.split('/').pop());
  assert.deepEqual(sequence.slice(0, 3), [
    'tamnha_upsert_user',
    'tamnha_create_diamond_deposit',
    'tamnha_set_diamond_invoice',
  ]);
  assert.equal(db.telegramCalls.filter((c) => c.method === 'createInvoiceLink').length, 4);

  // تحقق من حمولة createInvoiceLink للباقة الثانية
  const invoice = db.telegramCalls.filter((c) => c.method === 'createInvoiceLink')[1];
  assert.equal(invoice.payload.title, 'إيداع 200 ماسة');
  assert.equal(invoice.payload.description, '200 ماسة في تمنّها مقابل 20 نجوم تيليجرام.');
  assert.equal(invoice.payload.provider_token, '');
  assert.equal(invoice.payload.currency, 'XTR');
  assert.deepEqual(invoice.payload.prices, [{ label: '200 ماسة', amount: 20 }]);
  assert.match(invoice.payload.payload, /^DIA-[0-9A-F]{16}$/);

  // لا إضافة رصيد ولا معاملة قبل الدفع
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
  assert.equal(db.transactions.some((t) => t.kind === 'diamond_deposit'), false);
});

test('Diamond deposit: numeric strings of allowed packs are accepted (trimmed), no other type is', async () => {
  const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: '200' } });
  assert.equal(res.status, 201);
  assert.equal(res.json.diamonds, 200);
  assert.equal(res.json.stars, 20);
  const spaced = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: ' 100 ' } });
  assert.equal(spaced.status, 201);
  assert.equal(spaced.json.diamonds, 100);
});

test('Diamond deposit: flexible packs — any multiple of 10 in [10, 100000], stars = diamonds / 10', async () => {
  const packs = [[10, 1], [150, 15], [300, 30], [750, 75], [2000, 200], [5000, 500], [100000, 10000], ['5000', 500]];
  for (const [diamonds, stars] of packs) {
    const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds } });
    assert.equal(res.status, 201, `pack ${diamonds}`);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.diamonds, Number(diamonds));
    assert.equal(res.json.stars, stars);
    assert.equal(res.json.rate, 10);
    assert.equal(db.diamondDeposits.get(res.json.reference).diamonds, Number(diamonds));
    assert.equal(db.diamondDeposits.get(res.json.reference).stars, stars);
  }
});
test('Diamond deposit: uses the session user only and ignores forged user_id in the body', async () => {
  const res = await callWorker('/api/deposit/diamonds', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { diamonds: 100, user_id: FIXTURES.userB, id: FIXTURES.userB, p_user: FIXTURES.userB },
  });
  assert.equal(res.status, 201);
  const create = rpcCalls('tamnha_create_diamond_deposit').at(-1);
  assert.equal(create.body.p_user, FIXTURES.userA);
  assert.equal(create.body.p_diamonds, 100);
  assert.equal(create.body.p_stars, 10);
  assert.equal(db.diamondDeposits.get(res.json.reference).user_id, FIXTURES.userA);
});

test('Diamond deposit: 503 not_configured without TELEGRAM_BOT_TOKEN and no Telegram call', async () => {
  const env = { ...TEST_ENV, TELEGRAM_BOT_TOKEN: undefined };
  const res = await callWorker('/api/deposit/diamonds', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { diamonds: 100 },
    env,
  });
  assert.equal(res.status, 503);
  assert.equal(res.json.error.code, 'not_configured');
  assert.equal(db.telegramCalls.length, 0);
  assert.equal(rpcCalls('tamnha_create_diamond_deposit').length, 0);
});

test('Diamond deposit: bad or failed invoices mark the deposit failed and return 502 invoice_failed', async () => {
  const badPlans = [
    { label: 'ok:false', plan: { ok: false, description: 'Bad Request' } },
    { label: 'http500', plan: 'http500' },
    { label: 'throw', plan: 'throw' },
    { label: 'evil link', plan: { ok: true, result: 'https://evil.example/invoice' } },
    { label: 'http link', plan: { ok: true, result: 'http://t.me/$invoice' } },
    { label: 'javascript link', plan: { ok: true, result: 'javascript:alert(1)' } },
    { label: 'telegram host trick', plan: { ok: true, result: 'https://t.me.evil.example/$x' } },
    { label: 'empty link', plan: { ok: true, result: '   ' } },
    { label: 'non-string link', plan: { ok: true, result: 12345 } },
  ];
  for (const { label, plan } of badPlans) {
    db.telegramPlan.createInvoiceLink = plan;
    const before = db.diamondDeposits.size;
    const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: 100 } });
    assert.equal(res.status, 502, label);
    assert.equal(res.json.error.code, 'invoice_failed', label);
    assert.equal(db.diamondDeposits.size, before + 1, label);
    const dep = [...db.diamondDeposits.values()].at(-1);
    assert.equal(dep.status, 'failed', label);
    assert.equal(dep.invoice_link, null, label);
    const fails = rpcCalls('tamnha_fail_diamond_deposit').filter((c) => c.body.p_ref === dep.ref);
    assert.equal(fails.length, 1, `${label}: fail RPC called with the same ref`);
    const sets = rpcCalls('tamnha_set_diamond_invoice').filter((c) => c.body.p_ref === dep.ref);
    assert.equal(sets.length, 0, `${label}: set_invoice must not be called`);
    assert.equal(db.users.get(FIXTURES.userA).diamonds, 0, label);
  }
});

test('Diamond deposit: 502 db_error on create failure, set_invoice failure, and 400/409 mapped RPC errors', async () => {
  db.rpcFailures.set('tamnha_create_diamond_deposit', 500);
  const dbFail = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: 100 } });
  assert.equal(dbFail.status, 502);
  assert.equal(dbFail.json.error.code, 'db_error');
  assert.equal(db.telegramCalls.length, 0);
  db.rpcFailures.clear();

  db.rpcFailures.set('tamnha_set_diamond_invoice', 500);
  const setFail = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: 100 } });
  assert.equal(setFail.status, 502);
  assert.equal(setFail.json.error.code, 'db_error');
  db.rpcFailures.clear();

  // duplicate_ref من RPC → 409
  const origRpc = db.handleRpc.bind(db);
  db.handleRpc = async (name, args) => {
    if (name === 'tamnha_create_diamond_deposit') return new Response(JSON.stringify({ ok: false, code: 'duplicate_ref' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return origRpc(name, args);
  };
  const dup = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: 100 } });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'duplicate_ref');
  db.handleRpc = origRpc;
});

// ---------------------------------------------------------------------------
// 5) POST /api/webhook/telegram
// ---------------------------------------------------------------------------
const WEBHOOK_HEADERS = { 'X-Telegram-Bot-Api-Secret-Token': TEST_ENV.WEBHOOK_SECRET };

async function createDeposit(initData = initDataFor('a'), diamonds = 200) {
  const res = await callWorker('/api/deposit/diamonds', { method: 'POST', initData, body: { diamonds } });
  assert.equal(res.status, 201);
  return res.json;
}

function preCheckout(payload, overrides = {}) {
  return {
    update_id: 1,
    pre_checkout_query: {
      id: 'pcq-1',
      from: { id: TG_IDS.userA },
      currency: 'XTR',
      total_amount: 20,
      invoice_payload: payload,
      ...overrides,
    },
  };
}

function successfulPayment(payload, overrides = {}, messageOverrides = {}) {
  return {
    update_id: 2,
    message: {
      chat: { id: TG_IDS.userA },
      successful_payment: {
        currency: 'XTR',
        total_amount: 20,
        invoice_payload: payload,
        telegram_payment_charge_id: 'charge-1',
        provider_payment_charge_id: '',
        ...overrides,
      },
      ...messageOverrides,
    },
  };
}

test('Webhook: secret required on both accepted headers; wrong or missing → 401; missing env secret → 503', async () => {
  const noSecret = await callWorker('/api/webhook/telegram', { method: 'POST', body: { update_id: 1 } });
  assert.equal(noSecret.status, 401);
  assert.equal(noSecret.json.error.code, 'forbidden');

  const wrong = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong-secret' },
    body: { update_id: 1 },
  });
  assert.equal(wrong.status, 401);

  const wrongX = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': 'wrong-secret' },
    body: { update_id: 1 },
  });
  assert.equal(wrongX.status, 401);

  const goodX = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: { 'X-Webhook-Secret': TEST_ENV.WEBHOOK_SECRET },
    body: { update_id: 1 },
  });
  assert.equal(goodX.status, 200);
  assert.equal(goodX.json.handled, false);

  const noEnv = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: { update_id: 1 },
    env: { ...TEST_ENV, WEBHOOK_SECRET: undefined },
  });
  assert.equal(noEnv.status, 503);
  assert.equal(noEnv.json.error.code, 'not_configured');
  assert.equal(db.telegramCalls.length, 0);
});

test('Webhook pre_checkout: approves a matching pending deposit and answers Telegram', async () => {
  const dep = await createDeposit(initDataFor('a'), 200);
  db.telegramCalls.length = 0;
  const res = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: preCheckout(dep.reference, { total_amount: dep.stars }),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, handled: true, answered: true, approved: true });
  const answers = db.telegramCalls.filter((c) => c.method === 'answerPreCheckoutQuery');
  assert.equal(answers.length, 1);
  assert.deepEqual(answers[0].payload, { pre_checkout_query_id: 'pcq-1', ok: true });
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0, 'pre-checkout never credits');
  assert.equal(db.diamondDeposits.get(dep.reference).status, 'pending');
});

test('Webhook pre_checkout: rejects mismatches, wrong currency, unknown or non-pending deposits with Arabic messages', async () => {
  const dep = await createDeposit(initDataFor('a'), 200);
  const cases = [
    { label: 'amount mismatch', query: preCheckout(dep.reference, { total_amount: 10 }).pre_checkout_query, msg: 'عدد النجوم لا يطابق الطلب.' },
    { label: 'missing amount', query: preCheckout(dep.reference, { total_amount: null }).pre_checkout_query, msg: 'عدد النجوم لا يطابق الطلب.' },
    { label: 'wrong currency', query: preCheckout(dep.reference, { currency: 'USD', total_amount: dep.stars }).pre_checkout_query, msg: 'عملة الدفع غير مدعومة.' },
    { label: 'unknown ref', query: preCheckout('DIA-0000000000000000', { total_amount: dep.stars }).pre_checkout_query, msg: 'طلب إيداع الماسات غير موجود.' },
  ];
  for (const c of cases) {
    db.telegramCalls.length = 0;
    const res = await callWorker('/api/webhook/telegram', { method: 'POST', headers: WEBHOOK_HEADERS, body: { update_id: 1, pre_checkout_query: c.query } });
    assert.equal(res.status, 200, c.label);
    assert.equal(res.json.approved, false, c.label);
    assert.equal(res.json.answered, true, c.label);
    const answers = db.telegramCalls.filter((x) => x.method === 'answerPreCheckoutQuery');
    assert.equal(answers.length, 1, c.label);
    assert.equal(answers[0].payload.ok, false, c.label);
    assert.equal(answers[0].payload.error_message, c.msg, c.label);
    assert.equal(answers[0].payload.pre_checkout_query_id, 'pcq-1', c.label);
  }

  // طلب غير pending (فشل إنشاء الفاتورة)
  db.telegramPlan.createInvoiceLink = { ok: false, description: 'Bad Request' };
  const failedAttempt = await callWorker('/api/deposit/diamonds', { method: 'POST', initData: initDataFor('a'), body: { diamonds: 100 } });
  assert.equal(failedAttempt.status, 502);
  db.telegramPlan.createInvoiceLink = undefined;
  const failedDep = [...db.diamondDeposits.values()].at(-1);
  assert.equal(failedDep.status, 'failed');
  db.telegramCalls.length = 0;
  const resFailed = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: preCheckout(failedDep.ref, { total_amount: failedDep.stars }),
  });
  assert.equal(resFailed.status, 200);
  assert.equal(resFailed.json.approved, false);
  const ans = db.telegramCalls.filter((x) => x.method === 'answerPreCheckoutQuery');
  assert.equal(ans[0].payload.error_message, 'طلب إيداع الماسات لم يعد قابلًا للدفع.');

  // pre_checkout_query بلا id → لا رد ولا نداء تيليجرام
  db.telegramCalls.length = 0;
  const noId = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: preCheckout(dep.reference, { id: '' }),
  });
  assert.equal(noId.status, 200);
  assert.equal(noId.json.handled, false);
  assert.equal(db.telegramCalls.length, 0);

  // pre_checkout_query بلا payload → رفض بالرسالة العامة
  db.telegramCalls.length = 0;
  const noPayload = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: preCheckout('', { total_amount: dep.stars }),
  });
  assert.equal(noPayload.status, 200);
  assert.equal(noPayload.json.approved, false);
  const ansNoPayload = db.telegramCalls.filter((x) => x.method === 'answerPreCheckoutQuery');
  assert.equal(ansNoPayload.length, 1);
  assert.equal(ansNoPayload[0].payload.ok, false);
  assert.equal(ansNoPayload[0].payload.error_message, 'تعذّر التحقق من الطلب. جرّب مرة أخرى.');
});

test('Webhook successful_payment: credits diamonds exactly once, records one diamond_deposit transaction, and messages the buyer', async () => {
  const dep = await createDeposit(initDataFor('a'), 200);
  db.telegramCalls.length = 0;
  const txBefore = db.transactions.length;

  const res = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-abc' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.handled, true);
  assert.equal(res.json.credited, true);
  assert.equal(res.json.duplicate, false);
  assert.equal(res.json.diamonds, 200);
  assert.equal(res.json.balance_diamonds, 200);
  assert.equal(res.json.ref, dep.reference);

  const user = db.users.get(FIXTURES.userA);
  assert.equal(user.diamonds, 200);
  assert.equal(user.balance_syp, 50000, 'SYP balance untouched');
  assert.equal(db.users.get(FIXTURES.userB).diamonds, 0);

  const stored = db.diamondDeposits.get(dep.reference);
  assert.equal(stored.status, 'paid');
  assert.equal(stored.telegram_payment_charge_id, 'charge-abc');
  assert.ok(stored.paid_at);

  const newTx = db.transactions.slice(txBefore);
  assert.equal(newTx.length, 1);
  assert.equal(newTx[0].kind, 'diamond_deposit');
  assert.equal(newTx[0].amount_syp, 0);
  assert.equal(newTx[0].amount_diamonds, 200);
  assert.equal(newTx[0].ref, dep.reference);
  assert.equal(newTx[0].user_id, FIXTURES.userA);

  const msgs = db.telegramCalls.filter((c) => c.method === 'sendMessage');
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].payload.chat_id, TG_IDS.userA);
  assert.equal(msgs[0].payload.text, 'تمت إضافة 200 ماسة إلى رصيدك في تمنّها.');

  // إعادة إرسال نفس التحديث (retry من تيليجرام): duplicate بلا زيادة وبلا رسالة ثانية
  db.telegramCalls.length = 0;
  const again = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-abc' }),
  });
  assert.equal(again.status, 200);
  assert.equal(again.json.handled, true);
  assert.equal(again.json.credited, false);
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.balance_diamonds, 200);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 200, 'no double credit');
  assert.equal(db.transactions.length, txBefore + 1, 'no second transaction');
  assert.equal(db.telegramCalls.filter((c) => c.method === 'sendMessage').length, 0, 'no second message');
});

test('Webhook successful_payment: invalid currency, missing charge, mismatch, non-pending, unknown, charge conflict, user missing', async () => {
  const dep = await createDeposit(initDataFor('a'), 200);
  const base = { total_amount: dep.stars, telegram_payment_charge_id: 'charge-x1' };
  const cases = [
    { label: 'currency', override: { ...base, currency: 'USD' }, code: 'invalid_currency' },
    { label: 'charge empty', override: { ...base, telegram_payment_charge_id: '  ' }, code: 'invalid_charge' },
    { label: 'charge missing', override: { ...base, telegram_payment_charge_id: undefined }, code: 'invalid_charge' },
    { label: 'amount mismatch', override: { ...base, total_amount: 10 }, code: 'amount_mismatch' },
    { label: 'amount missing', override: { ...base, total_amount: null }, code: 'amount_mismatch' },
  ];
  for (const c of cases) {
    db.telegramCalls.length = 0;
    const res = await callWorker('/api/webhook/telegram', {
      method: 'POST',
      headers: WEBHOOK_HEADERS,
      body: successfulPayment(dep.reference, c.override),
    });
    assert.equal(res.status, 200, c.label);
    assert.equal(res.json.handled, false, c.label);
    assert.equal(res.json.credited, false, c.label);
    assert.equal(res.json.code, c.code, c.label);
    assert.equal(db.users.get(FIXTURES.userA).diamonds, 0, c.label);
    assert.equal(db.diamondDeposits.get(dep.reference).status, 'pending', c.label);
    assert.equal(db.telegramCalls.length, 0, `${c.label}: no Telegram message`);
  }

  // مرجع غير موجود
  const unknown = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment('DIA-FFFFFFFFFFFFFFFF', base),
  });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.json.handled, false);
  assert.equal(unknown.json.code, 'deposit_not_found');

  // charge مستخدم لطلب آخر: ننجح طلبًا أولًا بنفس charge ثم نحاول طلبًا ثانيًا
  const dep2 = await createDeposit(initDataFor('a'), 100);
  const first = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-shared' }),
  });
  assert.equal(first.json.credited, true);
  const conflict = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep2.reference, { total_amount: dep2.stars, telegram_payment_charge_id: 'charge-shared' }),
  });
  assert.equal(conflict.status, 200);
  assert.equal(conflict.json.handled, false);
  assert.equal(conflict.json.code, 'charge_conflict');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 200);

  // طلب paid مسبقًا مع charge جديد → duplicate وليس خطأ
  const paidAgain = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-other' }),
  });
  assert.equal(paidAgain.status, 200);
  assert.equal(paidAgain.json.duplicate, true);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 200);

  // طلب failed → deposit_not_pending
  db.diamondDeposits.get(dep2.reference).status = 'failed';
  const failedPay = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep2.reference, { total_amount: dep2.stars, telegram_payment_charge_id: 'charge-failed' }),
  });
  assert.equal(failedPay.status, 200);
  assert.equal(failedPay.json.handled, false);
  assert.equal(failedPay.json.code, 'deposit_not_pending');
});

test('Webhook successful_payment: missing payload, non-payment updates, RPC failure, and missing user', async () => {
  // بلا successful_payment
  const plain = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: { update_id: 5, message: { chat: { id: TG_IDS.userA }, text: '/start' } },
  });
  assert.equal(plain.status, 200);
  assert.deepEqual(plain.json, { ok: true, handled: false });

  // successful_payment بلا invoice_payload
  const noPayload = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment('', { telegram_payment_charge_id: 'charge-z' }),
  });
  assert.equal(noPayload.status, 200);
  assert.equal(noPayload.json.handled, false);
  assert.equal(noPayload.json.ignored, true);
  assert.equal(noPayload.json.code, 'deposit_not_found');

  // فشل RPC (HTTP 500) → 502 db_error
  const dep = await createDeposit(initDataFor('a'), 100);
  db.rpcFailures.set('tamnha_confirm_diamond_deposit', 500);
  const dbFail = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-db' }),
  });
  assert.equal(dbFail.status, 502);
  assert.equal(dbFail.json.error.code, 'db_error');
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 0);
  db.rpcFailures.clear();

  // المستخدم اختفى قبل التأكيد → user_not_found بلا إضافة
  db.users.delete(FIXTURES.userA);
  const noUser = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-nouser' }),
  });
  assert.equal(noUser.status, 200);
  assert.equal(noUser.json.handled, false);
  assert.equal(noUser.json.code, 'user_not_found');
  assert.equal(db.diamondDeposits.get(dep.reference).status, 'pending');
});

test('Webhook successful_payment: a failing sendMessage still returns credited true', async () => {
  const dep = await createDeposit(initDataFor('a'), 100);
  db.telegramPlan.sendMessage = 'throw';
  const res = await callWorker('/api/webhook/telegram', {
    method: 'POST',
    headers: WEBHOOK_HEADERS,
    body: successfulPayment(dep.reference, { total_amount: dep.stars, telegram_payment_charge_id: 'charge-msgfail' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.credited, true);
  assert.equal(db.users.get(FIXTURES.userA).diamonds, 100);
});

// ---------------------------------------------------------------------------
// 6) سجل المعاملات: الـ Worker لا يستثني شيئًا (الاستثناء في الواجهة فقط)
// ---------------------------------------------------------------------------
test('Transactions ledger: worker returns every kind for the session user only (exclusion is UI-side)', async () => {
  const base = Date.parse('2026-12-25T00:00:00.000Z');
  const kinds = ['task', 'reward', 'deposit', 'withdraw', 'diamond_deposit', 'admin_adjust'];
  kinds.forEach((kind, i) => {
    db.transactions.push({
      id: `tx-${kind}`,
      user_id: FIXTURES.userA,
      kind,
      amount_syp: kind === 'diamond_deposit' ? 0 : 100 + i,
      amount_diamonds: kind === 'diamond_deposit' ? 50 : 0,
      note: `حركة ${kind}`,
      ref: `REF-${i}`,
      status: 'done',
      created_at: new Date(base + (i + 1) * 60000).toISOString(),
    });
  });

  const res = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  const items = res.json.items;
  assert.equal(items.length, kinds.length + 1, 'all kinds including deposit/withdraw/diamond_deposit');
  assert.equal(items.every((t) => t.user_id === FIXTURES.userA), true, 'only the caller rows');
  assert.equal(items.some((t) => t.user_id === FIXTURES.userB), false);
  for (const kind of kinds) {
    assert.ok(items.some((t) => t.kind === kind), `kind ${kind} is returned by the worker`);
  }
  // الترتيب تنازلي حسب created_at
  const times = items.map((t) => String(t.created_at));
  assert.deepEqual(times, [...times].sort().reverse());

  // B لا يرى شيئًا من معاملات A
  const resB = await callWorker('/api/transactions', { initData: initDataFor('b') });
  assert.equal(resB.status, 200);
  assert.deepEqual(resB.json.items.map((t) => t.user_id), [FIXTURES.userB]);

  // الاستعلام: user_id=eq.<session> فقط، بلا أي استثناء kind، مع ترتيب وحد 50 وselect محدود بلا status
  const call = db.calls.filter((c) => c.path === '/rest/v1/transactions').at(-1);
  const q = new URLSearchParams(call.query);
  assert.equal(q.get('user_id'), `eq.${FIXTURES.userB}`);
  assert.equal(q.get('order'), 'created_at.desc');
  assert.equal(q.get('limit'), '50');
  assert.equal(q.get('select'), 'id,user_id,kind,amount_syp,amount_diamonds,note,ref,created_at');
  assert.equal(q.has('kind'), false, 'no kind filter or exclusion on the server');
  assert.equal(call.query.includes('neq.'), false);
  assert.equal(call.query.includes('in.'), false);
  assert.equal(call.query.includes('not.'), false);
});

test('Transactions ledger: capped at 50 rows, desc order, auth required, db failure → 502', async () => {
  const base = Date.parse('2026-12-25T00:00:00.000Z');
  for (let i = 0; i < 70; i++) {
    db.transactions.push({
      id: `bulk-${i}`,
      user_id: FIXTURES.userA,
      kind: i % 2 === 0 ? 'task' : 'withdraw',
      amount_syp: i,
      amount_diamonds: 0,
      note: 'حركة',
      ref: `BULK-${i}`,
      created_at: new Date(base + i * 1000).toISOString(),
    });
  }
  const res = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal(res.json.items.length, 50);
  assert.equal(res.json.items[0].id, 'bulk-69', 'newest first');
  assert.equal(res.json.items.at(-1).id, 'bulk-20');

  const anon = await callWorker('/api/transactions');
  assert.equal(anon.status, 401);

  db.dbFailures.set('transactions', 500);
  const fail = await callWorker('/api/transactions', { initData: initDataFor('a') });
  assert.equal(fail.status, 502);
  assert.equal(fail.json.error.code, 'db_error');
});

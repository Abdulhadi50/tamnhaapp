// اختبارات 008 + 010: الإحالة بالماسات (20 للداعي / 10 للمدعو)، رمز ref_code القصير،
// إحصائيات الإحالة، image_url/is_daily للمهام، والاعتماد التلقائي للمهمة اليومية.
// كل شيء وهمي (FakeSupabase + شبكة Telegram وهمية) — بلا اتصال حقيقي.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  TG_IDS,
  REF_TG_IDS,
  initDataFor,
  signInitData,
  installFakeNetwork,
  callWorker,
  resetRateLimits,
  genRefCode,
} from './helpers/workerHarness.mjs';

const ADMIN_TG = 777999001;
const ADMIN_ENV = { ...TEST_ENV, ADMIN_IDS: String(ADMIN_TG) };
const DAILY_TASK = 'abababab-abab-4bab-8bab-abababababab';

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

function signAs(tg, extra = {}) {
  return signInitData({
    user: JSON.stringify({
      id: tg,
      first_name: `مستخدم ${tg}`,
      last_name: '',
      username: `u_${tg}`,
      language_code: 'ar',
      photo_url: '',
    }),
    ...extra,
  });
}
// الرد قد يكون مباشرًا {code,...} أو مغلّفًا {ok:true, referral:{...}} — كلاهما مقبول.
function refOf(res) {
  return (res.json && res.json.referral) || res.json || {};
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

// ---------------------------------------------------------------------------
// 1) مكافأة الإحالة بالماسات (010)
// ---------------------------------------------------------------------------
test('Referral 010: first login via invite rewards both sides in diamonds (20 referrer / 10 referred), once', async () => {
  const beforeA = Number(db.users.get(FIXTURES.userA).diamonds || 0);
  const beforeSypA = Number(db.users.get(FIXTURES.userA).balance_syp);
  const init = signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) });
  const res = await callWorker('/api/me', { initData: init });
  assert.equal(res.status, 200);
  const friend = db.userByTelegramId(REF_TG_IDS.friend1);
  assert.ok(friend, 'friend created');
  const referrer = db.users.get(FIXTURES.userA);

  assert.equal(db.referrals.length, 1);
  const ref = db.referrals[0];
  assert.equal(ref.referrer_id, FIXTURES.userA);
  assert.equal(ref.referred_id, friend.id);
  assert.equal(ref.reward_referrer_diamonds, 20);
  assert.equal(ref.reward_referred_diamonds, 10);

  // الداعي: +20 ماسة، بلا ليرة
  assert.equal(Number(referrer.diamonds), beforeA + 20);
  assert.equal(Number(referrer.balance_syp), beforeSypA, 'referral must not credit SYP');
  // المدعو: +10 ماسات
  assert.equal(Number(friend.diamonds), 10);
  assert.equal(Number(friend.balance_syp), 0, 'referred reward is diamonds only');

  // حركتا سجل kind='referral' بالماسات وبلا ليرة
  const refTxs = db.transactions.filter((t) => t.kind === 'referral');
  assert.equal(refTxs.length, 2);
  const forReferrer = refTxs.find((t) => t.user_id === FIXTURES.userA);
  const forFriend = refTxs.find((t) => t.user_id === friend.id);
  assert.equal(Number(forReferrer.amount_diamonds), 20);
  assert.equal(Number(forReferrer.amount_syp), 0);
  assert.equal(forReferrer.note, 'مكافأة إحالة صديق');
  assert.equal(forReferrer.ref, ref.id);
  assert.equal(Number(forFriend.amount_diamonds), 10);
  assert.equal(Number(forFriend.amount_syp), 0);
  assert.equal(forFriend.note, 'مكافأة انضمام عبر رابط صديق');
  assert.equal(forFriend.ref, ref.id);

  // إعادة الدخول: لا مكافأة ثانية ولا إحالة ثانية
  const again = await callWorker('/api/me', { initData: init });
  assert.equal(again.status, 200);
  assert.equal(db.referrals.length, 1);
  assert.equal(Number(referrer.diamonds), beforeA + 20);
  assert.equal(Number(friend.diamonds), 10);
  assert.equal(db.transactions.filter((t) => t.kind === 'referral').length, 2);
});

test('Referral 010: rewards come from app_settings.referral and default to 20/10 when missing', async () => {
  db.appSettingsMap.set('referral', { reward_referrer_diamonds: 35, reward_referred_diamonds: 15 });
  const res = await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) }) });
  assert.equal(res.status, 200);
  const friend = db.userByTelegramId(REF_TG_IDS.friend1);
  assert.equal(Number(db.users.get(FIXTURES.userA).diamonds), 35);
  assert.equal(Number(friend.diamonds), 15);

  // بلا إعداد: الافتراضي 20/10
  db.appSettingsMap.delete('referral');
  const res2 = await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend2, { start_param: String(TG_IDS.userA) }) });
  assert.equal(res2.status, 200);
  const friend2 = db.userByTelegramId(REF_TG_IDS.friend2);
  assert.equal(Number(friend2.diamonds), 10);
  assert.equal(Number(db.users.get(FIXTURES.userA).diamonds), 35 + 20);
});

test('Referral 010: no reward for self-referral, banned referrer, unknown referrer, or existing users', async () => {
  // ذاتي
  await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend1, { start_param: String(REF_TG_IDS.friend1) }) });
  assert.equal(db.referrals.length, 0);
  assert.equal(Number(db.userByTelegramId(REF_TG_IDS.friend1).diamonds), 0);

  // محيل محظور: لا إحالة ولا مكافأة
  await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend2, { start_param: String(TG_IDS.banned) }) });
  assert.equal(db.referrals.length, 0);
  assert.equal(Number(db.userByTelegramId(REF_TG_IDS.friend2).diamonds), 0);
  assert.equal(Number(db.users.get(FIXTURES.bannedUser).diamonds), 0);

  // محيل غير موجود
  await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend3, { start_param: '999999999' }) });
  assert.equal(db.referrals.length, 0);
  assert.equal(Number(db.userByTelegramId(REF_TG_IDS.friend3).diamonds), 0);

  // مستخدم قديم مع start_param: لا إحالة ولا مكافأة
  const before = Number(db.users.get(FIXTURES.userA).diamonds);
  await callWorker('/api/me', { initData: signAs(TG_IDS.userB, { start_param: String(TG_IDS.userA) }) });
  assert.equal(db.referrals.length, 0);
  assert.equal(Number(db.users.get(FIXTURES.userA).diamonds), before);
});

test('Referral 010: /api/auth/telegram also grants diamond rewards to both sides once', async () => {
  const init = signAs(REF_TG_IDS.friend4, { start_param: String(TG_IDS.userB) });
  const res = await callWorker('/api/auth/telegram', { method: 'POST', body: { init_data: init } });
  assert.equal(res.status, 200);
  assert.equal(db.referrals.length, 1);
  assert.equal(Number(db.users.get(FIXTURES.userB).diamonds), 20);
  assert.equal(Number(db.userByTelegramId(REF_TG_IDS.friend4).diamonds), 10);
  const again = await callWorker('/api/auth/telegram', { method: 'POST', body: { init_data: init } });
  assert.equal(again.status, 200);
  assert.equal(db.referrals.length, 1);
  assert.equal(Number(db.users.get(FIXTURES.userB).diamonds), 20);
});

test('Referral 010: a banned referrer is rejected inside the RPC too (defence in depth)', async () => {
  // حتى لو مرّ p_ref لمحيل محظور، الـ harness/D B يرفض تسجيل الإحالة.
  const out = await db.handleRpc('tamnha_upsert_user', {
    p_id: REF_TG_IDS.friend1,
    p_first: 'صديق',
    p_username: 'friend1',
    p_lang: 'ar',
    p_ref: TG_IDS.banned,
  });
  const data = await out.json();
  assert.equal(data.ok, true);
  assert.equal(data.referral.recorded, false);
  assert.equal(Number(data.referral.reward_referrer_diamonds), 0);
  assert.equal(db.referrals.length, 0);
});

// ---------------------------------------------------------------------------
// 2) رمز ref_code والإحصائيات
// ---------------------------------------------------------------------------
test('Referral 008: ref_code is a short uppercase code derived from telegram_id and resolvable', () => {
  const code = genRefCode(TG_IDS.userA);
  assert.match(code, /^T[0-9A-Z]{6}$/);
  assert.equal(code, 'T' + TG_IDS.userA.toString(36).toUpperCase().padStart(6, '0'));
  assert.equal(db.users.get(FIXTURES.userA).ref_code, code);
  assert.equal(db.users.get(FIXTURES.userB).ref_code, genRefCode(TG_IDS.userB));
  assert.notEqual(db.users.get(FIXTURES.userA).ref_code, db.users.get(FIXTURES.userB).ref_code);
});

test('Referral 008: GET /api/referral returns code, link, invited_count, earnings and diamond rewards (auth + isolation)', async () => {
  // بلا مصادقة
  const anon = await callWorker('/api/referral');
  assert.equal(anon.status, 401);
  assert.equal(anon.json.error.code, 'unauthorized');

  // A: لا مدعوين بعد
  const resA = await callWorker('/api/referral', { initData: initDataFor('a') });
  assert.equal(resA.status, 200);
  const a = refOf(resA);
  assert.equal(a.code, genRefCode(TG_IDS.userA));
  assert.equal(String(a.link), `https://t.me/tamnhaapp_bot?startapp=${TG_IDS.userA}`, 'link uses telegram id');
  assert.match(String(a.link), /^https:\/\/t\.me\/tamnhaapp_bot\?start(app)?=/);
  assert.equal(Number(a.invited_count), 0);
  assert.equal(Number(a.earnings), 0);
  assert.equal(Number(a.reward_referrer_diamonds), 20);
  assert.equal(Number(a.reward_referred_diamonds), 10);

  // B: بياناته منفصلة
  const resB = await callWorker('/api/referral', { initData: initDataFor('b') });
  assert.equal(resB.status, 200);
  const b = refOf(resB);
  assert.equal(b.code, genRefCode(TG_IDS.userB));
  assert.equal(Number(b.invited_count), 0);

  // صديق يدخل عبر رابط A → A يرى مدعوًا واحدًا وأرباح 20 ماسة
  const joined = await callWorker('/api/me', { initData: signAs(REF_TG_IDS.friend1, { start_param: String(TG_IDS.userA) }) });
  assert.equal(joined.status, 200);
  const resA2 = await callWorker('/api/referral', { initData: initDataFor('a') });
  assert.equal(resA2.status, 200);
  const a2 = refOf(resA2);
  assert.equal(Number(a2.invited_count), 1);
  assert.equal(Number(a2.earnings), 20);
  assert.equal(Number(a2.reward_referrer_diamonds), 20);
  assert.equal(Number(a2.reward_referred_diamonds), 10);
  // B لا يتأثر
  const resB2 = await callWorker('/api/referral', { initData: initDataFor('b') });
  assert.equal(Number(refOf(resB2).invited_count), 0);
  assert.equal(Number(refOf(resB2).earnings), 0);
  // لا تسريب حقول حساسة
  assert.equal('balance_syp' in a2, false);
  assert.equal('ref_code' in a2, false);
});

test('Referral 008: GET /api/referral calls tamnha_referral_stats for the caller only and maps db failure to 502', async () => {
  const res = await callWorker('/api/referral', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  const calls = rpcCalls('tamnha_referral_stats');
  assert.equal(calls.length, 1);
  assert.equal(String(calls[0].body.p_telegram_id), String(TG_IDS.userA));

  db.rpcFailures.set('tamnha_referral_stats', 500);
  const failed = await callWorker('/api/referral', { initData: initDataFor('a') });
  assert.equal(failed.status, 502);
  assert.equal(failed.json.ok, false);
  assert.equal(failed.json.error.code, 'db_error');
});

test('Referral 008: POST /api/referral is idempotent and returns the same code for the caller', async () => {
  const first = await callWorker('/api/referral', { method: 'POST', body: {}, initData: initDataFor('a') });
  assert.equal(first.status, 200);
  assert.equal(refOf(first).code, genRefCode(TG_IDS.userA));
  const second = await callWorker('/api/referral', { method: 'POST', body: {}, initData: initDataFor('a') });
  assert.equal(second.status, 200);
  assert.equal(refOf(second).code, refOf(first).code);
  assert.equal(Number(refOf(second).invited_count), 0);

  const anon = await callWorker('/api/referral', { method: 'POST', body: {} });
  assert.equal(anon.status, 401);
});

test('Referral 008: banned user cannot read /api/referral (403 banned)', async () => {
  const res = await callWorker('/api/referral', { initData: initDataFor('banned') });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'banned');
});

test('Referral 008: referral rewards are not exposed through the public profile', async () => {
  const res = await callWorker('/api/me', { initData: initDataFor('a') });
  assert.equal(res.status, 200);
  assert.equal('ref_code' in res.json.profile, false);
});

// ---------------------------------------------------------------------------
// 3) image_url و is_daily للمهام (008)
// ---------------------------------------------------------------------------
test('Tasks 008: admin can create a task with image_url and is_daily=false, and it is listed with those fields', async () => {
  addAdminUser();
  const created = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: {
      title: 'مهمة بصورة',
      description: 'وصف',
      kind: 'visit',
      url: 'https://example.com',
      image_url: 'https://cdn.example.com/task.png',
      reward_syp: 100,
      reward_diamonds: 5,
      active: true,
    },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.task.image_url, 'https://cdn.example.com/task.png');
  assert.equal(created.json.task.is_daily, false);

  const rpc = rpcCalls('tamnha_admin_task_upsert').at(-1);
  assert.equal(rpc.body.p_image_url, 'https://cdn.example.com/task.png');
  assert.equal(rpc.body.p_is_daily, false);

  const list = await callWorker('/api/admin/tasks', { initData: adminInit(), env: ADMIN_ENV });
  assert.equal(list.status, 200);
  const found = list.json.items.find((t) => t.id === created.json.task.id);
  assert.ok(found);
  assert.equal(found.image_url, 'https://cdn.example.com/task.png');
  assert.equal(found.is_daily, false);
});

test('Tasks 008: admin task image_url must be http(s); bad schemes are rejected with 400 before any RPC', async () => {
  addAdminUser();
  for (const bad of ['javascript:alert(1)', 'ftp://example.com/a.png', '/local.png', 'https://example.com/' + 'a'.repeat(1001)]) {
    const res = await callWorker('/api/admin/tasks', {
      method: 'POST',
      initData: adminInit(),
      env: ADMIN_ENV,
      body: { title: 'مهمة', image_url: bad },
    });
    assert.equal(res.status, 400, `image_url=${bad.slice(0, 40)}`);
    assert.equal(res.json.error.code, 'invalid_url');
  }
  assert.equal(rpcCalls('tamnha_admin_task_upsert').length, 0, 'invalid payloads never reach the RPC');
});

test('Tasks 008: data:image uploads are validated — non-image or malformed data URLs are rejected', async () => {
  addAdminUser();
  const html = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title: 'مهمة', image_url: 'data:text/html;base64,PHNjcmlwdD4=' },
  });
  assert.equal(html.status, 400);
  assert.equal(html.json.error.code, 'invalid_url');

  const badB64 = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title: 'مهمة', image_url: 'data:image/png;base64,@@@@' },
  });
  assert.equal(badB64.status, 400);
  assert.equal(badB64.json.error.code, 'invalid_image');

  const svg = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title: 'مهمة', image_url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  });
  assert.equal(svg.status, 400);
  assert.equal(rpcCalls('tamnha_admin_task_upsert').length, 0);
});

test('Tasks 008: a valid small data:image/png is uploaded to Storage and its public URL is saved', async () => {
  addAdminUser();
  const png1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const res = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title: 'مهمة بصورة مرفوعة', image_url: `data:image/png;base64,${png1x1}` },
  });
  assert.equal(res.status, 200);
  assert.match(res.json.task.image_url, /^https:\/\/fake-supabase\.invalid\/storage\/v1\/object\/public\/task-images\/[a-z0-9]+-[a-z0-9]+\.png$/);
  const rpc = rpcCalls('tamnha_admin_task_upsert').at(-1);
  assert.equal(rpc.body.p_image_url, res.json.task.image_url);
  assert.equal((db.storageUploads || []).length, 1);
});

test('Tasks 008: is_daily task is stored as kind=daily with no description; admin edit can flip is_daily back off', async () => {
  addAdminUser();
  const created = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { title: 'مهمة يومية', description: 'يجب تجاهله', kind: 'visit', reward_diamonds: 10, is_daily: true },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.task.is_daily, true);
  assert.equal(created.json.task.description, null);
  assert.equal(created.json.task.kind, 'daily');
  const rpc = rpcCalls('tamnha_admin_task_upsert').at(-1);
  assert.equal(rpc.body.p_is_daily, true);

  const edited = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: adminInit(),
    env: ADMIN_ENV,
    body: { id: created.json.task.id, title: 'مهمة عادية', kind: 'visit', is_daily: false, description: 'وصف' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.task.is_daily, false);
  assert.equal(edited.json.task.description, 'وصف');
});

test('Tasks 008: /api/admin/tasks still rejects non-admin (403) and never calls the RPC', async () => {
  const before = rpcCalls('tamnha_admin_task_upsert').length;
  const res = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: initDataFor('b'),
    env: ADMIN_ENV,
    body: { title: 'مهمة', image_url: 'https://cdn.example.com/a.png', is_daily: true },
  });
  assert.equal(res.status, 403);
  assert.equal(rpcCalls('tamnha_admin_task_upsert').length, before);
});

test('Tasks 008: admin list passes through image_url and is_daily', async () => {
  addAdminUser();
  db.tasks.push({
    id: DAILY_TASK,
    title: 'تسجيل دخول يومي',
    description: null,
    kind: 'daily',
    url: null,
    image_url: 'https://cdn.example.com/daily.png',
    is_daily: true,
    reward_syp: 0,
    reward_diamonds: 10,
    active: true,
    created_at: '2026-12-25T01:00:00.000Z',
  });
  const list = await callWorker('/api/admin/tasks', { initData: adminInit(), env: ADMIN_ENV });
  assert.equal(list.status, 200);
  const daily = list.json.items.find((t) => t.id === DAILY_TASK);
  assert.ok(daily);
  assert.equal(daily.image_url, 'https://cdn.example.com/daily.png');
  assert.equal(daily.is_daily, true);
});

// ---------------------------------------------------------------------------
// 4) الاعتماد التلقائي للمهمة اليومية
// ---------------------------------------------------------------------------
function addDailyTask() {
  db.tasks.push({
    id: DAILY_TASK,
    title: 'تسجيل دخول يومي',
    description: null,
    kind: 'daily',
    url: null,
    image_url: null,
    is_daily: true,
    reward_syp: 150,
    reward_diamonds: 10,
    active: true,
    created_at: '2026-12-25T01:00:00.000Z',
  });
}

test('Daily task 008: submit is auto-approved and credits reward immediately (syp + diamonds + ledger)', async () => {
  addDailyTask();
  const user = db.users.get(FIXTURES.userA);
  const beforeSyp = Number(user.balance_syp);
  const beforeDiamonds = Number(user.diamonds || 0);

  const res = await callWorker('/api/tasks/submit', {
    method: 'POST',
    initData: initDataFor('a'),
    body: { task_id: DAILY_TASK },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.status, 'approved');

  const sub = db.submissions.find((s) => s.user_id === FIXTURES.userA && s.task_id === DAILY_TASK);
  assert.ok(sub);
  assert.equal(sub.status, 'approved');
  assert.ok(sub.reviewed_at, 'reviewed_at is set');

  assert.equal(Number(user.balance_syp), beforeSyp + 150);
  assert.equal(Number(user.diamonds), beforeDiamonds + 10);
  const tx = db.transactions.filter((t) => t.kind === 'task_reward' && t.ref === sub.id);
  assert.equal(tx.length, 1);
  assert.equal(Number(tx[0].amount_syp), 150);
  assert.equal(Number(tx[0].amount_diamonds), 10);
  assert.equal(tx[0].note, 'مكافأة مهمة يومية: تسجيل دخول يومي');

  // الرد يحمل المكافأة والأرصدة الجديدة (auto_approved)
  const keys = Object.keys(res.json);
  if (keys.includes('auto_approved') || keys.includes('reward_syp') || keys.includes('balance_syp')) {
    assert.equal(res.json.auto_approved, true);
    assert.equal(Number(res.json.reward_syp), 150);
    assert.equal(Number(res.json.reward_diamonds), 10);
    assert.equal(Number(res.json.balance_syp), beforeSyp + 150);
    assert.equal(Number(res.json.balance_diamonds), beforeDiamonds + 10);
  }
});

test('Daily task 008: second submission is rejected with 409 already_submitted and credits nothing', async () => {
  addDailyTask();
  const first = await callWorker('/api/tasks/submit', { method: 'POST', initData: initDataFor('a'), body: { task_id: DAILY_TASK } });
  assert.equal(first.status, 201);
  const user = db.users.get(FIXTURES.userA);
  const syp = Number(user.balance_syp);
  const dia = Number(user.diamonds);

  const second = await callWorker('/api/tasks/submit', { method: 'POST', initData: initDataFor('a'), body: { task_id: DAILY_TASK } });
  assert.equal(second.status, 409);
  assert.equal(second.json.error.code, 'already_submitted');
  assert.equal(Number(user.balance_syp), syp);
  assert.equal(Number(user.diamonds), dia);
  assert.equal(db.submissions.filter((s) => s.user_id === FIXTURES.userA && s.task_id === DAILY_TASK).length, 1);
});

test('Daily task 008: regular (non-daily) task still stays pending with no reward', async () => {
  const user = db.users.get(FIXTURES.userA);
  const beforeSyp = Number(user.balance_syp);
  const beforeDiamonds = Number(user.diamonds || 0);
  // مهمة عادية جديدة (userA لديه إرسال سابق على taskOpen في الـ seed)
  const REG = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
  db.tasks.push({
    id: REG,
    title: 'مهمة عادية',
    description: 'وصف',
    kind: 'visit',
    url: 'https://example.com',
    image_url: null,
    is_daily: false,
    reward_syp: 500,
    reward_diamonds: 20,
    active: true,
    created_at: '2026-12-25T01:00:00.000Z',
  });
  const res = await callWorker('/api/tasks/submit', { method: 'POST', initData: initDataFor('a'), body: { task_id: REG, proof: 'إثبات' } });
  assert.equal(res.status, 201);
  assert.equal(res.json.status, 'pending');
  assert.equal(Number(user.balance_syp), beforeSyp);
  assert.equal(Number(user.diamonds || 0), beforeDiamonds);
});

test('Daily task 008: banned and restricted users cannot submit a daily task', async () => {
  addDailyTask();
  const banned = await callWorker('/api/tasks/submit', { method: 'POST', initData: initDataFor('banned'), body: { task_id: DAILY_TASK } });
  assert.equal(banned.status, 403);
  assert.equal(banned.json.error.code, 'banned');
  const restricted = await callWorker('/api/tasks/submit', { method: 'POST', initData: initDataFor('restricted'), body: { task_id: DAILY_TASK } });
  assert.equal(restricted.status, 403);
  assert.equal(restricted.json.error.code, 'restricted');
  assert.equal(db.submissions.filter((s) => s.task_id === DAILY_TASK).length, 0);
});

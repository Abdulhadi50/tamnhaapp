// اختبارات لوحة الإدارة: الحماية (403 لغير الأدمن) + العمليات الكاملة.
// يعمل محلياً بالكامل مع Supabase وهمي في الذاكرة — لا يلمس الإنتاج.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  FakeSupabase,
  FIXTURES,
  TEST_ENV,
  TG_IDS,
  initDataFor,
  signInitData,
  installFakeNetwork,
  callWorker,
} from './helpers/workerHarness.mjs';

// معرّف أدمن وهمي للاختبار فقط — الـ Worker يقرأه من ADMIN_IDS ولا يعرف أي رقم غيره.
const ADMIN_TG = 777999001;
const ADMIN_2_TG = 777999002;
const ADMIN_3_TG = 777999003;
const ADMIN_4_TG = 777999004;
const ADMIN_ENV = { ...TEST_ENV, ADMIN_IDS: `${ADMIN_TG},${ADMIN_2_TG},${ADMIN_3_TG},${ADMIN_4_TG}` };
const TASK_UUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

class AdminFakeSupabase extends FakeSupabase {
  constructor() {
    super();
    this.appSettings = new Map();
    this.adminUsers = new Map();
  }

  seed() {
    super.seed();
    const now = '2026-12-25T00:00:00.000Z';
    for (const tg of [ADMIN_TG, ADMIN_2_TG, ADMIN_3_TG, ADMIN_4_TG]) {
      const id = randomUUID();
      this.adminUsers.set(tg, id);
      this.users.set(id, {
        id,
        telegram_id: tg,
        username: `admin_${tg}`,
        first_name: 'أدمن تجريبي',
        last_name: '',
        balance_syp: 0,
        diamonds: 0,
        is_banned: false,
        status: 'active',
        status_reason: null,
        photo_url: null,
        created_at: now,
      });
    }
    // مهمة بمكافأة رصيد + ماسات لاختبار منح المكافأة
    this.tasks.push({
      id: TASK_UUID,
      title: 'مهمة بمكافأة نقدية',
      description: 'وصف',
      kind: 'visit',
      url: 'https://example.com',
      reward_syp: 2500,
      reward_diamonds: 7,
      active: true,
      created_at: now,
    });
    this.submissions.push({
      id: '99999999-9999-4999-8999-999999999999',
      user_id: FIXTURES.userB,
      task_id: TASK_UUID,
      status: 'pending',
      proof: 'إثبات',
      created_at: now,
    });
    this.appSettings.set('welcome_bonus', { amount: 100 });
  }

  adminIdFor(tg) {
    return this.adminUsers.get(tg);
  }

  adminInit(tg) {
    return signInitData({
      user: JSON.stringify({
        id: tg,
        first_name: 'أدمن تجريبي',
        username: `admin_${tg}`,
        language_code: 'ar',
      }),
    });
  }

  async handleRpc(name, args) {
    if (!name.startsWith('tamnha_admin_')) return super.handleRpc(name, args);
    const ok = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const num = (v) => Number(v || 0);
    const userById = (id) => this.users.get(id) || null;

    if (name === 'tamnha_admin_stats') {
      const users = [...this.users.values()];
      return ok({
        users: users.length,
        users_banned: users.filter((u) => u.is_banned || u.status === 'banned').length,
        users_active: users.filter((u) => !u.is_banned && u.status === 'active').length,
        balance_total_syp: users.reduce((a, u) => a + num(u.balance_syp), 0),
        diamonds_total: users.reduce((a, u) => a + num(u.diamonds), 0),
        tasks: this.tasks.length,
        tasks_active: this.tasks.filter((t) => t.active).length,
        submissions: this.submissions.length,
        submissions_pending: this.submissions.filter((s) => s.status === 'pending').length,
        withdrawals: this.withdrawals.length,
        withdrawals_pending: this.withdrawals.filter((w) => w.status === 'pending').length,
        deposits: this.deposits.size,
        deposits_pending: [...this.deposits.values()].filter((d) => d.status === 'pending').length,
      });
    }

    if (name === 'tamnha_admin_list_users') {
      const q = String(args.p_query || '').trim().toLowerCase();
      let rows = [...this.users.values()].filter((u) => {
        if (!q) return true;
        return [u.username, u.first_name, u.last_name, u.phone, u.telegram_id]
          .filter((v) => v !== null && v !== undefined)
          .some((v) => String(v).toLowerCase().includes(q));
      });
      const total = rows.length;
      rows = rows.slice(args.p_offset || 0, (args.p_offset || 0) + (args.p_limit || 30));
      return ok({ ok: true, items: rows, total, limit: args.p_limit, offset: args.p_offset });
    }

    if (name === 'tamnha_admin_set_ban') {
      const u = userById(args.p_user);
      if (!u) return ok({ ok: false, code: 'user_not_found' });
      if (args.p_banned) {
        u.is_banned = true;
        u.status = 'banned';
        u.status_reason = args.p_reason || null;
      } else {
        u.is_banned = false;
        if (u.status === 'banned') u.status = 'active';
        u.status_reason = null;
      }
      return ok({ ok: true, user: u });
    }

    if (name === 'tamnha_admin_adjust_balance') {
      const delta = Number(args.p_delta);
      if (!delta) return ok({ ok: false, code: 'invalid_amount' });
      const u = userById(args.p_user);
      if (!u) return ok({ ok: false, code: 'user_not_found' });
      const next = num(u.balance_syp) + delta;
      if (next < 0) return ok({ ok: false, code: 'insufficient_balance', balance_syp: u.balance_syp });
      u.balance_syp = next;
      const tx = {
        id: randomUUID(),
        user_id: u.id,
        kind: 'admin_adjust',
        amount_syp: delta,
        amount_diamonds: 0,
        note: args.p_note || 'تعديل رصيد من الإدارة',
        ref: 'ADMIN-TEST',
        created_at: new Date().toISOString(),
      };
      this.transactions.push(tx);
      return ok({ ok: true, balance_syp: next, transaction: tx });
    }

    if (name === 'tamnha_admin_list_tasks') {
      return ok({ ok: true, items: [...this.tasks] });
    }

    if (name === 'tamnha_admin_task_upsert') {
      if (args.p_id) {
        const t = this.tasks.find((x) => x.id === args.p_id);
        if (!t) return ok({ ok: false, code: 'task_not_found' });
        Object.assign(t, {
          title: args.p_title,
          description: args.p_description,
          kind: args.p_kind,
          url: args.p_url,
          reward_syp: args.p_reward_syp,
          reward_diamonds: args.p_reward_diamonds,
          active: args.p_active,
        });
        return ok({ ok: true, task: t });
      }
      const t = {
        id: randomUUID(),
        title: args.p_title,
        description: args.p_description,
        kind: args.p_kind,
        url: args.p_url,
        reward_syp: args.p_reward_syp,
        reward_diamonds: args.p_reward_diamonds,
        active: args.p_active,
        created_at: new Date().toISOString(),
      };
      this.tasks.push(t);
      return ok({ ok: true, task: t });
    }

    if (name === 'tamnha_admin_task_toggle') {
      const t = this.tasks.find((x) => x.id === args.p_id);
      if (!t) return ok({ ok: false, code: 'task_not_found' });
      t.active = args.p_active;
      return ok({ ok: true, task: t });
    }

    if (name === 'tamnha_admin_list_submissions') {
      let rows = this.submissions.map((s) => {
        const u = userById(s.user_id) || {};
        const t = this.tasks.find((x) => x.id === s.task_id) || {};
        return {
          ...s,
          username: u.username,
          first_name: u.first_name,
          telegram_id: u.telegram_id,
          task_title: t.title,
          reward_syp: t.reward_syp || 0,
          reward_diamonds: t.reward_diamonds || 0,
        };
      });
      if (args.p_status) rows = rows.filter((s) => s.status === args.p_status);
      return ok({ ok: true, items: rows, total: rows.length });
    }

    if (name === 'tamnha_admin_review_submission') {
      const s = this.submissions.find((x) => x.id === args.p_submission);
      if (!s) return ok({ ok: false, code: 'submission_not_found' });
      if (s.status !== 'pending') return ok({ ok: false, code: 'already_reviewed', status: s.status });
      if (!args.p_approve) {
        s.status = 'rejected';
        s.review_note = args.p_note || null;
        return ok({ ok: true, status: 'rejected' });
      }
      const t = this.tasks.find((x) => x.id === s.task_id);
      if (!t) return ok({ ok: false, code: 'task_not_found' });
      s.status = 'approved';
      s.review_note = args.p_note || null;
      const u = userById(s.user_id);
      const syp = num(t.reward_syp);
      const gems = num(t.reward_diamonds);
      if (syp > 0 || gems > 0) {
        u.balance_syp = num(u.balance_syp) + syp;
        u.diamonds = num(u.diamonds) + gems;
        this.transactions.push({
          id: randomUUID(),
          user_id: u.id,
          kind: 'task_reward',
          amount_syp: syp,
          amount_diamonds: gems,
          note: `مكافأة مهمة: ${t.title}`,
          ref: s.id,
          created_at: new Date().toISOString(),
        });
      }
      return ok({ ok: true, status: 'approved', reward_syp: syp, reward_diamonds: gems, balance_syp: u.balance_syp });
    }

    if (name === 'tamnha_admin_list_withdrawals') {
      let rows = this.withdrawals.map((w) => {
        const u = userById(w.user_id) || {};
        const m = this.withdrawMethods.find((x) => x.id === w.method_id) || {};
        return { ...w, username: u.username, first_name: u.first_name, telegram_id: u.telegram_id, method_name: m.name };
      });
      if (args.p_status) rows = rows.filter((w) => w.status === args.p_status);
      return ok({ ok: true, items: rows, total: rows.length });
    }

    if (name === 'tamnha_admin_withdraw_action') {
      const w = this.withdrawals.find((x) => x.id === args.p_withdrawal);
      if (!w) return ok({ ok: false, code: 'withdrawal_not_found' });
      if (w.status !== 'pending') return ok({ ok: false, code: 'already_processed', status: w.status });
      if (args.p_action === 'paid') {
        w.status = 'paid';
        w.processed_at = new Date().toISOString();
        return ok({ ok: true, status: 'paid' });
      }
      w.status = 'rejected';
      w.processed_at = new Date().toISOString();
      const u = userById(w.user_id);
      u.balance_syp = num(u.balance_syp) + num(w.amount_syp);
      this.transactions.push({
        id: randomUUID(),
        user_id: u.id,
        kind: 'withdraw_refund',
        amount_syp: num(w.amount_syp),
        amount_diamonds: 0,
        note: 'إرجاع طلب سحب مرفوض',
        ref: w.id,
        created_at: new Date().toISOString(),
      });
      return ok({ ok: true, status: 'rejected', refunded_syp: w.amount_syp, balance_syp: u.balance_syp });
    }

    if (name === 'tamnha_admin_list_deposits') {
      let rows = [...this.deposits.values()].map((d) => {
        const u = userById(d.user_id) || {};
        return { ...d, username: u.username, first_name: u.first_name, telegram_id: u.telegram_id };
      });
      if (args.p_status) rows = rows.filter((d) => d.status === args.p_status);
      return ok({ ok: true, items: rows, total: rows.length });
    }

    if (name === 'tamnha_admin_deposit_action') {
      const d = [...this.deposits.values()].find((x) => x.id === args.p_deposit);
      if (!d) return ok({ ok: false, code: 'deposit_not_found' });
      if (d.status !== 'pending') return ok({ ok: false, code: 'already_processed', status: d.status });
      if (args.p_action === 'reject') {
        d.status = 'rejected';
        return ok({ ok: true, status: 'rejected' });
      }
      d.status = 'confirmed';
      d.confirmed_at = new Date().toISOString();
      const u = userById(d.user_id);
      u.balance_syp = num(u.balance_syp) + num(d.amount_syp);
      this.transactions.push({
        id: randomUUID(),
        user_id: u.id,
        kind: 'deposit',
        amount_syp: num(d.amount_syp),
        amount_diamonds: 0,
        note: 'إيداع مؤكد',
        ref: d.ref,
        created_at: new Date().toISOString(),
      });
      return ok({ ok: true, status: 'confirmed', credited_syp: d.amount_syp, balance_syp: u.balance_syp });
    }

    if (name === 'tamnha_admin_list_settings') {
      return ok({
        ok: true,
        items: [...this.appSettings.entries()].map(([key, value]) => ({ key, value })),
      });
    }

    if (name === 'tamnha_admin_set_setting') {
      this.appSettings.set(args.p_key, args.p_value);
      return ok({ ok: true, setting: { key: args.p_key, value: args.p_value } });
    }

    if (name === 'tamnha_admin_delete_setting') {
      const deleted = this.appSettings.delete(args.p_key);
      return ok({ ok: true, deleted });
    }

    if (name === 'tamnha_admin_list_methods') {
      return ok({ ok: true, items: [...this.withdrawMethods] });
    }

    if (name === 'tamnha_admin_method_upsert') {
      if (args.p_id) {
        const m = this.withdrawMethods.find((x) => x.id === args.p_id);
        if (!m) return ok({ ok: false, code: 'method_not_found' });
        Object.assign(m, { name: args.p_name, icon: args.p_icon, min_syp: args.p_min_syp, active: args.p_active });
        return ok({ ok: true, method: m });
      }
      const m = { id: randomUUID(), name: args.p_name, icon: args.p_icon, min_syp: args.p_min_syp, active: args.p_active };
      this.withdrawMethods.push(m);
      return ok({ ok: true, method: m });
    }

    if (name === 'tamnha_admin_method_delete') {
      const i = this.withdrawMethods.findIndex((x) => x.id === args.p_id);
      if (i < 0) return ok({ ok: false, code: 'method_not_found' });
      if (this.withdrawals.some((w) => w.method_id === args.p_id)) {
        this.withdrawMethods[i].active = false;
        return ok({ ok: true, deleted: false, deactivated: true });
      }
      this.withdrawMethods.splice(i, 1);
      return ok({ ok: true, deleted: true, deactivated: false });
    }

    throw new Error(`AdminFakeSupabase: unhandled RPC ${name}`);
  }
}

let db;
let restoreNetwork;

beforeEach(() => {
  db = new AdminFakeSupabase();
  db.seed();
  restoreNetwork = installFakeNetwork(db);
});

afterEach(() => {
  restoreNetwork();
});

const GET_ROUTES = [
  '/api/admin/stats',
  '/api/admin/users',
  '/api/admin/tasks',
  '/api/admin/submissions',
  '/api/admin/withdrawals',
  '/api/admin/deposits',
  '/api/admin/settings',
  '/api/admin/methods',
];

const POST_ROUTES = [
  ['/api/admin/users/ban', { user_id: FIXTURES.userA, banned: true }],
  ['/api/admin/users/balance', { user_id: FIXTURES.userA, delta: 100 }],
  ['/api/admin/tasks', { title: 'x' }],
  ['/api/admin/tasks/toggle', { id: TASK_UUID, active: false }],
  ['/api/admin/submissions/review', { id: '99999999-9999-4999-8999-999999999999', approve: true }],
  ['/api/admin/withdrawals/action', { id: '11111111-1111-4111-8111-111111111111', action: 'paid' }],
  ['/api/admin/deposits/action', { id: '11111111-1111-4111-8111-111111111111', action: 'confirm' }],
  ['/api/admin/settings', { key: 'k', value: 1 }],
  ['/api/admin/settings/delete', { key: 'k' }],
  ['/api/admin/methods', { name: 'x' }],
  ['/api/admin/methods/delete', { id: FIXTURES.methodActive }],
];

test('Admin security: unauthenticated requests to /api/admin/* get 401', async () => {
  for (const route of GET_ROUTES) {
    const res = await callWorker(route, { env: ADMIN_ENV });
    assert.equal(res.status, 401, route);
    assert.equal(res.json.error.code, 'unauthorized', route);
  }
  assert.equal(db.calls.length, 0);
});

test('Admin security: regular user is rejected 403 on every admin route', async () => {
  // نجرب كل مسارات GET + POST بمستخدم عادي (أ و ب بالتناوب لتجنب حد الكتابة)
  let i = 0;
  for (const route of GET_ROUTES) {
    const res = await callWorker(route, { initData: initDataFor('a'), env: ADMIN_ENV });
    assert.equal(res.status, 403, `GET ${route}`);
    assert.equal(res.json.error.code, 'forbidden', `GET ${route}`);
  }
  for (const [route, body] of POST_ROUTES) {
    const kind = i++ % 2 === 0 ? 'a' : 'b';
    const res = await callWorker(route, { method: 'POST', initData: initDataFor(kind), body, env: ADMIN_ENV });
    assert.equal(res.status, 403, `POST ${route}`);
    assert.equal(res.json.error.code, 'forbidden', `POST ${route}`);
  }
  // لا شيء من محاولات غير الأدمن وصل إلى RPC إداري
  const adminCalls = db.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/tamnha_admin_'));
  assert.equal(adminCalls.length, 0);
});

test('Admin security: ADMIN_IDS missing or not matching means 403 (no default id in code)', async () => {
  const noEnv = await callWorker('/api/admin/stats', { initData: initDataFor('a'), env: TEST_ENV });
  assert.equal(noEnv.status, 403);

  const otherAdmin = await callWorker('/api/admin/stats', { initData: db.adminInit(ADMIN_TG), env: { ...TEST_ENV, ADMIN_IDS: '12345' } });
  assert.equal(otherAdmin.status, 403);

  const wrongUsername = await callWorker('/api/admin/stats', {
    initData: signInitData({
      user: JSON.stringify({ id: 777000999, first_name: 'x', username: 'admin_777999001', language_code: 'ar' }),
    }),
    env: ADMIN_ENV,
  });
  assert.equal(wrongUsername.status, 403, 'username must never grant admin');
});

test('Admin profile flag: /api/me returns is_admin only for ADMIN_IDS members', async () => {
  const normal = await callWorker('/api/me', { initData: initDataFor('a'), env: ADMIN_ENV });
  assert.equal(normal.status, 200);
  assert.equal(normal.json.profile.is_admin, false);

  const admin = await callWorker('/api/me', { initData: db.adminInit(ADMIN_TG), env: ADMIN_ENV });
  assert.equal(admin.status, 200);
  assert.equal(admin.json.profile.is_admin, true);
});

test('Admin stats + users: search, ban/unban, balance adjust with transaction', async () => {
  const init = db.adminInit(ADMIN_2_TG);
  const stats = await callWorker('/api/admin/stats', { initData: init, env: ADMIN_ENV });
  assert.equal(stats.status, 200);
  assert.equal(stats.json.stats.users, 8);
  assert.equal(stats.json.stats.submissions_pending, 2);
  assert.equal(stats.json.stats.deposits_pending, 1);

  const list = await callWorker('/api/admin/users?q=user_b', { initData: init, env: ADMIN_ENV });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 1);
  assert.equal(list.json.items[0].id, FIXTURES.userB);

  const ban = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, banned: true, reason: 'مخالفة' },
  });
  assert.equal(ban.status, 200);
  assert.equal(ban.json.user.is_banned, true);
  assert.equal(db.users.get(FIXTURES.userB).status, 'banned');

  const unban = await callWorker('/api/admin/users/ban', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userB, banned: false },
  });
  assert.equal(unban.status, 200);
  assert.equal(db.users.get(FIXTURES.userB).is_banned, false);
  assert.equal(db.users.get(FIXTURES.userB).status, 'active');

  const before = db.users.get(FIXTURES.userA).balance_syp;
  const txBefore = db.transactions.length;
  const adjust = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta: '1500.5', note: 'تعويض' },
  });
  assert.equal(adjust.status, 200);
  assert.equal(adjust.json.balance_syp, before + 1500.5);
  assert.equal(db.transactions.length, txBefore + 1);
  assert.equal(db.transactions.at(-1).kind, 'admin_adjust');
  assert.equal(db.transactions.at(-1).amount_syp, 1500.5);

  const negative = await callWorker('/api/admin/users/balance', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { user_id: FIXTURES.userA, delta: -9999999 },
  });
  assert.equal(negative.status, 409);
  assert.equal(negative.json.error.code, 'insufficient_balance');
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, before + 1500.5);
});

test('Admin tasks: list, create, edit, toggle', async () => {
  const init = db.adminInit(ADMIN_2_TG);
  const list = await callWorker('/api/admin/tasks', { initData: init, env: ADMIN_ENV });
  assert.equal(list.status, 200);
  assert.ok(list.json.items.some((t) => t.id === TASK_UUID));

  const created = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { title: 'مهمة جديدة', description: 'وصف', kind: 'video', url: 'https://example.com/x', reward_syp: '500', reward_diamonds: 3, active: true },
  });
  assert.equal(created.status, 200);
  const newId = created.json.task.id;
  assert.equal(created.json.task.reward_syp, 500);
  assert.equal(created.json.task.reward_diamonds, 3);

  const edited = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: newId, title: 'معدلة', reward_syp: 750, reward_diamonds: 4, active: true },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.task.title, 'معدلة');
  assert.equal(edited.json.task.reward_syp, 750);

  const toggled = await callWorker('/api/admin/tasks/toggle', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: newId, active: false },
  });
  assert.equal(toggled.status, 200);
  assert.equal(toggled.json.task.active, false);

  const badUrl = await callWorker('/api/admin/tasks', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { title: 'رابط خربان', url: 'javascript:alert(1)' },
  });
  assert.equal(badUrl.status, 400);
  assert.equal(badUrl.json.error.code, 'invalid_url');
});

test('Admin submissions: approve credits reward once, reject does not, double review 409', async () => {
  const init = db.adminInit(ADMIN_3_TG);
  const pending = await callWorker('/api/admin/submissions?status=pending', { initData: init, env: ADMIN_ENV });
  assert.equal(pending.status, 200);
  assert.ok(pending.json.items.length >= 1);

  const beforeBalance = db.users.get(FIXTURES.userB).balance_syp;
  const beforeGems = db.users.get(FIXTURES.userB).diamonds || 0;
  const txBefore = db.transactions.length;
  const approve = await callWorker('/api/admin/submissions/review', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: '99999999-9999-4999-8999-999999999999', approve: true, note: 'مقبول' },
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.json.status, 'approved');
  assert.equal(approve.json.reward_syp, 2500);
  assert.equal(approve.json.reward_diamonds, 7);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, beforeBalance + 2500);
  assert.equal(db.users.get(FIXTURES.userB).diamonds, beforeGems + 7);
  assert.equal(db.transactions.length, txBefore + 1);
  assert.equal(db.transactions.at(-1).kind, 'task_reward');

  const again = await callWorker('/api/admin/submissions/review', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: '99999999-9999-4999-8999-999999999999', approve: true },
  });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'already_reviewed');
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, beforeBalance + 2500);
});

test('Admin withdrawals: mark paid (no refund) or reject (refund balance + transaction)', async () => {
  const init = db.adminInit(ADMIN_3_TG);
  const list = await callWorker('/api/admin/withdrawals?status=pending', { initData: init, env: ADMIN_ENV });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 2);

  const [wA, wB] = db.withdrawals;
  const paid = await callWorker('/api/admin/withdrawals/action', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: wA.id, action: 'paid', note: 'تم التحويل' },
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.json.status, 'paid');
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, 50000);

  const beforeB = db.users.get(FIXTURES.userB).balance_syp;
  const txBefore = db.transactions.length;
  const rejected = await callWorker('/api/admin/withdrawals/action', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: wB.id, action: 'reject', note: 'عنوان خاطئ' },
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.status, 'rejected');
  assert.equal(rejected.json.refunded_syp, 2500);
  assert.equal(db.users.get(FIXTURES.userB).balance_syp, beforeB + 2500);
  assert.equal(db.transactions.length, txBefore + 1);
  assert.equal(db.transactions.at(-1).kind, 'withdraw_refund');

  const again = await callWorker('/api/admin/withdrawals/action', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: wB.id, action: 'reject' },
  });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'already_processed');
});

test('Admin deposits: confirm credits balance once, reject does not', async () => {
  const init = db.adminInit(ADMIN_4_TG);
  const dep = db.deposits.get('DEP-FIXTURE-A');
  const list = await callWorker('/api/admin/deposits?status=pending', { initData: init, env: ADMIN_ENV });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 1);

  const before = db.users.get(FIXTURES.userA).balance_syp;
  const confirm = await callWorker('/api/admin/deposits/action', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: dep.id, action: 'confirm', note: 'وصل التحويل' },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.status, 'confirmed');
  assert.equal(confirm.json.credited_syp, 5000);
  assert.equal(db.users.get(FIXTURES.userA).balance_syp, before + 5000);
  assert.equal(dep.status, 'confirmed');

  const again = await callWorker('/api/admin/deposits/action', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: dep.id, action: 'confirm' },
  });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'already_processed');
});

test('Admin settings and withdraw methods CRUD', async () => {
  const init = db.adminInit(ADMIN_4_TG);
  const settings = await callWorker('/api/admin/settings', { initData: init, env: ADMIN_ENV });
  assert.equal(settings.status, 200);
  assert.ok(settings.json.items.some((s) => s.key === 'welcome_bonus'));

  const save = await callWorker('/api/admin/settings', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { key: 'min_withdraw', value: { syp: 5000 } },
  });
  assert.equal(save.status, 200);
  assert.deepEqual(db.appSettings.get('min_withdraw'), { syp: 5000 });

  const badKey = await callWorker('/api/admin/settings', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { key: 'Bad Key!', value: 1 },
  });
  assert.equal(badKey.status, 400);

  const del = await callWorker('/api/admin/settings/delete', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { key: 'min_withdraw' },
  });
  assert.equal(del.status, 200);
  assert.equal(del.json.deleted, true);

  const methods = await callWorker('/api/admin/methods', { initData: init, env: ADMIN_ENV });
  assert.equal(methods.status, 200);
  assert.equal(methods.json.items.length, 2);

  const addMethod = await callWorker('/api/admin/methods', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { name: 'الهرم', min_syp: 2000, active: true },
  });
  assert.equal(addMethod.status, 200);
  const methodId = addMethod.json.method.id;
  assert.equal(addMethod.json.method.min_syp, 2000);

  const editMethod = await callWorker('/api/admin/methods', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: methodId, name: 'الهرم المحدّث', min_syp: 3000, active: false },
  });
  assert.equal(editMethod.status, 200);
  assert.equal(editMethod.json.method.active, false);

  // طريقة مستخدمة في طلب سحب سابق → تُعطّل بدل الحذف
  const delUsed = await callWorker('/api/admin/methods/delete', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: FIXTURES.methodActive },
  });
  assert.equal(delUsed.status, 200);
  assert.equal(delUsed.json.deleted, false);
  assert.equal(delUsed.json.deactivated, true);
  assert.equal(db.withdrawMethods.find((m) => m.id === FIXTURES.methodActive).active, false);

  const delUnused = await callWorker('/api/admin/methods/delete', {
    method: 'POST',
    initData: init,
    env: ADMIN_ENV,
    body: { id: methodId },
  });
  assert.equal(delUnused.status, 200);
  assert.equal(delUnused.json.deleted, true);
});

// Test-only harness: fake Supabase in memory + Telegram initData signer.
// It never contacts production, Telegram, Supabase, or Cloudflare.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID, createHmac } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.resolve(here, '../../worker/src/index.js');
let workerSource = await readFile(workerPath, 'utf8');
// data: URL لا يحلّ الاستيرادات النسبية — ندمج الوحدات المحلية (مثل admin.js) داخل المصدر.
for (const m of [...workerSource.matchAll(/^import\s+\{[^}]*\}\s+from\s+['"]\.\/([^'"]+)['"];?\s*$/gm)]) {
  const depSource = await readFile(path.resolve(path.dirname(workerPath), m[1]), 'utf8');
  workerSource = workerSource.replace(m[0], depSource.replace(/^export\s+/gm, ''));
}
const workerModule = await import(
  `data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}#test-${Date.now()}`
);

export const worker = workerModule.default;
// تصفير نوافذ rate limiting في الذاكرة بين الاختبارات حتى لا تتأثر بالطلب السابق.
export function resetRateLimits() {
  if (typeof workerModule.resetRateLimits === 'function') workerModule.resetRateLimits();
}

export const TEST_ENV = Object.freeze({
  SUPABASE_URL: 'https://fake-supabase.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-not-real',
  SUPABASE_ANON_KEY: 'test-anon-key-not-real',
  WEBHOOK_SECRET: 'test-webhook-secret-not-real',
  BOT_TOKEN: '123456789:TEST_ONLY_FAKE_BOT_TOKEN',
  TELEGRAM_BOT_TOKEN: '123456789:TEST_ONLY_FAKE_BOT_TOKEN',
  ALLOWED_ORIGIN: 'http://localhost:3000',
});

export const TG_IDS = Object.freeze({
  userA: 777000111,
  userB: 777000222,
  banned: 777000333,
  ghost: 777000444,
  restricted: 777000555,
});

export const FIXTURES = Object.freeze({
  userA: '11111111-1111-4111-8111-111111111111',
  userB: '22222222-2222-4222-8222-222222222222',
  bannedUser: '33333333-3333-4333-8333-333333333333',
  restrictedUser: '44444444-4444-4444-8444-444444444444',
  taskOpen: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  taskOpen2: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  taskInactive: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  methodActive: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  methodActive2: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  methodInactive: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
});

// مستخدمون إضافيون لاختبارات الإحالة (لا يتعارضون مع مستخدمي الـ seed).
export const REF_TG_IDS = Object.freeze({
  friend1: 777000611,
  friend2: 777000622,
  friend3: 777000633,
  friend4: 777000644,
});

function signDataCheckString(params, token) {
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  return createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
}

/**
 * Signs Telegram WebApp initData with a fake test bot token.
 * Pass `token` to simulate data signed by another bot.
 */
export function signInitData(fields = {}, token = TEST_ENV.BOT_TOKEN) {
  const now = Math.floor(Date.now() / 1000);
  const base = {
    auth_date: String(now),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify({
      id: TG_IDS.userA,
      first_name: 'مستخدم أ',
      last_name: '',
      username: 'user_a_fake',
      language_code: 'ar',
      photo_url: 'https://t.me/i/userpic/320/fake-a.jpg',
    }),
    ...fields,
  };
  const params = new URLSearchParams(base);
  params.set('hash', signDataCheckString(params, token));
  return params.toString();
}

export function validInitData(overrides = {}, token = TEST_ENV.BOT_TOKEN) {
  return signInitData(overrides, token);
}

export function initDataFor(kind) {
  const profiles = {
    a: {
      id: TG_IDS.userA,
      first_name: 'مستخدم أ',
      last_name: '',
      username: 'user_a_fake',
      language_code: 'ar',
      photo_url: 'https://t.me/i/userpic/320/fake-a.jpg',
    },
    b: {
      id: TG_IDS.userB,
      first_name: 'مستخدم ب',
      last_name: '',
      username: 'user_b_fake',
      language_code: 'ar',
      photo_url: '',
    },
    banned: {
      id: TG_IDS.banned,
      first_name: 'موقوف',
      last_name: '',
      username: 'banned_fake',
      language_code: 'ar',
      photo_url: '',
    },
    ghost: {
      id: TG_IDS.ghost,
      first_name: 'زائر جديد',
      last_name: '',
      username: 'ghost_fake',
      language_code: 'ar',
      photo_url: '',
    },
    restricted: {
      id: TG_IDS.restricted,
      first_name: 'قيد المراجعة',
      last_name: '',
      username: 'restricted_fake',
      language_code: 'ar',
      photo_url: '',
    },
  };
  if (!profiles[kind]) throw new Error(`unknown initData fixture: ${kind}`);
  return signInitData({ user: JSON.stringify(profiles[kind]) });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function eqFilter(searchParams) {
  const filters = [];
  for (const [key, value] of searchParams.entries()) {
    if (['select', 'limit', 'order', 'on_conflict', 'columns'].includes(key)) continue;
    if (value.startsWith('eq.')) filters.push([key, value.slice(3)]);
  }
  return filters;
}

export class FakeSupabase {
  constructor() {
    this.users = new Map();
    this.tasks = [];
    this.submissions = [];
    this.deposits = new Map();
    this.withdrawals = [];
    this.transactions = [];
    this.withdrawMethods = [];
    this.calls = [];
    // أسماء مستخدمين محجوزة في القاعدة لاختبار صراع اسم المستخدم عند أول دخول.
    this.takenUsernames = new Set();
    // إضافات 005/006 (اختبارات المسارات الجديدة)
    this.diamondDeposits = new Map();
    this.referrals = [];
    this.telegramCalls = [];
    this.telegramPlan = {};
    this.rpcFailures = new Map();
    this.dbFailures = new Map();
  }

  seed() {
    const now = '2026-12-25T00:00:00.000Z';
    this.users.set(FIXTURES.userA, {
      id: FIXTURES.userA,
      telegram_id: TG_IDS.userA,
      username: 'user_a_fake',
      first_name: 'مستخدم أ',
      balance_syp: 50000,
      diamonds: 0,
      notify_friend_join: true,
      is_banned: false,
      status: 'active',
      photo_url: null,
      created_at: now,
    });
    this.users.set(FIXTURES.userB, {
      id: FIXTURES.userB,
      telegram_id: TG_IDS.userB,
      username: 'user_b_fake',
      first_name: 'مستخدم ب',
      balance_syp: 90000,
      diamonds: 0,
      notify_friend_join: true,
      is_banned: false,
      status: 'active',
      photo_url: null,
      created_at: now,
    });
    this.users.set(FIXTURES.bannedUser, {
      id: FIXTURES.bannedUser,
      telegram_id: TG_IDS.banned,
      username: 'banned_fake',
      first_name: 'موقوف',
      balance_syp: 100000,
      diamonds: 0,
      notify_friend_join: true,
      is_banned: true,
      status: 'banned',
      photo_url: null,
      created_at: now,
    });
    this.users.set(FIXTURES.restrictedUser, {
      id: FIXTURES.restrictedUser,
      telegram_id: TG_IDS.restricted,
      username: 'restricted_fake',
      first_name: 'قيد المراجعة',
      balance_syp: 20000,
      diamonds: 0,
      notify_friend_join: true,
      is_banned: false,
      status: 'restricted',
      photo_url: null,
      created_at: now,
    });

    this.tasks = [
      { id: FIXTURES.taskOpen, active: true, title: 'مهمة تجريبية مفتوحة', reward_gems: 25, created_at: now },
      { id: FIXTURES.taskOpen2, active: true, title: 'مهمة تجريبية مفتوحة ثانية', reward_gems: 40, created_at: now },
      { id: FIXTURES.taskInactive, active: false, title: 'مهمة تجريبية معطلة', reward_gems: 50, created_at: now },
    ];

    this.submissions = [
      {
        id: randomUUID(),
        user_id: FIXTURES.userA,
        task_id: FIXTURES.taskOpen,
        status: 'pending',
        proof: 'fixture proof',
        created_at: now,
      },
    ];

    this.withdrawMethods = [
      { id: FIXTURES.methodActive, active: true, name: 'Sham Cash', icon: 'wallet', min_syp: 1000 },
      { id: FIXTURES.methodInactive, active: false, name: 'طريقة معطلة', icon: 'wallet', min_syp: 1000 },
    ];

    this.withdrawals.push(
      {
        id: randomUUID(),
        user_id: FIXTURES.userA,
        method_id: FIXTURES.methodActive,
        address: 'عنوان تجريبي أ',
        amount_syp: 1500,
        status: 'pending',
        created_at: now,
      },
      {
        id: randomUUID(),
        user_id: FIXTURES.userB,
        method_id: FIXTURES.methodActive,
        address: 'عنوان تجريبي ب',
        amount_syp: 2500,
        status: 'pending',
        created_at: now,
      },
    );

    this.transactions.push(
      { id: randomUUID(), user_id: FIXTURES.userA, kind: 'deposit', amount_syp: 1500, note: 'أ', ref: 'A-1', created_at: now },
      { id: randomUUID(), user_id: FIXTURES.userB, kind: 'deposit', amount_syp: 2500, note: 'ب', ref: 'B-1', created_at: now },
    );

    this.deposits.set('DEP-FIXTURE-A', {
      id: randomUUID(),
      user_id: FIXTURES.userA,
      amount_syp: 5000,
      method: 'sham_cash',
      ref: 'DEP-FIXTURE-A',
      status: 'pending',
      created_at: now,
      confirmed_at: null,
    });
  }

  userByTelegramId(id) {
    return [...this.users.values()].find((u) => String(u.telegram_id) === String(id)) || null;
  }

  recordCall(url, init) {
    this.calls.push({
      method: (init.method || 'GET').toUpperCase(),
      path: url.pathname,
      query: url.search,
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : null,
    });
  }

  // اختبارات الفشل: rpcFailures.set(name, status) يفشل نداء RPC بـ HTTP، dbFailures.set(key, status) يفشل مسار REST.
  shouldFailRpc(name) {
    return this.rpcFailures.has(name) ? this.rpcFailures.get(name) : null;
  }

  failDb(key) {
    if (!this.dbFailures.has(key)) return null;
    return jsonResponse({ message: 'injected db failure' }, this.dbFailures.get(key));
  }

  async handle(url, init = {}) {
    this.recordCall(url, init);
    const method = (init.method || 'GET').toUpperCase();
    const pathname = url.pathname;
    const search = url.searchParams;
    const body = init.body ? JSON.parse(init.body) : null;

    if (pathname === '/rest/v1/withdraw_methods' && method === 'GET') {
      const injected = this.failDb('withdraw_methods');
      if (injected) return injected;
      let rows = [...this.withdrawMethods];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((m) => String(m[key]) === value);
      const order = search.get('order') || '';
      if (order.startsWith('min_syp.asc')) rows.sort((a, b) => Number(a.min_syp) - Number(b.min_syp));
      if (order.startsWith('min_syp.desc')) rows.sort((a, b) => Number(b.min_syp) - Number(a.min_syp));
      const limit = Number(search.get('limit') || 0);
      if (limit > 0) rows = rows.slice(0, limit);
      return jsonResponse(rows);
    }

    if (pathname === '/rest/v1/transactions' && method === 'GET') {
      const injected = this.failDb('transactions');
      if (injected) return injected;
      let rows = [...this.transactions];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((t) => String(t[key]) === value);
      const order = search.get('order') || '';
      if (order.startsWith('created_at.desc')) rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const limit = Number(search.get('limit') || 0);
      if (limit > 0) rows = rows.slice(0, limit);
      return jsonResponse(rows);
    }

    if (pathname === '/rest/v1/withdrawals' && method === 'GET') {
      const injected = this.failDb('withdrawals');
      if (injected) return injected;
      let rows = [...this.withdrawals];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((w) => String(w[key]) === value);
      const order = search.get('order') || '';
      if (order.startsWith('created_at.desc')) rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const limit = Number(search.get('limit') || 0);
      if (limit > 0) rows = rows.slice(0, limit);
      return jsonResponse(rows);
    }


    if (pathname.startsWith('/rest/v1/rpc/')) {
      return this.handleRpc(pathname.slice('/rest/v1/rpc/'.length), body || {});
    }

    if (pathname === '/rest/v1/users') {
      if (method === 'GET') {
        const filters = eqFilter(search);
        let rows = [...this.users.values()];
        for (const [key, value] of filters) rows = rows.filter((u) => String(u[key]) === value);
        return jsonResponse(rows.slice(0, Number(search.get('limit') || 100)));
      }
      if (method === 'POST') {
        const incoming = body || {};
        const existing =
          (incoming.id && this.users.get(incoming.id)) ||
          (incoming.telegram_id != null && this.userByTelegramId(incoming.telegram_id)) ||
          null;
        if (existing) {
          Object.assign(existing, incoming);
          return jsonResponse([existing], 200);
        }
        const created = {
          id: incoming.id || randomUUID(),
          telegram_id: incoming.telegram_id ?? null,
          username: incoming.username || null,
          first_name: incoming.first_name || null,
          balance_syp: 0,
          is_banned: false,
          status: 'active',
          photo_url: incoming.photo_url ?? null,
          created_at: new Date().toISOString(),
          ...incoming,
        };
        this.users.set(created.id, created);
        return jsonResponse([created], 201);
      }
      if (method === 'PATCH') {
        const filters = eqFilter(search);
        let rows = [...this.users.values()];
        for (const [key, value] of filters) rows = rows.filter((u) => String(u[key]) === value);
        for (const row of rows) Object.assign(row, body || {});
        return jsonResponse(rows, 200);
      }
    }

    if (pathname === '/rest/v1/tasks' && method === 'GET') {
      let rows = [...this.tasks];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((t) => String(t[key]) === value);
      return jsonResponse(rows);
    }

    if (pathname === '/rest/v1/task_submissions' && method === 'GET') {
      let rows = [...this.submissions];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((s) => String(s[key]) === value);
      rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return jsonResponse(rows);
    }

    if (pathname === '/rest/v1/deposits' && method === 'POST') {
      const incoming = body || {};
      if (this.deposits.has(incoming.ref)) return jsonResponse({ message: 'duplicate ref' }, 409);
      const row = {
        id: randomUUID(),
        user_id: incoming.user_id,
        amount_syp: Number(incoming.amount_syp),
        method: incoming.method || 'sham_cash',
        ref: incoming.ref,
        status: incoming.status || 'pending',
        created_at: new Date().toISOString(),
        confirmed_at: null,
      };
      this.deposits.set(row.ref, row);
      return jsonResponse([row], 201);
    }

    throw new Error(`FakeSupabase: unhandled ${method} ${pathname}${url.search}`);
  }

  async handleRpc(name, args) {
    const injected = this.shouldFailRpc(name);
    if (injected) return jsonResponse({ message: 'injected rpc failure' }, injected);

    if (name === 'tamnha_upsert_user') {
      let user = this.userByTelegramId(args.p_id);
      if (args.p_username && this.takenUsernames.has(args.p_username)) {
        return jsonResponse({ ok: false, code: 'username_conflict' });
      }
      const isNew = !user;
      if (!user) {
        user = {
          id: randomUUID(),
          telegram_id: args.p_id,
          username: args.p_username || `tg_${args.p_id}`,
          first_name: args.p_first || '',
          last_name: args.p_last || '',
          language_code: args.p_lang || 'ar',
          photo_url: args.p_photo || null,
          balance_syp: 0,
          diamonds: 0,
          notify_friend_join: true,
          is_banned: false,
          status: 'active',
          created_at: new Date().toISOString(),
        };
        this.users.set(user.id, user);
      } else {
        if (args.p_username) user.username = args.p_username;
        if (args.p_first) user.first_name = args.p_first;
        if (args.p_photo) user.photo_url = args.p_photo;
      }
      // 006: إحالة تُسجَّل مرة واحدة فقط عند إنشاء مستخدم جديد، وبلا إحالة ذاتية.
      const referral = { recorded: false, referrer: null };
      const ref = args.p_ref === null || args.p_ref === undefined || args.p_ref === '' ? null : Number(args.p_ref);
      if (isNew && ref !== null && Number.isSafeInteger(ref) && ref > 0 && ref !== Number(args.p_id)) {
        const referrer = this.userByTelegramId(ref);
        if (referrer && referrer.id !== user.id && !this.referrals.some((r) => r.referred_id === user.id)) {
          this.referrals.push({
            id: randomUUID(),
            referrer_id: referrer.id,
            referred_id: user.id,
            ref,
            created_at: new Date().toISOString(),
          });
          referral.recorded = true;
          referral.referrer = {
            telegram_id: referrer.telegram_id,
            first_name: referrer.first_name ?? null,
            notify_friend_join: referrer.notify_friend_join === true,
          };
        }
      }
      return jsonResponse({ ok: true, user, referral });
    }

    if (name === 'tamnha_submit_task') {
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned) return jsonResponse({ ok: false, code: 'banned' });
      const task = this.tasks.find((t) => t.id === args.p_task && t.active === true);
      if (!task) return jsonResponse({ ok: false, code: 'task_not_found' });
      if (this.submissions.some((s) => s.user_id === args.p_user && s.task_id === args.p_task)) {
        return jsonResponse({ ok: false, code: 'already_submitted' });
      }
      const row = {
        id: randomUUID(),
        user_id: args.p_user,
        task_id: args.p_task,
        status: 'pending',
        proof: args.p_proof ?? null,
        created_at: new Date().toISOString(),
      };
      this.submissions.push(row);
      return jsonResponse({ ok: true, submission_id: row.id, status: row.status });
    }

    if (name === 'tamnha_request_withdraw') {
      const amount = Number(args.p_amount);
      if (!Number.isFinite(amount) || amount <= 0) return jsonResponse({ ok: false, code: 'invalid_amount' });
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned) return jsonResponse({ ok: false, code: 'banned' });
      const method = this.withdrawMethods.find((m) => m.id === args.p_method && m.active === true);
      if (!method) return jsonResponse({ ok: false, code: 'method_not_found' });
      if (amount < Number(method.min_syp || 0)) {
        return jsonResponse({ ok: false, code: 'below_minimum', min_syp: method.min_syp });
      }
      if (Number(user.balance_syp) < amount) return jsonResponse({ ok: false, code: 'insufficient_balance' });
      user.balance_syp = Number((Number(user.balance_syp) - amount).toFixed(2));
      const withdrawal = {
        id: randomUUID(),
        user_id: args.p_user,
        method_id: args.p_method,
        address: args.p_address,
        amount_syp: amount,
        status: 'pending',
        created_at: new Date().toISOString(),
      };
      this.withdrawals.push(withdrawal);
      this.transactions.push({
        id: randomUUID(),
        user_id: args.p_user,
        kind: 'withdraw',
        amount_syp: -amount,
        note: 'طلب سحب قيد المراجعة',
        ref: withdrawal.id,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({ ok: true, withdrawal, balance_syp: user.balance_syp });
    }

    if (name === 'tamnha_confirm_deposit') {
      const dep = this.deposits.get(args.p_ref);
      if (!dep) return jsonResponse({ ok: false, code: 'deposit_not_found' });
      if (dep.status === 'confirmed') return jsonResponse({ ok: true, duplicate: true });
      if (dep.status !== 'pending') return jsonResponse({ ok: false, code: 'deposit_not_pending' });
      if (args.p_amount !== null && args.p_amount !== undefined && Number(args.p_amount) !== Number(dep.amount_syp)) {
        return jsonResponse({ ok: false, code: 'amount_mismatch' });
      }
      const user = this.users.get(dep.user_id);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      dep.status = 'confirmed';
      dep.confirmed_at = new Date().toISOString();
      user.balance_syp = Number((Number(user.balance_syp) + Number(dep.amount_syp)).toFixed(2));
      this.transactions.push({
        id: randomUUID(),
        user_id: dep.user_id,
        kind: 'deposit',
        amount_syp: Number(dep.amount_syp),
        note: 'إيداع مؤكد',
        ref: dep.ref,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({ ok: true, duplicate: false });
    }

    if (name === 'tamnha_create_diamond_deposit') {
      const ref = typeof args.p_ref === 'string' ? args.p_ref.trim() : '';
      if (!ref || ref.length < 3 || ref.length > 128) return jsonResponse({ ok: false, code: 'invalid_ref' });
      const diamonds = Number(args.p_diamonds);
      const stars = Number(args.p_stars);
      if (!Number.isInteger(diamonds) || !Number.isInteger(stars) || diamonds <= 0 || stars <= 0) {
        return jsonResponse({ ok: false, code: 'invalid_quantity' });
      }
      if (diamonds !== stars * 10) return jsonResponse({ ok: false, code: 'invalid_quantity' });
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned || user.status === 'banned') return jsonResponse({ ok: false, code: 'banned' });
      if (this.diamondDeposits.has(ref)) return jsonResponse({ ok: false, code: 'duplicate_ref' });
      const dep = {
        id: randomUUID(),
        user_id: args.p_user,
        ref,
        diamonds,
        stars,
        status: 'pending',
        invoice_link: null,
        telegram_payment_charge_id: null,
        paid_at: null,
        created_at: new Date().toISOString(),
      };
      this.diamondDeposits.set(ref, dep);
      return jsonResponse({ ok: true, deposit: dep });
    }

    if (name === 'tamnha_set_diamond_invoice') {
      const dep = this.diamondDeposits.get(args.p_ref);
      if (!dep) return jsonResponse({ ok: false, code: 'deposit_not_found' });
      if (dep.status !== 'pending') return jsonResponse({ ok: false, code: 'deposit_not_pending' });
      const link = typeof args.p_link === 'string' ? args.p_link.trim() : '';
      if (!link || link.length > 1024) return jsonResponse({ ok: false, code: 'invalid_link' });
      dep.invoice_link = link;
      return jsonResponse({ ok: true });
    }

    if (name === 'tamnha_fail_diamond_deposit') {
      const dep = this.diamondDeposits.get(args.p_ref);
      if (!dep) return jsonResponse({ ok: false, code: 'deposit_not_found' });
      if (dep.status === 'failed') return jsonResponse({ ok: true, duplicate: true });
      if (dep.status !== 'pending') return jsonResponse({ ok: false, code: 'deposit_not_pending' });
      dep.status = 'failed';
      return jsonResponse({ ok: true, duplicate: false });
    }

    if (name === 'tamnha_check_diamond_deposit') {
      if (args.p_currency !== 'XTR') return jsonResponse({ ok: false, code: 'invalid_currency' });
      const dep = this.diamondDeposits.get(args.p_ref);
      if (!dep) return jsonResponse({ ok: false, code: 'deposit_not_found' });
      if (dep.status !== 'pending') return jsonResponse({ ok: false, code: 'deposit_not_pending' });
      if (args.p_stars === null || args.p_stars === undefined || Number(args.p_stars) !== dep.stars) {
        return jsonResponse({ ok: false, code: 'amount_mismatch' });
      }
      return jsonResponse({ ok: true, diamonds: dep.diamonds, stars: dep.stars });
    }

    if (name === 'tamnha_confirm_diamond_deposit') {
      if (args.p_currency !== 'XTR') return jsonResponse({ ok: false, code: 'invalid_currency' });
      const charge = typeof args.p_charge === 'string' ? args.p_charge.trim() : '';
      if (!charge || charge.length > 256) return jsonResponse({ ok: false, code: 'invalid_charge' });
      const dep = this.diamondDeposits.get(args.p_ref);
      if (!dep) return jsonResponse({ ok: false, code: 'deposit_not_found' });
      if (dep.status === 'paid') {
        const owner = this.users.get(dep.user_id);
        return jsonResponse({
          ok: true,
          duplicate: true,
          diamonds: dep.diamonds,
          balance_diamonds: owner ? owner.diamonds : 0,
        });
      }
      if (dep.status !== 'pending') return jsonResponse({ ok: false, code: 'deposit_not_pending' });
      if (args.p_stars === null || args.p_stars === undefined || Number(args.p_stars) !== dep.stars) {
        return jsonResponse({ ok: false, code: 'amount_mismatch' });
      }
      if ([...this.diamondDeposits.values()].some((d) => d.id !== dep.id && d.telegram_payment_charge_id === charge)) {
        return jsonResponse({ ok: false, code: 'charge_conflict' });
      }
      const user = this.users.get(dep.user_id);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      dep.status = 'paid';
      dep.telegram_payment_charge_id = charge;
      dep.paid_at = new Date().toISOString();
      user.diamonds = Number(user.diamonds || 0) + dep.diamonds;
      this.transactions.push({
        id: randomUUID(),
        user_id: dep.user_id,
        kind: 'diamond_deposit',
        amount_syp: 0,
        amount_diamonds: dep.diamonds,
        note: 'إيداع ماسات بالنجوم',
        ref: dep.ref,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({
        ok: true,
        duplicate: false,
        diamonds: dep.diamonds,
        balance_diamonds: user.diamonds,
      });
    }

    if (name === 'tamnha_admin_stats') {
      const users = [...this.users.values()];
      return jsonResponse({
        ok: true,
        users: users.length,
        users_banned: users.filter((u) => u.is_banned || u.status === 'banned').length,
        balance_total_syp: users.reduce((s, u) => s + Number(u.balance_syp || 0), 0),
        tasks: this.tasks.length,
        withdrawals: this.withdrawals.length,
        deposits: this.deposits.size,
      });
    }

    if (name === 'tamnha_admin_list_users') {
      const q = String(args.p_query || '').toLowerCase();
      const items = [...this.users.values()].filter((u) => !q || String(u.username || '').toLowerCase().includes(q));
      return jsonResponse({ ok: true, items, total: items.length, limit: args.p_limit ?? 30, offset: args.p_offset ?? 0 });
    }

    throw new Error(`FakeSupabase: unhandled RPC ${name}`);
  }
}

const TELEGRAM_API_PREFIX = 'https://api.telegram.org/bot';

// شبكة وهمية لتيليجرام: لا تُسجّل التوكن أبدًا، فقط الميثود والـ payload.
// db.telegramPlan[method] يحدد السلوك: 'throw' | { ok:false, status?, description? } | { ok:true, result } | دالة (payload) => ...
function defaultTelegramResult(method, payload) {
  if (method === 'createInvoiceLink') {
    const seq = (payload && payload.payload) || 'invoice';
    return { ok: true, result: `https://t.me/$fake_invoice_${String(seq).replace(/[^A-Za-z0-9_]/g, '_')}` };
  }
  return { ok: true, result: true };
}

export function installFakeNetwork(db) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const urlString = typeof input === 'string' ? input : input?.url;
    if (urlString && urlString.startsWith(TELEGRAM_API_PREFIX)) {
      const rest = urlString.slice(TELEGRAM_API_PREFIX.length);
      const slash = rest.lastIndexOf('/');
      const method = slash === -1 ? rest : rest.slice(slash + 1);
      const payload = init.body ? JSON.parse(init.body) : null;
      db.telegramCalls.push({ method, payload });
      const plan = db.telegramPlan[method] !== undefined ? db.telegramPlan[method] : null;
      let outcome;
      if (typeof plan === 'function') outcome = await plan(payload);
      else if (plan === 'throw' || plan === 'http500') outcome = plan;
      else if (plan && typeof plan === 'object') outcome = plan;
      else outcome = defaultTelegramResult(method, payload);
      if (outcome === 'throw') throw new Error('simulated telegram network failure');
      if (outcome === 'http500') {
        return new Response(JSON.stringify({ ok: false, description: 'simulated telegram failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(outcome), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (!urlString || !urlString.startsWith(TEST_ENV.SUPABASE_URL)) {
      throw new Error(`Unexpected external network call in test: ${urlString}`);
    }
    return db.handle(new URL(urlString), init);
  };
  return () => {
    globalThis.fetch = originalFetch;
  };
}

export async function callWorker(
  pathname,
  { method = 'GET', initData, authorization, body, headers = {}, env = TEST_ENV } = {},
) {
  const finalHeaders = new Headers(headers);
  if (authorization !== undefined) finalHeaders.set('Authorization', authorization);
  if (initData !== undefined) finalHeaders.set('Authorization', `tma ${initData}`);
  let payload;
  if (body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const request = new Request(`https://tamnha-api.invalid${pathname}`, {
    method,
    headers: finalHeaders,
    body: payload,
  });
  const response = await worker.fetch(request, env);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { response, status: response.status, json, text };
}

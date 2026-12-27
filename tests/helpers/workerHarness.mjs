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

// 008: رمز الإحالة القصير مثل tamnha_gen_ref_code (T + base36 بـ 6 خانات).
export function genRefCode(telegramId) {
  const n = Math.abs(Number(telegramId) || 0);
  return 'T' + n.toString(36).toUpperCase().padStart(6, '0');
}

function ilikeMatch(value, pattern) {
  // PostgREST يقبل * أو % كبديل عن أي محارف؛ _ محرف واحد.
  const normalized = String(pattern).replace(/\*/g, '%');
  const re = new RegExp(
    '^' + normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$',
    'i',
  );
  return re.test(String(value ?? ''));
}

function parseOrFilter(orValue) {
  // or=(username.ilike.*abc*,first_name.ilike.*abc*) → قائمة شروط [field, op, value]
  const inner = String(orValue || '').replace(/^\(/, '').replace(/\)$/, '');
  return inner
    .split(',')
    .map((part) => part.split('.'))
    .filter((p) => p.length >= 3)
    .map((p) => [p[0], p[1], p.slice(2).join('.')]);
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
    // إضافات 007 (TON + حماية الأدمن + ماسات الأدمن)
    this.tonSettings = { diamonds_per_ton: 150, min_ton: 0.01 };
    this.tonIntents = new Map(); // telegram_id -> memo
    this.tonPayments = new Map(); // tx_hash -> row
    this.toncenterCalls = [];
    this.toncenterPlan = null; // null | 'throw' | 'http500' | { result } | دالة (url) => ...
    this.toncenterResult = []; // قائمة معاملات getTransactions الافتراضية
    // إضافات 008/009/010 (الإحالة بالماسات + القسائم + أكواد الاسترداد + التحويلات)
    this.appSettingsMap = new Map([
      ['referral', { reward_referrer_diamonds: 20, reward_referred_diamonds: 10 }],
    ]);
    this.vouchers = [];
    this.voucherCodes = [];
    this.userVouchers = [];
    this.redeemCodes = [];
    this.redeemCodeUses = [];
    this.transfers = [];
    // إضافات 012 (عجلة الحظ)
    this.wheelPrizes = [];
    this.wheelSpins = [];
    this.wheelRoll = null; // رقم اختياري بين 0 و1 لاختيار جائزة حتمية (null = Math.random)
    this.appSettingsMap.set('wheel', { daily_spins: 1 });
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
      ref_code: genRefCode(TG_IDS.userA),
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
      ref_code: genRefCode(TG_IDS.userB),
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
      ref_code: genRefCode(TG_IDS.banned),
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
      ref_code: genRefCode(TG_IDS.restricted),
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

  wheelDailySpins() {
    const v = this.appSettingsMap.get('wheel');
    const n = v && typeof v === 'object' ? Number(v.daily_spins) : 1;
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.floor(n))) : 1;
  }
  damascusDay(iso) {
    // تاريخ اليوم بتوقيت دمشق (UTC+3 شتاءً/UTC+3 ثابت حاليًا)
    const t = new Date(iso).getTime() + 3 * 3600 * 1000;
    return new Date(t).toISOString().slice(0, 10);
  }
  userByTelegramId(id) {
    return [...this.users.values()].find((u) => String(u.telegram_id) === String(id)) || null;
  }

  recordCall(url, init) {
    let parsed = null;
    if (typeof init.body === 'string') parsed = JSON.parse(init.body);
    else if (init.body instanceof Uint8Array) parsed = { bytes: init.body.length };
    this.calls.push({
      method: (init.method || 'GET').toUpperCase(),
      path: url.pathname,
      query: url.search,
      headers: init.headers || {},
      body: parsed,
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
    const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : null;

    if (pathname === '/rest/v1/ton_settings' && method === 'GET') {
      const injected = this.failDb('ton_settings');
      if (injected) return injected;
      return jsonResponse([{ id: 1, ...this.tonSettings }]);
    }

    // 008/009: جداول جديدة (للقراءة فقط غالبًا؛ الكتابة تتم عبر RPC).
    if (pathname === '/rest/v1/app_settings' && method === 'GET') {
      const key = search.get('key') ? String(search.get('key')).replace(/^eq\./, '') : null;
      const rows = [...this.appSettingsMap.entries()]
        .filter(([k]) => !key || k === key)
        .map(([k, value]) => ({ key: k, value }));
      return jsonResponse(rows);
    }

    const simpleTables = {
      '/rest/v1/vouchers': () => this.vouchers,
      '/rest/v1/voucher_codes': () => this.voucherCodes,
      '/rest/v1/user_vouchers': () => this.userVouchers,
      '/rest/v1/redeem_codes': () => this.redeemCodes,
      '/rest/v1/redeem_code_uses': () => this.redeemCodeUses,
      '/rest/v1/transfers': () => this.transfers,
    };
    if (simpleTables[pathname] && method === 'PATCH') {
      const rows = simpleTables[pathname]();
      const filters = eqFilter(search);
      let updated = [];
      for (const r of rows) {
        if (filters.every(([k, v]) => String(r[k]) === v)) {
          Object.assign(r, body || {});
          updated.push(r);
        }
      }
      return jsonResponse(updated, 200);
    }
    if (simpleTables[pathname] && method === 'GET') {
      const injected = this.failDb(pathname.replace('/rest/v1/', ''));
      if (injected) return injected;
      let rows = [...simpleTables[pathname]()];
      for (const [key, value] of eqFilter(search)) rows = rows.filter((r) => String(r[key]) === value);
      const order = search.get('order') || '';
      if (order.startsWith('created_at.desc')) rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      if (order.startsWith('created_at.asc')) rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      if (order.startsWith('sort_order.asc')) rows.sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
      const limit = Number(search.get('limit') || 0);
      const total = rows.length;
      if (limit > 0) rows = rows.slice(0, limit);
      const headers = {};
      if (String((init.headers || {})['Prefer'] || (init.headers || {})['prefer'] || '').includes('count=exact')) {
        headers['Content-Range'] = rows.length ? `0-${rows.length - 1}/${total}` : `*/${total}`;
      }
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json', ...headers } });
    }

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


    // 008+: رفع صور المهام إلى Supabase Storage (bucket عام task-images).
    if (pathname.startsWith('/storage/v1/object/task-images/') && method === 'POST') {
      if (!this.storageUploads) this.storageUploads = [];
      this.storageUploads.push({ path: pathname, bytes: init.body instanceof Uint8Array ? init.body.length : 0 });
      return jsonResponse({ Key: pathname.split('/').pop() }, 200);
    }

    if (pathname.startsWith('/rest/v1/rpc/')) {
      return this.handleRpc(pathname.slice('/rest/v1/rpc/'.length), body || {});
    }

    if (pathname === '/rest/v1/users') {
      const injected = this.failDb('users');
      if (injected) return injected;
      if (method === 'GET') {
        const filters = eqFilter(search);
        let rows = [...this.users.values()];
        for (const [key, value] of filters) rows = rows.filter((u) => String(u[key]) === value);
        // 009: البحث عن مستخدمين (ilike + or) للتحويل.
        for (const [key, value] of search.entries()) {
          if (key === 'or' || ['select', 'limit', 'order', 'on_conflict', 'columns'].includes(key)) continue;
          if (value.startsWith('ilike.')) {
            const pattern = value.slice('ilike.'.length);
            rows = rows.filter((u) => ilikeMatch(u[key], pattern));
          }
          if (value.startsWith('neq.')) {
            rows = rows.filter((u) => String(u[key]) !== value.slice(4));
          }
        }
        const orValue = search.get('or');
        if (orValue) {
          const conds = parseOrFilter(orValue);
          rows = rows.filter((u) =>
            conds.some(([field, op, val]) => {
              if (op === 'ilike') return ilikeMatch(u[field], val);
              if (op === 'eq') return String(u[field]) === val;
              return false;
            }),
          );
        }
        const order = search.get('order') || '';
        if (order.startsWith('first_name.asc')) rows.sort((a, b) => String(a.first_name || '').localeCompare(String(b.first_name || '')));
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
          ref_code: genRefCode(args.p_id),
          created_at: new Date().toISOString(),
        };
        this.users.set(user.id, user);
      } else {
        if (args.p_username) user.username = args.p_username;
        if (args.p_first) user.first_name = args.p_first;
        if (args.p_photo) user.photo_url = args.p_photo;
        if (!user.ref_code) user.ref_code = genRefCode(args.p_id);
      }
      // 006 + 010: إحالة تُسجَّل مرة واحدة فقط عند إنشاء مستخدم جديد، وبلا إحالة ذاتية،
      // والمكافأة ماسات للطرفين (الداعي 20 والمدعو 10 من app_settings.referral).
      const referral = {
        recorded: false,
        referrer: null,
        reward_referrer: 0,
        reward_referred: 0,
        reward_referrer_diamonds: 0,
        reward_referred_diamonds: 0,
      };
      // 008/010: p_ref قد يكون telegram_id رقميًا أو رمز إحالة نصيًا (T000ABC) يُحلّ إلى telegram_id.
      let ref = args.p_ref === null || args.p_ref === undefined || args.p_ref === '' ? null : Number(args.p_ref);
      if (ref !== null && !Number.isSafeInteger(ref) && typeof args.p_ref === 'string') {
        const code = args.p_ref.trim().toUpperCase();
        const owner = [...this.users.values()].find((u) => u.ref_code && String(u.ref_code).toUpperCase() === code);
        ref = owner ? Number(owner.telegram_id) : NaN;
      }
      if (isNew && ref !== null && Number.isSafeInteger(ref) && ref > 0 && ref !== Number(args.p_id)) {
        const referrer = this.userByTelegramId(ref);
        const bannedRef = referrer && (referrer.is_banned || referrer.status === 'banned');
        if (referrer && !bannedRef && referrer.id !== user.id && !this.referrals.some((r) => r.referred_id === user.id)) {
          const cfg = this.appSettingsMap.get('referral') || {};
          const rwRef = Number.isInteger(Number(cfg.reward_referrer_diamonds)) && cfg.reward_referrer_diamonds !== undefined
            ? Number(cfg.reward_referrer_diamonds)
            : 20;
          const rwNew = Number.isInteger(Number(cfg.reward_referred_diamonds)) && cfg.reward_referred_diamonds !== undefined
            ? Number(cfg.reward_referred_diamonds)
            : 10;
          const row = {
            id: randomUUID(),
            referrer_id: referrer.id,
            referred_id: user.id,
            ref,
            reward_referrer: 0,
            reward_referred: 0,
            reward_referrer_diamonds: rwRef,
            reward_referred_diamonds: rwNew,
            created_at: new Date().toISOString(),
          };
          this.referrals.push(row);
          referral.recorded = true;
          referral.referrer = {
            telegram_id: referrer.telegram_id,
            first_name: referrer.first_name ?? null,
            notify_friend_join: referrer.notify_friend_join === true,
          };
          referral.reward_referrer = rwRef;
          referral.reward_referred = rwNew;
          referral.reward_referrer_diamonds = rwRef;
          referral.reward_referred_diamonds = rwNew;
          if (rwRef > 0) {
            referrer.diamonds = Number(referrer.diamonds || 0) + rwRef;
            this.transactions.push({
              id: randomUUID(),
              user_id: referrer.id,
              kind: 'referral',
              amount_syp: 0,
              amount_diamonds: rwRef,
              note: 'مكافأة إحالة صديق',
              ref: row.id,
              created_at: new Date().toISOString(),
            });
          }
          if (rwNew > 0) {
            user.diamonds = Number(user.diamonds || 0) + rwNew;
            this.transactions.push({
              id: randomUUID(),
              user_id: user.id,
              kind: 'referral',
              amount_syp: 0,
              amount_diamonds: rwNew,
              note: 'مكافأة انضمام عبر رابط صديق',
              ref: row.id,
              created_at: new Date().toISOString(),
            });
          }
        }
      }
      return jsonResponse({ ok: true, user, referral });
    }

    if (name === 'tamnha_referral_stats') {
      const tg = Number(args.p_telegram_id);
      const cfg = this.appSettingsMap.get('referral') || {};
      const rwRef = Number(cfg.reward_referrer_diamonds ?? 20);
      const rwNew = Number(cfg.reward_referred_diamonds ?? 10);
      const empty = {
        code: null,
        invited_count: 0,
        earnings: 0,
        reward_amount: rwRef,
        reward_referrer_diamonds: rwRef,
        reward_referred_diamonds: rwNew,
      };
      const user = this.userByTelegramId(tg);
      if (!user) return jsonResponse(empty);
      if (!user.ref_code) user.ref_code = genRefCode(tg);
      const mine = this.referrals.filter((r) => r.referrer_id === user.id);
      return jsonResponse({
        ...empty,
        code: user.ref_code,
        invited_count: mine.length,
        earnings: mine.reduce((s, r) => s + Number(r.reward_referrer_diamonds || 0), 0),
      });
    }

    if (name === 'tamnha_resolve_ref_code') {
      const code = String(args.p_code || '').trim().toUpperCase();
      const user = [...this.users.values()].find((u) => u.ref_code && String(u.ref_code).toUpperCase() === code);
      return jsonResponse(user ? user.telegram_id : null);
    }

    if (name === 'tamnha_submit_task') {
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned) return jsonResponse({ ok: false, code: 'banned' });
      if (user.status === 'restricted') return jsonResponse({ ok: false, code: 'restricted' });
      const task = this.tasks.find((t) => t.id === args.p_task && t.active === true);
      if (!task) return jsonResponse({ ok: false, code: 'task_not_found' });
      if (this.submissions.some((s) => s.user_id === args.p_user && s.task_id === args.p_task)) {
        return jsonResponse({ ok: false, code: 'already_submitted' });
      }
      // 008: المهمة اليومية تُعتمد تلقائيًا وتُمنح مكافأتها فورًا.
      if (task.is_daily === true) {
        const row = {
          id: randomUUID(),
          user_id: args.p_user,
          task_id: args.p_task,
          status: 'approved',
          proof: null,
          reviewed_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };
        this.submissions.push(row);
        const syp = Number(task.reward_syp || 0);
        const gems = Number(task.reward_diamonds || task.reward_gems || 0);
        if (syp > 0 || gems > 0) {
          user.balance_syp = Number(user.balance_syp || 0) + syp;
          user.diamonds = Number(user.diamonds || 0) + gems;
          this.transactions.push({
            id: randomUUID(),
            user_id: user.id,
            kind: 'task_reward',
            amount_syp: syp,
            amount_diamonds: gems,
            note: `مكافأة مهمة يومية: ${task.title}`,
            ref: row.id,
            created_at: new Date().toISOString(),
          });
        }
        return jsonResponse({
          ok: true,
          submission_id: row.id,
          status: 'approved',
          auto_approved: true,
          reward_syp: syp,
          reward_diamonds: gems,
          balance_syp: user.balance_syp,
          balance_diamonds: user.diamonds,
        });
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

    // 008: مهام الأدمن مع image_url و is_daily.
    if (name === 'tamnha_admin_list_tasks') {
      const items = this.tasks.map((t) => ({
        ...t,
        image_url: t.image_url ?? null,
        is_daily: t.is_daily === true,
        reward_syp: t.reward_syp ?? 0,
        reward_diamonds: t.reward_diamonds ?? t.reward_gems ?? 0,
        pending_count: this.submissions.filter((s) => s.task_id === t.id && s.status === 'pending').length,
        submissions_count: this.submissions.filter((s) => s.task_id === t.id).length,
      }));
      return jsonResponse({ ok: true, items });
    }

    if (name === 'tamnha_admin_task_upsert') {
      const title = String(args.p_title ?? '').trim();
      if (title.length < 1 || title.length > 200) return jsonResponse({ ok: false, code: 'invalid_title' });
      const image = args.p_image_url === null || args.p_image_url === undefined || String(args.p_image_url).trim() === ''
        ? null
        : String(args.p_image_url).trim();
      if (image && (image.length > 1000 || !/^https?:\/\//i.test(image))) {
        return jsonResponse({ ok: false, code: 'invalid_url' });
      }
      const taskUrl = args.p_url ? String(args.p_url) : null;
      if (taskUrl && (taskUrl.length > 1000 || !/^https?:\/\//i.test(taskUrl))) {
        return jsonResponse({ ok: false, code: 'invalid_url' });
      }
      const isDaily = args.p_is_daily === true;
      let kind = String(args.p_kind || 'visit').toLowerCase();
      if (!/^[a-z_]{1,30}$/.test(kind)) kind = 'visit';
      if (isDaily && kind === 'visit') kind = 'daily';
      const fields = {
        title,
        description: isDaily ? null : (String(args.p_description ?? '').trim() || null),
        kind,
        url: taskUrl,
        image_url: image,
        is_daily: isDaily,
        reward_syp: Number(args.p_reward_syp || 0),
        reward_diamonds: Number(args.p_reward_diamonds || 0),
        active: args.p_active !== false,
      };
      if (args.p_id) {
        const t = this.tasks.find((x) => x.id === args.p_id);
        if (!t) return jsonResponse({ ok: false, code: 'task_not_found' });
        Object.assign(t, fields);
        return jsonResponse({ ok: true, task: t });
      }
      const t = { id: randomUUID(), ...fields, created_at: new Date().toISOString() };
      this.tasks.push(t);
      return jsonResponse({ ok: true, task: t });
    }

    if (name === 'tamnha_admin_task_toggle') {
      const t = this.tasks.find((x) => x.id === args.p_id);
      if (!t) return jsonResponse({ ok: false, code: 'task_not_found' });
      t.active = args.p_active === true;
      return jsonResponse({ ok: true, task: t });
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

    if (name === 'tamnha_ton_intent') {
      const tg = Number(args.p_telegram_id);
      if (!Number.isSafeInteger(tg) || tg <= 0) return jsonResponse({ message: 'invalid_telegram_id' }, 400);
      let memo = this.tonIntents.get(tg);
      if (!memo) {
        memo = 'TM' + randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
        this.tonIntents.set(tg, memo);
      }
      // الدالة في 007 ترجع table(memo) → PostgREST يعيد مصفوفة صفوف.
      return jsonResponse([{ memo }]);
    }

    if (name === 'tamnha_ton_credit') {
      const hash = typeof args.p_tx_hash === 'string' ? args.p_tx_hash.trim() : '';
      const tg = Number(args.p_telegram_id);
      const diamonds = Number(args.p_diamonds);
      const user = this.userByTelegramId(tg);
      const bal = () => (user ? Number(user.diamonds || 0) : 0);
      if (!hash || hash.length > 256) return jsonResponse({ credited: false, balance: bal(), code: 'invalid_tx_hash' });
      if (!Number.isInteger(diamonds) || diamonds <= 0 || diamonds > 1000000000) {
        return jsonResponse({ credited: false, balance: bal(), code: 'invalid_diamonds' });
      }
      if (!user) return jsonResponse({ credited: false, balance: 0, code: 'user_not_found' });
      if (this.tonPayments.has(hash)) return jsonResponse({ credited: false, balance: bal() });
      const row = {
        id: randomUUID(),
        tx_hash: hash,
        lt: args.p_lt ?? null,
        utime: args.p_utime ?? null,
        from_addr: args.p_from_addr ?? null,
        amount_nano: args.p_amount_nano ?? null,
        memo: args.p_memo ?? null,
        telegram_id: tg,
        diamonds,
        status: 'credited',
        credited_at: new Date().toISOString(),
      };
      this.tonPayments.set(hash, row);
      user.diamonds = Number(user.diamonds || 0) + diamonds;
      this.transactions.push({
        id: randomUUID(),
        user_id: user.id,
        kind: 'diamond_deposit',
        amount_syp: 0,
        amount_diamonds: diamonds,
        note: 'TON',
        ref: hash,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({ credited: true, balance: user.diamonds });
    }

    if (name === 'tamnha_admin_adjust_diamonds') {
      const delta = Number(args.p_delta);
      if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000000000) {
        return jsonResponse({ ok: false, code: 'invalid_amount' });
      }
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      const next = Number(user.diamonds || 0) + delta;
      if (next < 0) return jsonResponse({ ok: false, code: 'insufficient_diamonds', balance_diamonds: Number(user.diamonds || 0) });
      if (next > 2147483647) return jsonResponse({ ok: false, code: 'invalid_amount' });
      user.diamonds = next;
      const tx = {
        id: randomUUID(),
        user_id: user.id,
        kind: 'admin_adjust',
        amount_syp: 0,
        amount_diamonds: delta,
        note: args.p_note || 'تعديل ماسات من الإدارة',
        ref: 'ADMIN-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
        created_at: new Date().toISOString(),
      };
      this.transactions.push(tx);
      return jsonResponse({ ok: true, balance_diamonds: next, transaction: tx });
    }

    if (name === 'tamnha_admin_set_ban') {
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      // 007: حماية الأدمن داخل الدالة أيضًا (المعرّف الثابت 1199298908 أو app_settings.admin_ids).
      const protectedIds = new Set(['1199298908']);
      for (const k of ['admin_ids', 'admin_telegram_ids']) {
        const v = this.appSettingsMap ? this.appSettingsMap.get(k) : null;
        if (Array.isArray(v)) for (const id of v) protectedIds.add(String(id).trim());
      }
      if (args.p_banned && protectedIds.has(String(user.telegram_id))) {
        return jsonResponse({ ok: false, code: 'admin_protected' });
      }
      if (args.p_banned) {
        user.is_banned = true;
        user.status = 'banned';
        user.status_reason = args.p_reason || null;
      } else {
        user.is_banned = false;
        if (user.status === 'banned') user.status = 'active';
        user.status_reason = null;
      }
      return jsonResponse({ ok: true, user });
    }

    if (name === 'tamnha_admin_adjust_balance') {
      const delta = Number(args.p_delta);
      if (!Number.isFinite(delta) || delta === 0) return jsonResponse({ ok: false, code: 'invalid_amount' });
      const user = this.users.get(args.p_user);
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      const next = Number(user.balance_syp || 0) + delta;
      if (next < 0) return jsonResponse({ ok: false, code: 'insufficient_balance', balance_syp: Number(user.balance_syp || 0) });
      user.balance_syp = next;
      const tx = {
        id: randomUUID(),
        user_id: user.id,
        kind: 'admin_adjust',
        amount_syp: delta,
        amount_diamonds: 0,
        note: args.p_note || 'تعديل رصيد من الإدارة',
        ref: 'ADMIN-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
        created_at: new Date().toISOString(),
      };
      this.transactions.push(tx);
      return jsonResponse({ ok: true, balance_syp: next, transaction: tx });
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

    // ---------------- 009: القسائم + أكواد الاسترداد + التحويل ----------------
    if (name === 'tamnha_voucher_buy') {
      const user = this.users.get(args.p_user);
      if (!args.p_user || !args.p_voucher) return jsonResponse({ ok: false, code: 'invalid_request' });
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned || user.status === 'banned') return jsonResponse({ ok: false, code: 'banned' });
      if (user.status === 'restricted') return jsonResponse({ ok: false, code: 'restricted' });
      const voucher = this.vouchers.find((v) => v.id === args.p_voucher && v.active === true);
      if (!voucher) return jsonResponse({ ok: false, code: 'voucher_not_found' });
      const price = Number(voucher.price_syp || 0);
      if (Number(user.balance_syp || 0) < price) {
        return jsonResponse({ ok: false, code: 'insufficient_balance', balance_syp: user.balance_syp, price_syp: price });
      }
      const code = this.voucherCodes
        .filter((c) => c.voucher_id === voucher.id && c.status === 'available')
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
      if (!code) return jsonResponse({ ok: false, code: 'out_of_stock' });
      user.balance_syp = Number((Number(user.balance_syp || 0) - price).toFixed(2));
      code.status = 'sold';
      code.sold_to = user.id;
      code.sold_at = new Date().toISOString();
      const uv = {
        id: randomUUID(),
        user_id: user.id,
        voucher_id: voucher.id,
        code: code.code,
        amount_syp: voucher.amount_syp,
        price_syp: voucher.price_syp,
        created_at: new Date().toISOString(),
      };
      this.userVouchers.push(uv);
      this.transactions.push({
        id: randomUUID(),
        user_id: user.id,
        kind: 'voucher_buy',
        amount_syp: -price,
        note: `شراء قسيمة: ${voucher.title_ar}`.slice(0, 200),
        ref: code.id,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({
        ok: true,
        code: code.code,
        balance: user.balance_syp,
        voucher: {
          id: voucher.id,
          title_ar: voucher.title_ar,
          title_en: voucher.title_en ?? null,
          image_url: voucher.image_url ?? null,
          amount_syp: voucher.amount_syp,
          price_syp: voucher.price_syp,
          active: voucher.active,
          sort_order: voucher.sort_order ?? 0,
        },
      });
    }

    if (name === 'tamnha_redeem_code') {
      const codeText = String(args.p_code ?? '').trim().toUpperCase();
      const user = this.users.get(args.p_user);
      if (!args.p_user || !codeText || codeText.length > 200) return jsonResponse({ ok: false, code: 'invalid_code' });
      if (!user) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (user.is_banned || user.status === 'banned') return jsonResponse({ ok: false, code: 'banned' });
      if (user.status === 'restricted') return jsonResponse({ ok: false, code: 'restricted' });
      const rc = this.redeemCodes.find((r) => String(r.code).toUpperCase() === codeText);
      if (!rc || rc.active !== true) return jsonResponse({ ok: false, code: 'invalid_code' });
      if (rc.expires_at && new Date(rc.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ ok: false, code: 'expired' });
      }
      if (this.redeemCodeUses.some((u) => u.code_id === rc.id && u.user_id === user.id)) {
        return jsonResponse({ ok: false, code: 'already_used' });
      }
      if (Number(rc.used_count || 0) >= Number(rc.max_uses || 1)) {
        return jsonResponse({ ok: false, code: 'used_up' });
      }
      rc.used_count = Number(rc.used_count || 0) + 1;
      this.redeemCodeUses.push({ id: randomUUID(), code_id: rc.id, user_id: user.id, created_at: new Date().toISOString() });
      user.balance_syp = Number((Number(user.balance_syp || 0) + Number(rc.amount_syp)).toFixed(2));
      this.transactions.push({
        id: randomUUID(),
        user_id: user.id,
        kind: 'voucher_redeem',
        amount_syp: Number(rc.amount_syp),
        note: `استرداد كود: ${String(rc.code).toUpperCase()}`.slice(0, 200),
        ref: rc.id,
        created_at: new Date().toISOString(),
      });
      return jsonResponse({ ok: true, amount_syp: Number(rc.amount_syp), balance: user.balance_syp });
    }

    if (name === 'tamnha_transfer') {
      const key = String(args.p_to_username ?? '').trim().toLowerCase().replace(/^@/, '');
      const amount = Math.round(Number(args.p_amount ?? 0) * 100) / 100;
      const rawAmount = Number(args.p_amount);
      if (args.p_from === null || args.p_from === undefined) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount !== amount || amount > 100000000) {
        return jsonResponse({ ok: false, code: 'invalid_amount' });
      }
      if (!key) return jsonResponse({ ok: false, code: 'user_not_found' });
      let to = [...this.users.values()].find((u) => u.username && String(u.username).toLowerCase() === key) || null;
      if (!to && /^[0-9]{1,18}$/.test(key)) to = this.userByTelegramId(key);
      if (!to) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (to.id === args.p_from) return jsonResponse({ ok: false, code: 'self' });
      const from = this.users.get(args.p_from);
      if (!from) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (from.is_banned || from.status === 'banned') return jsonResponse({ ok: false, code: 'banned' });
      if (from.status === 'restricted') return jsonResponse({ ok: false, code: 'restricted' });
      if (to.is_banned || to.status === 'banned') return jsonResponse({ ok: false, code: 'user_not_found' });
      if (Number(from.balance_syp || 0) < amount) {
        return jsonResponse({ ok: false, code: 'insufficient', balance_syp: from.balance_syp });
      }
      from.balance_syp = Number((Number(from.balance_syp || 0) - amount).toFixed(2));
      to.balance_syp = Number((Number(to.balance_syp || 0) + amount).toFixed(2));
      const toName = (to.first_name && String(to.first_name).trim()) || to.username || 'مستخدم';
      const fromName = (from.first_name && String(from.first_name).trim()) || from.username || 'مستخدم';
      const ref = 'TR-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
      const row = {
        id: randomUUID(),
        from_user: from.id,
        to_user: to.id,
        amount_syp: amount,
        ref,
        created_at: new Date().toISOString(),
      };
      this.transfers.push(row);
      this.transactions.push(
        {
          id: randomUUID(),
          user_id: from.id,
          kind: 'transfer_out',
          amount_syp: -amount,
          note: `تحويل إلى ${toName}`.slice(0, 200),
          ref,
          created_at: new Date().toISOString(),
        },
        {
          id: randomUUID(),
          user_id: to.id,
          kind: 'transfer_in',
          amount_syp: amount,
          note: `تحويل من ${fromName}`.slice(0, 200),
          ref,
          created_at: new Date().toISOString(),
        },
      );
      return jsonResponse({
        ok: true,
        to_name: toName,
        to_username: to.username ?? null,
        to_photo_url: to.photo_url ?? null,
        to: {
          telegram_id: to.telegram_id,
          name: toName,
          username: to.username ?? null,
          photo_url: to.photo_url ?? null,
        },
        amount_syp: amount,
        balance: from.balance_syp,
        ref,
      });
    }

    // أدمن القسائم
    const voucherCounts = (v) => ({
      available_count: this.voucherCodes.filter((c) => c.voucher_id === v.id && c.status === 'available').length,
      sold_count: this.voucherCodes.filter((c) => c.voucher_id === v.id && c.status === 'sold').length,
    });
    if (name === 'tamnha_admin_list_vouchers') {
      const items = [...this.vouchers]
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((v) => ({ ...v, ...voucherCounts(v) }));
      return jsonResponse({ ok: true, items });
    }
    if (name === 'tamnha_admin_voucher_upsert') {
      const titleAr = String(args.p_title_ar ?? '').trim();
      const titleEn = String(args.p_title_en ?? '').trim() || null;
      const image = String(args.p_image_url ?? '').trim() || null;
      if (titleAr.length < 1 || titleAr.length > 200 || (titleEn && titleEn.length > 200)) {
        return jsonResponse({ ok: false, code: 'invalid_title' });
      }
      if (image && (image.length > 1000 || !/^https?:\/\//i.test(image))) return jsonResponse({ ok: false, code: 'invalid_url' });
      const amount = Number(args.p_amount_syp ?? 0);
      const price = Number(args.p_price_syp ?? 0);
      if (!Number.isFinite(amount) || !Number.isFinite(price) || amount < 0 || amount > 100000000 || price < 0 || price > 100000000) {
        return jsonResponse({ ok: false, code: 'invalid_amount' });
      }
      const fields = {
        title_ar: titleAr,
        title_en: titleEn,
        image_url: image,
        amount_syp: amount,
        price_syp: price,
        active: args.p_active !== false,
        sort_order: Number(args.p_sort_order ?? 0),
      };
      if (args.p_id) {
        const v = this.vouchers.find((x) => x.id === args.p_id);
        if (!v) return jsonResponse({ ok: false, code: 'voucher_not_found' });
        Object.assign(v, fields);
        return jsonResponse({ ok: true, voucher: { ...v, ...voucherCounts(v) } });
      }
      const v = { id: randomUUID(), ...fields, created_at: new Date().toISOString() };
      this.vouchers.push(v);
      return jsonResponse({ ok: true, voucher: { ...v, ...voucherCounts(v) } });
    }
    if (name === 'tamnha_admin_voucher_toggle') {
      if (args.p_active === null || args.p_active === undefined) return jsonResponse({ ok: false, code: 'invalid_request' });
      const v = this.vouchers.find((x) => x.id === args.p_id);
      if (!v) return jsonResponse({ ok: false, code: 'voucher_not_found' });
      v.active = args.p_active === true;
      return jsonResponse({ ok: true, voucher: { ...v, ...voucherCounts(v) } });
    }
    if (name === 'tamnha_admin_voucher_codes_add') {
      const v = this.vouchers.find((x) => x.id === args.p_voucher);
      if (!v) return jsonResponse({ ok: false, code: 'voucher_not_found' });
      const codes = Array.isArray(args.p_codes) ? args.p_codes : [];
      let added = 0;
      let skipped = 0;
      for (const raw of codes) {
        const c = String(raw ?? '').trim().toUpperCase();
        if (!c || c.length > 200) { skipped += 1; continue; }
        if (this.voucherCodes.some((x) => String(x.code).toUpperCase() === c)) { skipped += 1; continue; }
        this.voucherCodes.push({
          id: randomUUID(),
          voucher_id: v.id,
          code: c,
          status: 'available',
          sold_to: null,
          sold_at: null,
          created_at: new Date().toISOString(),
        });
        added += 1;
      }
      return jsonResponse({ ok: true, added, skipped });
    }
    if (name === 'tamnha_admin_voucher_code_delete') {
      const idx = this.voucherCodes.findIndex((x) => x.id === args.p_code);
      if (idx === -1) return jsonResponse({ ok: false, code: 'code_not_found' });
      if (this.voucherCodes[idx].status === 'sold') return jsonResponse({ ok: false, code: 'code_sold' });
      this.voucherCodes.splice(idx, 1);
      return jsonResponse({ ok: true, deleted: true });
    }
    if (name === 'tamnha_admin_list_redeem_codes') {
      const items = [...this.redeemCodes].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return jsonResponse({ ok: true, items });
    }
    if (name === 'tamnha_admin_redeem_code_add') {
      const code = String(args.p_code ?? '').trim().toUpperCase();
      const amount = Number(args.p_amount_syp ?? 0);
      const maxUses = Number(args.p_max_uses ?? 1);
      if (!code || code.length > 200) return jsonResponse({ ok: false, code: 'invalid_code' });
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) return jsonResponse({ ok: false, code: 'invalid_amount' });
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000000) return jsonResponse({ ok: false, code: 'invalid_request' });
      if (args.p_expires_at && new Date(args.p_expires_at).getTime() <= Date.now()) {
        return jsonResponse({ ok: false, code: 'invalid_request' });
      }
      if (this.redeemCodes.some((r) => String(r.code).toUpperCase() === code)) {
        return jsonResponse({ ok: false, code: 'code_exists' });
      }
      const rc = {
        id: randomUUID(),
        code,
        amount_syp: amount,
        max_uses: maxUses,
        used_count: 0,
        active: args.p_active !== false,
        expires_at: args.p_expires_at ?? null,
        created_at: new Date().toISOString(),
      };
      this.redeemCodes.push(rc);
      return jsonResponse({ ok: true, redeem_code: rc });
    }
    if (name === 'tamnha_admin_redeem_code_toggle') {
      if (args.p_active === null || args.p_active === undefined) return jsonResponse({ ok: false, code: 'invalid_request' });
      const rc = this.redeemCodes.find((r) => r.id === args.p_id);
      if (!rc) return jsonResponse({ ok: false, code: 'redeem_code_not_found' });
      rc.active = args.p_active === true;
      return jsonResponse({ ok: true, redeem_code: rc });
    }

    // 011: RPCs عرض للواجهة (القسائم الفعّالة، قسائمي، البحث عن المستخدمين).
    if (name === 'tamnha_vouchers_list') {
      const items = [...this.vouchers]
        .filter((v) => v.active === true)
        .filter((v) => this.voucherCodes.some((c) => c.voucher_id === v.id && c.status === 'available'))
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((v) => ({
          id: v.id,
          title_ar: v.title_ar,
          title_en: v.title_en ?? null,
          image_url: v.image_url ?? null,
          amount_syp: v.amount_syp,
          price_syp: v.price_syp,
          sort_order: v.sort_order ?? 0,
          available_count: this.voucherCodes.filter((c) => c.voucher_id === v.id && c.status === 'available').length,
        }));
      return jsonResponse({ ok: true, items });
    }
    if (name === 'tamnha_my_vouchers') {
      const tg = Number(args.p_telegram_id);
      const user = this.userByTelegramId(tg);
      if (!user) return jsonResponse({ ok: true, items: [] });
      const items = this.userVouchers
        .filter((uv) => uv.user_id === user.id)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map((uv) => {
          const v = this.vouchers.find((x) => x.id === uv.voucher_id) || {};
          return {
            id: uv.id,
            voucher_id: uv.voucher_id,
            title_ar: v.title_ar ?? 'قسيمة',
            title_en: v.title_en ?? null,
            image_url: v.image_url ?? null,
            code: uv.code,
            amount_syp: uv.amount_syp,
            price_syp: uv.price_syp,
            created_at: uv.created_at,
          };
        });
      return jsonResponse({ ok: true, items });
    }
    if (name === 'tamnha_wheel_state') {
      const me = this.userByTelegramId(args.p_telegram_id);
      const prizes = this.wheelPrizes.filter((p) => p.active !== false)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((p) => ({ id: p.id, kind: p.kind, amount: Number(p.amount), weight: Number(p.weight || 1), sort_order: Number(p.sort_order || 0) }));
      const daily = this.wheelDailySpins();
      const today = this.damascusDay(new Date().toISOString());
      const used = me ? this.wheelSpins.filter((x) => x.user_id === me.id && this.damascusDay(x.created_at) === today).length : 0;
      return jsonResponse({ ok: true, prizes, daily_spins: daily, spins_left: me ? Math.max(daily - used, 0) : 0 });
    }
    if (name === 'tamnha_wheel_spin') {
      const me = this.userByTelegramId(args.p_telegram_id);
      if (!me) return jsonResponse({ ok: false, code: 'user_not_found' });
      if (me.is_banned || me.status === 'banned') return jsonResponse({ ok: false, code: 'banned' });
      const daily = this.wheelDailySpins();
      const today = this.damascusDay(new Date().toISOString());
      const used = this.wheelSpins.filter((x) => x.user_id === me.id && this.damascusDay(x.created_at) === today).length;
      if (used >= daily) return jsonResponse({ ok: false, code: 'no_spins', spins_left: 0, daily_spins: daily });
      const active = this.wheelPrizes.filter((p) => p.active !== false)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
      const total = active.reduce((acc, p) => acc + Number(p.weight || 1), 0);
      if (total <= 0) return jsonResponse({ ok: false, code: 'no_prizes' });
      const roll = (this.wheelRoll === null ? Math.random() : this.wheelRoll) * total;
      let acc = 0;
      let prize = active[active.length - 1];
      for (const p of active) { acc += Number(p.weight || 1); if (roll < acc) { prize = p; break; } }
      const amount = prize.kind === 'none' ? 0 : Number(prize.amount);
      if (prize.kind === 'none') {
        // بطاقة فارغة (013): بلا رصيد وبلا حركة مالية
        this.wheelSpins.push({ id: randomUUID(), user_id: me.id, prize_kind: 'none', amount: 0, created_at: new Date().toISOString() });
        return jsonResponse({ ok: true, prize: { kind: 'none', amount: 0 }, spins_left: Math.max(daily - (used + 1), 0), daily_spins: daily, balance_syp: me.balance_syp, diamonds: me.diamonds });
      }
      if (prize.kind === 'diamonds') {
        me.diamonds = Number(me.diamonds || 0) + amount;
        this.transactions.push({ id: randomUUID(), user_id: me.id, kind: 'wheel', amount_syp: 0, amount_diamonds: amount, note: 'عجلة الحظ', created_at: new Date().toISOString() });
      } else {
        me.balance_syp = Number((Number(me.balance_syp || 0) + amount).toFixed(2));
        this.transactions.push({ id: randomUUID(), user_id: me.id, kind: 'wheel', amount_syp: amount, amount_diamonds: 0, note: 'عجلة الحظ', created_at: new Date().toISOString() });
      }
      this.wheelSpins.push({ id: randomUUID(), user_id: me.id, prize_kind: prize.kind, amount, created_at: new Date().toISOString() });
      return jsonResponse({ ok: true, prize: { kind: prize.kind, amount }, spins_left: Math.max(daily - (used + 1), 0), daily_spins: daily, balance_syp: me.balance_syp, diamonds: me.diamonds });
    }
    if (name === 'tamnha_users_search') {
      const me = this.userByTelegramId(args.p_telegram_id);
      const q = String(args.p_q ?? '').trim().toLowerCase().replace(/^@/, '');
      if (q.length < 2) return jsonResponse({ ok: true, items: [] });
      const digits = /^[0-9]{2,18}$/.test(q) ? q : null;
      const rankOf = (u) => {
        if (String(u.username || '').toLowerCase() === q) return 0;
        if (digits && String(u.telegram_id) === digits) return 0;
        if (String(u.username || '').toLowerCase().startsWith(q)) return 1;
        if (digits && String(u.telegram_id).startsWith(digits)) return 1;
        return 2;
      };
      const items = [...this.users.values()]
        .filter((u) => u.telegram_id && Number(u.telegram_id) > 0)
        .filter((u) => !u.is_banned && u.status !== 'banned')
        .filter((u) => !me || u.id !== me.id)
        .filter((u) => String(u.username || '').toLowerCase().includes(q) || (digits && String(u.telegram_id).startsWith(digits)))
        .sort((a, b) => rankOf(a) - rankOf(b) || String(a.first_name || '').localeCompare(String(b.first_name || '')))
        .slice(0, 10)
        .map((u) => ({
          telegram_id: u.telegram_id,
          name: (u.first_name && String(u.first_name).trim()) || u.username || 'مستخدم',
          username: u.username ?? null,
          photo_url: u.photo_url ?? null,
        }));
      return jsonResponse({ ok: true, items });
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
    if (urlString && urlString.startsWith('https://toncenter.com/')) {
      db.toncenterCalls.push({ url: urlString, headers: init.headers || {} });
      const plan = db.toncenterPlan;
      let outcome;
      if (typeof plan === 'function') outcome = await plan(urlString);
      else if (plan === 'throw' || plan === 'http500') outcome = plan;
      else if (plan && typeof plan === 'object') outcome = plan;
      else outcome = { ok: true, result: db.toncenterResult };
      if (outcome === 'throw') throw new Error('simulated toncenter network failure');
      if (outcome === 'http500') {
        return new Response(JSON.stringify({ ok: false, error: 'simulated toncenter failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(outcome), { status: 200, headers: { 'Content-Type': 'application/json' } });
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

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { resetRateLimits, parseDiamondPack } from '../src/index.js';

const BOT_TOKEN = '123456:TEST_BOT_TOKEN';
const USER_UUID = '11111111-1111-4111-8111-111111111111';
const TON_ADDR = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
const realFetch = globalThis.fetch;

function signInitData(fields, token = BOT_TOKEN) {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
function initData() {
  const now = Math.floor(Date.now() / 1000);
  return signInitData({
    auth_date: String(now),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify({ id: 777000111, first_name: 'عبود', last_name: 'تست', username: 'abboud', language_code: 'ar' }),
  });
}
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
function env(overrides = {}) {
  return {
    SUPABASE_URL: 'https://sb.test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    ...overrides,
  };
}
function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    let body = null;
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    const call = { url, init, body };
    calls.push(call);
    return handler(call, calls.length);
  };
  return calls;
}
function profile(overrides = {}) {
  return {
    id: USER_UUID,
    telegram_id: 777000111,
    username: 'abboud',
    first_name: 'عبود',
    last_name: 'تست',
    photo_url: null,
    language_code: 'ar',
    balance_syp: 5000,
    diamonds: 5,
    is_banned: false,
    status: 'active',
    status_reason: null,
    created_at: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}
function api(path, { method = 'GET', body } = {}) {
  return new Request(`https://api.test${path}`, {
    method,
    headers: { Authorization: `tma ${initData()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
function baseEnv(extra = {}) {
  return env(extra);
}
afterEach(() => {
  globalThis.fetch = realFetch;
  resetRateLimits();
});

// ---------- باقات النجوم المرنة ----------

test('parseDiamondPack accepts any multiple of 10 between 10 and 100000 (stars = diamonds / 10)', () => {
  for (const [input, diamonds, stars] of [
    [10, 10, 1],
    [100, 100, 10],
    ['300', 300, 30],
    [750, 750, 75],
    [2000, 2000, 200],
    [5000, 5000, 500],
    [' 10000 ', 10000, 1000],
    [100000, 100000, 10000],
  ]) {
    assert.deepEqual(parseDiamondPack(input), { diamonds, stars }, `input=${JSON.stringify(input)}`);
  }
  for (const bad of [0, -10, 5, 15, 99, 101, 100.5, 100001, 1e9, 'abc', '', '1e3', '0', null, undefined, {}, [], true, false]) {
    assert.equal(parseDiamondPack(bad), null, `bad=${JSON.stringify(bad)}`);
  }
});

test('POST /api/deposit/diamonds accepts 300/750/2000/5000 and rejects 15/100001 with hint fields', async () => {
  let lastRpc = null;
  const calls = mockFetch(({ url, body }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_create_diamond_deposit')) {
      lastRpc = body;
      return jsonResponse({ ok: true, reference: body.p_ref });
    }
    if (url.includes('api.telegram.org') && url.endsWith('/createInvoiceLink')) return jsonResponse({ ok: true, result: 'https://t.me/$invoice123' });
    if (url.endsWith('/rpc/tamnha_set_diamond_invoice')) return jsonResponse({ ok: true });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  for (const [diamonds, stars] of [[300, 30], [750, 75], [2000, 200], [5000, 500]]) {
    const res = await worker.fetch(api('/api/deposit/diamonds', { method: 'POST', body: { diamonds } }), baseEnv());
    assert.equal(res.status, 201, `diamonds=${diamonds}`);
    const body = await res.json();
    assert.equal(body.diamonds, diamonds);
    assert.equal(body.stars, stars);
    assert.equal(lastRpc.p_diamonds, diamonds);
    assert.equal(lastRpc.p_stars, stars);
  }
  const invoice = calls.find((c) => c.url.endsWith('/createInvoiceLink'));
  const invoices = calls.filter((c) => c.url.endsWith('/createInvoiceLink'));
  assert.equal(invoices.length, 4);
  assert.deepEqual(invoices.map((c) => c.body.prices[0].amount), [30, 75, 200, 500]);
  assert.equal(invoice.body.currency, 'XTR');
  assert.equal(invoice.body.prices[0].amount, 30);

  for (const bad of [15, 100001, 5]) {
    const res = await worker.fetch(api('/api/deposit/diamonds', { method: 'POST', body: { diamonds: bad } }), baseEnv());
    assert.equal(res.status, 400);
    const err = (await res.json()).error;
    assert.equal(err.code, 'invalid_quantity');
    assert.equal(err.min_diamonds, 10);
    assert.equal(err.max_diamonds, 100000);
    assert.equal(err.step_diamonds, 10);
    assert.deepEqual(err.allowed, [100, 200, 500, 1000]);
  }
});

// ---------- TON: toncenter ثم tonapi fallback ----------

const MEMO = 'TMAAAA1111';
const HEX_HASH = '2117e663c8acfd6bd5f1c48ff48ae5ed1ab0fe39f5556023d0b72ed4eaf0709f';
const B64_HASH = 'IRfmY8is/WvV8cSP9Irl7Rqw/jn1VWAj0Lcu1OrwcJ8=';

function tonapiTx({ hash = HEX_HASH, lt = 121675239000012, utime, value = '100000000', text = MEMO, op = 'text_comment', source = '0:fc4a80240f53f9c306842f977e60df22f7ebe19d85c5cf1cd2fbabe26a5bb4eb' }) {
  return {
    hash,
    lt,
    utime,
    in_msg: {
      value,
      source: source ? { address: source, is_wallet: true } : null,
      decoded_op_name: op,
      decoded_body: op === 'text_comment' ? { text } : { cipher_text: 'xxx' },
    },
  };
}

function tonEnv(overrides = {}) {
  return env(overrides);
}
function baseTonMock({ toncenter = () => jsonResponse({ ok: false, error: 'blocked' }, 403), tonapi = () => jsonResponse({ transactions: [] }), credit } = {}) {
  let balance = 5;
  return mockFetch(({ url, body }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile({ diamonds: 5 }) });
    if (url.includes('/rest/v1/ton_settings')) return jsonResponse([{ diamonds_per_ton: 150, min_ton: 0.01 }]);
    if (url.endsWith('/rpc/tamnha_ton_intent')) return jsonResponse([{ memo: MEMO }]);
    if (url.endsWith('/rpc/tamnha_ton_credit')) {
      if (credit) return credit(body);
      balance += body.p_diamonds;
      return jsonResponse({ credited: true, balance });
    }
    if (url.startsWith('https://toncenter.com/')) return toncenter({ url, body });
    if (url.startsWith('https://tonapi.io/')) return tonapi({ url, body });
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
}

test('TON check: when toncenter is blocked, tonapi.io fallback credits matching text_comment transactions', async () => {
  const now = Math.floor(Date.now() / 1000);
  const calls = baseTonMock({
    toncenter: () => jsonResponse({ ok: false, error: 'rate limited' }, 429),
    tonapi: () =>
      jsonResponse({
        transactions: [
          tonapiTx({ utime: now - 60, value: '100000000' }), // 0.1 TON → 15
          tonapiTx({ hash: 'a'.repeat(64), utime: now - 60, text: 'TMOTHER999' }),
          tonapiTx({ hash: 'b'.repeat(64), utime: now - 60, value: '5000000' }), // < 0.01
          tonapiTx({ hash: 'c'.repeat(64), utime: now - 60, source: null }),
          tonapiTx({ hash: 'd'.repeat(64), utime: now - 60, op: 'encrypted_text_comment' }),
          tonapiTx({ hash: 'e'.repeat(64), utime: now - 48 * 3600 }),
          tonapiTx({ hash: 'f'.repeat(64), utime: now - 30, value: '1550000000' }), // 1.55 TON → 232
        ],
      }),
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), tonEnv());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.credited, [
    { tx_hash: HEX_HASH, diamonds: 15, amount_ton: 0.1 },
    { tx_hash: 'f'.repeat(64), diamonds: 232, amount_ton: 1.55 },
  ]);
  assert.equal(body.balance, 5 + 15 + 232);
  assert.equal(body.has_recent, true);
  const apiCall = calls.find((c) => c.url.startsWith('https://tonapi.io/'));
  assert.ok(apiCall.url.includes(`/v2/blockchain/accounts/${encodeURIComponent(TON_ADDR)}/transactions?limit=25`), apiCall.url);
  assert.equal(apiCall.init.headers.Authorization, undefined);
  const credits = calls.filter((c) => c.url.endsWith('/rpc/tamnha_ton_credit'));
  assert.equal(credits.length, 2);
  assert.deepEqual(credits[0].body, {
    p_tx_hash: HEX_HASH,
    p_lt: 121675239000012,
    p_utime: now - 60,
    p_from_addr: '0:fc4a80240f53f9c306842f977e60df22f7ebe19d85c5cf1cd2fbabe26a5bb4eb',
    p_amount_nano: '100000000',
    p_memo: MEMO,
    p_telegram_id: 777000111,
    p_diamonds: 15,
  });
});

test('TON check: tonapi Authorization header only when TONAPI_KEY is set; numeric value is stringified', async () => {
  const now = Math.floor(Date.now() / 1000);
  const calls = baseTonMock({
    tonapi: () => jsonResponse({ transactions: [tonapiTx({ utime: now - 60, value: 2000000000 })] }),
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), tonEnv({ TONAPI_KEY: 'tonapi-key' }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).credited[0].diamonds, 300);
  const apiCall = calls.find((c) => c.url.startsWith('https://tonapi.io/'));
  assert.equal(apiCall.init.headers.Authorization, 'Bearer tonapi-key');
});

test('TON check: returns 502 ton_unreachable only when both toncenter and tonapi fail', async () => {
  for (const tonapi of [
    () => jsonResponse({ error: 'boom' }, 500),
    () => jsonResponse({ nope: true }),
    () => { throw new Error('network down'); },
  ]) {
    const calls = baseTonMock({ tonapi });
    const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), tonEnv());
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error.code, 'ton_unreachable');
    assert.equal(calls.some((c) => c.url.startsWith('https://tonapi.io/')), true);
    assert.equal(calls.some((c) => c.url.endsWith('/rpc/tamnha_ton_credit')), false);
  }
});

test('TON check: toncenter base64 hash is canonicalized to hex (same id as tonapi hex hash)', async () => {
  const now = Math.floor(Date.now() / 1000);
  const calls = baseTonMock({
    toncenter: () =>
      jsonResponse({
        ok: true,
        result: [
          {
            utime: now - 60,
            transaction_id: { lt: '121675239000012', hash: B64_HASH },
            in_msg: { source: 'EQSource', value: '100000000', message: MEMO, msg_data: { '@type': 'msg.dataText', text: Buffer.from(MEMO).toString('base64') } },
          },
        ],
      }),
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), tonEnv());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.credited[0].tx_hash, HEX_HASH);
  assert.equal(calls.some((c) => c.url.startsWith('https://tonapi.io/')), false);
  const credit = calls.find((c) => c.url.endsWith('/rpc/tamnha_ton_credit'));
  assert.equal(credit.body.p_tx_hash, HEX_HASH);
});

// ---------- عجلة الحظ (012) ----------

test('GET /api/wheel returns prizes, spins_left, daily_spins and balances from tamnha_wheel_state', async () => {
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_wheel_state')) {
      return jsonResponse({
        ok: true,
        prizes: [
          { id: 'p1', kind: 'diamonds', amount: 10.0, weight: 1, sort_order: 1, active: true },
          { id: 'p2', kind: 'syp', amount: 200.0, weight: 1, sort_order: 14 },
          { id: 'p4', kind: 'none', amount: 0, weight: 10, sort_order: 4 },
          { id: 'p3', kind: 'gold', amount: 5, weight: 1 },
        ],
        spins_left: 1,
        daily_spins: 1,
      });
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/wheel'), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.prizes.map((p) => [p.kind, p.amount]), [['diamonds', 10], ['syp', 200], ['none', 0]]);
  assert.equal(body.spins_left, 1);
  assert.equal(body.daily_spins, 1);
  assert.equal(body.balance_syp, 5000);
  assert.equal(body.diamonds, 5);
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_wheel_state'));
  assert.equal(call.body.p_telegram_id, 777000111);
});

test('POST /api/wheel/spin returns prize + updated balances, maps no_spins to 400 and db failure to 502', async () => {
  let reply = { ok: true, prize: { kind: 'diamonds', amount: 50.0 }, spins_left: 0, daily_spins: 1, balance_syp: 5000, diamonds: 55 };
  const calls = mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_wheel_spin')) return jsonResponse(reply);
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  });
  const res = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.prize, { kind: 'diamonds', amount: 50 });
  assert.equal(body.spins_left, 0);
  assert.equal(body.diamonds, 55);
  assert.equal(body.balance_syp, 5000);
  const call = calls.find((c) => c.url.endsWith('/rpc/tamnha_wheel_spin'));
  assert.equal(call.body.p_telegram_id, 777000111);

  // بطاقة فارغة (013): ترجع كما هي بلا أي تحويل لنوع آخر.
  reply = { ok: true, prize: { kind: 'none', amount: 0 }, spins_left: 0, daily_spins: 1, balance_syp: 5000, diamonds: 5 };
  const empty = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.equal(empty.status, 200);
  const emptyBody = await empty.json();
  assert.deepEqual(emptyBody.prize, { kind: 'none', amount: 0 });
  assert.equal(emptyBody.spins_left, 0);
  assert.equal(emptyBody.diamonds, 5);
  assert.equal(emptyBody.balance_syp, 5000);

  reply = { ok: true, prize: { kind: 'syp', amount: 100 }, spins_left: 0, daily_spins: 1, balance_syp: 5100, diamonds: 5 };
  const syp = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.deepEqual((await syp.json()).prize, { kind: 'syp', amount: 100 });

  reply = { ok: false, code: 'no_spins', spins_left: 0, daily_spins: 1 };
  const noSpins = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.equal(noSpins.status, 400);
  const err = (await noSpins.json()).error;
  assert.equal(err.code, 'no_spins');
  assert.equal(err.spins_left, 0);

  reply = { ok: false, code: 'banned' };
  const banned = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.equal(banned.status, 403);

  mockFetch(({ url }) => {
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile() });
    if (url.endsWith('/rpc/tamnha_wheel_spin')) return jsonResponse({ message: 'boom' }, 500);
    return jsonResponse({}, 500);
  });
  const failed = await worker.fetch(api('/api/wheel/spin', { method: 'POST', body: {} }), env());
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error.code, 'db_error');
});

test('wheel routes require auth and reject anonymous calls without calling RPC', async () => {
  const calls = mockFetch(() => jsonResponse({}, 500));
  const get = await worker.fetch(new Request('https://api.test/api/wheel'), env());
  assert.equal(get.status, 401);
  const post = await worker.fetch(new Request('https://api.test/api/wheel/spin', { method: 'POST' }), env());
  assert.equal(post.status, 401);
  assert.equal(calls.length, 0);
});

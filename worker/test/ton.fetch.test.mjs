import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { resetRateLimits } from '../src/index.js';

const BOT_TOKEN = '123456:TEST_BOT_TOKEN';
const USER_UUID = '11111111-1111-4111-8111-111111111111';
const TON_ADDR = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
const MEMO = 'TMAAAA1111';
const HEX_HASH = '2117e663c8acfd6bd5f1c48ff48ae5ed1ab0fe39f5556023d0b72ed4eaf0709f';
const realFetch = globalThis.fetch;
const realError = console.error;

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
    user: JSON.stringify({ id: 777000111, first_name: 'عبود', username: 'abboud', language_code: 'ar' }),
  });
}
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
function env(overrides = {}) {
  return { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', TELEGRAM_BOT_TOKEN: BOT_TOKEN, ...overrides };
}
function profile(overrides = {}) {
  return {
    id: USER_UUID, telegram_id: 777000111, username: 'abboud', first_name: 'عبود', last_name: 'تست', photo_url: null,
    language_code: 'ar', balance_syp: 5000, diamonds: 5, is_banned: false, status: 'active', status_reason: null,
    created_at: '2026-12-25T00:00:00.000Z', ...overrides,
  };
}
function api(path, { method = 'GET', body } = {}) {
  return new Request(`https://api.test${path}`, {
    method,
    headers: { Authorization: `tma ${initData()}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  resetRateLimits();
});

// v2 (toncenter) / v3 (toncenter) / tonapi / supabase — كلها وهمية.
function mockTon({ v2, v3, tonapi, credit } = {}) {
  const calls = [];
  let balance = 5;
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    let body = null;
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    calls.push({ url, init, body });
    if (url.endsWith('/rpc/tamnha_upsert_user')) return jsonResponse({ ok: true, user: profile({ diamonds: 5 }) });
    if (url.includes('/rest/v1/ton_settings')) return jsonResponse([{ diamonds_per_ton: 150, min_ton: 0.01 }]);
    if (url.endsWith('/rpc/tamnha_ton_intent')) return jsonResponse([{ memo: MEMO }]);
    if (url.endsWith('/rpc/tamnha_ton_credit')) {
      if (credit) return credit(body);
      balance += body.p_diamonds;
      return jsonResponse({ credited: true, balance });
    }
    if (url.startsWith('https://toncenter.com/api/v2/getTransactions')) {
      return v2 ? v2(url, calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/')).length) : jsonResponse({ ok: false, error: 'blocked' }, 403);
    }
    if (url.startsWith('https://toncenter.com/api/v3/transactions')) {
      return v3 ? v3(url, calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v3/')).length) : jsonResponse({ error: 'blocked' }, 403);
    }
    if (url.startsWith('https://tonapi.io/')) {
      return tonapi ? tonapi(url, calls.filter((c) => c.url.startsWith('https://tonapi.io/')).length) : jsonResponse({ error: 'blocked' }, 403);
    }
    return jsonResponse({ error: `unexpected ${url}` }, 500);
  };
  return { calls, errors };
}

function v3Tx({ hash = HEX_HASH, lt = 121675239000012, now, value = '100000000', comment = MEMO, source = '0:fc4a80240f53f9c306842f977e60df22f7ebe19d85c5cf1cd2fbabe26a5bb4eb' } = {}) {
  return {
    hash, lt, now,
    in_msg: { value, source, message_content: { decoded: { '@type': 'text_comment', comment, type: 'text_comment' } } },
  };
}

test('TON fetch: toncenter v3 alone succeeds and credits text_comment from message_content.decoded.comment', async () => {
  const now = Math.floor(Date.now() / 1000);
  const { calls } = mockTon({
    v2: () => jsonResponse({ error: 'rate limited' }, 429),
    tonapi: () => { throw new Error('network down'); },
    v3: () => jsonResponse({ transactions: [v3Tx({ now: now - 60, value: '100000000' })] }),
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.credited, [{ tx_hash: HEX_HASH, diamonds: 15, amount_ton: 0.1 }]);
  const v3call = calls.find((c) => c.url.startsWith('https://toncenter.com/api/v3/transactions'));
  assert.equal(v3call.url, `https://toncenter.com/api/v3/transactions?account=${encodeURIComponent(TON_ADDR)}&limit=25&sort=desc`);
  assert.equal(v3call.init.headers['X-API-Key'], undefined);
});

test('TON fetch: providers are called in parallel and a transient network failure is retried in the next round', async () => {
  const now = Math.floor(Date.now() / 1000);
  // الجولة الأولى: الثلاثة يفشلون (شبكة/5xx) → الجولة الثانية بعد ~1.8s ينجح فيها v2 وحده.
  const { calls } = mockTon({
    v2: (_url, n) => {
      if (n === 1) throw new Error('socket hang up');
      return jsonResponse({ ok: true, result: [] });
    },
    v3: (_url, n) => (n === 1 ? jsonResponse({ error: 'boom' }, 502) : jsonResponse({ transactions: [] })),
    tonapi: (_url, n) => (n === 1 ? jsonResponse({ error: 'boom' }, 503) : jsonResponse({ transactions: [] })),
  });
  const started = Date.now();
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env());
  const elapsed = Date.now() - started;
  assert.equal(res.status, 200);
  assert.ok(elapsed >= 1700 && elapsed < 5000, `one round gap before success: ${elapsed}ms`);
  assert.equal(calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/')).length, 2, 'v2 retried in round 2');
  assert.ok(calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v3/')).length >= 1);
  assert.ok(calls.filter((c) => c.url.startsWith('https://tonapi.io/')).length >= 1);
});

test('TON fetch: keeps retrying within the 15s window and returns 502 only after the window ends', async () => {
  // نافذة قصيرة للاختبار (1.2s): المزوّدون يفشلون كلهم → 502 بعد انتهاء النافذة فقط.
  const { calls, errors } = mockTon({
    v2: () => jsonResponse({ error: 'forbidden' }, 403),
    v3: () => jsonResponse({ nope: true }),
    tonapi: () => { throw new Error('dns failure'); },
  });
  const started = Date.now();
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env({ TON_CHECK_WINDOW_MS: '2500' }));
  const elapsed = Date.now() - started;
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error.code, 'ton_unreachable');
  assert.ok(elapsed >= 1700 && elapsed < 4000, `window respected: ${elapsed}ms`);
  const v2calls = calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/'));
  assert.equal(v2calls.length, 2, 'v2 tried in both rounds (403 is retried in the next round)');
  assert.equal(calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v3/')).length, 2);
  assert.equal(calls.filter((c) => c.url.startsWith('https://tonapi.io/')).length, 2);
  const line = errors.find((e) => e.includes('ton_unreachable'));
  assert.ok(line, 'logs ton_unreachable');
  assert.ok(line.includes('toncenter_v2: http 403'), line);
  assert.ok(line.includes('tonapi_v2: network dns failure'), line);
  assert.ok(line.includes('toncenter_v3: malformed'), line);
  assert.equal(calls.some((c) => c.url.endsWith('/rpc/tamnha_ton_credit')), false);
});

test('TON fetch: a provider that recovers on a later round still returns 200', async () => {
  const now = Math.floor(Date.now() / 1000);
  const { calls } = mockTon({
    v2: (_url, n) => (n < 3 ? jsonResponse({ error: 'rate limited' }, 429) : jsonResponse({ ok: true, result: [{
      utime: now - 60,
      transaction_id: { lt: '121675239000012', hash: HEX_HASH },
      in_msg: { source: 'EQSource', value: '100000000', msg_data: { '@type': 'msg.dataText', text: Buffer.from(MEMO).toString('base64') } },
    }] })),
    v3: () => jsonResponse({ error: 'boom' }, 500),
    tonapi: () => { throw new Error('network down'); },
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env({ TON_CHECK_WINDOW_MS: '6000' }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.credited, [{ tx_hash: HEX_HASH, diamonds: 15, amount_ton: 0.1 }]);
  assert.equal(calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/')).length, 3);
});

test('TON fetch: a hanging provider is aborted at the window end and does not delay the response', async () => {
  const { calls } = mockTon({
    v2: (_url, _n) => new Promise(() => {}), // لا تستجيب أبدًا
    v3: (_url, _n) => new Promise(() => {}),
    tonapi: (_url, _n) => new Promise(() => {}),
  });
  const started = Date.now();
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env({ TON_CHECK_WINDOW_MS: '900' }));
  const elapsed = Date.now() - started;
  assert.equal(res.status, 502);
  assert.ok(elapsed < 3000, `aborted in time: ${elapsed}ms`);
  assert.equal(calls.filter((c) => c.url.startsWith('https://toncenter.com/api/v2/')).length, 1, 'one in-flight attempt per provider');
});

test('TON fetch: same transaction from several providers (v2 base64 hash + v3 hex hash) is credited once', async () => {
  const now = Math.floor(Date.now() / 1000);
  const B64_HASH = 'IRfmY8is/WvV8cSP9Irl7Rqw/jn1VWAj0Lcu1OrwcJ8=';
  const { calls } = mockTon({
    v2: () => jsonResponse({ ok: true, result: [{
      utime: now - 60,
      transaction_id: { lt: '121675239000012', hash: B64_HASH },
      in_msg: { source: 'EQSource', value: '100000000', msg_data: { '@type': 'msg.dataText', text: Buffer.from(MEMO).toString('base64') } },
    }] }),
    v3: () => jsonResponse({ transactions: [v3Tx({ now: now - 60 })] }),
    tonapi: () => jsonResponse({ transactions: [] }),
  });
  const res = await worker.fetch(api('/api/ton/check', { method: 'POST' }), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.credited, [{ tx_hash: HEX_HASH, diamonds: 15, amount_ton: 0.1 }]);
  assert.equal(calls.filter((c) => c.url.endsWith('/rpc/tamnha_ton_credit')).length, 1);
});

test('TON fetch: X-API-Key is sent to both toncenter v2 and v3 only when TONCENTER_API_KEY is set', async () => {
  const { calls } = mockTon({ v2: () => jsonResponse({ ok: true, result: [] }), v3: () => jsonResponse({ transactions: [] }), tonapi: () => jsonResponse({ transactions: [] }) });
  await worker.fetch(api('/api/ton/check', { method: 'POST' }), env({ TONCENTER_API_KEY: 'k-test' }));
  const v2 = calls.find((c) => c.url.includes('/api/v2/'));
  const v3 = calls.find((c) => c.url.includes('/api/v3/'));
  assert.equal(v2.init.headers['X-API-Key'], 'k-test');
  assert.equal(v3.init.headers['X-API-Key'], 'k-test');
});

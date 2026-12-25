import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { buildWebAppUrl, parseCommand } from '../src/index.js';

const ENV = {
  TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
  WEBHOOK_SECRET: 'test-webhook-secret',
  MINIAPP_URL: 'https://abboud.github.io/tamnhaapp/',
};

function update(overrides = {}) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      chat: { id: 555, type: 'private' },
      from: { id: 555, first_name: 'Test' },
      text: '/start',
      ...overrides,
    },
  };
}

function captureFetch() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 11 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

async function postWebhook(body, secret = ENV.WEBHOOK_SECRET, env = ENV) {
  const headers = { 'content-type': 'application/json' };
  if (secret !== null) headers['X-Telegram-Bot-Api-Secret-Token'] = secret;
  const request = new Request('https://tamnha-bot.example.workers.dev/telegram/webhook', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return worker.fetch(request, env);
}

test('buildWebAppUrl: HTTPS only and safe startapp payload', () => {
  assert.equal(buildWebAppUrl('', 'x'), null);
  assert.equal(buildWebAppUrl('http://insecure.example/', 'x'), null);
  assert.equal(buildWebAppUrl('not a url', 'x'), null);
  assert.equal(buildWebAppUrl('https://app.example/miniapp', '12345'), 'https://app.example/miniapp?startapp=12345');
  assert.equal(buildWebAppUrl('https://app.example/miniapp', 'bad payload'), 'https://app.example/miniapp');
  assert.equal(buildWebAppUrl('https://app.example/miniapp', 'a'.repeat(65)), 'https://app.example/miniapp');
  assert.equal(buildWebAppUrl('https://app.example/miniapp', ''), 'https://app.example/miniapp');
});

test('parseCommand: parses commands, mentions, and payloads', () => {
  assert.deepEqual(parseCommand('/start'), { cmd: 'start', payload: '' });
  assert.deepEqual(parseCommand('/start@tamnhaapp_bot 987'), { cmd: 'start', payload: '987' });
  assert.deepEqual(parseCommand('/APP'), { cmd: 'app', payload: '' });
  assert.equal(parseCommand('مرحبا'), null);
  assert.equal(parseCommand('/'), null);
});

test('webhook: rejects wrong or missing secret token', async () => {
  const missing = await postWebhook(update(), null);
  assert.equal(missing.status, 401);
  const wrong = await postWebhook(update(), 'wrong');
  assert.equal(wrong.status, 401);
});

test('webhook: GET is not allowed; health works', async () => {
  const get = await worker.fetch(new Request('https://tamnha-bot.example.workers.dev/telegram/webhook'), ENV);
  assert.equal(get.status, 405);
  const health = await worker.fetch(new Request('https://tamnha-bot.example.workers.dev/health'), ENV);
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.ok, true);
  assert.equal(body.configured, true);
});

test('webhook: not configured returns 503', async () => {
  const request = new Request('https://tamnha-bot.example.workers.dev/telegram/webhook', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': ENV.WEBHOOK_SECRET, 'content-type': 'application/json' },
    body: JSON.stringify(update()),
  });
  const res = await worker.fetch(request, { ...ENV, TELEGRAM_BOT_TOKEN: '' });
  assert.equal(res.status, 503);
});

test('/start in private chat sends welcome with web_app button', async () => {
  const { calls, restore } = captureFetch();
  try {
    const res = await postWebhook(update());
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/sendMessage'));
    assert.ok(calls[0].url.includes(ENV.TELEGRAM_BOT_TOKEN));
    assert.equal(calls[0].body.chat_id, 555);
    const button = calls[0].body.reply_markup.inline_keyboard[0][0];
    assert.equal(button.web_app.url, ENV.MINIAPP_URL);
    assert.ok(button.text.length > 0);
    assert.ok(calls[0].body.text.includes('تمنّها'));
  } finally {
    restore();
  }
});

test('/start with referral payload adds startapp', async () => {
  const { calls, restore } = captureFetch();
  try {
    await postWebhook(update({ text: '/start 987654321' }));
    const button = calls[0].body.reply_markup.inline_keyboard[0][0];
    assert.equal(button.web_app.url, ENV.MINIAPP_URL + '?startapp=987654321');
  } finally {
    restore();
  }
});

test('/app and plain text send the open-app button', async () => {
  const { calls, restore } = captureFetch();
  try {
    await postWebhook(update({ text: '/app' }));
    await postWebhook(update({ text: 'مرحبا' }));
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.body.reply_markup.inline_keyboard[0][0].web_app.url, ENV.MINIAPP_URL);
    }
  } finally {
    restore();
  }
});

test('/help lists commands without a button', async () => {
  const { calls, restore } = captureFetch();
  try {
    await postWebhook(update({ text: '/help' }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.reply_markup, undefined);
    assert.ok(calls[0].body.text.includes('/app'));
  } finally {
    restore();
  }
});

test('group chat: /start replies in group without the web_app button', async () => {
  const { calls, restore } = captureFetch();
  try {
    await postWebhook(update({ chat: { id: -100123, type: 'group' } }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.chat_id, -100123);
    assert.equal(calls[0].body.reply_markup, undefined);
    assert.ok(calls[0].body.text.includes('tamnhaapp_bot'));
  } finally {
    restore();
  }
});

test('without MINIAPP_URL the bot explains the app is not ready yet', async () => {
  const { calls, restore } = captureFetch();
  try {
    const res = await worker.fetch(
      new Request('https://tamnha-bot.example.workers.dev/telegram/webhook', {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': ENV.WEBHOOK_SECRET, 'content-type': 'application/json' },
        body: JSON.stringify(update()),
      }),
      { ...ENV, MINIAPP_URL: '' },
    );
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.reply_markup, undefined);
    assert.ok(calls[0].body.text.includes('لسه'));
  } finally {
    restore();
  }
});

test('non-message updates are acknowledged but ignored', async () => {
  const { calls, restore } = captureFetch();
  try {
    const res = await postWebhook({ update_id: 2, edited_channel_post: { chat: { id: 1 }, text: 'hi' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.handled, false);
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test('Telegram failure returns 502 and does not leak token in logs', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, description: 'Bad Request' }), { status: 400 });
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const res = await postWebhook(update());
    assert.equal(res.status, 502);
    assert.equal(logged.join(' ').includes(ENV.TELEGRAM_BOT_TOKEN), false);
  } finally {
    globalThis.fetch = original;
    console.error = originalError;
  }
});

test('payment updates: pre_checkout_query is forwarded to tamnha-api with webhook secret', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true, handled: true, answered: true, approved: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const env = { ...ENV, TAMNHA_API_URL: 'https://tamnha-api.example.workers.dev/' };
    const upd = {
      update_id: 7,
      pre_checkout_query: { id: 'pcq-1', from: { id: 555 }, currency: 'XTR', total_amount: 10, invoice_payload: 'ref-1' },
    };
    const res = await postWebhook(upd, ENV.WEBHOOK_SECRET, env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.handled, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://tamnha-api.example.workers.dev/api/webhook/telegram');
    assert.equal(calls[0].headers['X-Webhook-Secret'], ENV.WEBHOOK_SECRET);
    assert.equal(calls[0].body.update_id, 7);
    assert.equal(calls[0].body.pre_checkout_query.id, 'pcq-1');
  } finally {
    globalThis.fetch = original;
  }
});

test('payment updates: successful_payment is forwarded and API failure returns 502 for retry', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} });
    return new Response(JSON.stringify({ ok: false, error: 'db_error' }), { status: 502 });
  };
  try {
    const env = { ...ENV, TAMNHA_API_URL: 'https://tamnha-api.example.workers.dev' };
    const upd = {
      update_id: 8,
      message: {
        message_id: 20,
        chat: { id: 555, type: 'private' },
        successful_payment: { currency: 'XTR', total_amount: 10, invoice_payload: 'ref-1', telegram_payment_charge_id: 'ch-1' },
      },
    };
    const res = await postWebhook(upd, ENV.WEBHOOK_SECRET, env);
    assert.equal(res.status, 502);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://tamnha-api.example.workers.dev/api/webhook/telegram');
    assert.equal(calls[0].headers['X-Webhook-Secret'], ENV.WEBHOOK_SECRET);
  } finally {
    globalThis.fetch = original;
  }
});

test('payment updates: API_WEBHOOK_SECRET overrides WEBHOOK_SECRET for tamnha-api only', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} });
    return new Response(JSON.stringify({ ok: true, handled: true }), { status: 200 });
  };
  try {
    const env = { ...ENV, TAMNHA_API_URL: 'https://tamnha-api.example.workers.dev', API_WEBHOOK_SECRET: 'api-shared-secret' };
    const res = await postWebhook({ update_id: 9, pre_checkout_query: { id: 'pcq-2' } }, ENV.WEBHOOK_SECRET, env);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers['X-Webhook-Secret'], 'api-shared-secret');
    // ويب هوك تلغرام ما زال يتحقق من WEBHOOK_SECRET (وليس سر الـ API).
    const bad = await postWebhook({ update_id: 10, pre_checkout_query: { id: 'pcq-3' } }, 'api-shared-secret', env);
    assert.equal(bad.status, 401);
  } finally {
    globalThis.fetch = original;
  }
});

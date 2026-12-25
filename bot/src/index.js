// tamnhaapp — بوت تلغرام (@tamnhaapp_bot) على Cloudflare Worker
// يستقبل تحديثات ويب هوك ويردّ على /start و/app برسالة فيها زر web_app يفتح تطبيق تمنّها المصغّر.
// تلغرام يحقن initData الأصلي داخل التطبيق المصغّر عند فتحه من الزر؛ الـ Worker هو من يتحقق منه.
// الأسرار (Worker secrets): TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET — لا تُكتب هنا أبدًا.
// متغيرات عادية: MINIAPP_URL (رابط الواجهة المنشورة)، BOT_USERNAME.

const TELEGRAM_API = 'https://api.telegram.org';
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

const WELCOME_TEXT =
  'أهلاً بك في تمنّها 👋\nمحفظتك ومهامك ومكافآتك في مكان واحد.\nاضغط الزر بالأسفل لفتح التطبيق.';
const OPEN_TEXT = 'افتح تطبيق تمنّها من الزر بالأسفل.';
const HELP_TEXT = [
  'الأوامر المتاحة:',
  '/start — الترحيب وفتح التطبيق',
  '/app — فتح تطبيق تمنّها',
  '/help — هذه المساعدة',
].join('\n');
const GROUP_TEXT = 'تطبيق تمنّها يفتح من المحادثة الخاصة مع البوت: @tamnhaapp_bot';
const NOT_READY_TEXT = 'التطبيق لسه ما نزل، جرّب بعد قليل.';
const OPEN_BUTTON_TEXT = 'افتح تمنّها';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// يبني رابط زر web_app. يضيف startapp فقط إذا كان الحمولة رمزًا آمنًا (مثل رقم إحالة).
export function buildWebAppUrl(base, payload) {
  if (typeof base !== 'string' || !base.trim()) return null;
  let url;
  try {
    url = new URL(base.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (typeof payload === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(payload)) {
    url.searchParams.set('startapp', payload);
  }
  return url.toString();
}

// يفكّ أمرًا مثل /start أو /start@tamnhaapp_bot 123 — يرجع null إذا النص ليس أمرًا.
export function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].slice(1).split('@')[0].toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(cmd)) return null;
  return { cmd, payload: parts.slice(1).join(' ').trim() };
}

function appKeyboard(url) {
  return { inline_keyboard: [[{ text: OPEN_BUTTON_TEXT, web_app: { url } }]] };
}

// يرسل رسالة عبر Bot API. لا يسجّل الرابط (يحتوي التوكن) ولا يرميه في الأخطاء.
async function sendMessage(env, chatId, text, extra = {}) {
  const endpoint = TELEGRAM_API + '/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, ...extra }),
  });
  if (!res.ok) {
    let description = '';
    try {
      const data = await res.json();
      description = data && data.description ? String(data.description).slice(0, 200) : '';
    } catch {
      // تجاهل
    }
    throw new Error('telegram sendMessage failed (' + res.status + ')' + (description ? ': ' + description : ''));
  }
  return res.json().catch(() => null);
}

async function sendAppMessage(env, chatId, text, appUrl) {
  if (!appUrl) {
    await sendMessage(env, chatId, NOT_READY_TEXT);
    return;
  }
  await sendMessage(env, chatId, text, { reply_markup: appKeyboard(appUrl) });
}

// تحديثات الدفع بالنجوم (pre_checkout_query / successful_payment) تُمرَّر إلى
// Worker الـ API (tamnha-api) لأن مفاتيح Supabase هناك. الهيدر السري يمنع أي مصدر آخر.
async function forwardPaymentUpdate(update, env) {
  const base = typeof env.TAMNHA_API_URL === 'string' ? env.TAMNHA_API_URL.trim().replace(/\/+$/, '') : '';
  if (!base) return { handled: false };
  // سر تمرير الدفع إلى tamnha-api منفصل عن سر ويب هوك تلغرام (نفس قيمة WEBHOOK_SECRET على tamnha-api).
  const apiSecret = env.API_WEBHOOK_SECRET || env.WEBHOOK_SECRET || '';
  const res = await fetch(base + '/api/webhook/telegram', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Secret': apiSecret,
    },
    body: JSON.stringify(update),
  });
  if (!res.ok) {
    // نرمي خطأ ليعيد تيليجرام إرسال التحديث لاحقًا (502).
    throw new Error('payment forward failed (' + res.status + ')');
  }
  return { handled: true, forwarded: true };
}

// يعالج تحديث تلغرام واحد. يرجع { handled } — التحديثات غير المدعومة تُتجاهل بهدوء.
export async function handleUpdate(update, env) {
  if (update && update.pre_checkout_query) return await forwardPaymentUpdate(update, env);
  if (update && update.message && update.message.successful_payment) return await forwardPaymentUpdate(update, env);

  const message = update && (update.message || update.edited_message);
  if (!message || !message.chat || typeof message.text !== 'string') return { handled: false };
  const chatId = message.chat.id;
  const isPrivate = message.chat.type === 'private';
  const parsed = parseCommand(message.text);

  if (!parsed) {
    if (!isPrivate) return { handled: false };
    const appUrl = buildWebAppUrl(env.MINIAPP_URL, '');
    await sendAppMessage(env, chatId, OPEN_TEXT, appUrl);
    return { handled: true };
  }

  if (parsed.cmd === 'start') {
    if (!isPrivate) {
      await sendMessage(env, chatId, GROUP_TEXT);
      return { handled: true };
    }
    const appUrl = buildWebAppUrl(env.MINIAPP_URL, parsed.payload);
    await sendAppMessage(env, chatId, WELCOME_TEXT, appUrl);
    return { handled: true };
  }

  if (parsed.cmd === 'app') {
    if (!isPrivate) {
      await sendMessage(env, chatId, GROUP_TEXT);
      return { handled: true };
    }
    const appUrl = buildWebAppUrl(env.MINIAPP_URL, '');
    await sendAppMessage(env, chatId, OPEN_TEXT, appUrl);
    return { handled: true };
  }

  if (parsed.cmd === 'help') {
    await sendMessage(env, chatId, HELP_TEXT);
    return { handled: true };
  }

  return { handled: false };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && path === '/health') {
      return json({
        ok: true,
        service: 'tamnha-bot',
        configured: Boolean(env.TELEGRAM_BOT_TOKEN && env.WEBHOOK_SECRET && env.MINIAPP_URL),
      });
    }

    if (path !== '/telegram/webhook') return json({ ok: false, error: 'not_found' }, 404);
    if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
    if (!env.WEBHOOK_SECRET || !env.TELEGRAM_BOT_TOKEN) {
      return json({ ok: false, error: 'not_configured' }, 503);
    }

    const provided = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!timingSafeEqual(provided, env.WEBHOOK_SECRET)) {
      return json({ ok: false, error: 'forbidden' }, 401);
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return json({ ok: false, error: 'invalid_json' }, 400);
    }

    try {
      const result = await handleUpdate(update, env);
      return json({ ok: true, handled: Boolean(result && result.handled) });
    } catch (err) {
      console.error('tamnha-bot error', err && err.message ? err.message : 'unknown');
      return json({ ok: false, error: 'telegram_error' }, 502);
    }
  },
};

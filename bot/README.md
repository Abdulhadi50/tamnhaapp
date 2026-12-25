# tamnha-bot — بوت تلغرام (@tamnhaapp_bot)

Cloudflare Worker مستقل يستقبل ويب هوك تلغرام ويردّ على المستخدمين برسالة فيها زر `web_app` يفتح تطبيق تمنّها المصغّر.

- لا يحتوي أي توكن أو سر داخل الملفات؛ الأسرار تُضبط كـ Worker secrets.
- عند فتح التطبيق من الزر، تلغرام يحقن `initData` الأصلي في `Telegram.WebApp.initData`، والواجهة ترسله للـ Worker (`Authorization: tma <initData>`) الذي يتحقق من التوقيع وينشئ الحساب.

## الأوامر

| الأمر | السلوك |
|---|---|
| `/start` | ترحيب + زر «افتح تمنّها» (يفتح التطبيق المصغّر). إذا أُرسل معه رقم (`/start 123456789`) يُمرَّر كـ `startapp` في رابط التطبيق. |
| `/app` | رسالة + زر فتح التطبيق. |
| `/help` | قائمة الأوامر. |
| أي نص آخر في الخاص | رسالة + زر فتح التطبيق. |
| `/start` داخل مجموعة | رسالة نصية بلا زر (تلغرام يمنع أزرار `web_app` خارج الخاص) تطلب فتح البوت في الخاص. |

إذا كان `MINIAPP_URL` فارغًا يردّ البوت «التطبيق لسه ما نزل، جرّب بعد قليل.»

## الدفع بالنجوم (إيداع الماسات)

تحديثات الدفع بالنجوم لا تُعالَج داخل البوت؛ تُمرَّر كما هي إلى Worker الـ API على
`${TAMNHA_API_URL}/api/webhook/telegram` بهيدر `X-Webhook-Secret: <WEBHOOK_SECRET>`:

- `pre_checkout_query`: يتحقق الـ API من الطلب (العملة `XTR`، عدد النجوم، حالة الطلب) ويرد عبر `answerPreCheckoutQuery` خلال 10 ثوانٍ.
- `message.successful_payment`: يؤكد الـ API الدفع بدالة `tamnha_confirm_diamond_deposit` الذرّية (idempotent) فيضيف الماسات إلى الرصيد، ثم يرسل رسالة تأكيد للمستخدم.

إذا فشل التمرير (رد غير 2xx من الـ API) يردّ البوت 502 فيعيد تيليجرام إرسال التحديث لاحقًا.
لذلك يجب أن يكون `allowed_updates` في `setWebhook` متضمّنًا `pre_checkout_query` و`message`.

## الأسرار والمتغيرات

Worker secrets (عبر `wrangler secret put` أو لوحة Cloudflare — لا تُكتب في `wrangler.toml`):

- `TELEGRAM_BOT_TOKEN`: توكن بوت `@tamnhaapp_bot` من BotFather.
- `WEBHOOK_SECRET`: قيمة عشوائية طويلة (مثل `openssl rand -hex 32`) تُرسل في هيدر `X-Telegram-Bot-Api-Secret-Token` عند `setWebhook`.
- `API_WEBHOOK_SECRET`: قيمة `WEBHOOK_SECRET` المضبوطة على Worker الـ API (`tamnha-api`) — تُرسل في هيدر `X-Webhook-Secret` عند تمرير تحديثات الدفع. منفصلة عن سر ويب هوك تلغرام؛ إذا غابت يُستخدم `WEBHOOK_SECRET` كبديل.

متغيرات عادية في `wrangler.toml`:

- `BOT_USERNAME = "tamnhaapp_bot"`
- `MINIAPP_URL`: رابط الواجهة المنشورة على GitHub Pages (https إلزامي).
- `TAMNHA_API_URL`: رابط Worker الـ API (مثل `https://tamnha-api.starlimitedcom.workers.dev`) لتمرير تحديثات الدفع بالنجوم.

## النشر

```bash
cd bot
npx wrangler deploy
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler secret put API_WEBHOOK_SECRET
```

بعد تعبئة `MINIAPP_URL` ونشر الـ Worker:

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -H 'content-type: application/json' \
  -d '{"url":"https://tamnha-bot.<subdomain>.workers.dev/telegram/webhook","secret_token":"<WEBHOOK_SECRET>","allowed_updates":["message","pre_checkout_query"]}'

curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setMyCommands" \
  -H 'content-type: application/json' \
  -d '{"commands":[{"command":"start","description":"فتح تطبيق تمنّها"},{"command":"app","description":"فتح التطبيق"},{"command":"help","description":"المساعدة"}]}'
```

## الاختبارات

```bash
cd bot && node --test
```

اختبارات محلية (بدون أي اتصال حقيقي بتلغرام): التحقق من سر الويب هوك، بناء زر `web_app`، `startapp`، الأوامر، المجموعات، حالة عدم الجهوزية، تمرير تحديثات الدفع بالنجوم إلى الـ API، وعدم تسريب التوكن في السجلات.

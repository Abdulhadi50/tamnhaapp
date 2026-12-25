# اختبارات تمنّها (tamnhaapp)

كل الاختبارات هنا تعمل على **fixtures وهمية فقط**: لا تتصل بـ Supabase ولا تيليجرام ولا Cloudflare، وأي طلب شبكة خارجي يفشل الاختبار.

## التشغيل

من جذر المشروع `/workspace/tamnhaapp`:

```bash
# اختبارات Worker (قبول + أمان) — Node 20+، بلا أي تثبيت
node --test tests/worker.acceptance.test.mjs tests/initdata.security.test.mjs

# اختبارات تدفقات Mini App — Python 3 + Playwright (Chromium مثبت)
python3 tests/miniapp.flows.test.py
```

أو كل شيء دفعة واحدة:

```bash
node --test tests/*.test.mjs && python3 tests/miniapp.flows.test.py
```

## الملفات

- `helpers/workerHarness.mjs` — Supabase وهمي في الذاكرة + موقّع Telegram initData بتوكن بوت وهمي (`123456789:TEST_ONLY_FAKE_BOT_TOKEN`) + `callWorker` (يضيف `Authorization: tma <initData>`). يقرأ `worker/src/index.js` الحالي وقت التشغيل، فأي تحديث للـ Worker يُختبر تلقائيًا.
- `worker.acceptance.test.mjs` — 14 اختبارًا: رفض الطلبات غير المصرّحة، initData مزوّر/منتهي/من بوت آخر، عزل المستخدمين في `/api/me` والمهام والسجل والسحب، الحساب الموقوف، حدود السحب (صفر، سالب، حد أدنى، طريقة معطّلة، رصيد غير كافٍ، عنوان)، الإيداع pending فقط، الويب هوك (توقيع، عدم تطابق مبلغ، تكرار idempotent)، عدم تسريب أسرار.
- `initdata.security.test.mjs` — 17 اختبارًا: حالات حدّية لـ initData (هاش ناقص/قصير/معدّل، مفاتيح مكررة، user غير صالح، id غير صحيح، تواريخ مستقبلية/صفرية، حمولة >8192)، نافذة الصلاحية 3600 ثانية، رفض Bearer/Basic، `start_param` غير الرقمي، صراع اسم المستخدم، `/api/auth/telegram`، الحساب restricted، JSON غير صالح/ضخم (413)، حدود المبالغ العشرية، تجاهل `user_id` القادم من العميل، CORS وترويسات الأمان.
- `miniapp.flows.test.py` — 39 فحصًا عبر Playwright على `ui/index.html` من `file://`: التبويبات الأربعة، أزرار العودة، إخفاء/إظهار الرصيد، تبديل حالة مهمة وظهور التوست، «عرض الكل»، أزرار الإيداع/السحب/سجل الماسات، RTL، ولا طلبات شبكة خارجية ولا أخطاء console.

## ملاحظات عقد الـ Worker (للنسخة الحالية)

- المصادقة: `Authorization: tma <initData>` حيث initData موقّع بتوكن البوت؛ المسارات المحمية: `/api/me`, `/api/tasks/submit`, `/api/deposit`, `/api/withdraw`, `/api/transactions`, `/api/withdrawals`. `/api/tasks` تعمل بدون توكن (بدون حالات إرسال) وبالتوكن (مع حالات المستخدم فقط). `/api/auth/telegram` تقبل `{ "init_data": "..." }` في الجسم.
- الخطأ `unauthorized` يُرجع 401 لكل من الهيدر المفقود و initData المنتهي/المزوّر (تمييز المنتهي صار داخل الرسالة فقط).
- الـ Worker يتطلب السر `TELEGRAM_BOT_TOKEN` (وإلا 503 `not_configured`). `wrangler.toml` لا يعرّفه؛ لازم `npx wrangler secret put TELEGRAM_BOT_TOKEN`.
- `parseAmount` يقبل الأرقام والنصوص العشرية بمنزلتين كحد أقصى ويعيد رقمًا (مثلاً `'12000.50'` → `12000.5`).

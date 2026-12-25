# اختبارات تمنّها (tamnhaapp)
كل الاختبارات هنا تعمل على **fixtures وهمية فقط**: لا تتصل بـ Supabase ولا تيليجرام ولا Cloudflare، وأي طلب شبكة خارجي يفشل الاختبار.
لا تُعدَّل ملفات المصدر من هنا؛ الاختبارات تقرأ `worker/src/index.js` و`ui/index.html` كما هما وقت التشغيل.

## التشغيل
من جذر المشروع `/workspace/tamnhaapp`:
```bash
# اختبارات Worker (قبول + أمان + مسارات جديدة) — Node 20+، بلا أي تثبيت
node --test tests/*.test.mjs
# اختبارات تدفقات Mini App — Python 3 + Playwright (Chromium مثبت)
python3 tests/miniapp.flows.test.py
```
أو كل شيء دفعة واحدة:
```bash
node --test tests/*.test.mjs && python3 tests/miniapp.flows.test.py
```
النتيجة الحالية (2026-12-25): **83/83** لاختبارات Node، و**336/336** فحصًا لاختبار Playwright.

## الملفات
- `helpers/workerHarness.mjs` — بيئة وهمية في الذاكرة:
  - `FakeSupabase`: جداول `users / tasks / task_submissions / transactions / withdrawals / withdraw_methods / app_settings / deposits / diamond_deposits / referrals` + REST محدود (eq/order/limit/select) + `rpcFailures` و`dbFailures` لمحاكاة فشل RPC أو الاستعلام.
  - RPCs مطابقة لمهاجرتي `005_diamond_deposits.sql` و`006_referrals_and_fixes.sql`: `tamnha_upsert_user` (مع تسجيل الإحالة مرة واحدة وإرجاع `referral`)، `tamnha_create_diamond_deposit`، `tamnha_set_diamond_invoice`، `tamnha_fail_diamond_deposit`، `tamnha_check_diamond_deposit`، `tamnha_confirm_diamond_deposit`، إضافة إلى دوال الإيداع/السحب/الإدارة.
  - شبكة Telegram وهمية: يعترض `https://api.telegram.org/bot<token>/<method>` ويسجّل كل نداء في `db.telegramCalls` (بلا التوكن)؛ `db.telegramPlan[method]` يحاكي `throw` / `http500` / `{ok:false}` / `{ok:true,result}` / دالة. أي URL آخر يفشل الاختبار.
  - `FIXTURES` + `REF_TG_IDS` + `callWorker` (يضيف `Authorization: tma <initData>`). يقرأ `worker/src/index.js` الحالي وقت التشغيل.
- `worker.acceptance.test.mjs` — 14 اختبارًا: رفض الطلبات غير المصرّحة، initData مزوّر/منتهي/من بوت آخر، عزل المستخدمين، الحساب الموقوف، حدود السحب، الإيداع pending فقط، الويب هوك، عدم تسريب أسرار.
- `initdata.security.test.mjs` — 17 اختبارًا: حالات حدّية لـ initData، نافذة الصلاحية 3600 ثانية، رفض Bearer/Basic، `start_param`، `/api/auth/telegram`، restricted، JSON غير صالح/ضخم (413)، تجاهل `user_id` من العميل، CORS وترويسات الأمان.
- `ratelimit.admin.test.mjs` (10) + `admin.access.test.mjs` (10) — حدود المعدّل (auth/write/read + Retry-After) وصلاحيات مسارات الإدارة.
- `newroutes.security.test.mjs` — **32 اختبارًا جديدًا**:
  - `POST /api/settings`: 401/403 banned/403 restricted، رفض القيم غير boolean (`invalid_settings`)، JSON غير صالح، تحديث صف الجلسة فقط وتجاهل `user_id` المزوّر، `/api/me` يرجع `notify_friend_join`، 502 `db_error`، 429 بعد 30 كتابة + `Retry-After: 60`.
  - الإحالة والإشعار: تسجيل الإحالة عبر `/api/me` و`/api/auth/telegram`، إيقاف الإشعار، إحالة ذاتية/مُحيل غير موجود/`ref` غير رقمي/مستخدم قديم لا تُسجّل ولا تُرسل، نص `sendMessage` مع وبدون `first_name`، فشل `sendMessage` لا يكسر الدخول ولا يُعاد، `username_conflict`، `duplicate_ref`.
  - `GET /api/withdraw-methods`: 401/403، restricted 200، الحقول `id,name,icon,min_syp` فقط، `active=eq.true`، ترتيب `min_syp.asc`، `select` محدود، 502.
  - `POST /api/deposit/diamonds`: 401/403، `invalid_quantity` مع `allowed`، الباقات 100/200/500/1000 (201) + حمولة `createInvoiceLink` (`XTR`, `provider_token:''`) + ترتيب create→set_invoice، قبول `'200'` و`' 100 '`، تجاهل `user_id` المزوّر، 503 بلا توكن، 502 `invoice_failed` لكل أنماط فشل الفاتورة + `fail_diamond_deposit` بلا `set_invoice`، 502 `db_error`، `duplicate_ref` 409.
  - `POST /api/webhook/telegram`: السر بهيدرين (`X-Webhook-Secret` أو `X-Telegram-Bot-Api-Secret-Token`) و503 بلا `WEBHOOK_SECRET`، `pre_checkout_query` (موافقة/رفض برسائل عربية، بلا id، بلا payload، طلب failed)، `successful_payment` (إضافة مرة واحدة + معاملة + `sendMessage`، والتكرار بلا رسالة ثانية، وكل رموز الفشل: `invalid_currency`, `invalid_charge`, `amount_mismatch`, `deposit_not_found`, `charge_conflict`, `deposit_not_pending`, `user_not_found`، بلا `successful_payment`/بلا payload، فشل RPC 502، فشل `sendMessage`).
  - `GET /api/transactions`: الـ Worker يعيد كل الأنواع بلا استثناء (الاستثناء في الواجهة فقط)، عزل مستخدمين A/B، ترتيب `created_at.desc`، حد 50، `select` محدود بلا `status`، لا فلتر `kind/neq/in/not`، 401، 502.
- `miniapp.flows.test.py` — **336 فحصًا** عبر Playwright على `ui/index.html` من `file://`:
  - `window.Telegram.WebApp` وهمي (initData + BackButton + `enableClosingConfirmation` + `openInvoice` يسجّل الرابط والـ callback + HapticFeedback)، و`LiveMock` يعترض API الوهمي فقط.
  - وضع المعاينة `?demo=1` (داخل تيليجرام): 5 تبويبات (home/tasks/rewards/transactions/account)، الرصيد 125,000 والماسات 340، زر العين، شيت المهمة، شيت الإيداع ثم شيت الماس (100 ماسة = 10 نجوم، الباقات 100/200/500/1000، زر «غير متاح في المعاينة»)، شيت السحب (demo-m1/m2)، فلاتر المهام، الجوائز، الإشعارات، **السجل: حركتان فقط (task + reward) بلا deposit/withdraw/diamond_deposit** وفلاتره (all/tasks/rewards/other مع رسالة الفراغ)، حسابي (مفتاح «إشعار انضمام صديق» معطّل + ملاحظة عدم توفر المسار، سجل «2 عملية»، سياسة البيانات، مسح البيانات)، RTL/ar/role=status، صفر طلبات API وخارجية وصفر أخطاء JS.
  - الوضع الحي الوهمي: الرصيد 50,000 والماسات 120، `/api/me` يحمل `tma <initData>` (يُعاد مرة إضافية لفحص صلاحية الإدارة)، `/api/tasks`, `/api/transactions`, `/api/withdrawals`, `/api/withdraw-methods` تُطلب، BackButton في التبويبات الأربعة غير الرئيسية، إيداع (نجاح/تحقق عميل/خطأ خادم)، مهمة (نجاح + pending بلا زر إرسال)، **سحب: الطرق من `/api/withdraw-methods`** + اختيار الطريقة + تحقق العميل (أكبر من الرصيد، عنوان قصير) + نجاح (toast، شيت «تم استلام طلب السحب»، الرصيد 45,000)، **إيداع الماسات بالنجوم**: اختيار 200 → «200 ماسة»/«20 نجوم»/«ادفع 20 نجوم» → `POST /api/deposit/diamonds` بجسم `{diamonds:200}` فقط → `openInvoice` بالرابط → `paid` يفتح شاشة «تمت إضافة ماساتك» (200 ماسة، 20 نجمة، المرجع) ويحدّث الرصيد إلى 320 بعد `/api/me` → إغلاق → `cancelled`/`failed`/خطأ خادم `invalid_quantity` تظهر رسائلها في `#starError` ولا تفتح فاتورة، **بلا `openInvoice`**: رسالة «الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.» وصفر طلبات، **الإعدادات**: `POST /api/settings {notify_friend_join:false}` ثم `true` وتبدّل `aria-checked`، وفشل 500 يعرض «تعذّر حفظ الإعدادات.» كـ `role=alert` بلا قلب المفتاح، **السجل**: 3 صفوف فقط (task/reward/admin_adjust) من 6 معاملات وفلاتر (tasks=1, rewards=1, other=1, all=3)، وقسم «سجل المعاملات» في حسابي «3 عملية» بلا الإيداع/السحب.
  - حالات البوابة: `unauthorized`, `banned`, `rate_limited` (عدّاد + زر معطّل), `down` + إعادة المحاولة، 429 على كتابة الإيداع وعلى الدفع بالنجوم، الحساب `restricted` (أزرار الإيداع/السحب معطّلة، شارة النجوم «غير متاح»، زر الدفع معطّل، مفتاح الإشعارات معطّل، السجل يُقرأ)، فشل `GET /api/withdraw-methods` ثم «إعادة المحاولة»، **بلا تيليجرام** (`telegram_required` في العادي و`?demo=1`: بلا زر ولا روابط ولا طلبات API ولا بيانات)، و`initData` فارغ (نفس البوابة بلا أي طلب).

## ملاحظات عقد الـ Worker (للنسخة الحالية)
- المصادقة: `Authorization: tma <initData>` حيث initData موقّع بتوكن البوت؛ المسارات المحمية: `/api/me`, `/api/tasks/submit`, `/api/deposit`, `/api/deposit/diamonds`, `/api/withdraw`, `/api/withdraw-methods`, `/api/transactions`, `/api/withdrawals`, `/api/settings`. `/api/tasks` تعمل بدون توكن (بدون حالات إرسال) وبالتوكن (مع حالات المستخدم فقط). `/api/auth/telegram` تقبل `{ "init_data": "..." }` في الجسم.
- الخطأ `unauthorized` يُرجع 401 لكل من الهيدر المفقود و initData المنتهي/المزوّر.
- الـ Worker يتطلب `TELEGRAM_BOT_TOKEN` (وإلا 503 `not_configured`)، و`WEBHOOK_SECRET` للويب هوك (وإلا 503). لا أسرار في الكود ولا في الاختبارات (توكن البوت الوهمي للاختبار فقط: `123456789:TEST_ONLY_FAKE_BOT_TOKEN`).
- `parseAmount` يقبل الأرقام والنصوص العشرية بمنزلتين كحد أقصى ويعيد رقمًا (مثلاً `'12000.50'` → `12000.5`).
- `POST /api/settings` يقبل `{notify_friend_join: boolean}` فقط، ويحدّث صف المستخدم من الجلسة، ويعيد `{ok:true, profile}`.
- `GET /api/withdraw-methods` يعيد `{ok:true, items:[{id,name,icon,min_syp}]}` للطرق النشطة فقط مرتبة بـ`min_syp` تصاعديًا.

## ملاحظات للواجهة (مغطّاة/مرصودة بالاختبارات)
- **استثناء الإيداع والسحب في الواجهة فقط**: الـ Worker يعيد كل المعاملات في `/api/transactions`؛ `logTransactions()` في `app.js` يستثني `deposit / withdraw / withdrawal / diamond_deposit / diamonddeposit`، وهو المستخدم في تبويب «السجل» وقسم «سجل المعاملات» في «حسابي».
- قسم «طلبات السحب» في «حسابي» يعرض `withdrawals` (وهي طلبات سحب بطبيعتها) وليس من سجل المعاملات؛ الاختبار يفحص قسم «سجل المعاملات» وحده.
- **ملاحظة مفتوحة**: قسم «آخر العمليات» في الرئيسية ما زال يستخدم `state.transactions.slice(0, 2)` مباشرةً (غير مستثنى)، فيُظهر الإيداع/السحب/إيداع الماسات في الرئيسية بينما تُستثنى في السجل وحسابي. الاختبار الحالي لا يفرض استثناءه.
- الرصيد في الرئيسية يُعرض بمنزلتين عشريتين (`50,000.00`)، و`/api/me` قد يُطلب مرتين عند التحميل (تحميل البيانات + فحص صلاحية الإدارة في `TamnhaAdmin.bootstrap`).
- بعد نجاح دفع النجوم تفتح الواجهة شاشة «تمت إضافة ماساتك» (`#starSuccessBalance`) وتعيد جلب `/api/me` لتأكيد إضافة الماسات.
- البوابة تعمل في وضع المعاينة أيضًا: `?demo=1` بلا `window.Telegram.WebApp.initData` يُظهر «افتح التطبيق من تيليجرام» ولا يعرض أي بيانات.

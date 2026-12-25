# مراجعة أمان واختبار قبل النشر — tamnha

**تاريخ اللقطة:** 25 ديسمبر 2026، 22:06 (+03:00). المشروع كان قيد التعديل أثناء المراجعة (ملفات `ui/` و`worker/src` ومهاجرة `004_admin.sql` تغيّرت بين 21:56 و22:03)، فالنتائج أدناه تصف الحالة في هذه اللحظة. المراجعة قراءة واختبار فقط: لم يُعدَّل أي كود أو إعداد أو صف بيانات.

**ما فُحص:** الـ Worker المنشور فعليًا على `tamnha-api.starlimitedcom.workers.dev` (نسخته المنشورة رقم `3f262650…` بتاريخ 2026-12-25 18:51Z) مقارنةً بمصدر الريبو، وقاعدة Supabase `cxahboyqpnchcomlbiwi` (الجداول والسياسات والدوال والصلاحيات)، واختبارات حقيقية بـ curl وinitData موقّع، وقراءة REST بمفتاح anon، وواجهة Mini App على 390×844 وعلى سطح المكتب.

---

## الخلاصة والحكم

**غير جاهز للنشر.** التطبيق لا يستطيع اليوم تسجيل دخول أي مستخدم، ولا تأكيد أي إيداع، ولا تنفيذ أي سحب، وقاعدة البيانات فارغة تمامًا. توجد أيضًا ثغرة صلاحيات مالية في RLS تحتاج إغلاقًا قبل فتح التسجيل.

أربعة حواجز مانعة:

1. **تسجيل الدخول يفشل دائمًا (502):** دالة `tamnha_upsert_user` تُدخل صفًا في `users` بدون `id`، والعمود `id` غير قابل للفراغ وبلا قيمة افتراضية ومرتبط بمفتاح أجنبي إلى `auth.users`. جرّبت initData صحيح وموقّعًا بمفتاح البوت الحقيقي فكان الرد `502 db_error`.
2. **الـ Worker المنشور قديم:** لا يطابق الريبو. لا يوجد فيه `WEBHOOK_SECRET` (فالويب هوك يرد 503 دائمًا ولا يمكن تأكيد الإيداعات)، ولا مسارات إدارة (`/api/admin/*` ترد 404)، ولا `/api/auth/telegram` (404)، ولا تحديد معدل الطلبات، ولا ترويسات أمان (`Cache-Control`/`nosniff`/`Referrer-Policy`)، ويقرأ المبالغ قراءة متساهلة.
3. **سياسات RLS تسمح للمستخدم المُصادَق بالكتابة المباشرة على جداول مالية:** `wd_self_insert` على `withdrawals` و`subs_self_insert` على `task_submissions` بلا أي قيد على الحالة أو المبلغ، مع منح `anon` و`authenticated` صلاحيات DML كاملة على كل الجداول، والتسجيل العام في Supabase مفعّل. أي حساب Supabase يمكنه إدخال طلب سحب بأي حالة/مبلغ (مثلًا `paid`) أو تقديم مهمة بحالة `approved`.
4. **التطبيق فارغ وظيفيًا:** 0 مهام، 0 طرق سحب، 0 إعدادات، و0 مستخدمين. والواجهة لا تملك أصلًا نقطة نهاية لجلب طرق السحب، فشاشة السحب تقول «طرق السحب غير متاحة حاليًا».

ما نجح فعلًا: التحقق من توقيع initData وعمره يرفض المزوّر والمنتهي والمستقبلي والمكرر ومفتاح البوت الخطأ (401)، والمسارات المحمية ترفض بلا توثيق (401)، والويب هوك بلا سر يرفض (503)، ومفتاح anon لا يستطيع قراءة `deposits` ولا الكتابة في أي جدول ولا تنفيذ أي دالة (42501)، وRLS مفعّل على الجداول الثمانية، ودوال الأرصدة تستخدم أقفال صفوف وتأكيدًا ذريًا، والواجهة رمادية بالكامل بلا ظلال ومع reduced-motion.

---

## حرج (يمنع النشر)

### ح-1 — تسجيل الدخول من تيليجرام يفشل دائمًا (502)

**الدليل:** جدول `users`: `id` عليه `NOT NULL` بلا `DEFAULT`، مع `users_id_fkey → auth.users(id) ON DELETE CASCADE`. دالة `tamnha_upsert_user` تُدرج `(telegram_id, first_name, last_name, username, language_code, photo_url, status)` بلا `id`.

```
GET /api/me   Authorization: tma <initData موقّع صحيح، auth_date=الآن>
→ HTTP 502  {"ok":false,"error":{"code":"db_error","message":"تعذّر قراءة الحساب."}}
```
نفس الطلب بـ initData منتهٍ (قبل ساعتين) → 401، ومستقبلي (بعد ساعة) → 401، ومزوّر user id → 401، وبمفتاح بوت خطأ → 401. أي أن التحقق سليم والخلل في قاعدة البيانات.

**الإصلاح:** منح `users.id` قيمة افتراضية وإزالة القيد الأجنبي إلى `auth.users` (أو إنشاء مستخدم auth مقابل لكل مستخدم تيليجرام):
```sql
alter table public.users alter column id set default gen_random_uuid();
alter table public.users drop constraint users_id_fkey;
-- ثم إعادة اختبار /api/me بـ initData حقيقي والتأكد من 200
```
أعد اختبار الدخول بعد الإصلاح قبل أي شيء آخر.

### ح-2 — الـ Worker المنشور أقدم من الريبو ولا يصلح للنشر

**الدليل:** مقارنة المصدر المنشور (عبر Cloudflare API) بـ `worker/src/index.js` و`admin.js` الحاليين، واختبارات حيّة:

| الفحص | المنشور | الريبو الحالي |
|---|---|---|
| مفتاح البوت | `env.BOT_TOKEN` (موجود) | `env.TELEGRAM_BOT_TOKEN` |
| `WEBHOOK_SECRET` | غير مربوط | مربوط، والتحقق موجود |
| `ADMIN_IDS` ومسارات `/api/admin/*` | غير موجودة → **404** | موجودة في `admin.js` |
| `POST /api/auth/telegram` | **404 not_found** | موجود |
| تحديد المعدل | لا يوجد | موجود (مع بديل داخلي) |
| ترويسات أمان | لا شيء (فقط CORS) | `Cache-Control: no-store`, `nosniff`, `no-referrer` |
| قراءة المبالغ | `Number()` متساهل (يقبل hex وأسّية ويقرّب لمنزلتين) | `parseAmount` صارم |
| `/api/me` | يعيد صف المستخدم كاملًا (يشمل `phone` و`status_reason`) | حقول محددة |
| سقف حجم الجسم | لا يوجد | 16384 حرفًا |
| تسجيل الأخطاء | `console.error(err.stack)` | `err.name` فقط |

اختبارات حيّة على المنشور:
```
POST /api/webhook  (بلا سر)            → 503 {"code":"not_configured","message":"الويب هوك غير مفعّل."}
POST /api/webhook  (سر خطأ)            → 503 (نفس الرد)
GET  /api/admin/stats                  → 404 not_found
POST /api/auth/telegram                → 404 not_found
OPTIONS /api/me  Origin: https://evil.example → 204, access-control-allow-origin: *
GET  /api/health                       → 200 {"ok":true,"service":"tamnha-api",...} بلا Cache-Control ولا X-Content-Type-Options
```
بما أن `WEBHOOK_SECRET` غير مربوط، تأكيد أي إيداع مستحيل: كل إشعار من مزوّد الدفع سيُرد 503. وبما أن مسارات الإدارة غير منشورة، لا توجد لوحة إدارة على الإنتاج.

**الإصلاح:** نشر `worker/src/index.js` + `worker/src/admin.js` الحاليين، ثم ضبط الأسرار والمتغيرات على الـ Worker: `TELEGRAM_BOT_TOKEN` (سر)، `WEBHOOK_SECRET` (سر)، `ADMIN_IDS` (قائمة معرّفات تيليجرام للمشرفين)، و`ALLOWED_ORIGIN` (نطاق الـ Mini App بدل `*`)، وإضافة `[[ratelimits]]` في `wrangler.toml` إن أردت الحد على مستوى الحافة. ثم إعادة تشغيل الاختبارات الحيّة.

### ح-3 — RLS يسمح بكتابة مالية مباشرة من أي مستخدم مُصادَق، والتسجيل العام مفعّل

**الدليل (من قاعدة البيانات مباشرة):**
- `withdrawals`: سياسة `wd_self_insert` للـ INSERT بشرط `auth.uid() = user_id` فقط — بلا قيد على `status` أو `amount_syp` أو وجود رصيد. وجدول `withdrawals` لا يحمل أي `CHECK` على `status` أو المبلغ.
- `task_submissions`: سياسة `subs_self_insert` بشرط `auth.uid() = user_id` فقط — بلا قيد على `status` أو أن المهمة نشطة. ولا `CHECK` على `status`.
- الصلاحيات: `anon` و`authenticated` يملكان `SELECT, INSERT, UPDATE, DELETE, TRUNCATE…` على `users, tasks, task_submissions, transactions, withdraw_methods, withdrawals, app_settings` (الاستثناء الوحيد `deposits`: الصلاحيات مسحوبة، وRLS مفعّل بلا سياسات — وهذا سليم).
- `app_settings`: سياسة `settings_public_read` بشرط `true` — أي إعداد يُقرأ علنًا.
- إعدادات Supabase Auth: `disable_signup=false`، مزوّد البريد مفعّل (بتأكيد بريد).

اختبار anon الحيّ (المتوقع والمُنفَّذ) مُنع: `POST withdrawals` → 401 «new row violates row-level security policy»، `POST task_submissions` → 401 RLS، `PATCH users` → 200 `[]`، `POST rpc/tamnha_request_withdraw` → 42501 permission denied. لكن مسار «مستخدم Supabase مُصادَق» لم يُختبر لأن إنشاء حساب كتابةٌ في قاعدة البيانات وممنوع في هذه المراجعة؛ الثغرة ثابتة من نص السياسات والصلاحيات.

**الأثر:** أي شخص ينشئ حساب Supabase (التسجيل العام مفتوح) يحصل على JWT بدور `authenticated`، ثم يستطيع:
- إدخال صف في `withdrawals` بحالة `paid` أو بمبلغ ضخم بلا خصم من رصيده؛
- إدخال `task_submissions` بحالة `approved` لمهمة غير نشطة؛
- قراءة/تعديل صفوفه فقط عبر RLS (القراءة محمية)، لكن الكتابة المباشرة تكفي للاحتيال المالي.

**الإصلاح:**
```sql
drop policy wd_self_insert on public.withdrawals;
drop policy subs_self_insert on public.task_submissions;
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter table public.withdrawals add constraint withdrawals_status_chk check (status in ('pending','paid','rejected'));
alter table public.withdrawals add constraint withdrawals_amount_chk check (amount_syp > 0);
alter table public.task_submissions add constraint submissions_status_chk check (status in ('pending','approved','rejected'));
```
وإغلاق التسجيل العام من لوحة Supabase (Authentication → Providers → Email: تعطيل Sign-ups)، لأن كل الكتابة يجب أن تمر عبر دوال `SECURITY DEFINER` التي يستدعيها الـ Worker بمفتاح service_role. راجع أيضًا سياسة `settings_public_read` واستبدلها بقراءة مفاتيح محددة فقط.

### ح-4 — التطبيق فارغ ولا يمكن السحب

**الدليل:** أعداد الصفوف: `users=0, tasks=0, task_submissions=0, transactions=0, withdraw_methods=0, withdrawals=0, deposits=0, app_settings=0`، و`auth.users=0`. و`GET /api/tasks` يعيد `{"ok":true,"tasks":[]}`.

وفي الواجهة الحالية (`ui/app.js`): `rewards: null, withdrawMethods: null, notifications: null`، وشاشة السحب تعرض: «طرق السحب غير متاحة حاليًا: لم يوفّر الخادم قائمة طرق السحب (method_id) بعد.» ولا يوجد في الـ Worker المنشور ولا في الريبو مسار `/api/withdraw-methods`، مع أن `POST /api/withdraw` يشترط `method_id` نشطًا. فحتى بعد إصلاح الدخول، لن يستطيع المستخدم طلب سحب.

**الإصلاح:** إضافة نقطة نهاية عامة/محمية لطرق السحب وربطها بـ `bridge.js`، ثم إدخال بيانات أولية: طرق سحب نشطة، مهام نشطة، وإعدادات أساسية. (لا يمكن السحب بلا `method_id` صالح.)

---

## مهم (يُصلح قبل الإطلاق أو معه)

### م-1 — `/api/tasks` بلا توثيق يعيد 200
```
GET /api/tasks                              → 200 {"ok":true,"tasks":[]}
GET /api/tasks  Authorization: tma abc      → 200 {"ok":true,"tasks":[]}
```
المطلوب في المواصفات أن يرفض بلا توثيق (401). المصدر الحالي يعتبره عامًا عمدًا (الزائر يرى المهام مع `submission_status: null`). حاليًا لا يسرّب شيئًا لأن الجدول فارغ، لكنه سيعرض كتالوج المهام لأي زائر بعد التعبئة. **الإصلاح:** إما إلزام التوثيق على `/api/tasks`، أو توثيق أنه عام وتقييد الحقول المعادة.

### م-2 — CORS مفتوح للجميع
كل الاستجابات تحمل `access-control-allow-origin: *`، وطلبات OPTIONS من أصل غريب تُقبل 204، و`allow-headers` يشمل `X-Webhook-Secret` (اسم الترويسة فقط، ليس السر). الخطر منخفض لأن التوثيق عبر ترويسة `Authorization` وليس كوكي، لكن **الإصلاح:** تعيين `ALLOWED_ORIGIN` لنطاق الـ Mini App فقط، وإزالة `X-Webhook-Secret` من قائمة `Access-Control-Allow-Headers` (الويب هوك لا يأتي من متصفح).

### م-3 — لا ترويسات أمان على المنشور
`/api/health` و`/api/me` و`/api/tasks` لا تحمل `Cache-Control: no-store` ولا `X-Content-Type-Options: nosniff` ولا `Referrer-Policy` (اختبار حيّ، 22:04). الريبو الحالي يضيفها؛ تختفي المشكلة بنشر الإصدار الجديد (ح-2).

### م-4 — لا تحديد معدل طلبات على المنشور
12 طلبًا متتاليًا سريعًا على `/api/me` بلا توثيق: كلها 401 ولا 429. الكود المنشور لا يحتوي أي حدّ. الريبو الحالي فيه حدّ (مع بديل في الذاكرة لكل عزل)، لكن `wrangler.toml` لا يعرّف `[[ratelimits]]`. **الإصلاح:** النشر ثم ربط الحدود على الحافة.

### م-5 — `ADMIN_IDS` إلزامي بعد النشر
مسارات `/api/admin/*` في الريبو محمية بـ `requireUser` + `isAdminProfile` (وجود `telegram_id` في `ADMIN_IDS`). إن نُشرت بلا `ADMIN_IDS` فسترفض الجميع (403) وتتعطّل الإدارة. يجب ضبطه مع النشر.

### م-6 — دالة `tamnha_upsert_user` تتجاهل `p_ref`
المعامل موجود ولا يُستخدم؛ نظام الإحالة/الدعوة غير عامل. **الإصلاح:** تنفيذ منطق الإحالة أو إزالة المعامل من العقد.

### م-7 — اختبارات الواجهة قديمة وغير متوافقة مع البناء الجديد
- `worker/node --test`: **26 ناجح / 0 فاشل**.
- `tests/worker.acceptance.test.mjs`: **14 ناجح / 0 فاشل**، و`tests/initdata.security.test.mjs`: **17 ناجح / 0 فاشل** (كانا يفشلان في التحميل سابقًا بسبب استيراد `./admin.js` عبر data-URL؛ أُصلح أثناء المراجعة).
- `tests/miniapp.flows.test.py`: **15 ناجح / 1 فاشل ثم توقّف** — ينتظر `#view-tasks [data-back]` وهو عنصر أُزيل من البناء الجديد (TimeoutError 30s). الاختبار لم يكمل بقية التدفقات.
- `ui/audit.py`: **ينهار** بـ `TypeError: parameter 1 is not of type 'Element'` لأنه يقرأ `#indicator` غير الموجود في البناء الجديد.

**الإصلاح:** تحديث محددات الاختبارين ليطابقا الواجهة الحالية وإعادة تشغيلهما حتى النهاية.

### م-8 — حماية النسخ وسحب الصور غير موجودة في البناء الحالي
البناء الحالي (22:03:06) لا يحتوي `user-select: none` ولا `-webkit-user-drag: none` ولا `touch-callout` ولا أي معالج `contextmenu`/`dragstart`/`selectstart` (فحص نصي وفحص DOM حيّ: `userSelect: auto`، وعدد الصور 0 قبل الدخول). صورة الحساب القادمة من تيليجرام تُرسم بـ `<img … referrerpolicy="no-referrer">` بلا `draggable="false"`. (بناء 21:59 كان يحتوي `user-select:none` ثم أُزيل.) **الإصلاح:** إعادة إضافة `user-select:none` و`-webkit-touch-callout:none` على الجذر، ومنع `dragstart`/`contextmenu` للصور، و`draggable="false"` لكل `<img>`.

### م-9 — المنشور يعيد صف المستخدم كاملًا
`/api/me` في الكود المنشور يعيد `to_jsonb` للصف كاملًا (يشمل `phone` و`status_reason` و`is_banned`). لا يسرّب لغيره (التوثيق ذاتي)، لكنه يكشف حقولًا داخلية للعميل. الريبو الحالي يقيّد الحقول؛ يُحل بالنشر.

---

## تحسين

- **طريقة HTTP خاطئة:** `POST /api/me` → 404 بدل 405. تحسين تجميلي.
- **توحيد رمز الخطأ:** كل حالات initData غير الصالحة تعيد 401 بنفس الرسالة — جيد من ناحية عدم كشف السبب، لكن يفقد التشخيص؛ يُستحسن تسجيل `err.name` فقط على الخادم.
- **`console.error(err.stack)`** في المنشور يكتب أثر المكدس في سجلات Cloudflare (لا يظهر للعميل). الريبو يكتفي باسم الخطأ.
- **`timingSafeEqual`** قد يكشف طول التوقيع بفرق توقيت ضئيل — غير عملي هنا، يُذكر للاكتمال.
- **إعادة التشغيل:** لا حماية من إعادة استخدام initData خلال ساعة صلاحيته (قياسي في تيليجرام).
- **الإطار الوهمي:** على 390×844 يملأ `.phone` الشاشة تمامًا (390×844، زوايا 0) وهذا مطابق للقطات. على سطح المكتب 1280×900 يصبح الإطار 430×864 بزوايا 40px، لا 390×844. إن كان المطلوب إطارًا ثابتًا 390×844 على سطح المكتب أيضًا فيجب تعديله.
- **`backdrop-filter: blur`** مستخدم في 6 عناصر (frost، الشريط، المؤشر، التوست، الحجاب) — لا ظلال إطلاقًا، لكن إن كان المطلوب «مسطّحًا تمامًا بلا تمويه» فهذا يخالفه.
- **`deposits`:** RLS مفعّل بلا سياسات والصلاحيات مسحوبة من anon/authenticated — تصميم سليم، لا تغيير مطلوب.

---

## ما اجتاز الفحص

| الفحص | النتيجة |
|---|---|
| توقيع initData (HMAC) | initData مزوّر، منتهٍ، مستقبلي، مكرر، طويل جدًا، أو بمفتاح بوت خطأ → 401 |
| حماية المسارات | `/api/me`, `/api/tasks/submit`, `/api/withdraw`, `/api/deposit`, `/api/transactions`, `/api/withdrawals` بلا توثيق → 401 (سحب بمبلغ سالب أو غير رقمي أيضًا 401 قبل أي معالجة) |
| الويب هوك بلا سر | 503 `not_configured` |
| anon REST | `deposits` → 401 permission denied؛ `POST task_submissions/withdrawals/app_settings` → 401 RLS؛ `PATCH users` → 200 `[]`؛ كل دوال `tamnha_*` (بما فيها الـ19 الإدارية) → 42501، `anon_exec=false` و`auth_exec=false` |
| RLS | مفعّل على الجداول الثمانية؛ قراءة `users/transactions/withdrawals/task_submissions` محصورة بـ `auth.uid()` |
| منطق الأرصدة | `tamnha_request_withdraw` يقفل صف المستخدم (`FOR UPDATE`)، يتحقق من طريقة نشطة وحد أدنى ورصيد، يخصم ويسجّل الحركة ذريًا؛ `tamnha_confirm_deposit` يقفل الإيداع بـ `ref` ويتعامل مع التكرار (confirmed→duplicate)؛ `tamnha_submit_task` يمنع التكرار بقيد فريد ويلتقط `unique_violation`؛ دوال الإدارة تقفل الصفوف وتقتصر على `pending` وتعيد الرصيد عند الرفض |
| الواجهة | ألوان رمادية فقط (فحص متصفح حيّ لـ253 عنصرًا: 0 لون غير رمادي، 0 خلفية غير رمادية، 0 `box-shadow`/`text-shadow`، 0 SVG filter)، `overflowX=0`، `prefers-reduced-motion` يصفّر الانتقالات (0.01ms) |
| viewport | `width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no`؛ 390×844 = 390×844 |

---

## جدول الأدلة (طلب ← رد)

| # | الطلب | الرد |
|---|---|---|
| 1 | `GET /api/health` | `200 {"ok":true,"service":"tamnha-api","time":"…","configured":true}` — بلا Cache-Control/nosniff |
| 2 | `GET /api/me` بلا هيدر | `401 {"ok":false,"error":{"code":"unauthorized","message":"افتح التطبيق من داخل تيليجرام."}}` |
| 3 | `GET /api/tasks` بلا هيدر | `200 {"ok":true,"tasks":[]}` |
| 4 | `GET /api/me` بـ `Authorization: tma <initData صحيح>` | `502 {"ok":false,"error":{"code":"db_error","message":"تعذّر قراءة الحساب."}}` |
| 5 | `GET /api/me` بـ initData منتهٍ/مستقبلي/مزوّر/مكرر/طويل/مفتاح خطأ | `401 unauthorized` (كلها) |
| 6 | `POST /api/webhook` بلا سر / بسر خطأ | `503 {"code":"not_configured","message":"الويب هوك غير مفعّل."}` |
| 7 | `POST /api/auth/telegram` | `404 {"code":"not_found","message":"المسار غير موجود."}` |
| 8 | `GET /api/admin/stats` | `404 not_found` |
| 9 | `POST /api/tasks/submit` / `POST /api/withdraw` (سالب، نص) / `POST /api/deposit` (سالب) بلا هيدر | `401 unauthorized` (كلها) |
| 10 | `GET /api/transactions` / `GET /api/withdrawals` بلا هيدر | `401 unauthorized` |
| 11 | `OPTIONS /api/me` من `Origin: https://evil.example` | `204`، `access-control-allow-origin: *`، `allow-headers: Authorization,Content-Type,X-Webhook-Secret` |
| 12 | `GET {SUPABASE}/rest/v1/tasks,withdraw_methods,app_settings,users,withdrawals,task_submissions,transactions` بمفتاح anon | `200 []` (RLS يرشّح) |
| 13 | `GET {SUPABASE}/rest/v1/deposits` بمفتاح anon | `401 permission denied for table deposits` |
| 14 | `POST {SUPABASE}/rest/v1/task_submissions` / `withdrawals` / `app_settings` بمفتاح anon | `401 RLS violation` |
| 15 | `POST {SUPABASE}/rest/v1/rpc/tamnha_submit_task` (وأخواتها) بمفتاح anon | `401 42501 permission denied for function` |
| 16 | 12× `GET /api/me` متتالية | 12× `401` — لا `429` |

---

## خلاصة الإصلاحات بالترتيب

1. `users.id DEFAULT gen_random_uuid()` + إزالة `users_id_fkey` ← ثم اختبار الدخول.
2. حذف `wd_self_insert` و`subs_self_insert`، سحب صلاحيات الكتابة من `anon`/`authenticated`، إضافة CHECK للحالات والمبالغ، إغلاق التسجيل العام.
3. نشر Worker الريبو الحالي (index.js + admin.js) مع `TELEGRAM_BOT_TOKEN` و`WEBHOOK_SECRET` و`ADMIN_IDS` و`ALLOWED_ORIGIN`، ثم إعادة اختبار الويب هوك والمسارات الإدارية.
4. إضافة نقطة نهاية طرق السحب وبيانات أولية (مهام، طرق سحب، إعدادات).
5. تحديث اختبارَي الواجهة (`miniapp.flows` و`ui/audit.py`) وإعادة تشغيلهما حتى النهاية.
6. إعادة حماية النسخ/السحب في الواجهة، وضبط `/api/tasks`، وتضييق CORS، وربط حدود المعدل.

بعد 1–4 يجب إعادة تشغيل اختبار initData الحقيقي على `/api/me` والتأكد من 200، واختبار ويب هوك بإيداع تجريبي للتأكد من أن الرصيد يزيد مرة واحدة فقط.

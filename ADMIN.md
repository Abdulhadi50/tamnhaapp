# لوحة إدارة تمنّها

لوحة إدارة كاملة مخفية عن كل المستخدمين، تظهر فقط لحساب الأدمن داخل شاشة «حسابي»، والـ Worker يفرض الفحص على كل مسار إداري — إخفاء الزر من الواجهة ليس حماية بحد ذاته.

## كيف تعمل الحماية

1. الواجهة ترسل `Authorization: tma <initData>` مع كل طلب (نفس أسلوب باقي التطبيق).
2. الـ Worker يتحقق من `initData` أولاً (`requireUser`)، فبدون جلسة صحيحة يرجع **401**.
3. بعدها يقارن **معرّف تيليجرام الرقمي** للحساب مع قائمة `ADMIN_IDS` القادمة من بيئة الـ Worker فقط.
   - أي حساب آخر (حتى لو اسمه `@r7i_7i`) يرجع **403 `forbidden`** على كل مسارات `/api/admin/*`، قراءةً وكتابةً.
   - لا يوجد أي معرّف افتراضي في الكود، ولا يُستخدم `username` في الفحص إطلاقاً.
   - الحساب الموقوف أو المحظور لا يدخل حتى لو كان ضمن `ADMIN_IDS`.
4. `POST /api/auth/telegram` و `GET /api/me` يرجعان الحقل `is_admin` (محسوب من نفس الفحص) — الواجهة تستخدمه فقط لإظهار الزر.

### إعداد السر

`ADMIN_IDS` سرّ على الـ Worker (أو متغيّر بيئة)، بصيغة معرّفات رقمية مفصولة بفاصلة:

```bash
cd worker
npx wrangler secret put ADMIN_IDS
# عند السؤال أدخل: 1199298908   (ولأكثر من أدمن: 1199298908,123456789)
```

مثال محلي للتطوير في `worker/.dev.vars` (لا يُرفع):

```
ADMIN_IDS=1199298908
```

> المعرّف الوحيد المعتمد لصاحب المشروع هو `1199298908`. إذا أضفته عبر `wrangler secret put` أو من لوحة Cloudflare فلن يظهر داخل أي ملف في المستودع.

## قاعدة البيانات — المهاجرة `migrations/004_admin.sql`

مهاجرة جديدة مستقلة، لم تُعدَّل 001/002/003. **مطبَّقة فعلياً** على مشروع Supabase `cxahboyqpnchcomlbiwi` باسم `004_admin`.

- أعمدة جديدة: `task_submissions.review_note`، `withdrawals.note`، `deposits.note`.
- 19 دالة `tamnha_admin_*` كلها `security definer` مع `set search_path = public`، وكلها ذرّية (قفل الصف `for update` قبل أي تغيير رصيد أو حالة، وفحص الحالة داخل نفس الدالة لمنع التكرار).
- الصلاحيات: `revoke all ... from public, anon, authenticated` ثم `grant execute ... to service_role` — لا يمكن استدعاؤها بمفتاح anon من المتصفح.

| الدالة | الوظيفة |
| --- | --- |
| `tamnha_admin_stats()` | إحصائيات عامة (مستخدمون نشط/موقوف، مجموع الأرصدة والماسات، مهام مفعّلة، طلبات معلّقة للسحب والإيداع والمراجعة) |
| `tamnha_admin_list_users(p_query,p_limit,p_offset)` | قائمة/بحث بالاسم أو اليوزر أو المعرّف الرقمي |
| `tamnha_admin_set_ban(p_user,p_banned,p_reason)` | حظر/رفع حظر (`is_banned` + `status`) |
| `tamnha_admin_adjust_balance(p_user,p_delta,p_note)` | تعديل رصيد يدوي مع حركة `admin_adjust` ورفض الرصيد السالب |
| `tamnha_admin_list_tasks()` / `task_upsert` / `task_toggle` | إدارة المهام (إضافة/تعديل/تفعيل/إيقاف) مع عدّادات الطلبات |
| `tamnha_admin_list_submissions(p_status,...)` / `review_submission(p_submission,p_approve,p_note)` | مراجعة طلبات المهام؛ الموافقة تمنح `reward_syp` + `reward_diamonds` وتسجّل حركة `task_reward`، والطلب المعالَج يرجع `already_reviewed` |
| `tamnha_admin_list_withdrawals(p_status,...)` / `withdraw_action(p_withdrawal,p_action,p_note)` | تعليم كمدفوع (`paid`) أو رفض مع إرجاع المبلغ ورصيد وحركة `withdraw_refund`؛ المعالَج مسبقاً يرجع `already_processed` |
| `tamnha_admin_list_deposits(p_status,...)` / `deposit_action(p_deposit,p_action,p_note)` | تأكيد (`confirmed`) يضيف الرصيد وحركة `deposit`، أو رفض (`rejected`) |
| `tamnha_admin_list_settings()` / `set_setting(p_key,p_value)` / `delete_setting(p_key)` | إعدادات التطبيق (`app_settings`، القيمة `jsonb`) |
| `tamnha_admin_list_methods()` / `method_upsert` / `method_delete` | طرق السحب (إضافة/تعديل/إيقاف أو حذف إن لم تُستخدم) |

## مسارات الـ Worker — `/api/admin/*`

الملف: `worker/src/admin.js` (يُستدعى من `worker/src/index.js`). كلها تتطلب جلسة صحيحة + `ADMIN_IDS`؛ غير ذلك 401/403.

| الطريقة | المسار | الجسم / الاستعلام | الرد |
| --- | --- | --- | --- |
| GET | `/api/admin/stats` | — | `{ ok, stats }` |
| GET | `/api/admin/users` | `q`, `limit`, `offset` | `{ ok, items, total, limit, offset }` |
| POST | `/api/admin/users/ban` | `{ user_id, banned, reason? }` | `{ ok, user }` |
| POST | `/api/admin/users/balance` | `{ user_id, delta, note? }` | `{ ok, balance_syp, transaction }` |
| GET | `/api/admin/tasks` | — | `{ ok, items }` |
| POST | `/api/admin/tasks` | `{ id?, title, description?, kind?, url?, reward_syp, reward_diamonds, active? }` | `{ ok, task }` |
| POST | `/api/admin/tasks/toggle` | `{ id, active }` | `{ ok, task }` |
| GET | `/api/admin/submissions` | `status`, `limit`, `offset` | `{ ok, items, total, limit, offset }` |
| POST | `/api/admin/submissions/review` | `{ id, approve, note? }` | `{ ok, status, reward_syp, reward_diamonds, balance_syp }` |
| GET | `/api/admin/withdrawals` | `status`, `limit`, `offset` | `{ ok, items, total, limit, offset }` |
| POST | `/api/admin/withdrawals/action` | `{ id, action: "paid"\|"reject", note? }` | `{ ok, status, refunded_syp, balance_syp }` |
| GET | `/api/admin/deposits` | `status`, `limit`, `offset` | `{ ok, items, total, limit, offset }` |
| POST | `/api/admin/deposits/action` | `{ id, action: "confirm"\|"reject", note? }` | `{ ok, status, credited_syp, balance_syp }` |
| GET | `/api/admin/settings` | — | `{ ok, items }` |
| POST | `/api/admin/settings` | `{ key, value }` (القيمة أي JSON) | `{ ok, setting }` |
| POST | `/api/admin/settings/delete` | `{ key }` | `{ ok, deleted }` |
| GET | `/api/admin/methods` | — | `{ ok, items }` |
| POST | `/api/admin/methods` | `{ id?, name, icon?, min_syp?, active? }` | `{ ok, method }` |
| POST | `/api/admin/methods/delete` | `{ id }` | `{ ok, deleted, deactivated }` |

رموز الأخطاء: `unauthorized` 401، `forbidden` 403، `invalid_*` 400، `*_not_found` 404، `already_reviewed` / `already_processed` / `insufficient_balance` 409. كل كتابة تمرّ على حدود المعدل الخاصة بالمستخدم (write rate limit) المطبّقة في `requireUser`.

## واجهة لوحة الإدارة

ملفات مستقلة في `admin/` حتى لا تتعارض مع عمل `ui/`:

- `admin/admin.css` — تنسيقات لوحة الإدارة (كل الأصناف تبدأ بـ `tadm-`): أبيض/أسود فقط، بدون ظلال، خط Tajarib، كبسولة سفلية، شيت سفلي، أزرار pill، بدون تأثير نقر.
- `admin/admin.js` — وحدة مستقلة تكشف `window.TamnhaAdmin`: 6 تبويبات (مستخدمون، مهام، طلبات، سحب، إيداعات، إعدادات) مع بحث وتصفية وشيتات تأكيد وتعديل رصيد ومهام وإعدادات وطرق سحب.
- `admin/preview.html` — معاينة مستقلة ببيانات وهمية (بدون سيرفر) عبر `window.__TADM_MOCK_FETCH__`؛ افتحها بـ `?panel=1` لفتح اللوحة مباشرة.
- صور المعاينة: `admin/preview-account.png`، `admin/preview-admin-users.png`، `admin/preview-admin-tasks.png`، `admin/preview-admin-submissions.png`، `admin/preview-admin-sheet.png`، `admin/preview-admin-withdrawals.png`، `admin/preview-admin-deposits.png`، `admin/preview-admin-settings.png`.

### الدمج في `ui/` (مطلوب من مسؤول الواجهة)

لم أعدّل أي ملف داخل `ui/`. المطلوب:

1. في `ui/index.template.html`: أضف داخل وسم `<style>` العلامة `/*__ADMIN_CSS__*/`، وداخل وسم `<script>` الرئيسي (بعد `/*__APP__*/`) العلامة `/*__ADMIN_JS__*/`.
2. في `ui/build.py`: أضف

   ```python
   admin_css = (ROOT.parent / "admin" / "admin.css").read_text(encoding="utf-8")
   admin_js = (ROOT.parent / "admin" / "admin.js").read_text(encoding="utf-8")
   ```

   ثم أضف `.replace("/*__ADMIN_CSS__*/", admin_css).replace("/*__ADMIN_JS__*/", admin_js)` إلى سلسلة البناء.
3. في `ui/app.js`: بعد ما يوصل البروفايل من الخادم (داخل `loadProfile` أو أي مكان يُحدَّث فيه `state.profile`)، أضف مرة واحدة:

   ```js
   if (window.TamnhaAdmin) {
     TamnhaAdmin.bootstrap({
       apiBase: (window.TamnhaBridge && TamnhaBridge.config && TamnhaBridge.config.apiBase) || window.TAMNHA_API_BASE || '',
       getInitData: function () {
         var tg = window.Telegram && window.Telegram.WebApp;
         return tg ? tg.initData : '';
       }
     }).then(function (isAdmin) {
       if (!isAdmin) return;
       var acc = document.getElementById('view-account');
       if (acc) TamnhaAdmin.mountEntry(acc); // يضيف زر «لوحة الإدارة» أعلى شاشة حسابي
     });
   }
   ```

   `bootstrap` يسأل `GET /api/me` بنفس جلسة التطبيق ويقرأ `is_admin` من رد الـ Worker (لا يحتاج تعديل `normalizeProfile` في `bridge.js`)، وأي خطأ يعني «ليس أدمن» فلا يظهر الزر. `mountEntry` يعيد إدراج الزر تلقائياً لو أعاد `renderAccount` كتابة محتوى `#view-account`. بديل: لو مرّرت `isAdmin: true` إلى `TamnhaAdmin.init(...)` ثم استدعيت `mountEntry` مباشرة، لازم يكون المصدر موثوقاً من الخادم (حقل `is_admin`).

4. `bridge.js` لا يحتاج تعديلاً — `admin.js` يقرأ `initData` و `apiBase` بنفسه عبر الخيارات أعلاه.

## الاختبارات

```bash
cd /workspace/tamnhaapp
node --test tests/admin.access.test.mjs        # 10 اختبارات لوحة الإدارة
node --test tests/*.test.mjs                   # كل الاختبارات
```

- `tests/admin.access.test.mjs`: يستخدم Supabase وهمياً بالكامل (لا يلمس الإنتاج) ومعرّفات أدمن وهمية عبر `ADMIN_IDS` في بيئة الاختبار. يغطي:
  - 401 بدون جلسة، و403 لمستخدم عادي على كل مسارات GET و POST الإدارية.
  - عدم منح الأدمن عند غياب `ADMIN_IDS` أو اختلاف الرقم، وأن اليوزر `@r7i_7i` لا يمنح صلاحية.
  - `is_admin` في `/api/me` و `/api/auth/telegram`.
  - الإحصائيات، المستخدمون، الحظر/رفع الحظر، تعديل الرصيد مع حركة `admin_adjust`، المهام (إضافة/تعديل/تفعيل/تحقق الرابط)، مراجعة الطلبات (منح المكافأة مرة واحدة و409 عند التكرار)، السحب (مدفوع/رفض مع إرجاع الرصيد وحركة و409)، الإيداع (تأكيد يضيف الرصيد و409)، الإعدادات وطرق السحب.
- النتيجة الحالية: `tests/admin.access.test.mjs` ‏10/10، ومجموع `node --test tests/*.test.mjs` ‏51/51 ناجحة.
- اختبارات `tests/ratelimit.admin.test.mjs` (من العمل المتوازي على حدود المعدل) تغطي أيضاً رفض 403 لغير الأدمن وعدم استدعاء أي RPC إداري.

## النشر والتحقق

لم يُنشر الـ Worker ضمن هذه المهمة. بعد دمج ملفات `admin/` في الواجهة:

```bash
cd worker
npx wrangler deploy
```

ثم تحقق سريع:

```bash
curl -s https://<worker-domain>/api/health
```

من حساب غير الأدمن يجب أن يرجع `GET /api/admin/stats` بالرمز 403 `forbidden`، ومن حساب الأدمن يرجع `200` مع `stats`.

## ملاحظات

- تغيير `ADMIN_IDS` لا يحتاج إعادة نشر كود، فقط تحديث السر ثم إعادة نشر/انتظار تحديث البيئة.
- كل عمليات الأدمن تُسجَّل في `transactions` بأنواع واضحة: `admin_adjust`، `task_reward`، `withdraw_refund`، `deposit`.
- زر «لوحة الإدارة» يظهر فقط عندما يرجع الخادم `is_admin: true`، ومع ذلك يبقى الفحص الحقيقي في الـ Worker.

# اختبارات تمنّها (tamnhaapp)
كل الاختبارات هنا تعمل على **fixtures وهمية فقط**: لا تتصل بـ Supabase ولا تيليجرام ولا Cloudflare، وأي طلب شبكة خارجي يفشل الاختبار.
لا تُعدَّل ملفات المصدر من هنا؛ الاختبارات تقرأ `worker/src/index.js` و`worker/src/admin.js` و`ui/` كما هي وقت التشغيل.

## التشغيل
من جذر المشروع `/workspace/tamnhaapp`:
```bash
# اختبارات Worker (قبول + أمان + مسارات جديدة) — Node 20+، بلا أي تثبيت
node --test tests/*.test.mjs
# اختبار واحد
node --test tests/referral008.test.mjs
node --test tests/vouchers009.test.mjs
# اختبارات تدفقات Mini App — Python 3 + Playwright (Chromium مثبت)
python3 tests/miniapp.flows.test.py
```
أو كل شيء دفعة واحدة:
```bash
node --test tests/*.test.mjs && python3 tests/miniapp.flows.test.py
```
النتيجة الحالية (2026-12-27 14:00): **179/179** لاختبارات Node (9 ملفات) و**561/561** لاختبار Playwright على `ui/index.html` المبني من واجهة «برق» (أساس `c1f5102`، master عند `59fb896`). ملاحظة: صاحب المشروع رجع عن تصميم برق (27/12 13:57) — الاختبارات هتتحدّث تاني على الواجهة الراجعة + صفحة عجلة الحظ المنفصلة أول ما تستقر وتُبنى `ui/index.html`.

## الملفات
- `helpers/workerHarness.mjs` — بيئة وهمية في الذاكرة:
  - `FakeSupabase`: جداول `users / tasks / task_submissions / transactions / withdrawals / withdraw_methods / app_settings / deposits / diamond_deposits / referrals / vouchers / voucher_codes / user_vouchers / redeem_codes / redeem_code_uses / transfers / storageUploads` + REST محدود (eq/ilike/or/order/limit/select + Content-Range عند count=exact) + PATCH + `rpcFailures` و`dbFailures` لمحاكاة فشل RPC أو الاستعلام.
  - RPCs مطابقة للمهاجرتين `005`–`011`: `tamnha_upsert_user` (ref_code لكل مستخدم + إحالة مرة واحدة بمكافآت ماسات + حركتي referral)، `tamnha_referral_stats`، `tamnha_resolve_ref_code`، `tamnha_submit_task` (اليومية auto-approved + task_reward)، `tamnha_admin_list_tasks` / `task_upsert` / `task_toggle`، `tamnha_voucher_buy`، `tamnha_redeem_code`، `tamnha_transfer`، `tamnha_vouchers_list`، `tamnha_my_vouchers`، `tamnha_users_search`، ودوال أدمن القسائم وأكواد الاسترداد (`tamnha_admin_list_vouchers`, `voucher_upsert`, `voucher_toggle`, `voucher_codes_add`, `voucher_code_delete`, `list_redeem_codes`, `redeem_code_add`, `redeem_code_toggle`)، إضافة إلى دوال الإيداع/السحب/الإدارة و TON.
  - شبكة Telegram وهمية: يعترض `https://api.telegram.org/bot<token>/<method>` ويسجّل كل نداء في `db.telegramCalls` (بلا التوكن)؛ `db.telegramPlan[method]` يحاكي `throw` / `http500` / `{ok:false}` / `{ok:true,result}` / دالة. شبكة وهمية كذلك لـ toncenter و Supabase Storage (`/storage/v1/object/task-images/...`). أي URL آخر يفشل الاختبار.
  - `FIXTURES` + `REF_TG_IDS` + `genRefCode` + `ilikeMatch` + `parseOrFilter` + `callWorker` (يضيف `Authorization: tma <initData>`). يقرأ `worker/src/index.js` الحالي وقت التشغيل.
- `worker.acceptance.test.mjs` — 14 اختبارًا: رفض الطلبات غير المصرّحة، initData مزوّر/منتهي/من بوت آخر، عزل المستخدمين، الحساب الموقوف، حدود السحب، الإيداع pending فقط، الويب هوك، عدم تسريب أسرار.
- `initdata.security.test.mjs` — 17 اختبارًا: حالات حدّية لـ initData، نافذة الصلاحية 3600 ثانية، رفض Bearer/Basic، `start_param`، `/api/auth/telegram`، restricted، JSON غير صالح/ضخم (413)، تجاهل `user_id` من العميل، CORS وترويسات الأمان.
- `ratelimit.admin.test.mjs` (10) + `admin.access.test.mjs` (10) — حدود المعدّل (auth/write/read + Retry-After) وصلاحيات مسارات الإدارة.
- `ton.admin.test.mjs` — 28 اختبارًا: `/api/ton/intent` و`/api/ton/check` (مطابقة memo/value/utime، الكسور 150 ماسة/تون، `has_recent`، `ton_unreachable`)، حظر الأدمن المحمي (`admin_protected` 403)، تعديل الماسات للأدمن، `sham_cash` معطّل (`method_disabled` 400)، طرق السحب الثلاث (ليرتك مخفية).
- `newroutes.security.test.mjs` — 32 اختبارًا:
  - `POST /api/settings`: 401/403 banned/403 restricted، رفض القيم غير boolean (`invalid_settings`)، JSON غير صالح، تحديث صف الجلسة فقط وتجاهل `user_id` المزوّر، `/api/me` يرجع `notify_friend_join`، 502 `db_error`، 429 بعد 30 كتابة + `Retry-After: 60`.
  - الإحالة والإشعار: تسجيل الإحالة عبر `/api/me` و`/api/auth/telegram`، إيقاف الإشعار، إحالة ذاتية/مُحيل غير موجود/`ref` غير رقمي/مستخدم قديم لا تُسجّل ولا تُرسل، نص `sendMessage` («…، دخل صديق جديد عبر رابطك: +20 ماسة.» مع وبدون `first_name`)، فشل `sendMessage` لا يكسر الدخول ولا يُعاد، `username_conflict`، `duplicate_ref`.
  - `GET /api/withdraw-methods`: 401/403، restricted 200، الحقول `id,name,icon,min_syp` فقط، `active=eq.true`، ترتيب `min_syp.asc`، `select` محدود، 502.
  - `POST /api/deposit/diamonds`: 401/403، `invalid_quantity` مع `allowed`، الباقات 100/200/500/1000 (201) + حمولة `createInvoiceLink` (`XTR`, `provider_token:''`) + ترتيب create→set_invoice، قبول `'200'` و`' 100 '`، تجاهل `user_id` المزوّر، 503 بلا توكن، 502 `invoice_failed` لكل أنماط فشل الفاتورة + `fail_diamond_deposit` بلا `set_invoice`، 502 `db_error`، `duplicate_ref` 409.
  - `POST /api/webhook/telegram`: السر بهيدرين (`X-Webhook-Secret` أو `X-Telegram-Bot-Api-Secret-Token`) و503 بلا `WEBHOOK_SECRET`، `pre_checkout_query` (موافقة/رفض برسائل عربية، بلا id، بلا payload، طلب failed)، `successful_payment` (إضافة مرة واحدة + معاملة + `sendMessage`، والتكرار بلا رسالة ثانية، وكل رموز الفشل: `invalid_currency`, `invalid_charge`, `amount_mismatch`, `deposit_not_found`, `charge_conflict`, `deposit_not_pending`, `user_not_found`، بلا `successful_payment`/بلا payload، فشل RPC 502، فشل `sendMessage`).
  - `GET /api/transactions`: الـ Worker يعيد كل الأنواع بلا استثناء (الاستثناء في الواجهة فقط)، عزل مستخدمين A/B، ترتيب `created_at.desc`، حد 50، `select` محدود بلا `status`، لا فلتر `kind/neq/in/not`، 401، 502.
- `referral008.test.mjs` — **22 اختبارًا** لـ 008/010:
  - `ref_code`: توليد T+base36، ثبات الرمز، `tamnha_resolve_ref_code` (موجود/غير موجود/رمز غريب)، الدخول بـ `start_param` نصي (رمز) أو رقمي.
  - مكافآت الإحالة بالماسات: 20 للداعي و10 للمدعو، حركتا `referral` بـ `amount_syp=0` و`amount_diamonds`، مرة واحدة فقط، لا إحالة ذاتية ولا من محيل محظور، `tamnha_referral_stats` (`code, invited_count, earnings, reward_referrer_diamonds, reward_referred_diamonds`).
  - `GET/POST /api/referral`: 401/403، الرد `{code, link, invited_count, earnings, reward_amount, reward_referrer_diamonds:20, reward_referred_diamonds:10}`، الرابط `https://t.me/tamnhaapp_bot?start=CODE`، 502.
  - `/api/tasks` يعرض `image_url` و`is_daily`؛ `/api/tasks/submit` للمهمة اليومية يعيد `auto_approved` + `reward_syp` + `reward_diamonds` + الرصيدين + حركة `task_reward`؛ المهمة العادية تبقى `pending`.
  - أدمن المهام: `image_url` https ≤1000، رفض `javascript:`/`data:` غير الصورة/الفراغات → `invalid_url`، `data:image/...;base64` صالح يُرفع إلى Storage bucket `task-images` ويُخزَّن رابطه العام، base64 غير صالح → `invalid_image`، `is_daily` يُحفظ.
- `vouchers009.test.mjs` — **31 اختبارًا** لـ 009/011:
  - `GET /api/vouchers` (المفعّلة وفيها أكواد متاحة فقط، `available_count`، بلا حقول داخلية)، `GET /api/my-vouchers` (فارغ ثم بعد الشراء بالرمز والقسيمة، الأحدث أولًا)، 502 عند فشل القاعدة.
  - `POST /api/vouchers/buy`: 201 `{code, balance, voucher}`، خصم الرصيد، أقدم كود متاح، `voucher_not_found` 404، `out_of_stock` 409، `insufficient_balance` 409، `banned/restricted` 403، 400 `invalid_voucher`.
  - `POST /api/redeem`: نجاح `{amount_syp, balance}`، تطبيع upper+trim، `invalid_code`، `expired`، `already_used` (بعد استعمال مرة واحدة)، `used_up` (بعد نفاد max_uses)، banned/restricted.
  - `GET /api/users/search?q=`: أقل من حرفين فارغ، قبول `@`، بلا حساسية لحالة الأحرف، حد 10، يستثني نفسه والمحظورين، بلا رصيد ولا حقول خاصة، `q>64` → 400 `invalid_query`، 401.
  - `POST /api/transfer`: بالـ username أو `to_telegram_id`، الرد `{to:{telegram_id,name,username,photo_url}, amount_syp, balance}` بلا `ref`، خصم/إضافة الرصيدين، حركتا `transfer_out`/`transfer_in`، أخطاء `self` 400، `user_not_found` 404 (يوزرنيم/رقم/بلا هدف)، `invalid_amount` 400، `insufficient` 409 مع `balance_syp`، `banned/restricted` 403، المحظور كهدف → `user_not_found`، 401.
  - أدمن القسائم: إنشاء/تعديل (`invalid_title`, `invalid_url` لـ `javascript:`/`data:`، `invalid_amount`، `invalid_voucher`، العنوان الأطول من 200 يُقصّ)، تبديل `active`، قائمة الأدمن مع `available_count/sold_count`، `/vouchers/codes` (dedupe غير حساس للحالة + skipped، 400 `invalid_code`، حد 500)، `/vouchers/codes/delete` بـ id أو `voucher_id+code`، `code_sold` 409، `code_not_found` 404.
  - أدمن أكواد الاسترداد: قائمة، إضافة (تطبيع upper، `invalid_code`، `invalid_amount`، `invalid_request` لـ max_uses/expires_at، `code_exists` 409)، تعديل PATCH يحفظ `used_count`، تبديل `active` (`redeem_code_not_found` 404)، غير الأدمن 403 على كل المسارات.
  - حدود المعدل: شراء/استرداد/تحويل يتشاركون 30 كتابة/دقيقة لكل مستخدم (الطلب 31 → 429 ولا يصل RPC)، مستخدم آخر غير متأثر.
  - السجل: `/api/transactions` يرجع `voucher_buy`, `voucher_redeem`, `transfer_out`, `transfer_in`, `referral` بلا `ref`، وكل مستخدم يرى حركاته فقط.
- `wheel012.test.mjs` — **14 اختبارًا** لـ 012/013 (عجلة الحظ):
  - `GET /api/wheel`: 401، `{prizes:[{id,kind,amount,weight,sort_order}], spins_left, daily_spins, balance_syp, diamonds}`، حذف الجوائز غير الصالحة (kind غريب/amount ≤0)، 403 للموقوف، 502 عند فشل RPC.
  - `POST /api/wheel/spin`: 401/403 banned/403 restricted قبل أي RPC، جائزة ماسات تضيف `diamonds` + حركة `wheel` (`amount_diamonds`، `note='عجلة الحظ'`)، جائزة ليرات تضيف `balance_syp` + حركة `wheel` (`amount_syp`)، المحاولة الثانية نفس اليوم → 400 `no_spins` بلا تغيير، اختيار بالوزن (roll حتمي عبر `db.wheelRoll`)، الجوائز الافتراضية بحد أقصى 2000 ماسة/200 ل.س، عزل المستخدمين، `daily_spins` من `app_settings['wheel']` (3 محاولات، 0 محاولات)، محاولة اليوم السابق (بتوقيت دمشق) لا تُحسب، `no_prizes` 503، `db_error` 502، إعادة إنشاء المستخدم الغائب عبر upsert، حد المعدل 429 بعد 30 كتابة، والحركة تظهر في `/api/transactions` لصاحبها فقط وبلا `ref`.
  - 013: بطاقة `none` تظهر في `GET /api/wheel` (amount=0)، ودورانها يرجع `{kind:'none', amount:0}` بلا رصيد وبلا حركة ويستهلك المحاولة اليومية؛ وتوزيع العشرة الافتراضي (20% كبرى 2000 ماسة/200 ل.س، 60% عادية، 20% فارغة، مجموع الأوزان 100) مع اختيار حتمي عبر `db.wheelRoll`.
- `miniapp.flows.test.py` — **561 فحصًا** Playwright على `ui/index.html` من `file://` (واجهة «برق»، أساس `c1f5102`):
  - `window.Telegram.WebApp` وهمي و`LiveMock` يعترض API الوهمي فقط؛ يُسمح بمضيف `img.icons8.com` وحده (ترس «حسابي» وشارة نتيجة التحويل) مع قطعه محليًا فلا يخرج أي طلب شبكة، وأي مضيف آخر يفشل الاختبار. كل طلبات API تحمل `Authorization: tma <initData>` الوهمي، ولا `user_id` من العميل.
  - وضع المعاينة `?demo=1` (بلا أي طلب API، ويتطلب `initData`): الرئيسية (بطاقة رصيد داكنة بكسور `.syp-int/.syp-frac` + الماسات + زر العين masked + 3 أزرار)، شبكة الخدمات الست، بطاقة عجلة الحظ (10 قطاعات، مؤشر، زر معطّل «جرّب حظك»، «مرة كل يوم»)، بطاقة النجوم («غير متاح»)، مهام اليوم (2)، آخر العمليات (2 بلا إيداع/سحب)، الجرس والإشعارات (تعليم الكل كمقروء)، تبويب المهام والفلاتر (6/3/1/1)، تبويب المكافآت (بطاقة نعناعية + وردية + عجلة + 3 مهام + 4 جوائز)، السجل وفلاتره (2/1/1/0)، حسابي (بروفايل، 3 إحصاءات، سجل مختصر، طلبات سحب، إعدادات معطّلة)، تبديل اللغة en/ar (lang/dir/title)، صفحات الإحالة/القسائم/بطاقاتي/الاسترداد/التحويل/الإيداع (8 باقات مرنة + TON)/السحب (presets + 3 طرق، ليرتك مقفلة «قريبًا»)، شيت المهمة وEscape، زر الرجوع في تيليجرام، بديل SVG لترس «حسابي»، `#toast[role=status]`.
  - الوضع الحي الوهمي: التحميل الأولي (`/api/me` + `/api/transactions` + `/api/wheel` فقط) والتحميل الكسول لكل تبويب (المهام → `/api/tasks`، المكافآت → لا جديد، حسابي → `/api/withdrawals`، السحب → `/api/withdraw-methods`، الإحالة → `/api/referral`، القسائم → `/api/vouchers`، بطاقاتي → `/api/my-vouchers`) وعدم إعادة الجلب عند الزيارة الثانية.
  - التدفقات الحية: إرسال مهمة (`{task_id, proof}` → «قيد المراجعة» بلا مكافأة فورية، ومهمة pending بلا زر إرسال)، السحب (تحقق المبلغ/العنوان محليًا، `{amount_syp, method_id, address}`، صفحة «طلب السحب»، الرصيد ينقص)، النجوم (`{diamonds:200}` ثم `openInvoice` ثم `paid`/`cancelled`/`failed` + `invalid_quantity`، تحديث `#starSuccessBalance` تلقائيًا)، TON (intent، check بلا إيداع ثم مع 225 ماسة، `ton_unreachable` بـ class danger، توقف الاستطلاع بعد الإغلاق)، الإعدادات (`notify_friend_join` true/false + فشل 500)، الإحالة (20/10، عدد المدعوين، 30، الرابط)، القسائم/الاسترداد/التحويل (شراء → `VCH-FAKE-0001`، استرداد `CODE-FAKE-123`، كود خاطئ، بحث `user_b`، تأكيد، `{amount_syp, telegram_id}`، بديل SVG لشارة النجاح، بحث بلا نتيجة).
  - عجلة الحظ: تدوير ناجح 250 ماسة («جارٍ الدوران...» ثم «ربحت 250 ماسة» + «جرّبت اليوم — رجّع غدًا» + `POST /api/wheel/spin {}` + تحديث المعاملات)، وحالات منفصلة بتقليل الحركة: جائزة ليرة («ربحت 50.00 ل.س»)، قطاع فارغ («حظ أوفر المرة الجاية»)، `no_spins` من الخادم (توست + «جرّبت اليوم» بلا رسالة خطأ)، خطأ 502 (`.wheel-err[role=alert]` + توست + الزر يعود)، `spins_left=0` ابتداءً، `prizes` فارغة (توزيع احتياطي 10 قطاعات).
  - لوحة الإدارة: `is_admin=true` → `.tadm-entry` في حسابي → `#tadmOverlay` (إجمالي الأرصدة 1,250,000 ل.س، 5 تبويبات overview/users/tasks/vouchers/settings، تبويب المستخدمون يجلب `/api/admin/users`، `.tadm-close` يغلق)؛ الحساب العادي: لا مدخل ولا أي طلب `/api/admin/*`.
  - البوابات: `unauthorized` («افتح التطبيق من داخل تيليجرام»)، `banned` («هذا الحساب موقوف»)، `rate_limited` (عدّاد Retry-After + زر معطّل «انتظر N ثانية»)، `down` (retry بعد عودة الخدمة → الرئيسية و50,000.00)، `restricted` (شارة «غير متاح»، زر النجوم «الدفع غير متاح لهذا الحساب»، السحب «الطلب غير متاح»، المفتاح معطّل، السجل مقروء)، بلا `openInvoice`، فشل `withdraw-methods` ثم إعادة المحاولة، 429 على الكتابة (نجوم + سحب بلا طلب سحب أثناء التهدئة)، بلا تيليجرام (حتى مع `?demo=1`)، `initData` فارغ — بلا أي بيانات ظاهرة خلف البوابة (skeleton فقط) ولا طلبات API.
## ملاحظات عقد الـ Worker (للنسخة الحالية)
- المصادقة: `Authorization: tma <initData>` حيث initData موقّع بتوكن البوت؛ المسارات المحمية: `/api/me`, `/api/tasks/submit`, `/api/deposit`, `/api/deposit/diamonds`, `/api/withdraw`, `/api/withdraw-methods`, `/api/transactions`, `/api/withdrawals`, `/api/settings`, `/api/referral`, `/api/vouchers`, `/api/vouchers/buy`, `/api/my-vouchers`, `/api/redeem`, `/api/users/search`, `/api/transfer`, `/api/ton/intent`, `/api/ton/check`. `/api/tasks` تعمل بدون توكن (بدون حالات إرسال) وبالتوكن (مع حالات المستخدم فقط). `/api/auth/telegram` تقبل `{ "init_data": "..." }` في الجسم.
- الخطأ `unauthorized` يُرجع 401 لكل من الهيدر المفقود و initData المنتهي/المزوّر.
- الـ Worker يتطلب `TELEGRAM_BOT_TOKEN` (وإلا 503 `not_configured`)، و`WEBHOOK_SECRET` للويب هوك (وإلا 503). لا أسرار في الكود ولا في الاختبارات (توكن البوت الوهمي للاختبار فقط: `123456789:TEST_ONLY_FAKE_BOT_TOKEN`).
- `parseAmount` يقبل الأرقام والنصوص العشرية بمنزلتين كحد أقصى ويعيد رقمًا (مثلاً `'12000.50'` → `12000.5`).
- `POST /api/settings` يقبل `{notify_friend_join: boolean}` فقط، ويحدّث صف المستخدم من الجلسة، ويعيد `{ok:true, profile}`.
- `GET /api/withdraw-methods` يعيد `{ok:true, items:[{id,name,icon,min_syp}]}` للطرق النشطة فقط مرتبة بـ`min_syp` تصاعديًا.
- `POST /api/deposit` مع `method='sham_cash'` أو بلا method → 400 `method_disabled`.
- `POST /api/deposit/diamonds`: باقات مرنة — أي مضاعف لـ10 بين 10 و100000 (النجوم = الماسات/10)؛ الخطأ `invalid_quantity` يحمل `allowed:[100,200,500,1000]` + `min_diamonds/max_diamonds/step_diamonds`.
- `GET /api/wheel` و`POST /api/wheel/spin` (012): الحالة `{prizes, spins_left, daily_spins, balance_syp, diamonds}`، التدوير `{prize:{kind,amount}, spins_left, balance_syp, diamonds}` وأخطاء `no_spins` 400، `no_prizes` 503، `banned/restricted` 403. `prize.kind` قد يكون `none` (بطاقة فارغة، amount=0).
- `/api/admin/users/ban` على أدمن محمي → 403 `admin_protected`.
- `GET /api/transactions` يحذف `ref` من كل الحركات.
- نصوص إشعار الإحالة: «{الاسم}، دخل صديق جديد عبر رابطك: +20 ماسة.» أو «دخل صديق جديد عبر رابطك: +20 ماسة.» (بلا اسم).

## ملاحظات للواجهة (مغطّاة/مرصودة بالاختبارات)
- **استثناء الإيداع والسحب في الواجهة فقط**: الـ Worker يعيد كل المعاملات في `/api/transactions`؛ `logTransactions()` في `app.js` يستثني `deposit / withdraw / withdrawal / diamond_deposit / diamonddeposit`، وهو المستخدم في تبويب «السجل» وقسم «سجل المعاملات» في «حسابي».
- قسم «طلبات السحب» في «حسابي» يعرض `withdrawals` (وهي طلبات سحب بطبيعتها) وليس من سجل المعاملات؛ الاختبار يفحص قسم «سجل المعاملات» وحده.
- «آخر العمليات» في الرئيسية تعرض حتى 3 حركات من `logTransactions()` (الإيداع/السحب/إيداع الماسات مستثناة مثل السجل وحسابي).
- الرصيد في الرئيسية يُعرض بمنزلتين عشريتين (`50,000.00`)، و`/api/me` قد يُطلب مرتين عند التحميل (تحميل البيانات + فحص صلاحية الإدارة في `TamnhaAdmin.bootstrap`).
- بعد نجاح دفع النجوم تفتح الواجهة شاشة «تمت إضافة ماساتك» (`#starSuccessBalance`) وتعيد جلب `/api/me` لتأكيد إضافة الماسات.
- البوابة تعمل في وضع المعاينة أيضًا: `?demo=1` بلا `window.Telegram.WebApp.initData` يُظهر «افتح التطبيق من تيليجرام» ولا يعرض أي بيانات.

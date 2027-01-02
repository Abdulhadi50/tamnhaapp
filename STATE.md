# tamnhaapp — حالة العمل (25/12/2026 ~22:10 +03:00)

## ثوابت المشروع
- الاسم tamnhaapp (تمنّها). الهوية النهائية: أبيض/أسود فقط (لا أي لون آخر)، بدون أي ظلال (box-shadow/text-shadow/drop-shadow ممنوعة)، خط Tajarib Bold. العمق بالتباين والحدود والزجاج الضبابي.
- Supabase: مشروع tamnha ref `cxahboyqpnchcomlbiwi` (org fvfftuyofmkbpyoitzoi). مهاجرات مطبقة: 001_init, api_functions, telegram_auth (003 مصححة: id default gen_random_uuid، بلا FK auth.users، صلاحيات service_role فقط)، 004_admin (19 دالة tamnha_admin_* + أعمدة ملاحظات)، harden_status_checks (قيود حالات withdrawals/task_submissions/transactions).
- بيانات أولية: withdraw_methods = «شام كاش» min 5000 ل.س (صف واحد)، app_settings key='app'. tasks=0، users=0.
- Cloudflare: account_id `3f1ed53c26c95ea2510b680d328e7fe7`، Worker `tamnha-api` على https://tamnha-api.starlimitedcom.workers.dev (workers.dev مفعّل). الأسرار على السكربت: SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN, ADMIN_IDS=1199298908, WEBHOOK_SECRET (قيمة عشوائية مولّدة). متغيرات: SUPABASE_URL, ALLOWED_ORIGIN="*".
- البوت: @tamnhaapp_bot (id 8669094741)، كود بوت مستقل في bot/ باسم worker tamnha-bot (عبود) — غير منشور. webhook غير مضبوط.
- GitHub: غير مسجّل دخول في هذه البيئة (gh auth status: not logged in) — لا رفع بعد. المستخدم يريد بعد الرفع رابط فتح فقط.

## الملفات
- worker/src/index.js (+ admin.js): مصدر Worker الحالي (تحقق Telegram initData عبر Authorization: tma <initData>، RPC tamnha_upsert_user، مسارات /api/health, /api/webhook, /api/auth/telegram, /api/me, /api/tasks, /api/tasks/submit, /api/deposit, /api/withdraw, /api/transactions, /api/withdrawals, /api/admin/*). rate limiting bindings في wrangler.toml (4201/4202/4203).
- ui/: index.html (بناء عبر build.py من index.template.html + app.js + bridge.js + styles.css)، mockup.html (نسخة أحادية أبيض/أسود)، assets/ (نجمة + ماسة…)، صور preview-*.png و live-*.png.
- admin/: admin.css، admin.js، preview.html + preview-*.png — لوحة الإدارة جاهزة؛ الدمج مع ui عبر ADMIN.md (3 أسطر في build.py + علامتان في index.template.html + bootstrap في app.js).
- migrations/: 002_api_functions.sql, 003_telegram_auth.sql, 004_admin.sql (+005 diamond deposits قيد العمل).
- tests/: admin.access (10/10)، ratelimit.admin، worker.acceptance (14/14)، initdata.security (17/17)، miniapp.flows.test.py (قديم جزئيًا).
- REVIEW.md (مقارنة مع spotlight-awards والنحلة)، SECURITY_REVIEW.md (الحكم: غير جاهز؛ 4 حواجز)، ADMIN.md.
- صورة أيقونة النجمة المرفوعة من المستخدم: /home/ubuntu/upload/DKYnqKxbZaerbPs6PaKjXz/1000168372.png.

## طلبات المستخدم المفتوحة
1. صفحة «إيداع الماسات»: كل 100 ماسة مقابل 10 نجوم تيليجرام (XTR)، أيقونة النجمة من الصورة، أيقونة الماسة، استخدام أيقونات TGS من تيليجرام وتثبيت مكتبة Lottie (كل شي متوفر في تطبيق الجوائز). subtask hetqxfsecouzxbIVFrkCA8 (حنين + هديل + يزن).
2. لوحة إدارة كاملة تظهر فقط للأدمن 1199298908 من زر ملف شخصي بشاشة حسابي. الكود جاهز في admin/ — لازم دمجه في ui/ ورفع admin.js مع Worker.
3. قبل النشر: مراجعة كل التطبيق والحماية والاختبار (تمت المراجعة؛ الإصلاحات جارية).
4. بعد الرفع على GitHub: إرسال رابط الفتح فقط.

## subtasks
- x95kwn7RLokCudM15fKtU5: نشر Worker الحالي (index.js + admin.js) مع كل الأسرار وbindings والتحقق الحي — قيد التنفيذ.
- hetqxfsecouzxbIVFrkCA8: صفحة إيداع الماسات بالنجوم + TGS + Lottie + Worker.
- حنين (TDrc33RkMdauTWi3UGzccU): ربط ui/ + صفحة النجوم + دمج admin.
- هديل (XcJtwQNLSMGWtGGw9MKqaj): Worker؛ مطلوب GET /api/withdraw-methods.
- يزن (aW3NbF9M5YiKHpX5XsXGKG): migrations؛ راجع withdraw_methods/app_settings.
- نور (n2zzX76qgs5nAwRXumSq9Y): tests/.
- عبود (THhkzomzh8bQTsSTvxBvui): bot/ — ينتظر MINIAPP_URL.

## متبقي قبل النشر
- مسار GET /api/withdraw-methods + bridge.js endpoints.withdrawMethods='/api/withdraw-methods'.
- إزالة الإطار الوهمي 390×844 وضبط viewport قبل النشر.
- إعادة حماية النسخ/سحب الصور (user-select:none، draggable=false، منع contextmenu/dragstart/selectstart).
- دمج لوحة الإدارة في ui (ADMIN.md).
- تضييق ALLOWED_ORIGIN لأصل الواجهة الفعلية + MINIAPP_URL للبوت + نشر tamnha-bot + setWebhook.
- رفع على GitHub (يحتاج تسجيل دخول) + نشر الواجهة (Pages) وإرسال رابط الفتح.
- إعادة اختبار حي: /api/me بـ initData حقيقي (متوقع 200)، webhook بإيداع تجريبي.

## ملاحظات
- موضوع رسالة Instinct (support@instinct.com) لم تُرسل؛ بطاقة Gmail أُغلقت؛ لا تعِد إرسالها إلا بطلب.
- لا تلمس spotlight-awards أو hotbeehoney. لا تتواصل مع Pachat.
- رسالة إشعارات المجموعة: group:3qeWHbGUWKim3dmkAiYCcz (Cue, حنين, عبود, هديل, يزن, نور) — الرد عليها عبر message_send(target="group:...").

## النشر النهائي (25/12/2026 22:50 +03:00)
- GitHub: https://github.com/Abdulhadi50/tamnhaapp (public، master). حساب Abdulhadi50.
- الواجهة: GitHub Pages من docs/ → https://abdulhadi50.github.io/tamnhaapp/ (docs/index.html نسخة من ui/index.html النهائي 926KB، فيها لوحة الإدارة + عربي/إنجليزي + سجل معاملات + إعدادات + بوابة تيليجرام).
- Worker tamnha-api: آخر نشر 22:48 (tag 123ded2c…)، index.js 40142 (sha 9da789de…) + admin.js 17346. ALLOWED_ORIGIN=https://abdulhadi50.github.io. الأسرار كلها موجودة (WEBHOOK_SECRET الحالي ضبطه عبود ليطابق tamnha-bot).
- Bot tamnha-bot: https://tamnha-bot.starlimitedcom.workers.dev، webhook https://tamnha-bot.starlimitedcom.workers.dev/telegram/webhook، menu button web_app → https://abdulhadi50.github.io/tamnhaapp/.
- أُرسل رابط الفتح للعبود 22:47.
- متبقٍّ محتمل: اختبار المستخدم الحي من داخل تيليجرام؛ تحديث docs/index.html بعد أي تعديل ui/ جديد (cp ui/index.html docs/index.html ثم commit+push)؛ اختبار ويب هوك دفع نجوم تجريبي.

## طلب المستخدم 23:08 (25/12)
- أُزيل حظر الأدمن 1199298908 (is_banned=false, status=active) — تم.
- إزالة قسم «إدارة البيانات» بالكامل من حسابي + أي ذكر لخوادم/قواعد/Cloudflare/Supabase/Worker/JSON بالواجهة. حذف الحساب: طلب من الدعم فقط (لاحقًا).
- فتح البوت = شاشة كاملة (requestFullscreen) + تباعد بين العنوان وصورة الملف الشخصي والإشعارات وأزرار تيليجرام + تباعد بين البطاقات بكل الصفحات.
- الإيداع والسحب داخل صفحة (مش شيت)، بطاقة الرصيد تعرض الرصيد والماسات فقط بدون أزرار.
- إيداع: باقات أكثر + إيداع TON بعنوان وميمو + تحقق تلقائي (مثل الجوائز)، إزالة شام كاش من الإيداع.
  - عنوان TON من Worker الجوائز: UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur ، السعر 150 ماسة لكل TON، الحد الأدنى 0.01 TON (ton_settings: diamonds_per_ton=150).
- سحب: شام كاش + بايننس + ليرتك (ليرتك مقفلة مؤقتًا).
- خلفية الأزرار السفلية ضبابية أقل.
- إخفاء الرصيد يخفي كل الأرقام بالتطبيق بشكل مموّه ضبابي (blur) عبر Telegram إذا توفر.
- إزالة تأكيد الخروج (enableClosingConfirmation → disableClosingConfirmation).
- إزالة عنوان الصفحة «تمنّها» (الشريط العلوي).
- لوحة الإدارة: تعديل الرصيد يشمل الماسات وكل ما يخص المستخدم + منع حظر حساب الأدمن.
- أيقونة نجاح الإيداع الجديدة: /home/ubuntu/upload/DKYnqKxbZaerbPs6PaKjXz/HalloDuck-090-tgs-by-StickerEmojiRobot.zip → /tmp/duckzip/HalloDuck-090-by-StickerEmojiRobot.tgs (19379 بايت) — بدل success.tgs الحالي.
- طرق السحب الحالية: شام كاش فقط (active). app_settings: app={currency:SYP,diamonds_per_syp:0}.

## تشخيص 27/12
- إيداع TON: /api/ton/check يرجع 502 ton_unreachable من الـWorker بينما toncenter v2 و tonapi.io يرجعان 200 من الساندبوكس. الحل: fallback إلى tonapi.io (يعمل بدون مفتاح) + مفتاح TONCENTER_API_KEY اختياري.
- نجوم: Worker يقبل فقط {100,200,500,1000} بينما الواجهة تعرض [100,200,300,500,750,1000,2000,5000] → الباقات الكبيرة ترجع invalid_quantity. الحل: worker يقبل كل الباقات (10 ماسات = 1 نجمة).
- طلب جديد: إعادة تصميم كاملة على نمط «برق» + إعادة تصميم الملف الشخصي + بطاقة «عجلة الحظ» بالرئيسية (جوائز ماسات حتى 2000 وليرات حتى 200 ل.س، الماسات بلونها الأصلي، تُستخدم بكل التطبيق).
- مرجع برق: /workspace/tamnhaapp/review/barq-ref/x1.jpg, x2.jpg

## 31/12 — هوية جديدة: Dark Luxury Mars Gold (آخر طلب من صاحب المشروع)
اللوحة: #090402 (خلفية رئيسية) · #130C07 (خلفيات متدرجة) · #221811 (بطاقات/ظلال صخرية) · #45392F (حدود/تفاصيل بركانية) · #725537 (إضاءة صخرية) · #9C7E5D (ذهبي ترابي) · #DCC6A5 (ذهبي شامبين/نص فاخر) · #F0D8AD (ذهبي فاتح/انعكاس).
التوجيه: داكن فقط، بطاقات #221811 بحدود #45392F، أزرار أساسية ذهبية بنص #090402، الشريط السفلي الزجاجي الداكن rgba(9,4,2,0.72)+blur بأيقونات #DCC6A5 والمختار #F0D8AD، بطاقة الرصيد #130C07 بتدرج ذهبي خفيف + حد #45392F + الرصيد #F0D8AD والكسور #9C7E5D، عجلة الحظ داكنة/ذهبية، الماسات تبقى أخضر أصلي، الإدارة بالهوية. بدون تغيير التخطيط أو الميزات. حنين استلمت (31/12 09:25) وسترسل لقطات.

## حالة ما قبل الهوية (31/12)
- الواجهة الحية: نسخة أبيض/أسود (رجوع عن برق، commit 54d0860 + docs 322732b): بطاقة الرصيد الداكنة بكسور صغيرة، أيقونة الماسة الملونة فقط، القائمة العلوية صورة+إشعارات، ضبابية 5%، عجلة الحظ صفحة منفصلة + بطاقة «جرّب حظك» بالرئيسية، الملف الشخصي بلا زر تحديث وسجل المعاملات صفحة، رابط إحالة startapp=<telegram_id>.
- Worker حي: 27/12 نُشر 14:38 UTC: TON check نافذة 15s × 3 مزوّدين (toncenter v2 + tonapi v2 + toncenter v3) → 10/10 = 200 (السبب كان 429 من المزوّدين بدون مفاتيح)؛ باقات النجوم 10..100000 ماسات؛ /api/wheel + /api/wheel/spin (10 جوائز، أوزان 10 لكل، none للفارغة، Asia/Damascus، daily_spins=1)؛ referral link startapp=<id>.
- DB: migrations 001–013 مطبقة (012/013 عجلة الحظ: wheel_prizes, wheel_spins, tamnha_wheel_state/spin, kind 'none'، transactions kind 'wheel').
- اختبارات: Node tests 179/179، worker 80/80، Playwright tests/miniapp.flows.test.py 623/623 على الواجهة الرجوع (commit 45229a6 tests).
- تنبيه معلّق للصاحب: مفاتيح Supabase القديمة (anon/service_role) ستُلغى أوائل 2027 → عرضت ترحيل المفتاح لـ sb_secret (لم يرد بعد).
- مراجع برق في review/barq-ig/ (NOTES.md, barq_wheel_ig.jpg, barq_rewards_ig.jpg...) — لم تعد مستخدمة بعد الرجوع.

## 31/12 — 11:54 — رجوع للأبيض/الأسود + إصلاحات UI/UX
- Mars Gold نُشر 09:49 (8a46fe3) ثم رجعه صاحب المشروع 11:42.
- الواجهة الحية الآن: أبيض/أسود (أساس 45229a6) + إصلاحات جودة من مراجعة المستودعات (commit 880c458، docs c2963e7، ui/index.html 1081051 بايت، Pages متحقق): تركيز :focus-visible أسود 2px، رماديات #737373 بتباين ≥4.5، خطوط ≥12px، :active لكل الأزرار، مؤشر الشريط transform فقط، winPop بلا ارتداد cubic-bezier(.16,1,.3,1)، .gate بلا توهج وبأيقونة بجانب العنوان، touch-action:manipulation، حقول admin 16px، aria-hidden للأيقونات الزخرفية.
- اختبارات: ui/test_ui.py 456/456، Playwright 623/623.
- المستودعات المرجعية التي قرأها Cue: affectui (React فقط، غير مناسب)، design-anti-slop، impeccable (كاشف npx impeccable detect)، taste-skill، ui-ux-pro-max-skill، anthropics/skills، no-slop-design، hallmark، emilkowalski/skills (حركة)، no-slop-ui.

## 31/12 — 17:54 — إعادة تصميم iOS (مثل فيديو فيسبوك) — الحالة الحية
- المستودع صار عامًا (public) وفيه design-kit (10 مستودعات) + DESIGN_RULES.md؛ صاحب المشروع أخذ zip.
- 15:22: طبقة صقل iOS (tamnhaapp-ios-polish.zip) نُشرت (b0f893d).
- 17:54: إعادة تصميم iOS 26 (commit 3d0e651، docs 1a92e0f، ui/index.html 1118197 بايت، Pages متحقق): خلفية #F6F6F6، بطاقات بيضاء بحواف 22–28px وظل 0 8px 24px rgba(0,0,0,.06)، أزرق #1890F8 مع توهج، أخضر #30C058 للمفاتيح، بطاقة رصيد فحمية #1E1E20، شريط سفلي زجاجي بمؤشر spring، توست جزيرة ديناميكية، segmented بكبسولة منزلقة، زر تحويل لعلامة ✓، tabular-nums، admin بنفس الهوية. Tajarib + الماسة الخضراء كما هما. اختبارات: ui 456/456، flows 623/623.
- مرجع الفيديو: review/fb-video/frame-01..12.png.

## 02/01/2027 — مشروع جديد: تطبيق SMS أندرويد «رسائلي» (APK) — ليس تمنّها
- طلب عبود: تطبيق جديد كليًا رسائل SMS بثيم iOS جديد + كل الحركات العشرة من فيديو فيسبوك الثاني (Toggle squash, Hold to confirm, Magnetic button, Tap pill glide, Skeleton handoff, Button to progress, Origin-aware menu, Search expand, Velocity tilt, Liquid heart).
- Subtask gTEWc6uXaZ6D5JoAHudp9v يبني: /workspace/smsapp (README.md) + /workspace/smsapp/dist/smsapp.apk + نسخة /home/ubuntu/upload/smsapp.apk. الحزمة com.tamnha.smsapp، minSdk 24، target 35، WebView + Java bridge (ContentResolver/SmsManager/BroadcastReceiver)، ألوان #F6F6F6/#1890F8/#30C058/#0A0A0A/#8E8E93، عربي RTL.
- أدوات الساندبوكس: Java 21، Android SDK /home/ubuntu/Android/Sdk (platforms/android-35، build-tools 34.0.0 و35.0.0)، لا Gradle → بناء يدوي aapt2/javac/d8/zipalign/apksigner.
- مراجع فيديوهات: review/fb-video/frame-01..12.png (أول فيديو) و review/fb-reels/1-0x.png و2-0x.png (الثانيان).
- ما زال بانتظار رد عبود: عرض تشغيل مهارة find-me-a-prompt على تمنّها (أرسل 01/01 19:57)؛ إشعار Linktree/Intercom (02/01) عرض فتح إعدادات Linktree؛ عرض خاص/إخفاء ملفات المستودع العام (31/12).

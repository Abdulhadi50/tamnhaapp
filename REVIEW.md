# مراجعة tamnha وتطبيق الجوائز (spotlight-awards) — قراءة فقط

آخر تحديث: 2026-12-25 · كل شيء هنا مبني على قراءة ملفات منشورة أو محلية، بدون أي تعديل على Cloudflare.

## الخلاصة السريعة

1. **واجهة تطبيق الجوائز ليست داخل الـ Worker.** `spotlight-awards-api` API فقط (طلبه على الجذر يرجع 404). الواجهة صفحة واحدة `index.html` حجمها 1,011,225 بايت (≈1MB) منشورة على GitHub Pages: <https://abdulhadi50.github.io/spotlight-awards/> (المستودع `Abdulhadi50/spotlight-awards`، آخر دفع 2026-12-21).
2. **tamnha ما إله واجهة منشورة.** `tamnha-api` كذلك API فقط، والواجهة التجريبية موجودة محليًا في `/workspace/tamnhaapp/ui/index.html` (مولّدة من `index.template.html` عبر `build.py`). لا مشروع Pages ولا HTML داخل الـ Worker، لذلك صفحة الجوائز هي المرجع الوحيد للتصميم.
3. **الفرق الأكبر في التصميم:** الجوائز فيها ثيم فاتح وداكن، بطاقات بزوايا كبيرة (30/25)، أزرار pill، شريط علوي ضبابي يتلاشى بـ mask، شيت سفلي زجاجي، وتقليل حركة شامل. tamnha حاليًا فاتح فقط، وتأثيرات ضبابية أجمل على الكبسولة وحواف الصفحة (مع حبيبات feTurbulence، وهي غير موجودة أصلًا في الجوائز)، لكن ناقصه: منع النسخ/سحب الصور، انتقال بين التبويبات، تقليل الحركة الكامل، الوضع الداكن، تعدد اللغات.
4. **تسجيل الجوائز جاهز ومُجرّب:** الـ Telegram `initData` يُرسل في هيدر `Authorization: tma <initData>`، الـ Worker يتحقق منه بـ HMAC-SHA256 (مفتاح `WebAppData` + `BOT_TOKEN`)، ثم RPC `upsert_user` ينشئ الحساب **فور أول فتح** ويحدّث الاسم واليوزر واللغة والصورة في كل فتح. التفاصيل وخطة النقل لـ tamnha في القسم 5–6.
5. **أهم فجوات tamnha-api:** `ALLOWED_ORIGIN="*"` (مفتوح للعالم)، `WEBHOOK_SECRET` غير مربوط (‎/api/webhook يرجع 503)، لا rate limiting، لا ترويسات Cache-Control/أمان، ولا أعمدة تيليجرام في جدول `users`.

---

## ما تم فحصه

| المصدر | الرابط / المسار |
|---|---|
| واجهة الجوائز | <https://abdulhadi50.github.io/spotlight-awards/> (نسخة محلية في `/workspace/tamnhaapp/review/spotlight-awards-site/index.html`) |
| Worker الجوائز | `spotlight-awards-api` → <https://spotlight-awards-api.starlimitedcom.workers.dev> |
| Worker tamnha | `tamnha-api` → <https://tamnha-api.starlimitedcom.workers.dev> (نسخة محلية `/workspace/tamnhaapp/worker/src/index.js`) |
| قاعدة tamnha | مشروع Supabase `cxahboyqpnchcomlbiwi` — جدول `users` فيه: `id uuid, username, phone, balance_syp, diamonds, is_banned, created_at` (لا شيء من تيليجرام) |
| واجهة tamnha التجريبية | `/workspace/tamnhaapp/ui/index.template.html` (المصدر، 35KB) و`index.html` (البناء، 82KB) |

الحساب في Cloudflare فيه 11 Worker (منها `tamnha-api` آخر تعديل 2026-12-25 و`spotlight-awards-api` آخر تعديل 2026-12-21) ومشروعا Pages واحدان فقط (`hotbeehoney-admin`, `hotbeehoney-app`) — لم يُلمس أي منهما. لا نطاقات مخصصة ولا routes على أي Worker.

---

## 1. تصميم تطبيق الجوائز — كيف مبني

### الهيكل العام والخطوط والثيمات
- هيكل واحد: `<div id="app">` بعرض أقصى 480px وارتفاع `100dvh`، `overflow:hidden`، و`user-select:none` على كل التطبيق. الشاشات (views) تتبدل جوّا `#views`، مع كاش للـ views (6 شاشات) واسترجاع موضع التمرير.
- **الخطوط:** لا `@font-face` ولا رابط خطوط. يعتمد على `'Noto Sans Arabic', Tahoma, system-ui, -apple-system, 'Segoe UI'` (خط الجهاز). يعني صفر تحميل خطوط، بخلاف tamnha اللي يدمج خط Tajarib (وزن 700 فقط) base64 جوّا الصفحة.
- **الثيمات:** داكن افتراضي + فاتح، يُحفظ في `localStorage` تحت `sa_theme`، ويُطبَّق قبل أول رسم (inline script) حتى لا تومض الصفحة. `<style id="theme-css">` فيه 126 متغيرًا لكل ثيم. أمثلة:

| المتغير | داكن | فاتح |
|---|---|---|
| `--bg` | `#0e1014` | `#f0f0f4` |
| `--card` | `#191c22` | `#fff` |
| `--bl` (الأكسنت) | `#3aa9f5` | `#1d9bf0` |
| `--ink` | `#e9ecf1` | `#111` |
| `--nav` (زجاج الكبسولة) | `rgba(25,28,34,.86)` | `rgba(255,255,255,.78)` |
| `--nav-bd` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.9)` |
| `--glass-1 / 2 / 3` | `rgba(25,28,34,.9 / .96 / .72)` | `rgba(255,255,255,.88 / .96 / .72)` |
| `--glass-hi` | `rgba(255,255,255,.10)` | (فاتح شفاف) |

- لون شريط تيليجرام العلوي وخلفية الواجهة يُضبطان من JS حسب الثيم (`#0e1014` / `#f0f0f4`).
- لغات: `ar / en / tr / ru` مع قلب `lang`/`dir` قبل الرسم. لا يوجد أي تعدد لغات في tamnha.

### البطاقات وزواياها (الشاشة الرئيسية الحالية "hx")
الشاشة الرئيسية انبنَت من جديد بتصميم «ماركت بليس» (مكتوب بالتعليق داخل CSS: *approved design*):
- **بطاقة الجائزة `.awc`:** خلفية `var(--card)`، **radius 30px**، `padding 8px`، بلا ظل. جوّاها مربع `.acb` بنسبة 1:1 و**radius 25px**، خلفية `linear-gradient(180deg,var(--t1),var(--t2))` + وهج `radial-gradient` في الوسط + نمط `.act` مقصوص بـ `mask-image: radial-gradient(circle,#000 0–40%,rgba(0,0,0,.375) 100%)`. العنوان 18px/800، والسعر 13px/600، وفي الأسفل **زر pill** `.acpill` بارتفاع 44px و`radius 999px` بلون `--bl`.
- **بنر `.hx-bn`:** radius 20، شريط `.hxs-track` بعرض 200% و`transition: transform .45s cubic-bezier(.22,1,.36,1)`، نقاط `.hxd` (5px، النشطة 14px)، سحب بالإصبع (`touch-action: pan-y`) بدون تشغيل تلقائي.
- **الأقسام `.hx-cats`:** شبكة 5 أعمدة، مربع `.hx-sq` بنسبة 1:1 و**radius 32%** (شكل "squircle")، النشط أيقونته بلون `--bl`.
- **البحث:** حقل pill بارتفاع 44px وradius 22 + زر دائري 44px.
- **الشرائح `.hx-chip`:** ارتفاع 34px، radius 17px (pill).
- بطاقات القوائم الأخرى: `.card` radius 22، `.it` radius 20، `.pgb` 24، `.cc` 26، `.sheet` **radius 30**، وشريط سفلي `.bar` مثبّت فوق الكبسولة.

### الزجاج / الضبابية (glass) — أين تُستخدم فعلًا
- **الكبسولة السفلية `.nav`:** `background: var(--nav)` + `backdrop-filter: blur(16px) saturate(1.4)` (القيمة الأصلية 24px/1.5 ثم خُفّفت في بلوك التصحيح) + `border: 1px solid var(--nav-bd)`.
- **الشريط العلوي `.tbar`:** ارتفاع `max(10dvh, …)`، شفاف ثم يظهر عند التمرير أكثر من 24px (`opacity` خلال .25s)، تدرّج لوني + `blur(10px)` + **`mask-image: linear-gradient(#000 70%, transparent 100%)`** حتى يذوب الحافة.
- **الشريط العائم `.fbal`:** `blur(14px) saturate(1.3)`.
- **خلفية المودال `.modal`:** `blur(8px)` (أصلًا 14px)، و**الشيت `.sheet`** نفسه بلا blur لكن خلفيته `var(--glass-2)` (شبه معتمة) مع `will-change: transform, opacity`.
- **شاشة الاحتفال `.vcel`:** خلفية ضبابية `blur(18px)` + قصاصات ورق + Lottie 170px + اهتزاز `HapticFeedback.notificationOccurred('success')`.
- **اللمعة `.awh .sc`:** `blur(14px) saturate(1.5)` + `border var(--glass-bd-a)` + radius 20.
- **الحبيبات (grain):** صفر. لا `feTurbulence` ولا noise في التطبيق كله. هذا شيء تميّز فيه tamnha (طبقتا حبيبات SVG على الحافة العلوية).

### الكبسولة السفلية — البناء بالأرقام
- `.nav`: `left/right:16px`، `bottom: calc(16px + var(--bot))` (يراعي safe-area تيليجرام)، ارتفاع **70px**، **radius 35px** (نصف الارتفاع = كبسولة كاملة)، `z-index:30`، `display:flex`، `padding:4px`، `backdrop-filter: blur(16px) saturate(1.4)`، حدّ 1px، 4 أزرار (المهام `aw`، المكافآت `rw`، السحب `wl`، حسابي `acc`).
- تختفي الكبسولة `.nav.hid` بـ `opacity:0; translateY(20px)` خلال .25s لما تكون داخل صفحة تفاصيل أو المستخدم محظور.
- **المؤشر الزجاجي `.ind`:** `top/bottom:5px`، `right:5px` (وفي LTR `left:5px`)، عرضه `calc((100% - 10px)/4)`، **radius 30px**، خلفية `var(--ind)` + `backdrop-filter: blur(12px) saturate(1.15)` + `box-shadow: inset 0 0 0 1px var(--ind-bd)` (لمعة داخلية). يتحرك بـ `transform: translateX(calc(var(--i) * -100%))` و**`transition: transform .32s cubic-bezier(.3,.9,.3,1)`** مع `will-change: transform`.
- الأزرار: `flex:1`، أيقونة SVG 25px، نص 12px، اللون `--tx3` والنشط `--bl` بوزن 600. أيقونات الصور تظهر رمادية (`opacity .6; grayscale .5`) وتصير ملوّنة عند التفعيل.
- **الفارق عن tamnha:** كبسولة tamnha 72px radius 999 بـ `blur(16px) saturate(1.6)` مع ظل رباعي الطبقات وطبقة لمعان `::before` وتوهج `::after`، والمؤشر فيها بعرض الزر المقيس (~85px) مع تأثير «سائل» (`translateX + scaleX(1.05) scaleY(.95)` لـ190ms ثم رجوع) ومنحنى `.32s cubic-bezier(.4,0,.2,1)`. tamnha أنعم وأثقل زجاجًا، والجوائز أخفّ وأبسط.

### الأزرار
- `.btn` الأساسي: padding 16، خط 16/700، خلفية `--bl`، و**radius 999px** مع تعليق صريح في CSS: *"all app buttons: pill shape only"*. تفاعل الضغط: `:active { scale(.98); opacity:.92 }`.
- `.pill` radius 18 (‎:active scale .96)، وبطاقات `.it` و`.awc` كان فيها `:active scale(.97)`.
- **بدون تأثيرات نقر (كما طلبت):** الشاشة الرئيسية الجديدة ألغت تأثيرات الضغط صراحة: `#app .hx-cat:active, .hx-rb:active, .hx-chip:active, .hx-pill:active {transform:none; opacity:1}` و`.awc:active{transform:none}` و`.hxp-b:active{transform:none}` و`.hxe-btn:active{opacity:1;transform:none}`. يعني عناصر الماركت بليس ما إلها أي "نبضة" عند اللمس. أزرار `.btn` الأساسية فقط باقية فيها scale .98.
- tamnha: الأزرار الأساسية radius **15px** (ليست pill)، وفيها `:active scale(.97)`، وبطاقات `.task` فيها `.985`. لو بدنا نفس إحساس الجوائز لازم: pill 999 للأزرار، وإزالة الـ scale من عناصر القوائم.

### الحركات والانتقالات والسلاسة
| العنصر | الحركة | المدة/المنحنى |
|---|---|---|
| تبديل الشاشة `.view` | ظهور من `translateY(8px)` + opacity | `vsf .24s ease` (و`.view.nof` تلغيها عند الرجوع للشاشة المخزّنة) |
| فتح الشيت `.sheet` | `vsup` صعود من الأسفل | `.32s cubic-bezier(.2,.9,.3,1)` |
| شيت خاص `.wl` | `wlup` | `.42s cubic-bezier(.22,1,.36,1)` |
| إغلاق الشيت | `vsfo/vsdn` نزول 40px | `.17s` |
| مؤشر الكبسولة | `translateX` | `.32s cubic-bezier(.3,.9,.3,1)` |
| إخفاء/إظهار الكبسولة | opacity + translateY 20px | `.2s / .25s` |
| البنر | `translateX` للشريط | `.45s cubic-bezier(.22,1,.36,1)` |
| التوست | ظهور علوي | `.25s` |
| لمعان النجوم `.asp` | twinkle | 2.6s / 3.1s / 2.3s بتأخير .8s و1.6s |
| الشريط العلوي | fade | `.25s` |
| الشيت/المودال blur | 14px→8px | عند الفتح (من بلوك التصحيح) |

السلاسة: `.view { overscroll-behavior: contain; -webkit-overflow-scrolling: touch; transform: translateZ(0) }`، و`translateZ(0)`/`will-change: transform` على `.nav`, `.back`, `.fbal`, `.tbar`, و`touch-action: manipulation` لمنع تأخير اللمس. الرجوع للشاشة يرجّع موضع التمرير من الكاش بدل ما يعيد البناء.

### تقليل الحركة (prefers-reduced-motion)
- قاعدة عامة في السطر ~424: `@media (prefers-reduced-motion: reduce) { #app * { animation-duration:.01ms!important; transition-duration:.01ms!important } }`.
- وقاعدة إضافية للنجوم: `.awc .acb .asp { animation:none }`.
- وفي JS: يتخطى تشغيل Lottie/Telegram stickers إذا `matchMedia('(prefers-reduced-motion: reduce)').matches`.
- **tamnha حاليًا:** فقط `*{transition-duration:.01ms!important}` بدون `animation-duration` — أي أن أي `animation` سيستمر بالعمل لمن يفضّل تقليل الحركة. سهلة الإصلاح.

### منع النسخ وتنزيل الصور
- CSS: `html, body, #app, #app * { user-select:none; -webkit-user-select:none; -webkit-touch-callout:none }` + `img, svg, canvas, .lt, .dm { pointer-events:none!important; -webkit-user-drag:none }` (يعني لا يمكن الضغط الطويل على صورة/رسم لفتح قائمة "حفظ الصورة"). الحقول `input/textarea` فقط قابلة للتحديد، وهناك استثناءات `user-select:text` لكود الدعوة وبعض الحقول.
- JS (نحو السطر 1298): `contextmenu`, `dragstart`, `selectstart` مع `preventDefault()` على `#app` (ما عدا الحقول)، و`MutationObserver` يضبط `img.draggable=false` لكل صورة تُضاف، ومستمعات capture على `document` لـ `contextmenu/dragstart/selectstart/gesturestart` (iOS).
- النسخ الوحيد المسموح هو زر "نسخ الكود" عبر `navigator.clipboard.writeText` مع fallback `execCommand`.
- **tamnha:** لا شيء من هذا. فقط `-webkit-tap-highlight-color: transparent`.

### نقاط ضعف الجوائز (للأمانة)
- ملف واحد 1MB فيه مكتبة Lottie (168KB) مضمّنة كنص + JS 710KB، بلا PWA/manifest/service worker، وبلا `@font-face` (الاعتماد على خط الجهاز قد يعطي شكلًا مختلفًا على iOS/أندرويد).
- إتاحة محدودة (5 سمات aria فقط، لا roles).
- لو حبينا نكون دقيقين: الـ Worker يضبط `Cache-Control` للصور فقط، وباقي الـ API بلا cache (جيد لبيانات المستخدم).

---

## 2. tamnha الحالي — الموجود والناقص

**الموجود:** خط Tajarib Bold مدمج base64 (‎@font-face, font-display:block)، لوحة ألوان: `--ink #0a0c0d`, `--turq #00d8c4`, `--turq-deep #009e91`, `--turq-tint #e8fbf8`, `--muted #8a9693`, `--line #edf1f0`؛ خلفية "aura" بأربع تدرّجات شعاعية؛ حافة علوية ضبابية `blur(16px) saturate(1.25)` مع mask + طبقتَي حبيبات SVG؛ بطاقة رصيد سوداء radius 32 بظل رباعي الطبقات؛ بطاقات مهام radius 22؛ كبسولة 72px radius 999 بـ blur(16px) saturate(1.6) ومؤشر زجاجي متحرك .32s مع لمسة "سائلة"؛ إتاحة أفضل من الجوائز (role=tablist/tab, aria-selected, aria-controls, aria-live للتوست)؛ 4 تبويبات (الرئيسية/المهام/الجوائز/حسابي) و3 منها صفحات مؤقتة فقط.

**الناقص أو المخالف للمطلوب:**
1. **مش قابل للنشر كما هو:** `viewport` بعرض ثابت `width=390`، و`.phone` بأبعاد 390×844 و`overflow:hidden` مع شريط حالة وهمي "9:41". لازم إزالة الإطار الوهمي وضبط `viewport-fit=cover` و`env(safe-area-inset-*)` قبل أي نشر.
2. **لا حماية نسخ/سحب صور** (القسم أعلاه).
3. **reduced-motion ناقص** (`animation-duration` غير مغطّى).
4. **لا انتقال بين التبويبات:** التبديل بـ `hidden` فقط و`scrollTop=0` مباشرة، بلا fade/رفع خفيف مثل `vsf .24s`.
5. **لا وضع داكن** ولا تعدد لغات ولا RTL/LTR تلقائي.
6. **لا Telegram SDK ولا أي جلب بيانات:** الشاشة الرئيسية محتوى ثابت (لا bootstrap، لا صورة مستخدم، لا حالات).
7. **لا شيت سفلي / مودال / توست جاهز** (التوست موجود بـ `aria-live` لكن بلا مكوّن Sheet).
8. **خط بوزن واحد (700):** كل النصوص بنفس الثقل؛ الجوائز تستخدم أوزانًا 400/600/700/800 من خط النظام.

---

## 3. جدول المقارنة

| العنصر | الجوائز | tamnha الآن | الحكم |
|---|---|---|---|
| مصدر الخط | خط النظام (Noto Sans Arabic) | Tajarib 700 مدمج | tamnha أجمل، ينصح بإضافة وزن 400 |
| الثيمات | داكن + فاتح + حفظ | فاتح فقط | ننقل الداكن (P2) |
| زوايا البطاقات | 30 / 25 / 22 / 20 | 32 / 22 / 15 | متقاربة؛ الأزرار لازم تصير pill |
| الكبسولة | 70px r35 blur16 s1.4، مؤشر .32s (.3,.9,.3,1) | 72px r999 blur16 s1.6، مؤشر .32s + سائل | tamnha أفضل، فقط نضيف `.hid` |
| الحبيبات | لا يوجد | feTurbulence على الحافة العلوية | tamnha أفضل |
| الشريط العلوي | blur + mask + fade عند scroll>24 | لا يوجد | ننقل (P1) |
| الشيت السفلي | .32s r30 + blur + scrim | لا يوجد | ننقل (P1) |
| بدون تأثير نقر | ملغى صراحةً على عناصر الرئيسية | scale .97/.985 على الكل | نلغي scale من عناصر القوائم (P0) |
| منع النسخ/الصور | شامل CSS+JS | لا شيء | ننقل (P0) |
| reduced-motion | animation+transition+JS | transition فقط | نكمّل (P0) |
| انتقال الشاشات | fade+8px .24s | فوري | ننقل (P1) |
| الإتاحة | ضعيفة | جيدة | tamnha أفضل |
| التسجيل | تيليجرام initData + upsert تلقائي | Supabase JWT + users بلا تيليجرام | ننقل (P0) |

---

## 4. تسجيل تيليجرام في تطبيق الجوائز — كيف يشتغل بالضبط

**الواجهة** (داخل `index.html`):
- تحمّل `https://telegram.org/js/telegram-web-app.js`.
- `INTG = !!(W && W.platform && W.platform !== 'unknown')`، و`CAN() = INTG && W.initData` — أي إذا فُتحت الصفحة خارج تيليجرام لا ترسل بيانات.
- كل طلب: `fetch(BASE + path, { headers: { Authorization: 'tma ' + W.initData } })` مع `AbortController` بمهلة 15 ثانية.
- عند الإقلاع: `W.ready(); W.expand(); W.requestFullscreen(); W.disableVerticalSwipes(); setHeaderColor(); setBackgroundColor();` ثم يقرأ `safeAreaInset`/`contentSafeAreaInset` ويحوّلها إلى متغيرات CSS (`--top, --sa, --cs, --bot`) حتى تلتصق الكبسولة بالحافة الآمنة. زر الرجوع في تيليجرام مربوط بـ BackButton.
- أول طلب هو `GET /api/bootstrap`. الصورة الرمزية: `W.initDataUnsafe.user.photo_url || S.user.photo_url` وإذا فشلت أو غابت يعرض أول حرف.

**الـ Worker** (`spotlight-awards-api`):
1. يأخذ الهيدر: `const auth = (req.headers.get('Authorization') || '').replace(/^tma /, '')`.
2. `verifyInitData(auth, env.BOT_TOKEN)`:
   - يحلل `initData` بـ `URLSearchParams`، يسحب `hash` ويحذفه، يرتّب الباقي أبجديًا ويربطه بـ `\n` → `data_check_string`.
   - `secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)`.
   - `calc = hex(HMAC_SHA256(key=secret_key, data=data_check_string))`.
   - مقارنة **timing-safe** مع `hash` (لا `===`).
   - يتحقق من `auth_date`: عمر ≤ **3600 ثانية** ولا يتجاوز المستقبل بأكثر من 300 ثانية.
   - يفك `user` (JSON) ويشترط `id` عددًا صحيحًا. يرجع `{ user, start_param }`.
3. **الحقول المجلوبة من تيليجرام:** `id`, `first_name`, `last_name`, `username`, `language_code`, `photo_url`, و`start_param` (للدعوات).
4. `register(env, tgUser, refId, skipReload)` → RPC `upsert_user(p_id, p_first, p_last, p_username, p_lang, p_photo, p_ref, p_lang_norm)`:
   - **ينشئ الصف فور أول فتح** (المفتاح = معرّف تيليجرام) ويعيد كتابة الاسم واليوزر واللغة والصورة في كل فتح، فتبقى البيانات محدّثة.
   - إذا فيه `referrer_id` والمستخدم غير محظور يعطي مكافأة الدعوة عبر RPC منفصل **idempotent** `grant_referral_reward`.
5. `/api/bootstrap` بعد التسجيل: إذا `banned` يرجع 403 `{error:'banned', reason}` (شاشة حجب)، وإلا RPC `bootstrap_data` يرجع: `user`, `awards`, `nominees`, `results`, `votes`, `withdraw_methods`, `gifts`, `referral`, `pending_inviter`. كائن المستخدم: `id, first_name, username, balance (diamonds), status ('active'), status_reason, referred, notify_friend_join, lang`.
6. **الحالات:** كل مسار API (عدا bootstrap) يقرأ `users.status`. `banned` → 403 على كل شيء؛ `restricted` → 403 على مسارات الكتابة فقط (تصويت/ترشيح/سحب/دعوة/هدايا…). الأدمن من `ADMIN_IDS` (افتراضي `1199298908`).
7. **الصورة:** تُخزَّن كـ نص `users.photo_url` كما يجيء من `initDataUnsafe.user.photo_url` — أي رابط تيليجرام، **بلا تنزيل ولا رفع**. (الـ Worker فيه دالة `profilePhoto()` تستخدم `getUserProfilePhotos`/`getFile` وتحوّل الصورة إلى data-URL ≤300KB، لكنها للإعلانات الجماعية من الأدمن فقط، لا للأفاتار). صور القناة تُمرَّر عبر `/api/img/channel` مع cache.
8. **الحمايات المصاحبة:** rate limit (كتابة 20/نافذة لكل مستخدم، قراءة 180، صور 120/IP)، CORS بقائمة مسموحة `https://abdulhadi50.github.io` مع `Vary: Origin`، وويب هوك محمي بـ `X-Telegram-Bot-Api-Secret-Token`.

---

## 5. خطة نقل التسجيل إلى tamnha (خطوة بخطوة)

### أ. قاعدة البيانات (migration جديدة مثلًا `003_telegram_auth.sql`)
```sql
alter table public.users
  add column if not exists telegram_id   bigint unique,
  add column if not exists first_name    text,
  add column if not exists last_name     text,
  add column if not exists photo_url     text,
  add column if not exists language_code text default 'ar',
  add column if not exists status        text not null default 'active',  -- active | restricted | banned
  add column if not exists status_reason text,
  add column if not exists last_seen_at  timestamptz default now();

create or replace function public.tamnha_upsert_user(
  p_id bigint, p_first text, p_last text, p_username text,
  p_lang text, p_photo text, p_ref bigint default null
) returns public.users language plpgsql security definer as $$
declare u public.users;
begin
  insert into public.users (telegram_id, first_name, last_name, username, language_code, photo_url, status)
  values (p_id, p_first, p_last, p_username, coalesce(nullif(p_lang,''),'ar'), p_photo, 'active')
  on conflict (telegram_id) do update set
    first_name    = excluded.first_name,
    last_name     = excluded.last_name,
    username      = excluded.username,
    language_code = excluded.language_code,
    photo_url     = excluded.photo_url,
    last_seen_at  = now()
  returning * into u;
  return u;
end $$;

revoke all on function public.tamnha_upsert_user from anon, authenticated;
grant execute on function public.tamnha_upsert_user to service_role;
```
ملاحظات: `users.id` يبقى `uuid` (لا نكسره مع `transactions`/`withdraw`)، والربط عبر `telegram_id`. لو حبيت تُنشئ الحساب بالمعرّف نفسه يمكن جعل `id` = `telegram_id` لاحقًا لكن هذا يمس كل الجداول المرتبطة؛ الأبسط إبقاء uuid. `is_banned` القديم يمكن إبقاؤه متوافقًا أو استبداله بـ `status='banned'`.

### ب. الـ Worker (`tamnha-api`)
1. أضف السر: `npx wrangler secret put BOT_TOKEN` (توكن بوت tamnha الموجود أصلًا في الأسرار: `<REDACTED>`).
2. انسخ دوال `verifyInitData` و`safeEq` و`normLang` من `spotlight-awards-api` كما هي (نفس الخوارزمية أعلاه، `MAX_AGE=3600`).
3. استبدل `authUser()` (حاليًا يتحقق من Supabase JWT عبر `/auth/v1/user`) بـ:
```js
async function authUser(request, env) {
  const raw = (request.headers.get('Authorization') || '').replace(/^tma /, '');
  const v = await verifyInitData(raw, env.BOT_TOKEN);   // يرمي 401 عند الفشل
  if (!v) return null;
  const u = await rpc(env, 'tamnha_upsert_user', {
    p_id: v.user.id, p_first: v.user.first_name || '', p_last: v.user.last_name || '',
    p_username: v.user.username || '', p_lang: v.user.language_code || 'ar',
    p_photo: v.user.photo_url || null, p_ref: v.start_param || null
  });
  if (!u) return null;
  if (u.status === 'banned') return { banned: true, reason: u.status_reason };
  return { user: u, tg: v.user };
}
```
   وبعدها كل المسارات تستعمل `user.id` (uuid) كما هي — لا تتغير باقي الاستعلامات.
4. ضيّق `ALLOWED_ORIGIN` من `"*"` إلى أصل الواجهة الفعلي (مثل `https://<project>.pages.dev` أو `https://tamnha.starlimitedcom.workers.dev` إن خدمنا الـ Worker الواجهة).
5. أضف `WEBHOOK_SECRET` وربطه بـ `/api/webhook` (حاليًا 503 `not_configured`).
6. أضف rate limiting بسيط (مثل نمط `rateHit`: كتابة 20/دقيقة، قراءة 180) وترويسات `Vary: Origin` + `Cache-Control: no-store` على مسارات المستخدم.
7. اختر لاحقًا: هل نخدم الواجهة من الـ Worker (`assets` binding) أم من Cloudflare Pages؟ الـ Worker أصلًا على `starlimitedcom.workers.dev` ويمكن ربط مشروع Pages جديد باسم `tamnha` بدون لمس أي مشروع قائم.

### ج. الواجهة (`ui/index.template.html` → `index.html`)
1. `<script src="https://telegram.org/js/telegram-web-app.js"></script>` قبل السكربت الرئيسي.
2. إزالة `.phone` الثابت (390×844) وشريط "9:41"، وضبط `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">`، وجعل التطبيق `max-width:480px; height:100dvh; margin:auto`.
3. عند الإقلاع: `tg.ready(); tg.expand(); tg.requestFullscreen?.(); tg.disableVerticalSwipes?.();` ثم ضبط `--top/--bot` من `safeAreaInset` و`contentSafeAreaInset`، و`setHeaderColor('#eef1f0')` و`setBackgroundColor`.
4. `tg.BackButton.show()/hide()` عند فتح أي شاشة فرعية.
5. الصورة الرمزية: `tg.initDataUnsafe.user?.photo_url` وإذا فشل التحميل (`onerror`) يرجع لأول حرف من `first_name`، مع `referrerpolicy="no-referrer"`.
6. كل `fetch` يضيف `Authorization: 'tma ' + tg.initData`.
7. شاشة الحجب إذا رجع 403 `banned`، وتعطيل أزرار الكتابة إذا `restricted`.
8. حفظ `start_param` وإرساله في أول طلب لتفعيل الدعوات.

---

## 6. قائمة النقل مرتبة

**P0 — ضروري قبل أي نشر**
- [ ] تسجيل تيليجرام في tamnha (migration + RPC + `verifyInitData` + `BOT_TOKEN` + هيدر `Authorization: tma …` + إنشاء الحساب فور أول فتح).
- [ ] إزالة الإطار الوهمي 390×844 و`viewport` الثابت، وضبط safe-area.
- [ ] منع النسخ/سحب الصور (CSS + JS كما في الجوائز).
- [ ] إكمال reduced-motion بإضافة `animation-duration:.01ms` و`animation:none` للعناصر المتحركة، وتخطي الحركات في JS.
- [ ] تضييق `ALLOWED_ORIGIN`، وربط `WEBHOOK_SECRET`، وإضافة rate limiting.

**P1 — تجربة الاستخدام**
- [ ] انتقال الشاشات: `vsf .24s ease` (opacity + translateY(8px)) بدل الإظهار الفوري.
- [ ] شيت سفلي `.sheet` (radius 30، صعود `.32s cubic-bezier(.2,.9,.3,1)`، scrim مع blur) بدل الصفحات المؤقتة.
- [ ] شريط علوي ضبابي يتلاشى بالـ mask ويظهر عند `scrollTop > 24`.
- [ ] أزرار pill (radius 999) للأزرار الأساسية، وإلغاء `:active scale` من بطاقات القوائم (الجوائز تلغيها صراحةً في الرئيسية).
- [ ] إضافة `.nav.hid` لإخفاء الكبسولة في الشاشات الفرعية.
- [ ] توست بنفس نمط الجوائز + `aria-live` (موجود).

**P2 — تحسينات لاحقة**
- [ ] وضع داكن بمتغيرات `--*` تُبدَّل عبر `data-theme` + حفظ في `localStorage` وتطبيق قبل أول رسم (منع الوميض).
- [ ] تعدد لغات ar/en/tr/ru مع `lang`/`dir` قبل الرسم.
- [ ] وزن خط 400 لـ Tajarib (أو استخدام خط النظام للنصوص العادية) لتخفيف وزن الصفحة.
- [ ] إتاحة أوسع في الجوائز غير مطلوبة، tamnha أصلًا أفضل.

---

## 7. خلاصة من سطرين

تطبيق الجوائز مبني بعناية على «بطاقات بيضاء كبيرة الزوايا + كبسولة زجاجية بمؤشر منزلق + شيت سفلي + تقليل حركة كامل + منع صريح للنسخ وسحب الصور»، وأهم ما فيه فعليًا هو **نظام تسجيل تيليجرام الجاهز** (initData → HMAC → upsert تلقائي). tamnha واجهته التجريبية أجمل في الخط والزجاج والحبيبات لكنه ما زال هيكلًا ثابتًا بلا تيليجرام ولا حماية ولا انتقالات؛ النقل يحتاج أساسًا: migration للـ users + RPC + دالة تحقق في الـ Worker + ثلاث تعديلات CSS/JS في الواجهة، والباقي تحسينات تدريجية.

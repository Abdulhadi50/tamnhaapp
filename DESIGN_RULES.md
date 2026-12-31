# قواعد تصميم تمنّها المأخوذة من المستودعات (design-kit/)

المرجع الكامل: مجلد `design-kit/` (10 مستودعات مستنسخة: affectui, design-anti-slop, impeccable, ui-ux-pro-max-skill, taste-skill, no-slop-ui, anthropic-skills, no-slop-design, hallmark, emil-skills).

## الهوية
- أبيض/أسود فقط، بلا ظلال، بلا ألوان جديدة. خط Tajarib Bold حصرًا. الماسات والأيقونات بألوانها الأصلية.
- بطاقة الرصيد داكنة (نمط برق) بكسور صغيرة؛ لا توهجات زخرفية ولا حاويات مربعة فوق العناوين (كاشف impeccable).

## الحركة (emil-skills: emil-design-eng)
- لا `transition: all`، خصائص مسماة فقط.
- transform/opacity فقط؛ لا تحريك width/height/top/left.
- دخول/خروج ease-out قوي `cubic-bezier(.23,1,.32,1)`؛ بلا ارتداد ولا `scale(0)`.
- ضغط الزر 100–160ms مع `:active{scale(.97)}`، أي hover داخل `@media (hover:hover) and (pointer:fine)`.
- `prefers-reduced-motion` يخفف لا يلغي.
- احترام `--ease` واحد للحركات المماثلة.

## الموبايل (emil-skills: mobile-native)
- لا `user-scalable=no`؛ الحقول ≥16px لمنع تكبير iOS.
- `touch-action: manipulation` للأزرار؛ `-webkit-tap-highlight-color: transparent` مع :active.
- `100dvh`، `overscroll-behavior: none`، `env(safe-area-inset-*)`، `theme-color`.
- `inputmode`/`enterkeyhint`/`autocomplete`/`autocapitalize` مناسبة لكل حقل.
- أهداف اللمس ≥44px (يمكن padding/::before ممتد). `user-select:none` على الأزرار فقط.

## إمكانية الوصول والجودة (impeccable, no-slop-ui, anthropic frontend-design)
- `:focus-visible` ظاهر 2px أسود؛ لا `outline:none` بلا بديل.
- تباين النصوص ≥4.5:1 (الرماديات #737373 على الأبيض).
- لا خطوط تحت 12px.
- `role="dialog" aria-modal="true" aria-labelledby` وإرجاع التركيز؛ toast بـ `role="status" aria-live="polite"`.
- كاشف impeccable الحي: 0 ملاحظات.
- لا نصوص زخرفية ولا فواصل "·" في العناوين الفرعية، ولا eyebrow labels، ولا ظلال 24px+.

## الهوية الفريدة (design-anti-slop, hallmark, taste-skill, no-slop-design)
- الطابع: بطاقة رصيد داكنة + ماسة ملونة + خط Tajarib + أيقونات أصلية + شريط سفلي زجاجي كبير. لا نستبدله بقوالب عامة.

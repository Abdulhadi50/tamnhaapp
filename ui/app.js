/* =========================================================
   تمنّها — تطبيق الواجهة (حالة + عرض + أحداث)
   لا يتصل هذا الملف بالخادم مباشرة؛ كل شيء عبر TamnhaBridge.
   ========================================================= */
(function () {
  'use strict';

  var B = window.TamnhaBridge;
  var $ = function (id) { return document.getElementById(id); };
  var LS_PREF = 'tamnha.prefs.v1';
  var LS_CACHE = 'tamnha.cache.v1';
  var LS_READ = 'tamnha.notifications.read.v1';
  var LS_LANG = 'tamnha.lang.v1';

  var state = {
    isPreview: B.isPreview,
    status: 'loading',
    gate: null,
    profile: null,
    tasks: [],
    rewards: null,
    withdrawMethods: null,
    transactions: [],
    withdrawals: [],
    notifications: null,
    errors: {},
    staleAt: null,
    loading: false,
    refreshing: false,
    tab: 'home',
    filter: 'all',
    expandTx: false,
    balanceHidden: false,
    busy: null,
    sheet: null,
    lastFocus: null,
    toastTimer: null,
    indicatorTimer: null,
    showAllTasksHome: false,
    starPack: 100,
    withdrawMethodsLoading: false,
    lang: 'ar',
    txFilter: 'all',
    settingsSaving: false,
    settingsError: null
  };

  /* ================= أدوات عامة ================= */
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function icon(name, cls) {
    return '<svg class="' + (cls || 'icon') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }
  function L(ar, en) { return state.lang === 'en' ? en : ar; }
  // قاموس الترجمة الإنجليزية: يطبّق على نصوص الواجهة فقط دون بيانات الخادم.
  var EN_TEXT = {
    'تمنّها — الرئيسية': 'Tamnha — Home',
    'الإشعارات': 'Notifications',
    'الحساب': 'Account',
    'الرئيسية': 'Home',
    'المهام': 'Tasks',
    'الجوائز': 'Rewards',
    'السجل': 'History',
    'حسابي': 'My account',
    'التنقل الرئيسي': 'Main navigation',
    'فلتر المهام': 'Task filter',
    'رصيدك': 'Your balance',
    'تجريبي': 'Demo',
    'رصيد الماسات': 'Diamond balance',
    'رصيدك من الماسات': 'Your diamond balance',
    'إيداع الماسات بالنجوم': 'Deposit diamonds with Stars',
    'إيداع الماسات بنجوم تيليجرام': 'Deposit diamonds with Telegram Stars',
    'إيداع الماسات': 'Deposit diamonds',
    'تمت إضافة ماساتك': 'Diamonds added',
    'تم الإيداع': 'Deposit complete',
    'الماسات المضافة': 'Diamonds added',
    'النجوم المدفوعة': 'Stars paid',
    'رصيدك بعد الإيداع': 'Balance after deposit',
    'المرجع': 'Reference',
    'أُكّد الدفع من تيليجرام وأُضيفت الماسات إلى رصيدك.': 'Telegram confirmed the payment and the diamonds were added to your balance.',
    'إذا لم يظهر الرصيد الجديد فورًا فسيُحدَّث تلقائيًا خلال ثوانٍ بعد تأكيد الخادم.': 'If the new balance does not appear right away, it updates automatically within seconds once the server confirms.',
    'إيداع': 'Deposit',
    'سحب': 'Withdraw',
    '100 ماسة = 10 نجوم': '100 diamonds = 10 Stars',
    '10 ماسات لكل نجمة · الدفع عبر Telegram Stars': '10 diamonds per Star · Paid with Telegram Stars',
    '10 ماسات لكل نجمة': '10 diamonds per Star',
    'غير مهيأ على الخادم حاليًا': 'Not configured on server yet',
    'غير متاح في المعاينة': 'Unavailable in preview',
    'الدفع بالنجوم غير متاح': 'Star payment unavailable',
    'تعذّر تحميل الحساب': 'Could not load account',
    'الدفع غير متاح لهذا الحساب': 'Payment unavailable for this account',
    'الدفع غير متاح': 'Payment unavailable',
    'غير متاح': 'Unavailable',
    'متاح': 'Available',
    'مهام اليوم': 'Today\'s tasks',
    'عرض الكل': 'View all',
    'آخر العمليات': 'Recent transactions',
    'سجل المعاملات': 'Transaction history',
    'سجل العمليات': 'Transactions',
    'كل الحركات ما عدا الإيداع والسحب': 'All activity except deposits and withdrawals',
    'لا توجد معاملات في هذا التصنيف': 'No transactions in this category',
    'لا توجد عمليات مسجّلة بعد': 'No transactions yet',
    'ستظهر هنا الإيداعات والسحوبات ومكافآت المهام بعد تنفيذها.': 'Your activity will appear here after it is processed.',
    'مكافآت المهام': 'Task rewards',
    'استبدال جوائز': 'Reward redemptions',
    'أخرى': 'Other',
    'لا توجد مهام بعد': 'No tasks yet',
    'عندما يضيف الخادم مهام جديدة ستظهر هنا مع مكافأة كل مهمة.': 'New tasks will appear here with their rewards.',
    'صباح الخير': 'Good morning',
    'نهارك سعيد': 'Good afternoon',
    'مساء الخير': 'Good evening',
    'جاهز تجمع ماسات اليوم؟ لديك': 'Ready to collect diamonds today? You have',
    'مهام متاحة': 'available tasks',
    'مهمة متاحة': 'available task',
    'ما في مهام متاحة حاليًا. عُد لاحقًا أو حدّث الصفحة.': 'No tasks available right now. Check back later or refresh.',
    'تعذّر جلب مهام اليوم حاليًا.': 'Could not load today\'s tasks.',
    'إخفاء الرصيد': 'Hide balance',
    'إظهار الرصيد': 'Show balance',
    'أنجز المهام المتاحة واحصل على ماسات. المكافأة تُضاف فقط بعد اعتماد المهمة من الخادم.': 'Complete available tasks and earn diamonds. Rewards are added only after server approval.',
    'الكل': 'All',
    'متاحة': 'Available',
    'مراجعة': 'Review',
    'مكتملة': 'Completed',
    'قيد المراجعة': 'Under review',
    'غير مقبولة': 'Rejected',
    'إنجاز المهمة': 'Complete task',
    'التفاصيل': 'Details',
    'لا توجد مهام في هذا القسم': 'No tasks in this section',
    'جرّب فلترًا آخر أو حدّث البيانات لاحقًا.': 'Try another filter or refresh later.',
    'نوع المهمة:': 'Task type:',
    'فيديو': 'Video',
    'دعوة': 'Invite',
    'مشاركة': 'Share',
    'مهمة يومية': 'Daily task',
    'الملف الشخصي': 'Profile',
    'تواصل اجتماعي': 'Social',
    'بدون مكافأة محددة': 'No reward specified',
    'تعذّر جلب المهام.': 'Could not load tasks.',
    'إعادة': 'Retry',
    'اجمع الماسات واستبدلها بجوائز. الاستبدال لا يكتمل إلا بعد تأكيد الخادم.': 'Collect diamonds and redeem rewards. Redemption completes only after server confirmation.',
    'رصيدك من الماسات · عرض': 'Your diamond balance · Demo',
    'الماسات تُضاف بعد اعتماد المهام. الاستبدال يتم من متجر الجوائز عندما يوفّره الخادم.': 'Diamonds are added after task approval. Redemptions open when the server enables the store.',
    'متجر الجوائز قيد التجهيز': 'Rewards store coming soon',
    'لم تُضف جوائز إلى الخادم بعد. عندما تتوفر ستظهر هنا مع تكلفة كل جائزة، والاستبدال يتم بعد تأكيد الخادم.': 'No rewards have been added yet. They will appear here with their cost once available.',
    'متجر الجوائز': 'Rewards store',
    'كيف تجمع الماسات؟': 'How to earn diamonds',
    'اختر مهمة متاحة': 'Pick an available task',
    'افتح تبويب المهام واقرأ شروط المهمة ومكافأتها.': 'Open Tasks and read the task terms and reward.',
    'أرسل المهمة للمراجعة': 'Submit the task for review',
    'بعد الإرسال تصبح حالتها «قيد المراجعة» ولا تُضاف المكافأة فورًا.': 'After submitting, it becomes Under review; the reward is not added immediately.',
    'استبدل عند الجاهزية': 'Redeem when ready',
    'عند اعتماد المهمة تُضاف الماسات، وعندها يمكنك اختيار جائزة من المتجر.': 'When approved, diamonds are added and you can choose a reward.',
    'جائزة': 'Reward',
    'بياناتك وسجل عملياتك وإعدادات البيانات على هذا الجهاز.': 'Your profile, activity, and data settings on this device.',
    'عضو منذ': 'Member since',
    'نشط': 'Active',
    'معاينة': 'Preview',
    'رصيد ل.س': 'SYP balance',
    'سحب قيد المراجعة': 'Pending withdrawals',
    'طلبات السحب': 'Withdrawal requests',
    'لا توجد طلبات سحب': 'No withdrawal requests',
    'عند إرسال طلب سحب سيظهر هنا مع حالته.': 'Your withdrawal requests will appear here with their status.',
    'إدارة البيانات': 'Data management',
    'متصل بالخادم': 'Connected to server',
    'بيانات عرض تجريبية': 'Demo data',
    'تصدير نسخة من بياناتي': 'Export my data',
    'ملف JSON بالبيانات المحمّلة من الخادم.': 'A JSON file of the data loaded from the server.',
    'سياسة البيانات': 'Data policy',
    'ما الذي يُحفظ وأين، وما يبقى على جهازك.': 'What is stored, where, and what stays on your device.',
    'تحديث البيانات': 'Refresh data',
    'آخر نسخة محفوظة:': 'Last saved copy:',
    'جلب أحدث نسخة من الخادم.': 'Fetch the latest data from the server.',
    'مسح البيانات المحلية': 'Clear local data',
    'يحذف النسخة المحفوظة والتفضيلات من هذا الجهاز فقط.': 'Deletes the saved copy and preferences on this device only.',
    'الإصدار': 'Version',
    'الإعدادات': 'Settings',
    'إشعار انضمام صديق': 'Friend join notification',
    'أرسل إشعارًا عند انضمام صديق عبر رابط الدعوة.': 'Notify me when a friend joins through my invite link.',
    'اللغة': 'Language',
    'العربية': 'Arabic',
    'جارٍ الحفظ...': 'Saving...',
    'تم حفظ الإعداد.': 'Setting saved.',
    'تعذّر حفظ الإعداد. حاول مرة أخرى.': 'Could not save the setting. Try again.',
    'إعدادات الحساب غير متاحة حاليًا: مسار الإعدادات غير مهيأ على الخادم.': 'Account settings are unavailable: the settings endpoint is not configured.',
    'عبر تيليجرام': 'via Telegram',
    'زائر المعاينة': 'Preview guest',
    'إغلاق': 'Close',
    'المبلغ': 'Amount',
    'طريقة السحب': 'Withdrawal method',
    'عنوان الاستلام': 'Payout address',
    'إرسال طلب السحب': 'Submit withdrawal request',
    'إرسال طلب الإيداع': 'Submit deposit request',
    'الرصيد المتاح': 'Available balance',
    'سيُحجز من رصيدك': 'Will be held from your balance',
    'اختر الباقة': 'Choose a package',
    'ستحصل على': 'You receive',
    'التكلفة بالنجوم': 'Cost in Stars',
    'رصيدك الحالي': 'Current balance',
    'ادفع 10 نجوم': 'Pay 10 Stars',
    'ادفع 20 نجوم': 'Pay 20 Stars',
    'ادفع 50 نجوم': 'Pay 50 Stars',
    'ادفع 100 نجوم': 'Pay 100 Stars',
    'جارٍ تجهيز الفاتورة...': 'Preparing invoice...',
    'طرق السحب غير متاحة': 'Withdrawal methods unavailable',
    'جارٍ تحميل الطرق...': 'Loading methods...',
    'تعذّر تحميل الطرق': 'Could not load methods',
    'لا توجد طرق متاحة': 'No methods available',
    'الطلب غير متاح': 'Request unavailable',
    'إعادة المحاولة': 'Try again',
    'لوحة الإدارة': 'Admin panel',
    'إدارة المستخدمين والمهام والطلبات': 'Manage users, tasks, and requests',
    'جارٍ تحميل طرق السحب النشطة...': 'Loading active withdrawal methods...',
    'لا توجد طرق سحب نشطة حاليًا. يمكنك إعادة المحاولة لاحقًا.': 'No active withdrawal methods right now. Try again later.',
    'اختر طريقة السحب.': 'Choose a withdrawal method.',
    'اختر المبلغ وطريقة الاستلام وأدخل العنوان.': 'Enter the amount, method, and payout address.',
    'الرصيد لا يُضاف إلا بعد التأكيد.': 'Balance is added only after confirmation.',
    'افتح التطبيق من تيليجرام': 'Open the app from Telegram',
    'تعذّر فتح التطبيق': 'Could not open the app',
    'افتح التطبيق من داخل تيليجرام': 'Open the app inside Telegram',
    'لازم تفتح الرابط من بوت تمنّها داخل تيليجرام حتى نتأكد من حسابك. ما منعرض أي أرقام بدون حساب موثّق.': 'Open the link from the Tamnha bot inside Telegram so we can verify your account. No balances are shown without a verified account.',
    'التطبيق يعمل فقط داخل تيليجرام. افتح الرابط من بوت تمنّها داخل التطبيق للمتابعة.': 'The app works only inside Telegram. Open the link from the Tamnha bot to continue.',
    'هذا الحساب موقوف': 'This account is suspended',
    'لا يمكن استخدام التطبيق بهذا الحساب حاليًا.': 'This account cannot use the app right now.',
    'الخدمة غير مهيأة بعد': 'Service not configured yet',
    'الخادم لم يكتمل إعداده. حاول لاحقًا أو أبلغ الدعم.': 'The server is not fully configured. Try later or contact support.',
    'طلبات كثيرة حاليًا': 'Too many requests',
    'تم تجاوز عدد الطلبات المسموح به. أعد المحاولة بعد قليل.': 'Too many requests. Try again shortly.',
    'تعذّر الاتصال بالخدمة': 'Could not connect to the service',
    'تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.': 'Check your connection and try again.',
    'السبب:': 'Reason:',
    'انتظر قليلًا': 'Please wait',
    'البيانات تجريبية': 'Demo data',
    'هذه معاينة تصميم فقط: البيانات تجريبية، ولم يتم إرسال أي طلب إلى الخادم.': 'Design preview only: demo data, no requests are sent to the server.',
    'وضع المعاينة يعرض بيانات تجريبية فقط ولا يرسل أي طلب.': 'Preview mode shows demo data only and sends no requests.',
    'عرض': 'Demo',
    'ماسة': 'Diamonds',
    'ماسات': 'diamonds',
    'الماسات': 'Diamonds',
    'نجمة': 'Star',
    'نجوم': 'Stars',
    'ل.س': 'SYP',
    'لا توجد معاملات مسجّلة بعد': 'No transactions yet',
    'ستظهر هنا مكافآت المهام واستبدال الجوائز وبقية الحركات بعد تنفيذها.': 'Task rewards, reward redemptions, and other activity will appear here once processed.',
    'ستظهر هنا مكافآت المهام واستبدال الجوائز بعد تنفيذها.': 'Task rewards and reward redemptions will appear here once processed.',
    'تعذّر جلب المعاملات.': 'Could not load transactions.',
    'جرّب تصنيفًا آخر أو حدّث البيانات.': 'Try another category or refresh the data.',
    'تصنيف المعاملات': 'Transaction categories',
    'عرض السجل الكامل': 'Open full history',
    'كل الحركات ما عدا الإيداع والسحب.': 'All activity except deposits and withdrawals.',
    'اختر لغة الواجهة': 'Choose the interface language',
    'وضع المعاينة': 'Preview mode',
    'البيانات تجريبية ولا تُرسل أي طلبات إلى الخادم.': 'Data is demo only and no requests are sent to the server.',
    'الوضع الحقيقي': 'Live mode',
    'تعذّر تحديث البيانات. نعرض آخر نسخة محفوظة': 'Could not refresh. Showing the last saved copy',
    'عملية': 'transaction',
    'عمليات': 'transactions',
    'طلب': 'request'
  };
  var EN_KEYS = Object.keys(EN_TEXT).sort(function (a, b) { return b.length - a.length; });
  var EN_RULES = [
    [/^([\d,]+) ماسة$/g, '$1 Diamonds'],
    [/^([\d,]+) ل\.س$/g, '$1 SYP'],
    [/^([\d,]+) عملية$/g, '$1 transactions'],
    [/^([\d,]+) طلب$/g, '$1 requests'],
    [/^([\d,]+) جوائز$/g, '$1 rewards'],
    [/^عضو منذ (.+)$/, 'Member since $1'],
    [/^آخر نسخة محفوظة: (.+)$/, 'Last saved copy: $1'],
    [/^عرض كل العمليات \((.+)\)$/, 'Show all transactions ($1)'],
    [/^ادفع ([\d,]+) نجوم$/, 'Pay $1 Stars'],
    [/^الحد الأدنى ([\d,]+) ل\.س$/, 'Minimum $1 SYP'],
    [/^الرصيد بعد الحجز$/, 'Balance after hold'],
    [/^السبب: (.+)$/, 'Reason: $1']
  ];
  function translateString(value) {
    if (state.lang !== 'en' || value === null || value === undefined) return value;
    var out = String(value);
    for (var i = 0; i < EN_KEYS.length; i++) {
      var k = EN_KEYS[i];
      if (out.indexOf(k) !== -1) out = out.split(k).join(EN_TEXT[k]);
    }
    for (var r = 0; r < EN_RULES.length; r++) {
      out = out.replace(EN_RULES[r][0], EN_RULES[r][1]);
    }
    return out;
  }
  function translateDom(root) {
    if (!root) return;
    var scope = root.nodeType === 9 ? root.body : root;
    if (!scope) return;
    var skipSel = 'script,style,noscript,svg,code,[data-no-i18n],#starSource';
    var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var p = node.parentElement;
        if (!p || p.closest(skipSel)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (n) {
      if (n.__i18nOrig === undefined) n.__i18nOrig = n.nodeValue;
      var next = state.lang === 'en' ? translateString(n.__i18nOrig) : n.__i18nOrig;
      if (next !== n.nodeValue) n.nodeValue = next;
    });
    var attrs = ['placeholder', 'aria-label', 'title'];
    scope.querySelectorAll('[placeholder],[aria-label],[title]').forEach(function (el) {
      if (el.closest(skipSel)) return;
      if (!el.__i18nOrigAttrs) el.__i18nOrigAttrs = {};
      attrs.forEach(function (a) {
        if (el.hasAttribute(a)) {
          if (el.__i18nOrigAttrs[a] === undefined) el.__i18nOrigAttrs[a] = el.getAttribute(a);
          var orig = el.__i18nOrigAttrs[a];
          var t = state.lang === 'en' ? translateString(orig) : orig;
          if (t !== el.getAttribute(a)) el.setAttribute(a, t);
        }
      });
    });
  }
  function applyDocumentLang() {
    var html = document.documentElement;
    if (!html) return;
    html.lang = state.lang === 'en' ? 'en' : 'ar';
    html.dir = state.lang === 'en' ? 'ltr' : 'rtl';
    document.title = state.lang === 'en' ? 'Tamnha' : 'تمنّها';
  }
  function setLang(lang) {
    state.lang = lang === 'en' ? 'en' : 'ar';
    savePrefs();
    applyDocumentLang();
    renderAll();
    if (state.sheet) renderSheet();
    setTimeout(layoutIndicator, 60);
  }
  // إيداع الماسات بنجوم تيليجرام: كل 100 ماسة = 10 نجوم (10 ماسات لكل نجمة).
  var DIAMOND_RATE = 10;
  var DIAMOND_PACKS = [100, 200, 500, 1000];
  function asset(name) {
    var a = window.TAMNHA_ASSETS || {};
    return typeof a[name] === 'string' ? a[name] : '';
  }
  // أيقونة النجمة من الصورة المرفوعة (PNG مضمّنة base64) مع بديل SVG خطي إن لم تتوفر.
  function starImg(cls) {
    var src = asset('star');
    if (src) return '<img class="' + (cls || 'star-img') + '" src="' + esc(src) + '" alt="" aria-hidden="true" data-star="1" draggable="false">';
    return icon('star', cls || 'star-img');
  }
  function diamondStars(d) { return Math.round(Number(d) / DIAMOND_RATE); }
  function diamondPackFor(d) {
    var n = Number(d);
    return DIAMOND_PACKS.indexOf(n) !== -1 ? n : null;
  }
  function starPayLabel() {
    var d = diamondPackFor(state.starPack) || DIAMOND_PACKS[0];
    return 'ادفع ' + fmtNum(diamondStars(d)) + ' نجوم';
  }
  // الماسات والأعداد: صحيحة فقط مع فواصل آلاف.
  function fmtInt(n) {
    if (n === null || n === undefined || n === '' || !isFinite(Number(n))) return '—';
    try {
      return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(Number(n)));
    } catch (e) { return String(Math.round(Number(n))); }
  }
  // مبالغ الليرة: دائمًا كسوران اثنان بالضبط مع فواصل آلاف (12500 → 12,500.00).
  function fmtSyp(n) {
    if (n === null || n === undefined || n === '' || !isFinite(Number(n))) return '—';
    try {
      return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
    } catch (e) { return Number(n).toFixed(2); }
  }
  function fmtNum(n) { return fmtInt(n); }
  function parseAmountInput(raw) {
    var s = String(raw === null || raw === undefined ? '' : raw).trim();
    s = s.replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
    s = s.replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); });
    s = s.replace(/[,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    var n = Number(s);
    if (!isFinite(n) || n <= 0 || n > 100000000) return null;
    return Math.round(n * 100) / 100;
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('ar-SY-u-nu-latn', { day: 'numeric', month: 'short' }).format(d);
    } catch (e) { return ''; }
  }
  function fmtDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('ar-SY-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
    } catch (e) { return ''; }
  }
  function greeting() {
    var h = new Date().getHours();
    if (h < 12) return 'صباح الخير';
    if (h < 17) return 'نهارك سعيد';
    return 'مساء الخير';
  }
  function safeUrl(u) {
    if (!u) return null;
    try {
      var url = new URL(u, window.location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) { /* رابط غير صالح */ }
    return null;
  }
  function safePhoto(u) {
    if (!u) return null;
    try {
      var url = new URL(u, window.location.href);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch (e) { /* صورة غير صالحة */ }
    return null;
  }
  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function lsDel(key) {
    try { localStorage.removeItem(key); } catch (e) { /* تجاهل */ }
  }
  function readPrefs() {
    var p = lsGet(LS_PREF, {});
    if (p && typeof p === 'object') {
      state.balanceHidden = Boolean(p.balanceHidden);
      state.lang = p.lang === 'en' ? 'en' : 'ar';
    }
  }
  function savePrefs() {
    lsSet(LS_PREF, { balanceHidden: state.balanceHidden, lang: state.lang });
    lsSet(LS_LANG, state.lang);
  }
  function applyNotificationRead() {
    if (!Array.isArray(state.notifications)) return;
    var read = lsGet(LS_READ, []);
    if (!Array.isArray(read)) read = [];
    state.notifications.forEach(function (n) {
      if (read.indexOf(n.id) !== -1) n.unread = false;
    });
  }
  function unreadCount() {
    if (!Array.isArray(state.notifications)) return 0;
    return state.notifications.filter(function (n) { return n.unread; }).length;
  }
  function isRestricted() {
    return Boolean(state.profile && state.profile.status === 'restricted');
  }
  function currentTelegramId() {
    var u = B.getTelegramUser();
    return u && u.id ? String(u.id) : null;
  }
  function readCache() {
    var id = currentTelegramId();
    if (!id) return null;
    var c = lsGet(LS_CACHE, null);
    if (!c || typeof c !== 'object' || !c.snapshot || !c.snapshot.profile) return null;
    if (String(c.telegramId || '') !== id) return null;
    return c;
  }
  function saveCache() {
    if (state.isPreview || !state.profile) return;
    var id = currentTelegramId() || (state.profile.telegramId ? String(state.profile.telegramId) : null);
    if (!id) return;
    lsSet(LS_CACHE, {
      telegramId: id,
      savedAt: Date.now(),
      snapshot: {
        profile: state.profile,
        tasks: state.tasks,
        rewards: state.rewards,
        withdrawMethods: state.withdrawMethods,
        transactions: state.transactions,
        withdrawals: state.withdrawals,
        notifications: state.notifications
      }
    });
  }

  /* ================= مهام: تسميات ومكافآت ================= */
  function statusInfo(status) {
    switch (status) {
      case 'pending': return { label: 'قيد المراجعة', cls: 'pending', icon: 'clock' };
      case 'approved': return { label: 'مكتملة', cls: 'approved', icon: 'check' };
      case 'rejected': return { label: 'غير مقبولة', cls: 'rejected', icon: 'x-circle' };
      default: return { label: 'متاحة', cls: 'available', icon: 'sparkles' };
    }
  }
  function statusPill(status) {
    var s = statusInfo(status);
    return '<span class="status-pill ' + s.cls + '">' + icon(s.icon, 'icon-sm') + '<span>' + s.label + '</span></span>';
  }
  function taskRewardHtml(t) {
    if (t.rewardDiamonds && t.rewardDiamonds > 0) {
      return '<span class="task-reward">' + icon('gem') + '<span dir="ltr">+' + fmtNum(t.rewardDiamonds) + '</span></span>';
    }
    if (t.rewardGems && t.rewardGems > 0) {
      return '<span class="task-reward">' + icon('gem') + '<span dir="ltr">+' + fmtNum(t.rewardGems) + '</span></span>';
    }
    if (t.rewardSyp && t.rewardSyp > 0) {
      return '<span class="task-reward"><span dir="ltr">+' + fmtSyp(t.rewardSyp) + '</span><span>ل.س</span></span>';
    }
    return '';
  }
  function taskRewardLabel(t) {
    if (t.rewardDiamonds && t.rewardDiamonds > 0) return fmtNum(t.rewardDiamonds) + ' ماسة';
    if (t.rewardGems && t.rewardGems > 0) return fmtNum(t.rewardGems) + ' ماسة';
    if (t.rewardSyp && t.rewardSyp > 0) return fmtSyp(t.rewardSyp) + ' ل.س';
    return 'بدون مكافأة محددة';
  }
  function availableCount() {
    return state.tasks.filter(function (t) { return t.status === 'available' && t.active !== false; }).length;
  }
  function countByStatus(status) {
    return state.tasks.filter(function (t) { return t.status === status; }).length;
  }
  function sortedTasks() {
    var order = { available: 0, pending: 1, approved: 2, rejected: 3 };
    return state.tasks.slice().sort(function (a, b) {
      return (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
    });
  }
  function kindLabel(kind) {
    switch (String(kind || '').toLowerCase()) {
      case 'video': return 'فيديو';
      case 'invite': return 'دعوة';
      case 'share': return 'مشاركة';
      case 'daily': return 'مهمة يومية';
      case 'profile': return 'الملف الشخصي';
      case 'social': return 'تواصل اجتماعي';
      default: return '';
    }
  }

  /* ================= تحميل البيانات ================= */
  var adminBootstrapped = false;
  function bootstrapAdmin() {
    if (adminBootstrapped || state.isPreview) return;
    if (!window.TamnhaAdmin || typeof window.TamnhaAdmin.bootstrap !== 'function') return;
    adminBootstrapped = true;
    window.TamnhaAdmin.bootstrap({
      apiBase: (window.TamnhaBridge && window.TamnhaBridge.config && window.TamnhaBridge.config.apiBase) || window.TAMNHA_API_BASE || '',
      getInitData: function () {
        var tg = window.Telegram && window.Telegram.WebApp;
        return tg ? tg.initData : '';
      }
    }).then(function (isAdmin) {
      if (!isAdmin) return;
      var acc = document.getElementById('view-account');
      if (acc) {
        window.TamnhaAdmin.mountEntry(acc);
        if (state.lang === 'en') translateDom(acc);
      }
    }).catch(function () {});
  }
  function applySnapshot(snap) {
    if (!snap) return;
    if (snap.profile) state.profile = snap.profile;
    if (Array.isArray(snap.tasks)) state.tasks = snap.tasks;
    if (snap.rewards !== undefined) state.rewards = snap.rewards;
    if (snap.withdrawMethods !== undefined) state.withdrawMethods = snap.withdrawMethods;
    if (Array.isArray(snap.transactions)) state.transactions = snap.transactions;
    if (Array.isArray(snap.withdrawals)) state.withdrawals = snap.withdrawals;
    if (snap.notifications !== undefined) state.notifications = snap.notifications;
    applyNotificationRead();
  }

  async function loadData() {
    if (state.loading) return;
    state.loading = true;
    var profileLoaded = false;
    if (state.status !== 'ready') {
      state.status = 'loading';
      renderAll();
    }
    try {
      var res = await B.loadAll();
      var errs = res.errors || {};
      var snap = res.snapshot || {};

      if (errs.profile) {
        var pe = errs.profile;
        if (pe.code === 'unauthorized') {
          state.loading = false;
          showGate({ type: 'unauthorized' });
          return;
        }
        if (pe.code === 'banned') {
          state.loading = false;
          showGate({ type: 'banned', reason: (pe.extra && pe.extra.reason) || '' });
          return;
        }
        if (pe.code === 'not_configured') {
          state.loading = false;
          showGate({ type: 'not_configured', message: pe.message });
          return;
        }
        if (pe.code === 'rate_limited') {
          state.loading = false;
          showGate({ type: 'rate_limited', retryAfter: (pe.extra && pe.extra.retryAfter) || 60 });
          return;
        }
        // فشل اتصال/خادم: إن وُجدت نسخة محفوظة نعرضها بوضوح كنسخة غير محدثة
        if (state.profile) {
          state.errors = errs;
          state.staleAt = state.staleAt || Date.now();
          state.status = 'ready';
          state.loading = false;
          renderAll();
          return;
        }
        state.loading = false;
        showGate({ type: 'error', message: pe.message });
        return;
      }

      if (snap.profile) {
        if (snap.profile.status === 'banned') {
          state.loading = false;
          showGate({ type: 'banned', reason: snap.profile.statusReason || '' });
          return;
        }
        state.profile = snap.profile;
        profileLoaded = true;
      }
      if (Array.isArray(snap.tasks)) state.tasks = snap.tasks;
      if (snap.rewards !== undefined) state.rewards = snap.rewards;
      if (snap.withdrawMethods !== undefined) state.withdrawMethods = snap.withdrawMethods;
      if (Array.isArray(snap.transactions)) state.transactions = snap.transactions;
      if (Array.isArray(snap.withdrawals)) state.withdrawals = snap.withdrawals;
      if (snap.notifications !== undefined) state.notifications = snap.notifications;
      applyNotificationRead();
      state.errors = errs;
      state.staleAt = null;
      state.status = 'ready';
      hideGate();
      saveCache();
    } catch (e) {
      if (state.profile) {
        state.staleAt = state.staleAt || Date.now();
        state.errors = { profile: B.toErrorInfo(e) };
        state.status = 'ready';
      } else {
        state.loading = false;
        showGate({ type: 'error', message: (e && e.message) || 'تعذّر تحميل البيانات.' });
        return;
      }
    }
    state.loading = false;
    renderAll();
    if (profileLoaded) bootstrapAdmin();
  }

  async function fetchWithdrawMethods() {
    if (state.isPreview || state.withdrawMethodsLoading) return;
    state.withdrawMethodsLoading = true;
    if (state.sheet && state.sheet.type === 'withdraw') renderSheet();
    try {
      var list = await B.loadWithdrawMethods();
      state.withdrawMethods = Array.isArray(list) ? list : [];
      state.errors.withdrawMethods = null;
      saveCache();
    } catch (e) {
      state.errors.withdrawMethods = B.toErrorInfo(e);
    } finally {
      state.withdrawMethodsLoading = false;
      if (state.sheet && state.sheet.type === 'withdraw') renderSheet();
      else renderAll();
    }
  }
  async function refreshQuiet(keys) {
    if (state.isPreview || !Array.isArray(keys)) return;
    var jobs = {};
    if (keys.indexOf('profile') !== -1) jobs.profile = B.loadProfile();
    if (keys.indexOf('tasks') !== -1) jobs.tasks = B.loadTasks();
    if (keys.indexOf('transactions') !== -1) jobs.transactions = B.loadTransactions();
    if (keys.indexOf('withdrawals') !== -1) jobs.withdrawals = B.loadWithdrawals();
    if (keys.indexOf('withdrawMethods') !== -1) jobs.withdrawMethods = B.loadWithdrawMethods();
    var names = Object.keys(jobs);
    var settled = await Promise.allSettled(names.map(function (k) { return jobs[k]; }));
    var changed = false;
    settled.forEach(function (s, i) {
      if (s.status === 'fulfilled') {
        var k = names[i];
        if (k === 'profile' && s.value) state.profile = s.value;
        else if (k === 'withdrawMethods') state.withdrawMethods = Array.isArray(s.value) ? s.value : [];
        else state[k] = s.value;
        state.errors[k] = null;
        changed = true;
      } else if (names[i] === 'withdrawMethods') {
        state.errors.withdrawMethods = B.toErrorInfo(s.reason);
        changed = true;
      }
    });
    if (changed) {
      saveCache();
      if (!state.sheet) renderAll();
    }
  }

  /* ================= بوابة الحجب ================= */
  function showGate(gate) {
    state.gate = gate;
    state.status = 'ready';
    state.loading = false;
    closeSheet(true);
    renderGate();
    var nav = $('nav');
    if (nav) nav.classList.add('away');
    if (gate.type === 'rate_limited') {
      startRateLimit({ extra: { retryAfter: gate.retryAfter || 60 } });
    }
    updateBackButton();
  }
  function hideGate() {
    state.gate = null;
    var gate = $('gate');
    if (gate) { gate.hidden = true; gate.innerHTML = ''; }
    var nav = $('nav');
    if (nav) nav.classList.remove('away');
    updateBackButton();
  }
  function renderGate() {
    var el = $('gate');
    if (!el) return;
    if (!state.gate) { el.hidden = true; el.innerHTML = ''; return; }
    var g = state.gate;
    var ico = 'lock';
    var cls = '';
    var title = 'تعذّر فتح التطبيق';
    var text = '';
    var reason = '';
    if (g.type === 'telegram_required') {
      ico = 'lock';
      title = 'افتح التطبيق من تيليجرام';
      text = 'التطبيق يعمل فقط داخل تيليجرام. افتح الرابط من بوت تمنّها داخل التطبيق للمتابعة.';
    } else if (g.type === 'unauthorized') {
      ico = 'lock';
      title = 'افتح التطبيق من داخل تيليجرام';
      text = 'لازم تفتح الرابط من بوت تمنّها داخل تيليجرام حتى نتأكد من حسابك. ما منعرض أي أرقام بدون حساب موثّق.';
    } else if (g.type === 'banned') {
      ico = 'alert'; cls = 'danger';
      title = 'هذا الحساب موقوف';
      text = 'لا يمكن استخدام التطبيق بهذا الحساب حاليًا.';
      if (g.reason) reason = g.reason;
    } else if (g.type === 'not_configured') {
      ico = 'settings';
      title = 'الخدمة غير مهيأة بعد';
      text = g.message || 'الخادم لم يكتمل إعداده. حاول لاحقًا أو أبلغ الدعم.';
    } else if (g.type === 'rate_limited') {
      ico = 'clock';
      title = 'طلبات كثيرة حاليًا';
      text = 'تم تجاوز عدد الطلبات المسموح به. أعد المحاولة بعد قليل.';
    } else {
      ico = 'alert';
      title = 'تعذّر الاتصال بالخدمة';
      text = g.message || 'تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.';
    }
    var isTgRequired = g.type === 'telegram_required';
    var retryAttrs = ' id="gateRetry"';
    var retryText = 'إعادة المحاولة';
    if (g.type === 'rate_limited') {
      retryAttrs += ' disabled';
      retryText = 'انتظر قليلًا';
    }
    el.innerHTML =
      '<span class="gate-ico ' + cls + '">' + icon(ico, 'icon-lg') + '</span>' +
      '<h2>' + esc(title) + '</h2>' +
      '<p id="gateRateText">' + esc(text) + '</p>' +
      (reason ? '<p style="color:#333;margin-top:6px">السبب: ' + esc(reason) + '</p>' : '') +
      (isTgRequired ? '' : '<button class="btn dark block" type="button" data-action="retry-load"' + retryAttrs + ' style="margin-top:20px;min-width:160px">' + retryText + '</button>');
    el.hidden = false;
    translateDom(el);
  }

  /* ================= الرئيسية ================= */
  function skeletonHome() {
    return '<div class="hello">' +
      '<div class="skeleton" style="width:42%;height:20px"></div>' +
      '<div class="skeleton sk-line" style="width:68%;height:11px"></div>' +
      '</div>' +
      '<div class="skeleton sk-card"></div>' +
      '<div class="sec-head"><div class="skeleton" style="width:120px;height:18px"></div><div class="skeleton" style="width:56px;height:12px"></div></div>' +
      '<div class="tasks"><div class="skeleton sk-task"></div><div class="skeleton sk-task"></div><div class="skeleton sk-task"></div></div>';
  }

  function renderHome() {
    var el = $('view-home');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonHome(); return; }

    var p = state.profile || {};
    var avail = availableCount();
    var hidden = state.balanceHidden;
    var balanceText = p.balanceSyp === null || p.balanceSyp === undefined ? '—' : fmtSyp(p.balanceSyp);
    if (hidden && balanceText !== '—') balanceText = '••••••';
    var diamondText = p.diamonds === null || p.diamonds === undefined ? '—' : fmtNum(p.diamonds);
    var greetLine;
    if (state.errors.tasks) {
      greetLine = 'تعذّر جلب مهام اليوم حاليًا.';
    } else if (avail > 0) {
      greetLine = 'جاهز تجمع ماسات اليوم؟ لديك <b>' + fmtNum(avail) + '</b> ' + (avail === 1 ? 'مهمة متاحة' : 'مهام متاحة');
    } else {
      greetLine = 'ما في مهام متاحة حاليًا. عُد لاحقًا أو حدّث الصفحة.';
    }
    var canMoney = Boolean(state.profile) && !isRestricted();
    var moneyDisabled = canMoney ? '' : ' disabled';

    var card =
      '<section class="balance-card" aria-label="بطاقة الرصيد">' +
        '<svg class="card-watermark" aria-hidden="true"><use href="#i-gem-line"/></svg>' +
        '<div class="card-top">' +
          '<span class="card-label-wrap"><span class="card-label">رصيدك</span>' + (state.isPreview ? '<span class="card-demo">تجريبي</span>' : '') + '</span>' +
          '<button class="eye-btn' + (hidden ? ' hidden' : '') + '" id="eyeBtn" type="button" data-action="toggle-eye" aria-label="' + (hidden ? 'إظهار الرصيد' : 'إخفاء الرصيد') + '" aria-pressed="' + (hidden ? 'true' : 'false') + '">' +
            '<svg class="on"><use href="#i-eye"/></svg><svg class="off"><use href="#i-eye-off"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="amount">' +
          '<span class="amount-num' + (hidden ? ' masked' : '') + '" id="balanceNum">' + esc(balanceText) + '</span>' +
          '<span class="amount-cur">SYP</span>' +
        '</div>' +
        '<button class="diamond-bar" type="button" data-action="tab" data-tab="rewards">' +
          '<span class="gem-tile">' + icon('gem') + '</span>' +
          '<span class="gem-info"><span class="gem-label">رصيد الماسات</span><span class="gem-value"><b>' + esc(diamondText) + '</b><span>ماسة</span></span></span>' +
          '<span class="gem-more">' + icon('chev-left') + '</span>' +
        '</button>' +
        '<div class="card-actions">' +
          '<button class="btn primary primary-card" type="button" data-action="open-deposit"' + moneyDisabled + '>' + icon('deposit') + '<span>إيداع</span></button>' +
          '<button class="btn ghost ghost-card" type="button" data-action="open-withdraw"' + moneyDisabled + '>' + icon('withdraw') + '<span>سحب</span></button>' +
        '</div>' +
      '</section>';

    var tasksHtml = '';
    if (state.errors.tasks) {
      tasksHtml = '<div class="notice">' + icon('alert') + '<span>' + esc(state.errors.tasks.message || 'تعذّر جلب المهام.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!state.tasks.length) {
      tasksHtml = '<div class="empty"><span class="empty-ico">' + icon('tasks') + '</span><h3>لا توجد مهام بعد</h3><p>عندما يضيف الخادم مهام جديدة ستظهر هنا مع مكافأة كل مهمة.</p></div>';
    } else {
      var homeTasks = sortedTasks().slice(0, 3);
      tasksHtml = '<div class="tasks">' + homeTasks.map(function (t) {
        var done = t.status === 'approved';
        var sub = t.status === 'available' ? (t.description || 'مهمة متاحة') : statusInfo(t.status).label + (t.note ? ' — ' + t.note : '');
        var right = t.status === 'available' ? taskRewardHtml(t) : statusPill(t.status);
        return '<button class="task' + (done ? ' done' : '') + '" type="button" data-action="open-task" data-id="' + esc(t.id) + '">' +
          '<span class="task-ico' + (done || t.status === 'rejected' ? ' gray' : '') + '">' + icon(t.icon || 'tasks') + '</span>' +
          '<span class="task-txt"><span class="task-title">' + esc(t.title) + '</span><span class="task-sub">' + esc(sub) + '</span></span>' +
          (done ? '<span class="task-reward">' + taskRewardHtml(t) + '</span>' : right) +
          (done ? '<span class="task-check">' + icon('check') + '</span>' : '') +
        '</button>';
      }).join('') + '</div>';
    }

    var txHtml = '';
    var recentAll = logTransactions();
    if (recentAll.length) {
      var recent = recentAll.slice(0, 2);
      txHtml = '<div class="sec-head"><div class="sec-title"><h2>آخر العمليات</h2></div>' +
        '<button class="link" type="button" data-action="tab" data-tab="account"><span>عرض الكل</span>' + icon('chev-left') + '</button></div>' +
        '<div class="section-card tx-list">' + recent.map(txRow).join('') + '</div>';
    }

    el.innerHTML =
      '<header class="hello"><h1>' + esc(greeting()) + '</h1><p>' + greetLine + '</p></header>' +
      card +
      starCtaHtml() +
      '<div class="sec-head">' +
        '<div class="sec-title"><h2>مهام اليوم</h2>' + (avail ? '<span class="chip">' + fmtNum(avail) + ' متاحة</span>' : '') + '</div>' +
        '<button class="link" type="button" data-action="tab" data-tab="tasks"><span>عرض الكل</span>' + icon('chev-left') + '</button>' +
      '</div>' +
      tasksHtml +
      txHtml;
    translateDom(el);
  }

  function txRow(t) {
    var ico = 'receipt';
    var cls = '';
    if (t.kind === 'deposit') { ico = 'deposit'; }
    else if (t.kind === 'diamond_deposit') { ico = 'gem'; }
    else if (t.kind === 'withdraw') { ico = 'withdraw'; cls = 'out'; }
    else if (t.kind === 'task') { ico = 'gem'; }
    else if (t.kind === 'reward') { ico = 'gift'; cls = 'warn'; }
    var amount = '';
    if (t.amountDiamonds !== null && t.amountDiamonds !== undefined) {
      var dSign = t.amountDiamonds > 0 ? '+' : '';
      amount = '<span class="tx-amount ' + (t.amountDiamonds > 0 ? 'pos' : 'neg') + '"><span class="gem">' + icon('gem') + '<span dir="ltr">' + dSign + fmtNum(t.amountDiamonds) + '</span></span><small>ماسة</small></span>';
    } else if (t.amountSyp !== null && t.amountSyp !== undefined) {
      var sSign = t.amountSyp > 0 ? '+' : '';
      amount = '<span class="tx-amount ' + (t.amountSyp > 0 ? 'pos' : 'neg') + '"><span dir="ltr">' + sSign + fmtSyp(t.amountSyp) + '</span><small>ل.س</small></span>';
    }
    return '<div class="tx">' +
      '<span class="tx-ico ' + cls + '">' + icon(ico) + '</span>' +
      '<div class="tx-txt"><div class="tx-title">' + esc(t.title || 'حركة') + '</div><div class="tx-sub">' + esc(fmtDate(t.createdAt) || '—') + (t.ref ? ' · ' + esc(t.ref) : '') + '</div></div>' +
      amount +
    '</div>';
  }

  /* ================= المهام ================= */
  function skeletonList() {
    return '<div class="page-head"><div class="skeleton" style="width:38%;height:24px"></div><div class="skeleton sk-line" style="width:72%;height:11px"></div></div>' +
      '<div class="skeleton" style="height:70px;border-radius:22px;margin-top:14px"></div>' +
      '<div class="task-list"><div class="skeleton" style="height:122px;border-radius:24px"></div><div class="skeleton" style="height:122px;border-radius:24px"></div><div class="skeleton" style="height:122px;border-radius:24px"></div></div>';
  }

  function renderTasks() {
    var el = $('view-tasks');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonList(); return; }

    var counts = {
      all: state.tasks.length,
      available: countByStatus('available'),
      pending: countByStatus('pending'),
      approved: countByStatus('approved')
    };
    var filters = [
      { id: 'all', label: 'الكل' },
      { id: 'available', label: 'متاحة' },
      { id: 'pending', label: 'مراجعة' },
      { id: 'approved', label: 'مكتملة' }
    ];
    var filtered = state.tasks.filter(function (t) {
      if (state.filter === 'all') return true;
      return t.status === state.filter;
    });
    if (state.filter === 'available') {
      filtered = filtered.filter(function (t) { return t.active !== false; });
    }
    filtered = filtered.slice().sort(function (a, b) {
      var order = { available: 0, pending: 1, approved: 2, rejected: 3 };
      return (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
    });

    var listHtml;
    if (state.errors.tasks) {
      listHtml = '<div class="notice">' + icon('alert') + '<span>' + esc(state.errors.tasks.message || 'تعذّر جلب المهام.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!filtered.length) {
      listHtml = '<div class="empty"><span class="empty-ico">' + icon('tasks') + '</span><h3>لا توجد مهام في هذا القسم</h3><p>جرّب فلترًا آخر أو حدّث البيانات لاحقًا.</p></div>';
    } else {
      listHtml = '<div class="task-list">' + filtered.map(function (t) {
        var s = statusInfo(t.status);
        var k = kindLabel(t.kind);
        var sub = t.description || (k ? 'نوع المهمة: ' + k : 'مهمة');
        var actionLabel = t.status === 'available' ? 'إنجاز المهمة' : 'التفاصيل';
        var actionCls = t.status === 'available' ? 'dark' : 'light';
        return '<article class="task-card ' + s.cls + '" data-task-id="' + esc(t.id) + '">' +
          '<div class="task-card-top">' +
            '<span class="task-ico' + (t.status === 'approved' || t.status === 'rejected' ? ' gray' : '') + '">' + icon(t.icon || 'tasks') + '</span>' +
            '<div class="task-txt"><div class="task-title">' + esc(t.title) + '</div><p class="task-sub">' + esc(sub) + '</p></div>' +
            taskRewardHtml(t) +
          '</div>' +
          '<div class="task-card-foot">' +
            statusPill(t.status) +
            '<button class="btn small ' + actionCls + '" type="button" data-action="open-task" data-id="' + esc(t.id) + '">' + esc(actionLabel) + '</button>' +
          '</div>' +
        '</article>';
      }).join('') + '</div>';
    }

    el.innerHTML =
      '<header class="page-head"><h1>المهام</h1><p>أنجز المهام المتاحة واحصل على ماسات. المكافأة تُضاف فقط بعد اعتماد المهمة من الخادم.</p></header>' +
      '<div class="stats-row">' +
        '<div class="stat"><b>' + fmtNum(counts.available) + '</b><span>متاحة</span></div>' +
        '<div class="stat"><b>' + fmtNum(counts.pending) + '</b><span>قيد المراجعة</span></div>' +
        '<div class="stat"><b>' + fmtNum(counts.approved) + '</b><span>مكتملة</span></div>' +
      '</div>' +
      '<div class="seg" role="tablist" aria-label="فلتر المهام">' + filters.map(function (f) {
        return '<button type="button" role="tab" aria-selected="' + (state.filter === f.id ? 'true' : 'false') + '" class="' + (state.filter === f.id ? 'active' : '') + '" data-action="set-filter" data-filter="' + f.id + '">' +
          esc(f.label) + (counts[f.id] ? '<span class="count">' + fmtNum(counts[f.id]) + '</span>' : '') + '</button>';
      }).join('') + '</div>' +
      listHtml;
    translateDom(el);
  }

  /* ================= الجوائز ================= */
  function renderRewards() {
    var el = $('view-rewards');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonList(); return; }
    var p = state.profile || {};
    var diamondText = p.diamonds === null || p.diamonds === undefined ? '—' : fmtNum(p.diamonds);
    var catalog;
    if (state.errors.rewards) {
      catalog = '<div class="notice">' + icon('alert') + '<span>' + esc(state.errors.rewards.message || 'تعذّر جلب الجوائز.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!Array.isArray(state.rewards) || !state.rewards.length) {
      catalog = '<div class="empty"><span class="empty-ico">' + icon('gift') + '</span><h3>متجر الجوائز قيد التجهيز</h3><p>لم تُضف جوائز إلى الخادم بعد. عندما تتوفر ستظهر هنا مع تكلفة كل جائزة، والاستبدال يتم بعد تأكيد الخادم.</p></div>';
    } else {
      catalog = '<div class="reward-grid">' + state.rewards.map(function (r) {
        return '<button class="reward-card' + (r.available ? '' : ' disabled') + '" type="button" data-action="open-reward" data-id="' + esc(r.id) + '">' +
          (state.isPreview ? '<span class="demo-tag">عرض</span>' : '') +
          '<span class="reward-ico">' + icon(r.icon || 'gift') + '</span>' +
          '<h3>' + esc(r.title) + '</h3>' +
          '<p>' + esc(r.description || '') + '</p>' +
          '<span class="reward-cost">' + icon('gem') + '<span dir="ltr">' + fmtNum(r.cost) + '</span><span>ماسة</span></span>' +
        '</button>';
      }).join('') + '</div>';
    }
    el.innerHTML =
      '<header class="page-head"><h1>الجوائز</h1><p>اجمع الماسات واستبدلها بجوائز. الاستبدال لا يكتمل إلا بعد تأكيد الخادم.</p></header>' +
      '<section class="diamonds-hero" aria-label="رصيد الماسات">' +
        '<svg class="gem-line-bg" aria-hidden="true"><use href="#i-gem-line"/></svg>' +
        '<div class="dh-label">رصيدك من الماسات' + (state.isPreview ? ' · عرض' : '') + '</div>' +
        '<div class="dh-value"><b>' + esc(diamondText) + '</b><span>ماسة</span></div>' +
        '<p class="dh-note">الماسات تُضاف بعد اعتماد المهام. الاستبدال يتم من متجر الجوائز عندما يوفّره الخادم.</p>' +
      '</section>' +
      starCtaHtml() +
      '<div class="sec-head"><div class="sec-title"><h2>متجر الجوائز</h2>' + (Array.isArray(state.rewards) && state.rewards.length ? '<span class="chip">' + fmtNum(state.rewards.length) + ' جوائز</span>' : '') + '</div></div>' +
      catalog +
      '<div class="sec-head"><div class="sec-title"><h2>كيف تجمع الماسات؟</h2></div></div>' +
      '<div class="steps">' +
        '<div class="step"><span class="step-num">1</span><div><b>اختر مهمة متاحة</b><span>افتح تبويب المهام واقرأ شروط المهمة ومكافأتها.</span></div></div>' +
        '<div class="step"><span class="step-num">2</span><div><b>أرسل المهمة للمراجعة</b><span>بعد الإرسال تصبح حالتها «قيد المراجعة» ولا تُضاف المكافأة فورًا.</span></div></div>' +
        '<div class="step"><span class="step-num">3</span><div><b>استبدل عند الجاهزية</b><span>عند اعتماد المهمة تُضاف الماسات، وعندها يمكنك اختيار جائزة من المتجر.</span></div></div>' +
      '</div>';
    translateDom(el);
  }

  /* ================= الحساب ================= */
  function displayName() {
    if (state.isPreview) return 'زائر المعاينة';
    var p = state.profile || {};
    var n = ((p.firstName || '') + ' ' + (p.lastName || '')).trim();
    if (n) return n;
    if (p.username) return '@' + p.username;
    return 'حسابي';
  }
  function avatarInitial() {
    var p = state.profile || {};
    var s = (p.firstName || p.username || 'ت').trim();
    return s ? s.charAt(0) : 'ت';
  }
  function methodNameFor(w) {
    if (w.methodName && w.methodName !== 'طلب سحب') return w.methodName;
    var list = Array.isArray(state.withdrawMethods) ? state.withdrawMethods : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === w.methodId) return list[i].name;
    }
    return 'طلب سحب';
  }
  function withdrawalRow(w) {
    var s = statusInfo(w.status);
    return '<div class="tx">' +
      '<span class="tx-ico out">' + icon('withdraw') + '</span>' +
      '<div class="tx-txt"><div class="tx-title">' + esc(methodNameFor(w)) + ' · ' + esc(fmtSyp(w.amountSyp)) + ' ل.س</div>' +
      '<div class="tx-sub">' + esc(fmtDate(w.createdAt) || '—') + (w.address ? ' · ' + esc(w.address) : '') + '</div></div>' +
      '<span class="status-pill ' + s.cls + '">' + icon(s.icon, 'icon-sm') + '<span>' + s.label + '</span></span>' +
    '</div>';
  }
  /* ================= سجل المعاملات ================= */
  function isMoneyKind(kind) {
    var k = String(kind || '').toLowerCase();
    return k === 'deposit' || k === 'withdraw' || k === 'withdrawal' || k === 'diamond_deposit' || k === 'diamonddeposit';
  }
  function logTransactions() {
    return (Array.isArray(state.transactions) ? state.transactions : []).filter(function (t) {
      return !isMoneyKind(t.kind);
    });
  }
  function txCategory(t) {
    var k = String(t.kind || '').toLowerCase();
    if (k === 'task') return 'tasks';
    if (k === 'reward') return 'rewards';
    return 'other';
  }
  function renderTransactions() {
    var el = $('view-transactions');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonList(); return; }
    var all = logTransactions();
    var counts = { all: all.length, tasks: 0, rewards: 0, other: 0 };
    all.forEach(function (t) { counts[txCategory(t)] += 1; });
    var filters = [
      { id: 'all', label: 'الكل' },
      { id: 'tasks', label: 'مكافآت المهام' },
      { id: 'rewards', label: 'استبدال جوائز' },
      { id: 'other', label: 'أخرى' }
    ];
    var active = counts[state.txFilter] === undefined ? 'all' : state.txFilter;
    var filtered = state.txFilter === 'all' ? all : all.filter(function (t) { return txCategory(t) === state.txFilter; });
    var listHtml;
    if (state.errors.transactions) {
      listHtml = '<div class="notice">' + icon('alert') + '<span>' + esc(state.errors.transactions.message || 'تعذّر جلب المعاملات.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!filtered.length) {
      listHtml = '<div class="empty"><span class="empty-ico">' + icon('receipt') + '</span><h3>' + (all.length ? 'لا توجد معاملات في هذا التصنيف' : 'لا توجد معاملات مسجّلة بعد') + '</h3><p>' + (all.length ? 'جرّب تصنيفًا آخر أو حدّث البيانات.' : 'ستظهر هنا مكافآت المهام واستبدال الجوائز وبقية الحركات بعد تنفيذها.') + '</p></div>';
    } else {
      listHtml = '<div class="section-card tx-list">' + filtered.map(txRow).join('') + '</div>';
    }
    el.innerHTML =
      '<header class="page-head"><h1>سجل المعاملات</h1><p>كل الحركات ما عدا الإيداع والسحب.</p></header>' +
      '<div class="seg" role="tablist" aria-label="تصنيف المعاملات">' + filters.map(function (f) {
        var on = active === f.id;
        return '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" class="' + (on ? 'active' : '') + '" data-action="set-tx-filter" data-filter="' + f.id + '">' +
          esc(f.label) + (counts[f.id] ? '<span class="count">' + fmtNum(counts[f.id]) + '</span>' : '') + '</button>';
      }).join('') + '</div>' +
      listHtml;
    translateDom(el);
  }
  function renderAccount() {
    var el = $('view-account');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonList(); return; }
    var p = state.profile || {};
    var photo = safePhoto(p.photoUrl);
    var avatarHtml = photo ? '<img src="' + esc(photo) + '" alt="" referrerpolicy="no-referrer" data-avatar-img>' : esc(avatarInitial());
    var usernameLine = p.username ? '@' + p.username : (state.isPreview ? '@tamnha_preview' : 'عبر تيليجرام');
    var memberSince = fmtDate(p.createdAt);
    var statusChip = state.isPreview ? '<span class="chip demo">معاينة</span>' : (isRestricted() ? '<span class="chip warn">قيد المراجعة</span>' : '<span class="chip success">نشط</span>');

    var logTx = logTransactions();
    var txList;
    if (state.errors.transactions) {
      txList = '<div class="notice" style="margin:6px 0 10px">' + icon('alert') + '<span>' + esc(state.errors.transactions.message || 'تعذّر جلب العمليات.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!logTx.length) {
      txList = '<div class="tx"><div class="tx-txt"><div class="tx-title muted">لا توجد معاملات مسجّلة بعد</div><div class="tx-sub">ستظهر هنا مكافآت المهام واستبدال الجوائز بعد تنفيذها.</div></div></div>';
    } else {
      var txs = state.expandTx ? logTx : logTx.slice(0, 5);
      txList = txs.map(txRow).join('') +
        (logTx.length > 5 ? '<button class="row-btn" type="button" data-action="toggle-tx"><span class="row-txt"><span class="row-title">' + (state.expandTx ? 'عرض أقل' : 'عرض كل العمليات (' + fmtNum(logTx.length) + ')') + '</span></span>' + icon(state.expandTx ? 'chev-down' : 'chev-left', 'row-arrow') + '</button>' : '');
    }

    var withdrawalsList;
    if (state.errors.withdrawals) {
      withdrawalsList = '<div class="notice" style="margin:6px 0 10px">' + icon('alert') + '<span>' + esc(state.errors.withdrawals.message || 'تعذّر جلب طلبات السحب.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!state.withdrawals.length) {
      withdrawalsList = '<div class="tx"><div class="tx-txt"><div class="tx-title muted">لا توجد طلبات سحب</div><div class="tx-sub">عند إرسال طلب سحب سيظهر هنا مع حالته.</div></div></div>';
    } else {
      withdrawalsList = state.withdrawals.slice(0, 4).map(withdrawalRow).join('');
    }

    var pendingWd = state.withdrawals.filter(function (w) { return w.status === 'pending'; }).length;
    var updatedAt = state.staleAt ? fmtDateTime(new Date(state.staleAt).toISOString()) : '';
    var dataMode = state.isPreview ? 'بيانات عرض تجريبية' : 'متصل بالخادم';
    var settingsAvailable = !state.isPreview && Boolean(B.isSettingsAvailable && B.isSettingsAvailable());
    var friendOn = Boolean(p.notifyFriendJoin);
    var friendDisabled = state.settingsSaving || !settingsAvailable || !state.profile || isRestricted();
    var friendNote = '';
    if (state.settingsError) {
      friendNote = '<div class="form-error setting-note" role="alert">' + esc(state.settingsError) + '</div>';
    } else if (!settingsAvailable) {
      friendNote = '<div class="hint setting-note">إعدادات الحساب غير متاحة حاليًا: مسار الإعدادات غير مهيأ على الخادم.</div>';
    }
    var settingsHtml =
      '<section class="section-card" id="settingsSection">' +
        '<div class="section-card-head"><h2>الإعدادات</h2></div>' +
        '<div class="setting-row">' +
          '<span class="row-ico">' + icon('bell') + '</span>' +
          '<span class="row-txt"><span class="row-title">إشعار انضمام صديق</span><span class="row-sub">أرسل إشعارًا عند انضمام صديق عبر رابط الدعوة.</span></span>' +
          '<button class="switch' + (friendOn ? ' on' : '') + '" type="button" role="switch" aria-checked="' + (friendOn ? 'true' : 'false') + '" aria-label="إشعار انضمام صديق" data-action="toggle-friend-notify"' + (friendDisabled ? ' disabled' : '') + '><span class="switch-knob" aria-hidden="true"></span></button>' +
        '</div>' +
        (friendNote || '') +
        '<div class="setting-row">' +
          '<span class="row-ico">' + icon('settings') + '</span>' +
          '<span class="row-txt"><span class="row-title">اللغة</span><span class="row-sub">اختر لغة الواجهة</span></span>' +
          '<span class="lang-switch" role="group" aria-label="اللغة">' +
            '<button type="button" class="lang-opt' + (state.lang === 'ar' ? ' active' : '') + '" data-action="set-lang" data-lang="ar" aria-pressed="' + (state.lang === 'ar' ? 'true' : 'false') + '">العربية</button>' +
            '<button type="button" class="lang-opt' + (state.lang === 'en' ? ' active' : '') + '" data-action="set-lang" data-lang="en" aria-pressed="' + (state.lang === 'en' ? 'true' : 'false') + '">English</button>' +
          '</span>' +
        '</div>' +
      '</section>';

    el.innerHTML =
      '<header class="page-head"><h1>حسابي</h1><p>بياناتك وسجل عملياتك وإعدادات البيانات على هذا الجهاز.</p></header>' +
      '<section class="profile-card">' +
        '<span class="profile-avatar" data-avatar-wrap>' + avatarHtml + '</span>' +
        '<div class="profile-info">' +
          '<div class="profile-name">' + esc(displayName()) + '</div>' +
          '<div class="profile-user" dir="ltr">' + esc(usernameLine) + '</div>' +
          '<div class="profile-meta">' + statusChip + (memberSince ? '<span class="chip neutral">عضو منذ ' + esc(memberSince) + '</span>' : '') + '</div>' +
        '</div>' +
      '</section>' +
      '<div class="stats-row">' +
        '<div class="stat"><b dir="ltr">' + esc(p.balanceSyp === null || p.balanceSyp === undefined ? '—' : fmtSyp(p.balanceSyp)) + '</b><span>رصيد ل.س</span></div>' +
        '<div class="stat"><b dir="ltr">' + esc(p.diamonds === null || p.diamonds === undefined ? '—' : fmtNum(p.diamonds)) + '</b><span>ماسة</span></div>' +
        '<div class="stat"><b>' + fmtNum(pendingWd) + '</b><span>سحب قيد المراجعة</span></div>' +
      '</div>' +
      '<section class="section-card">' +
        '<div class="section-card-head"><h2>سجل المعاملات</h2><span>' + fmtNum(logTx.length) + ' عملية</span></div>' +
        '<div class="tx-list">' + txList + '</div>' +
        '<button class="row-btn" type="button" data-action="tab" data-tab="transactions">' +
          '<span class="row-ico">' + icon('receipt') + '</span>' +
          '<span class="row-txt"><span class="row-title">عرض السجل الكامل</span><span class="row-sub">كل الحركات ما عدا الإيداع والسحب.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
      '</section>' +
      '<section class="section-card">' +
        '<div class="section-card-head"><h2>طلبات السحب</h2><span>' + fmtNum(state.withdrawals.length) + ' طلب</span></div>' +
        '<div class="tx-list">' + withdrawalsList + '</div>' +
      '</section>' +
      settingsHtml +
      '<section class="section-card">' +
        '<div class="section-card-head"><h2>إدارة البيانات</h2><span>' + esc(dataMode) + '</span></div>' +
        '<button class="row-btn" type="button" data-action="export-data">' +
          '<span class="row-ico">' + icon('download') + '</span>' +
          '<span class="row-txt"><span class="row-title">تصدير نسخة من بياناتي</span><span class="row-sub">ملف JSON بالبيانات المحمّلة من الخادم.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
        '<button class="row-btn" type="button" data-action="open-data-policy">' +
          '<span class="row-ico">' + icon('shield') + '</span>' +
          '<span class="row-txt"><span class="row-title">سياسة البيانات</span><span class="row-sub">ما الذي يُحفظ وأين، وما يبقى على جهازك.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
        '<button class="row-btn" type="button" data-action="refresh-all">' +
          '<span class="row-ico">' + icon('refresh') + '</span>' +
          '<span class="row-txt"><span class="row-title">تحديث البيانات</span><span class="row-sub">' + (updatedAt ? 'آخر نسخة محفوظة: ' + esc(updatedAt) : 'جلب أحدث نسخة من الخادم.') + '</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
        '<button class="row-btn" type="button" data-action="clear-local">' +
          '<span class="row-ico danger">' + icon('trash') + '</span>' +
          '<span class="row-txt"><span class="row-title">مسح البيانات المحلية</span><span class="row-sub">يحذف النسخة المحفوظة والتفضيلات من هذا الجهاز فقط.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
      '</section>' +
      '<div class="about-line"><span>الإصدار</span><b>1.0 · تمنّها</b></div>';
    translateDom(el);
  }

  /* ================= الشيت السفلي ================= */
  function sheetShell(title, sub, body, foot) {
    return '<div class="sheet-grip" aria-hidden="true"></div>' +
      '<div class="sheet-head"><div><h2 id="sheetTitle">' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' +
      '<button class="sheet-close" type="button" data-action="close-sheet" aria-label="إغلاق">' + icon('close') + '</button></div>' +
      '<div class="sheet-body">' + body + '</div>' +
      (foot ? '<div class="sheet-foot">' + foot + '</div>' : '');
  }
  function formNote(text, kind) {
    return '<div class="form-note' + (kind ? ' ' + kind : '') + '">' + icon(kind === 'danger' ? 'alert' : 'info') + '<span>' + text + '</span></div>';
  }
  function errorBox(id) {
    return '<div class="form-error" id="' + id + '" hidden></div>';
  }
  function previewBlockedNote() {
    if (state.isPreview) return formNote('هذه معاينة تصميم فقط: البيانات تجريبية، ولم يتم إرسال أي طلب إلى الخادم.', '');
    if (isRestricted()) return formNote('الحساب تحت المراجعة: يمكنك التصفح لكن العمليات المالية والمهام غير متاحة حاليًا.', 'danger');
    if (!state.profile) return formNote('تعذّر تحميل الحساب. حدّث البيانات أولًا.', 'danger');
    return '';
  }
  function canSubmit() {
    return Boolean(state.profile) && !state.isPreview && !isRestricted();
  }

  function depositSheet() {
    var can = canSubmit();
    var body =
      '<div class="field"><label for="depositAmount">المبلغ</label>' +
        '<div class="input-wrap"><input id="depositAmount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="" aria-describedby="depositSummary"><span class="suffix">SYP</span></div>' +
        '<div class="presets">' +
          '<button class="preset" type="button" data-action="preset" data-target="depositAmount" data-value="1000">' + fmtSyp(1000) + '</button>' +
          '<button class="preset" type="button" data-action="preset" data-target="depositAmount" data-value="5000">' + fmtSyp(5000) + '</button>' +
          '<button class="preset" type="button" data-action="preset" data-target="depositAmount" data-value="10000">' + fmtSyp(10000) + '</button>' +
          '<button class="preset" type="button" data-action="preset" data-target="depositAmount" data-value="25000">' + fmtSyp(25000) + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="field"><span class="field-label">طريقة الإيداع</span>' +
        '<div class="input-wrap"><span class="prefix">' + icon('wallet', 'icon-sm') + '</span><span style="flex:1;font-size:13px">شام كاش</span><span class="suffix">sham_cash</span></div>' +
        '<p class="hint">طريقة الإيداع الافتراضية. لا توجد طرق أخرى معرّفة في العقد الحالي.</p>' +
      '</div>' +
      '<div class="amount-summary"><span>المبلغ المطلوب</span><b id="depositSummary">—</b></div>' +
      '<p class="hint">إنشاء الطلب لا يضيف الرصيد. يُضاف الرصيد فقط بعد تأكيد الإيداع من الخادم.</p>' +
      '<button class="diamond-alt" type="button" data-action="open-diamond-deposit">' + starImg('star-inline') + '<span>إيداع الماسات بنجوم تيليجرام</span></button>' +
      previewBlockedNote() +
      errorBox('depositError');
    var foot = '<button class="btn primary block" id="depositSubmit" type="button" data-action="submit-deposit"' + (can ? '' : ' disabled') + '>' +
      icon('send') + '<span>' + (can ? 'إرسال طلب الإيداع' : (state.isPreview ? 'غير متاح في المعاينة' : 'الطلب غير متاح')) + '</span></button>';
    return sheetShell('إيداع', 'أنشئ طلب إيداع جديدًا. لا يُضاف الرصيد إلا بعد التأكيد.', body, foot);
  }

  function withdrawSheet() {
    var can = canSubmit();
    var p = state.profile || {};
    var methods = Array.isArray(state.withdrawMethods) ? state.withdrawMethods : [];
    var methodsLoading = Boolean(state.withdrawMethodsLoading);
    var methodsErr = state.errors ? state.errors.withdrawMethods : null;
    var retryMethodsBtn = '<button class="btn light block retry-methods" type="button" data-action="retry-withdraw-methods">إعادة المحاولة</button>';
    var methodsHtml;
    if (methodsLoading) {
      methodsHtml = formNote('جارٍ تحميل طرق السحب النشطة...', '');
    } else if (methodsErr) {
      methodsHtml = formNote('تعذّر جلب طرق السحب: ' + esc(methodsErr.message || 'خطأ في الخادم.'), 'danger') + retryMethodsBtn;
    } else if (!methods.length) {
      methodsHtml = formNote('لا توجد طرق سحب نشطة حاليًا. يمكنك إعادة المحاولة لاحقًا.', '') + retryMethodsBtn;
    } else {
      methodsHtml = '<div class="radio-list">' + methods.map(function (m, i) {
        return '<label class="radio-card"><input type="radio" name="withdrawMethod" value="' + esc(m.id) + '"' + (i === 0 ? ' checked' : '') + '>' +
          '<span class="radio-mark" aria-hidden="true"></span>' +
          '<span class="radio-txt"><b>' + esc(m.name) + '</b><span>' + (m.minSyp ? 'الحد الأدنى ' + fmtSyp(m.minSyp) + ' ل.س' : 'بدون حد أدنى محدد') + '</span></span></label>';
      }).join('') + '</div>';
    }
    var balance = p.balanceSyp === null || p.balanceSyp === undefined ? null : Number(p.balanceSyp);
    var presets = '';
    if (balance && balance > 0) {
      presets += '<button class="preset" type="button" data-action="preset" data-target="withdrawAmount" data-value="' + esc(balance) + '">الكل</button>';
    }
    [5000, 10000, 25000].forEach(function (v) {
      if (balance === null || v <= balance) presets += '<button class="preset" type="button" data-action="preset" data-target="withdrawAmount" data-value="' + v + '">' + fmtSyp(v) + '</button>';
    });
    var body =
      '<div class="amount-summary"><span>الرصيد المتاح</span><b dir="ltr">' + (balance === null ? '—' : fmtSyp(balance)) + ' ل.س</b></div>' +
      '<div class="field"><label for="withdrawAmount">المبلغ</label>' +
        '<div class="input-wrap"><input id="withdrawAmount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value=""><span class="suffix">SYP</span></div>' +
        (presets ? '<div class="presets">' + presets + '</div>' : '') +
      '</div>' +
      '<div class="field"><span class="field-label">طريقة السحب</span>' + methodsHtml + '</div>' +
      '<div class="field"><label for="withdrawAddress">عنوان الاستلام</label>' +
        '<textarea class="input" id="withdrawAddress" maxlength="500" placeholder="رقم المحفظة أو عنوان الاستلام (3 أحرف على الأقل)"></textarea>' +
        '<p class="hint">يُطلب عنوان بطول 3 إلى 500 حرف حسب العقد.</p>' +
      '</div>' +
      '<div class="amount-summary"><span>سيُحجز من رصيدك</span><b class="neg" id="withdrawSummary">—</b></div>' +
      '<p class="hint">يُحجز المبلغ فور إرسال الطلب ويبقى قيد المراجعة. وصول المبلغ لا يُعتبر مؤكدًا حتى تتم معالجة الطلب.</p>' +
      previewBlockedNote() +
      errorBox('withdrawError');
    var canW = can && methods.length > 0 && !methodsLoading && !methodsErr;
    var wLabel;
    if (methodsLoading) wLabel = 'جارٍ تحميل الطرق...';
    else if (methodsErr) wLabel = 'تعذّر تحميل الطرق';
    else if (!methods.length) wLabel = 'لا توجد طرق متاحة';
    else if (state.isPreview) wLabel = 'غير متاح في المعاينة';
    else if (!can) wLabel = 'الطلب غير متاح';
    else wLabel = 'إرسال طلب السحب';
    var foot = '<button class="btn primary block" id="withdrawSubmit" type="button" data-action="submit-withdraw"' + (canW ? '' : ' disabled') + '>' +
      icon('send') + '<span>' + esc(wLabel) + '</span></button>';
    return sheetShell('سحب', 'اختر المبلغ وطريقة الاستلام وأدخل العنوان.', body, foot);
  }

  function taskSheet(task) {
    var s = statusInfo(task.status);
    var k = kindLabel(task.kind);
    var url = safeUrl(task.url);
    var rewardFacts = '';
    if (task.rewardDiamonds && task.rewardDiamonds > 0) rewardFacts += '<div class="success-fact"><span>المكافأة</span><b>' + fmtNum(task.rewardDiamonds) + ' ماسة</b></div>';
    if (task.rewardGems && task.rewardGems > 0) rewardFacts += '<div class="success-fact"><span>جواهر</span><b>' + fmtNum(task.rewardGems) + ' ماسة</b></div>';
    if (task.rewardSyp && task.rewardSyp > 0) rewardFacts += '<div class="success-fact"><span>مكافأة نقدية</span><b>' + fmtSyp(task.rewardSyp) + ' ل.س</b></div>';
    if (!rewardFacts) rewardFacts = '<div class="success-fact"><span>المكافأة</span><b>غير محددة</b></div>';
    var body =
      '<div style="display:flex;align-items:flex-start;gap:12px;margin-top:4px">' +
        '<span class="task-ico" style="width:54px;height:54px;border-radius:18px">' + icon(task.icon || 'tasks', 'icon-lg') + '</span>' +
        '<div style="flex:1;min-width:0"><div style="font-size:16px;line-height:1.5">' + esc(task.title) + '</div>' +
        '<p style="margin-top:4px;font-size:12px;line-height:1.75;color:#737373">' + esc(task.description || 'لا يوجد وصف إضافي لهذه المهمة.') + '</p></div>' +
      '</div>' +
      '<div class="success-facts">' +
        '<div class="success-fact"><span>الحالة</span><b>' + esc(s.label) + '</b></div>' +
        (k ? '<div class="success-fact"><span>النوع</span><b>' + esc(k) + '</b></div>' : '') +
        rewardFacts +
      '</div>';
    if (task.status === 'available') {
      if (url) {
        body += '<button class="btn light block" type="button" data-action="open-task-url" data-id="' + esc(task.id) + '" style="margin-top:14px">' + icon('external') + '<span>فتح رابط المهمة</span></button>' +
          '<p class="hint">أكمل الخطوات في الرابط ثم ارجع وأرسل المهمة للمراجعة.</p>';
      }
      body += '<div class="field"><label for="taskProof">' + (task.proofRequired ? 'الإثبات (مطلوب)' : 'ملاحظة أو إثبات (اختياري)') + '</label>' +
        '<textarea class="input" id="taskProof" maxlength="2000" placeholder="اكتب رقم العملية أو أي تفاصيل تساعد في المراجعة."></textarea>' +
        '<p class="hint">الحد الأقصى 2000 حرف. الإرسال لا يضيف المكافأة فورًا؛ المهمة تصبح قيد المراجعة.</p></div>' +
        previewBlockedNote() + errorBox('taskError');
    } else {
      var noteText = '';
      if (task.status === 'pending') noteText = 'المهمة قيد المراجعة. لا تُضاف المكافأة حتى يعتمدها الخادم.';
      else if (task.status === 'approved') noteText = 'حالة المهمة من الخادم: مكتملة.';
      else if (task.status === 'rejected') noteText = 'لم تُقبل المهمة.' + (task.note ? ' السبب: ' + task.note : '');
      body += formNote(esc(noteText), task.status === 'rejected' ? 'danger' : 'info');
    }
    var foot;
    if (task.status === 'available') {
      var can = canSubmit();
      foot = '<button class="btn primary block" id="taskSubmit" type="button" data-action="submit-task" data-id="' + esc(task.id) + '"' + (can ? '' : ' disabled') + '>' +
        icon('send') + '<span>' + (can ? 'إرسال المهمة' : (state.isPreview ? 'غير متاح في المعاينة' : 'الإرسال غير متاح')) + '</span></button>';
    } else {
      foot = '<button class="btn light block" type="button" data-action="close-sheet">إغلاق</button>';
    }
    return sheetShell(task.title, 'تفاصيل المهمة', body, foot);
  }

  function rewardSheet(r) {
    var body =
      '<div class="success-view" style="padding-top:6px">' +
        '<span class="reward-ico" style="width:68px;height:68px;border-radius:23px">' + icon(r.icon || 'gift', 'icon-lg') + '</span>' +
        '<h3>' + esc(r.title) + '</h3>' +
        '<p>' + esc(r.description || '') + '</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>التكلفة</span><b>' + fmtNum(r.cost) + ' ماسة</b></div>' +
          '<div class="success-fact"><span>رصيدك الحالي</span><b>' + esc((state.profile && state.profile.diamonds !== null && state.profile.diamonds !== undefined) ? fmtNum(state.profile.diamonds) + ' ماسة' : '—') + '</b></div>' +
        '</div>' +
        formNote('استبدال الجوائز غير مفعّل بعد في الخادم؛ لذلك لا يمكن إتمام الاستبدال من الواجهة حاليًا.', '') +
      '</div>';
    var foot = '<button class="btn light block" type="button" data-action="close-sheet">إغلاق</button>';
    return sheetShell('تفاصيل الجائزة', '', body, foot);
  }

  function depositSuccessSheet(payload) {
    var body =
      '<div class="success-view">' +
        '<span class="success-ico">' + icon('check') + '</span>' +
        '<h3>تم إنشاء طلب الإيداع</h3>' +
        '<p>الطلب مسجّل عند الخادم وحالته قيد المراجعة. لن يُضاف الرصيد إلا بعد تأكيد الإيداع.</p>' +
        (payload.reference ? '<div class="ref-box"><span>المرجع</span><code>' + esc(payload.reference) + '</code><button type="button" data-action="copy-ref" data-text="' + esc(payload.reference) + '">' + icon('copy') + 'نسخ</button></div>' : '') +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>المبلغ</span><b>' + fmtSyp(payload.amount) + ' ل.س</b></div>' +
          '<div class="success-fact"><span>الحالة</span><b>قيد المراجعة</b></div>' +
        '</div>' +
      '</div>';
    var foot = '<button class="btn primary block" type="button" data-action="close-sheet">تم</button>';
    return sheetShell('طلب الإيداع', '', body, foot);
  }

  function withdrawSuccessSheet(payload) {
    var body =
      '<div class="success-view">' +
        '<span class="success-ico">' + icon('check') + '</span>' +
        '<h3>تم استلام طلب السحب</h3>' +
        '<p>طلبك مسجّل قيد المراجعة. المبلغ محجوز من رصيدك، ولا يُعتبر السحب مكتملًا حتى تتم معالجته.</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>المبلغ</span><b>' + fmtSyp(payload.amount) + ' ل.س</b></div>' +
          '<div class="success-fact"><span>الطريقة</span><b>' + esc(payload.methodName || 'طلب سحب') + '</b></div>' +
          '<div class="success-fact"><span>العنوان</span><b style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(payload.address || '—') + '</b></div>' +
          (payload.balanceSyp !== null && payload.balanceSyp !== undefined ? '<div class="success-fact"><span>الرصيد بعد الحجز</span><b>' + fmtSyp(payload.balanceSyp) + ' ل.س</b></div>' : '') +
          '<div class="success-fact"><span>الحالة</span><b>قيد المراجعة</b></div>' +
        '</div>' +
      '</div>';
    var foot = '<button class="btn primary block" type="button" data-action="close-sheet">تم</button>';
    return sheetShell('طلب السحب', '', body, foot);
  }

  function notificationsSheet() {
    var list = Array.isArray(state.notifications) ? state.notifications : [];
    var body;
    if (!list.length) {
      body = '<div class="empty" style="margin-top:6px"><span class="empty-ico">' + icon('bell') + '</span><h3>لا توجد إشعارات</h3><p>ستظهر هنا تحديثات المهام وطلبات السحب والجوائز عندما يوفّرها الخادم.</p></div>';
    } else {
      body = '<div class="section-card" style="margin-top:0">' + list.map(function (n) {
        return '<div class="tx">' +
          '<span class="tx-ico' + (n.unread ? '' : ' out') + '">' + icon(n.icon || 'bell') + '</span>' +
          '<div class="tx-txt"><div class="tx-title">' + esc(n.title) + '</div><div class="tx-sub" style="white-space:normal">' + esc(n.body || '') + ' · ' + esc(fmtDateTime(n.time) || '') + '</div></div>' +
          (n.unread ? '<span class="chip">جديد</span>' : '') +
        '</div>';
      }).join('') + '</div>';
    }
    var foot = '';
    if (unreadCount() > 0) {
      foot += '<button class="btn light block" type="button" data-action="mark-read">' + icon('check') + '<span>تعليم الكل كمقروء</span></button>';
    }
    foot += '<button class="btn primary block" type="button" data-action="close-sheet">إغلاق</button>';
    return sheetShell('الإشعارات', state.isPreview ? 'إشعارات تجريبية للعرض' : 'تحديثات حسابك', body, foot);
  }

  function dataPolicySheet() {
    var body =
      '<div class="steps" style="margin-top:0;padding:2px 16px">' +
        '<div class="step"><span class="step-num">1</span><div><b>ما نجمعه</b><span>معرّف تيليجرام، الاسم واسم المستخدم والصورة واللغة، الرصيد والماسات، المهام والإيداعات والسحوبات وسجل الحركات.</span></div></div>' +
        '<div class="step"><span class="step-num">2</span><div><b>أين يُحفظ</b><span>على خادم تمنّها عبر Cloudflare Worker وSupabase. الواجهة لا تحفظ بيانات بطاقات دفع ولا مفاتيح سرية.</span></div></div>' +
        '<div class="step"><span class="step-num">3</span><div><b>على جهازك</b><span>نحفظ تفضيل إخفاء الرصيد، حالة قراءة الإشعارات، ونسخة محلية مؤقتة من آخر بيانات لعرضها عند انقطاع الاتصال. يمكنك مسحها في أي وقت من «إدارة البيانات».</span></div></div>' +
        '<div class="step"><span class="step-num">4</span><div><b>الطلبات المالية</b><span>لا يُرسل طلب إيداع أو سحب إلا بعد تأكيدك. لا يُضاف رصيد إلا بعد تأكيد الخادم، ولا تُضاف مكافأة مهمة إلا بعد اعتمادها.</span></div></div>' +
        '<div class="step"><span class="step-num">5</span><div><b>التصدير</b><span>زر «تصدير نسخة من بياناتي» ينشئ ملف JSON على جهازك من البيانات التي حمّلها التطبيق فقط، ولا يرسل شيئًا لأي جهة.</span></div></div>' +
      '</div>';
    return sheetShell('سياسة البيانات', 'بشفافية: ما يُحفظ وأين', body, '<button class="btn primary block" type="button" data-action="close-sheet">إغلاق</button>');
  }

  function confirmClearSheet() {
    var body =
      '<div class="success-view" style="padding-top:10px">' +
        '<span class="empty-ico" style="width:68px;height:68px;border-radius:23px">' + icon('trash', 'icon-lg') + '</span>' +
        '<h3>مسح البيانات المحلية؟</h3>' +
        '<p>سيُحذف من هذا الجهاز: النسخة المحفوظة من البيانات، تفضيل إخفاء الرصيد، وحالة قراءة الإشعارات. لن يُحذف حسابك أو رصيدك من الخادم.</p>' +
      '</div>';
    var foot = '<button class="btn danger-soft block" type="button" data-action="confirm-clear-local">' + icon('trash') + '<span>مسح من هذا الجهاز</span></button>' +
      '<button class="btn light block" type="button" data-action="close-sheet">إلغاء</button>';
    return sheetShell('إدارة البيانات', '', body, foot);
  }

  /* ================= إيداع الماسات بنجوم تيليجرام ================= */
  function currentDiamonds() {
    var d = state.profile ? state.profile.diamonds : null;
    return (d === null || d === undefined || d === '' || !isFinite(Number(d))) ? 0 : Number(d);
  }
  function starDepositAvailable() {
    return Boolean(state.profile) && !state.isPreview && !isRestricted() && B.isDiamondDepositAvailable();
  }
  function starDisabledLabel() {
    if (!B.isDiamondDepositAvailable()) return 'الدفع بالنجوم غير متاح';
    if (state.isPreview) return 'غير متاح في المعاينة';
    if (!state.profile) return 'تعذّر تحميل الحساب';
    if (isRestricted()) return 'الدفع غير متاح لهذا الحساب';
    return 'الدفع غير متاح';
  }
  function starCtaHtml() {
    var avail = starDepositAvailable();
    var sub = B.isDiamondDepositAvailable()
      ? '100 ماسة = 10 نجوم · 10 ماسات لكل نجمة'
      : 'غير مهيأ على الخادم حاليًا';
    return '<button class="star-cta" type="button" data-action="open-diamond-deposit">' +
      '<span class="star-cta-ico">' + starImg('star-img') + '</span>' +
      '<span class="star-cta-txt"><span class="star-cta-title">إيداع الماسات بالنجوم</span><span class="star-cta-sub">' + esc(sub) + '</span></span>' +
      '<span class="star-cta-badge">' + (avail ? 'متاح' : 'غير متاح') + '</span>' +
    '</button>';
  }
  function diamondDepositSheet() {
    var payable = starDepositAvailable();
    var endpoint = B.isDiamondDepositAvailable();
    var balText = (state.profile && state.profile.diamonds !== null && state.profile.diamonds !== undefined)
      ? fmtNum(state.profile.diamonds) + ' ماسة' : '—';
    var packsHtml = DIAMOND_PACKS.map(function (d) {
      var stars = diamondStars(d);
      var on = d === state.starPack;
      return '<button class="star-pack' + (on ? ' selected' : '') + '" type="button" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-action="select-star-pack" data-diamonds="' + d + '">' +
        '<span class="star-pack-name">' + icon('gem', 'star-gem') + '<span>' + fmtNum(d) + ' ماسة</span></span>' +
        '<span class="star-pack-price">' + starImg('star-img-btn') + '<span>' + fmtNum(stars) + ' نجوم</span></span>' +
        '<span class="star-pack-check" aria-hidden="true">' + icon('check') + '</span>' +
      '</button>';
    }).join('');
    var body =
      '<div class="star-hero">' +
        '<span class="star-hero-ico">' + starImg('star-img star-img-lg') + '</span>' +
        '<span><div class="star-rate">' + icon('gem', 'star-gem star-gem-lg') + '<span>100 ماسة = 10 نجوم</span></div><div class="star-rate-sub">10 ماسات لكل نجمة · الدفع عبر Telegram Stars</div></span>' +
      '</div>' +
      '<div class="field"><span class="field-label" id="starPackLabel">اختر الباقة</span>' +
        '<div class="star-packs" role="radiogroup" aria-labelledby="starPackLabel">' + packsHtml + '</div>' +
      '</div>' +
      '<div class="star-summary">' +
        '<div class="star-summary-row"><span>ستحصل على</span><b id="starSummaryDiamonds">' + icon('gem', 'star-gem') + '<span>' + fmtNum(state.starPack) + ' ماسة</span></b></div>' +
        '<div class="star-summary-row"><span>التكلفة بالنجوم</span><b id="starSummaryStars">' + starImg('star-img-btn') + '<span>' + fmtNum(diamondStars(state.starPack)) + ' نجوم</span></b></div>' +
        '<div class="star-summary-row"><span>رصيدك الحالي</span><b id="starSummaryBalance">' + balText + '</b></div>' +
      '</div>' +
      '<p class="hint">تُفتح فاتورة نجوم تيليجرام الرسمية. لا تُضاف الماسات إلا بعد تأكيد الخادم؛ وإن أُلغيت الفاتورة لا يُخصم شيء.</p>' +
      (endpoint ? '' : formNote('إيداع الماسات بالنجوم غير متاح حاليًا: مسار الدفع بالنجوم غير مهيأ على الخادم.', 'danger')) +
      previewBlockedNote() +
      errorBox('starError');
    var foot = '<button class="btn primary pill block" id="starSubmit" type="button" data-action="submit-star-deposit"' + (payable ? '' : ' disabled') + '>' +
      starImg('star-img-btn') + '<span>' + esc(payable ? starPayLabel() : starDisabledLabel()) + '</span></button>';
    return sheetShell('إيداع الماسات', 'اشحن ماساتك بنجوم تيليجرام', body, foot);
  }
  function renderStarSummary() {
    var d = diamondPackFor(state.starPack) || DIAMOND_PACKS[0];
    var s = diamondStars(d);
    var packs = document.querySelectorAll('#sheet .star-pack[data-diamonds]');
    for (var i = 0; i < packs.length; i++) {
      var on = Number(packs[i].getAttribute('data-diamonds')) === d;
      packs[i].classList.toggle('selected', on);
      packs[i].setAttribute('aria-checked', on ? 'true' : 'false');
    }
    var dEl = $('starSummaryDiamonds');
    if (dEl) dEl.innerHTML = icon('gem', 'star-gem') + '<span>' + fmtNum(d) + ' ماسة</span>';
    var sEl = $('starSummaryStars');
    if (sEl) sEl.innerHTML = starImg('star-img-btn') + '<span>' + fmtNum(s) + ' نجوم</span>';
    var bEl = $('starSummaryBalance');
    if (bEl) {
      bEl.textContent = (state.profile && state.profile.diamonds !== null && state.profile.diamonds !== undefined)
        ? fmtNum(state.profile.diamonds) + ' ماسة' : '—';
    }
    var btn = $('starSubmit');
    if (btn && !state.busy && !(state.rateLimit && state.rateLimit.until > Date.now())) {
      var payable = starDepositAvailable();
      setStarPayBtn(btn, false, payable ? starPayLabel() : starDisabledLabel());
      btn.disabled = !payable;
    }
  }
  function selectStarPack(v) {
    var d = diamondPackFor(v);
    if (!d) return;
    state.starPack = d;
    renderStarSummary();
    clearFormError('starError');
  }
  function setStarPayBtn(btn, busy, label) {
    if (!btn) return;
    btn.disabled = Boolean(busy);
    btn.innerHTML = busy
      ? '<span class="spinner"></span><span>' + esc(label || 'جارٍ تجهيز الفاتورة...') + '</span>'
      : starImg('star-img-btn') + '<span>' + esc(label || starPayLabel()) + '</span>';
  }
  async function handleSubmitStarDeposit(btn) {
    if (state.busy) return;
    var d = diamondPackFor(state.starPack);
    if (!d) { showFormError('starError', 'اختر باقة صحيحة من الباقات المتاحة.'); return; }
    if (!B.isDiamondDepositAvailable()) { showFormError('starError', 'إيداع الماسات بالنجوم غير متاح حاليًا: مسار الدفع بالنجوم غير مهيأ على الخادم.'); return; }
    if (state.isPreview) { showFormError('starError', 'الدفع بالنجوم غير متاح في المعاينة.'); return; }
    if (!canSubmit()) { showFormError('starError', 'الدفع بالنجوم غير متاح لهذا الحساب حاليًا.'); return; }
    var tg = B.getTelegram();
    if (!tg || typeof tg.openInvoice !== 'function') {
      showFormError('starError', 'الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.');
      return;
    }
    clearFormError('starError');
    state.busy = 'star-deposit';
    setStarPayBtn(btn, true, 'جارٍ تجهيز الفاتورة...');
    var res;
    try {
      res = await B.createDiamondDeposit(d);
    } catch (e) {
      state.busy = null;
      var handled = handleBridgeError(e, { formError: 'starError' });
      if (!handled) setStarPayBtn(btn, false);
      return;
    }
    state.busy = null;
    setStarPayBtn(btn, false);
    var settled = false;
    try {
      tg.openInvoice(res.invoiceLink, function (status) {
        if (settled) return;
        if (status === 'paid') {
          settled = true;
          try {
            if (tg.HapticFeedback && typeof tg.HapticFeedback.notificationOccurred === 'function') tg.HapticFeedback.notificationOccurred('success');
          } catch (e) { /* تجاهل */ }
          openStarSuccess(res);
        } else if (status === 'failed') {
          settled = true;
          showFormError('starError', 'فشلت عملية الدفع. لم تُضف أي ماسة. جرّب مرة أخرى.');
        } else if (status === 'cancelled') {
          settled = true;
          showFormError('starError', 'أُلغيت عملية الدفع. لم تُضف أي ماسة.');
        }
      });
    } catch (e2) {
      showFormError('starError', 'تعذّر فتح نافذة الدفع. حدّث تيليجرام وحاول مرة أخرى.');
    }
  }

  // ==== نجاح إيداع الماسات: حركة TGS (Lottie) + بديل SVG متحرك ====
  var _tgsPromise = null;
  var _diaAnim = null;
  var _diaToken = 0;
  function diamondFallbackSvg() {
    return '<svg class="dia-fallback" viewBox="0 0 160 160" role="presentation" focusable="false" aria-hidden="true">' +
      '<circle class="dia-ring" cx="80" cy="80" r="52" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="2"/>' +
      '<circle class="dia-ring dia-ring-2" cx="80" cy="80" r="52" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="2"/>' +
      '<path class="dia-star" d="M80 34l11.8 24 26.5 3.9-19.2 18.7 4.5 26.4L80 94.5 56.4 107l4.5-26.4L41.7 61.9 68.2 58z" fill="currentColor"/>' +
      '<path class="dia-spark" d="M126 34l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="currentColor"/>' +
      '<path class="dia-spark s2" d="M32 112l2.4 5.6 5.6 2.4-5.6 2.4-2.4 5.6-2.4-5.6-5.6-2.4 5.6-2.4z" fill="currentColor"/>' +
      '<path class="dia-spark s3" d="M132 104l2 4.6 4.6 2-4.6 2-2 4.6-2-4.6-4.6-2 4.6-2z" fill="currentColor"/>' +
    '</svg>';
  }
  function loadTgsData() {
    if (_tgsPromise) return _tgsPromise;
    _tgsPromise = (async function () {
      var src = asset('tgs');
      if (!src || !window.lottie || typeof DecompressionStream !== 'function' || typeof atob !== 'function') return null;
      try {
        var b64 = src.slice(src.indexOf(',') + 1);
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        var text = await new Response(stream).text();
        var data = JSON.parse(text);
        return data && typeof data === 'object' ? data : null;
      } catch (e) { return null; }
    })();
    return _tgsPromise;
  }
  function destroyDiamondAnim() {
    _diaToken += 1;
    if (_diaAnim) { try { _diaAnim.destroy(); } catch (e) {} _diaAnim = null; }
    var old = document.querySelectorAll('#diamondAnim.is-lottie');
    for (var i = 0; i < old.length; i++) {
      old[i].classList.remove('is-lottie');
      var extra = old[i].querySelectorAll('svg:not(.dia-fallback)');
      for (var j = 0; j < extra.length; j++) { try { extra[j].parentNode.removeChild(extra[j]); } catch (e) {} }
    }
  }
  async function mountDiamondAnim() {
    destroyDiamondAnim();
    var token = _diaToken;
    var box = $('diamondAnim');
    if (!box) return;
    var reduce = false;
    try { reduce = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
    if (reduce) return;
    var data = await loadTgsData();
    if (!data || !window.lottie) return;
    var now = $('diamondAnim');
    if (token !== _diaToken || now !== box || !state.sheet || state.sheet.type !== 'star-deposit-success') return;
    if (box.querySelector('svg:not(.dia-fallback)')) return;
    try {
      _diaAnim = window.lottie.loadAnimation({
        container: box,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: JSON.parse(JSON.stringify(data)),
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: true }
      });
      box.classList.add('is-lottie');
    } catch (e) { _diaAnim = null; }
  }
  function starSuccessBalanceText() {
    var p = state.profile;
    if (p && p.diamonds !== null && p.diamonds !== undefined && isFinite(Number(p.diamonds))) return fmtNum(p.diamonds) + ' ماسة';
    return '—';
  }
  function updateStarSuccessBalance() {
    var el = $('starSuccessBalance');
    if (el) el.textContent = starSuccessBalanceText();
  }
  async function pollStarCredit(want) {
    for (var i = 0; i < 6; i++) {
      if (!state.sheet || state.sheet.type !== 'star-deposit-success') return;
      updateStarSuccessBalance();
      var cur = state.profile ? Number(state.profile.diamonds) : NaN;
      if (isFinite(cur) && cur >= want) break;
      await new Promise(function (r) { setTimeout(r, 1200); });
      try { await refreshQuiet(['profile']); } catch (e) {}
    }
    updateStarSuccessBalance();
    if (state.sheet && state.sheet.type === 'star-deposit-success') refreshQuiet(['transactions']);
  }
  function openStarSuccess(res) {
    var before = state.profile && isFinite(Number(state.profile.diamonds)) ? Number(state.profile.diamonds) : 0;
    var want = before + Number(res.diamonds || 0);
    openSheet('star-deposit-success', { diamonds: res.diamonds, stars: res.stars, reference: res.reference || '', want: want });
    pollStarCredit(want);
  }
  function starSuccessSheet(payload) {
    var d = Number(payload.diamonds) || 0, s = Number(payload.stars) || 0;
    var body =
      '<div class="success-view diamond-success">' +
        '<div class="diamond-anim" id="diamondAnim" aria-hidden="true">' + diamondFallbackSvg() + '</div>' +
        '<h3>تمت إضافة ماساتك</h3>' +
        '<p>أُكّد الدفع من تيليجرام وأُضيفت الماسات إلى رصيدك.</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>الماسات المضافة</span><b>' + esc(fmtNum(d)) + ' ماسة</b></div>' +
          '<div class="success-fact"><span>النجوم المدفوعة</span><b>' + esc(fmtNum(s)) + ' نجمة</b></div>' +
          '<div class="success-fact"><span>رصيدك بعد الإيداع</span><b id="starSuccessBalance">' + esc(starSuccessBalanceText()) + '</b></div>' +
          (payload.reference ? '<div class="success-fact"><span>المرجع</span><b style="font-size:11px;direction:ltr;unicode-bidi:plaintext">' + esc(payload.reference) + '</b></div>' : '') +
        '</div>' +
        '<p class="hint">إذا لم يظهر الرصيد الجديد فورًا فسيُحدَّث تلقائيًا خلال ثوانٍ بعد تأكيد الخادم.</p>' +
      '</div>';
    var foot = '<button class="btn primary block" type="button" data-action="close-sheet">' + icon('check') + '<span>تم</span></button>';
    return sheetShell('تم الإيداع', 'إيداع الماسات بنجوم تيليجرام', body, foot);
  }
  function renderSheet() {
    var sheet = $('sheet');
    if (!sheet) return;
    if (!state.sheet) { sheet.innerHTML = ''; return; }
    var type = state.sheet.type;
    var payload = state.sheet.payload || {};
    if (type === 'deposit') sheet.innerHTML = depositSheet();
    else if (type === 'diamond-deposit') { sheet.innerHTML = diamondDepositSheet(); renderStarSummary(); }
    else if (type === 'star-deposit-success') { sheet.innerHTML = starSuccessSheet(payload); mountDiamondAnim(); }
    else if (type === 'withdraw') sheet.innerHTML = withdrawSheet();
    else if (type === 'deposit-success') sheet.innerHTML = depositSuccessSheet(payload);
    else if (type === 'withdraw-success') sheet.innerHTML = withdrawSuccessSheet(payload);
    else if (type === 'task') {
      var task = state.tasks.filter(function (t) { return t.id === payload.id; })[0];
      if (!task) { sheet.innerHTML = ''; return; }
      sheet.innerHTML = taskSheet(task);
    } else if (type === 'reward') {
      var reward = (Array.isArray(state.rewards) ? state.rewards : []).filter(function (r) { return r.id === payload.id; })[0];
      if (!reward) { sheet.innerHTML = ''; return; }
      sheet.innerHTML = rewardSheet(reward);
    } else if (type === 'notifications') sheet.innerHTML = notificationsSheet();
    else if (type === 'data-policy') sheet.innerHTML = dataPolicySheet();
    else if (type === 'confirm-clear') sheet.innerHTML = confirmClearSheet();
    else sheet.innerHTML = '';
    translateDom(sheet);
  }

  /* ================= تنظيم العرض ================= */
  var TABS = ['home', 'tasks', 'rewards', 'transactions', 'account'];

  function renderPreviewBanner() {
    var el = $('previewBanner');
    if (!el) return;
    if (!state.isPreview) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="preview-banner">' + icon('flask') +
      '<span><b>وضع المعاينة</b> — البيانات تجريبية ولا تُرسل أي طلبات إلى الخادم. <a href="?" style="text-decoration:underline;color:inherit">الوضع الحقيقي</a></span></div>';
    translateDom(el);
  }

  function renderGlobalNotice() {
    var el = $('globalNotice');
    if (!el) return;
    if (state.isPreview || !state.staleAt || state.gate) { el.innerHTML = ''; return; }
    var when = fmtDateTime(new Date(state.staleAt).toISOString());
    el.innerHTML = '<div class="notice info">' + icon('info') +
      '<span>تعذّر تحديث البيانات. نعرض آخر نسخة محفوظة' + (when ? ' (' + esc(when) + ')' : '') + '.</span>' +
      '<button type="button" data-action="refresh-all">إعادة</button></div>';
    translateDom(el);
  }

  function renderTopbar() {
    var bell = $('bellBtn');
    var dot = $('bellDot');
    var n = unreadCount();
    if (dot) dot.hidden = n === 0;
    if (bell) bell.setAttribute('aria-label', n ? 'الإشعارات (' + n + ' غير مقروء)' : 'الإشعارات');
    var avatar = $('avatarBtn');
    if (avatar) {
      var photo = state.profile ? safePhoto(state.profile.photoUrl) : null;
      avatar.innerHTML = photo
        ? '<img src="' + esc(photo) + '" alt="" referrerpolicy="no-referrer">'
        : '<svg><use href="#i-user"/></svg>';
    }
    var brand = $('brandBtn');
    if (brand) brand.setAttribute('aria-label', 'تمنّها — الرئيسية');
  }

  function layoutIndicator() {
    var nav = $('nav');
    var ind = $('indicator');
    if (!nav || !ind) return;
    var btns = nav.querySelectorAll('.nav-btn');
    if (!btns.length) return;
    var idx = TABS.indexOf(state.tab);
    if (idx < 0) idx = 0;
    var firstRect = btns[0].getBoundingClientRect();
    var r = btns[idx].getBoundingClientRect();
    if (!r.width) return;
    if (state.lang === 'en') {
      ind.style.left = '6px';
      ind.style.right = 'auto';
    } else {
      ind.style.left = 'auto';
      ind.style.right = '6px';
    }
    ind.style.width = r.width + 'px';
    ind.style.transform = 'translateX(' + (r.left - firstRect.left) + 'px)';
  }

  function renderAll() {
    renderPreviewBanner();
    renderGlobalNotice();
    renderTopbar();
    renderHome();
    renderTasks();
    renderRewards();
    renderTransactions();
    renderAccount();
    if (state.gate) renderGate();
    translateDom($('phone') || document);
    if (state.lang === 'en') setTimeout(function () { translateDom($('view-account')); }, 0);
    layoutIndicator();
    if (state.rateLimit) syncRateLimitUi();
  }

  function setTab(tab, opts) {
    opts = opts || {};
    if (TABS.indexOf(tab) === -1) tab = 'home';
    var changed = state.tab !== tab;
    state.tab = tab;
    TABS.forEach(function (t) {
      var v = $('view-' + t);
      if (v) v.hidden = t !== tab;
      var b = $('tab-' + t);
      if (b) {
        b.classList.toggle('active', t === tab);
        b.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      }
    });
    layoutIndicator();
    if (changed && !opts.keepScroll) {
      var sc = $('screen');
      if (sc) sc.scrollTop = 0;
    }
    updateBackButton();
  }

  function openWithdrawSheet() {
    if (!state.isPreview && !state.withdrawMethodsLoading) {
      fetchWithdrawMethods();
    }
    openSheet('withdraw');
  }
  function openSheet(type, payload) {
    if (!state.sheet) state.lastFocus = document.activeElement;
    if (type === 'diamond-deposit') state.starPack = DIAMOND_PACKS[0];
    state.sheet = { type: type, payload: payload || {} };
    renderSheet();
    var layer = $('sheetLayer');
    var phone = $('phone');
    var sheet = $('sheet');
    if (layer) { layer.classList.add('open'); layer.setAttribute('aria-hidden', 'false'); }
    if (phone) phone.classList.add('sheet-open');
    if (sheet) {
      sheet.setAttribute('tabindex', '-1');
      try { sheet.focus({ preventScroll: true }); } catch (e) { try { sheet.focus(); } catch (e2) {} }
    }
    if (state.rateLimit) syncRateLimitUi();
    updateBackButton();
  }

  function closeSheet(silent) {
    var layer = $('sheetLayer');
    var phone = $('phone');
    var wasOpen = Boolean(state.sheet) || (layer && layer.classList.contains('open'));
    state.sheet = null;
    destroyDiamondAnim();
    if (layer) { layer.classList.remove('open'); layer.setAttribute('aria-hidden', 'true'); }
    if (phone) phone.classList.remove('sheet-open');
    if (silent) {
      var sh = $('sheet');
      if (sh) sh.innerHTML = '';
    } else if (wasOpen) {
      setTimeout(function () {
        if (!state.sheet) {
          var s = $('sheet');
          if (s) s.innerHTML = '';
        }
      }, 340);
    }
    updateBackButton();
    if (!silent) {
      renderAll();
      if (state.lastFocus && document.contains(state.lastFocus)) {
        try { state.lastFocus.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    state.lastFocus = null;
  }

  function updateBackButton() {
    var active = Boolean(state.sheet) || (state.tab !== 'home' && !state.gate);
    B.setBackHandler(active ? handleBack : null);
  }
  function handleBack() {
    if (state.sheet) { closeSheet(); return; }
    if (state.tab !== 'home') { setTab('home'); return; }
  }

  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = translateString(msg);
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ================= حالات الأزرار و429 ================= */
  function setButtonBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = Boolean(busy);
    btn.innerHTML = busy
      ? '<span class="spinner"></span><span>' + esc(label || 'جارٍ الإرسال...') + '</span>'
      : icon('send') + '<span>' + esc(label || 'إرسال') + '</span>';
  }
  function showFormError(id, msg) {
    var el = $(id);
    if (!el) { toast(msg); return; }
    el.textContent = msg;
    el.hidden = false;
  }
  function clearFormError(id) {
    var el = $(id);
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }
  function activeFormErrorEl() {
    return $('starError') || $('depositError') || $('withdrawError') || $('taskError');
  }
  function activeSubmitBtn() {
    return $('starSubmit') || $('depositSubmit') || $('withdrawSubmit') || $('taskSubmit');
  }
  function currentSubmitLabel() {
    if (!state.sheet) return 'إعادة المحاولة';
    if (state.sheet.type === 'diamond-deposit') return starPayLabel();
    if (state.sheet.type === 'deposit') return 'إرسال طلب الإيداع';
    if (state.sheet.type === 'withdraw') return 'إرسال طلب السحب';
    if (state.sheet.type === 'task') return 'إرسال المهمة';
    return 'إعادة المحاولة';
  }
  function syncRateLimitUi() {
    if (!state.rateLimit) return;
    var left = Math.ceil((state.rateLimit.until - Date.now()) / 1000);
    if (left <= 0) { endRateLimit(); return; }
    var el = activeFormErrorEl();
    if (el) {
      el.hidden = false;
      el.textContent = 'تم تجاوز عدد الطلبات المسموح به. أعد المحاولة بعد ' + left + ' ثانية.';
    }
    var btn = activeSubmitBtn();
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>انتظر ' + left + ' ثانية</span>';
    }
    if (state.gate && state.gate.type === 'rate_limited') {
      var gt = $('gateRateText');
      if (gt) gt.textContent = 'تم تجاوز عدد الطلبات المسموح به. أعد المحاولة بعد ' + left + ' ثانية.';
      var gb = $('gateRetry');
      if (gb) { gb.disabled = true; gb.textContent = 'انتظر ' + left + ' ثانية'; }
    }
  }
  function startRateLimit(info) {
    var extra = (info && info.extra) || {};
    var seconds = Number(extra.retryAfter);
    if (!isFinite(seconds) || seconds <= 0) seconds = 60;
    seconds = Math.max(1, Math.ceil(seconds));
    if (state.rateLimit && state.rateLimit.timer) clearInterval(state.rateLimit.timer);
    state.rateLimit = { until: Date.now() + seconds * 1000, timer: null };
    syncRateLimitUi();
    state.rateLimit.timer = setInterval(function () {
      if (!state.rateLimit) return;
      if (Date.now() >= state.rateLimit.until) endRateLimit();
      else syncRateLimitUi();
    }, 500);
  }
  function endRateLimit() {
    var had = Boolean(state.rateLimit);
    if (state.rateLimit && state.rateLimit.timer) clearInterval(state.rateLimit.timer);
    state.rateLimit = null;
    var el = activeFormErrorEl();
    if (el) { el.hidden = true; el.textContent = ''; }
    var btn = activeSubmitBtn();
    if (btn) {
      if (state.sheet && state.sheet.type === 'diamond-deposit') {
        var dPay = starDepositAvailable();
        setStarPayBtn(btn, false, dPay ? starPayLabel() : starDisabledLabel());
        btn.disabled = !dPay;
      } else {
      var can = canSubmit();
      if (state.sheet && state.sheet.type === 'withdraw') {
        var methods = Array.isArray(state.withdrawMethods) ? state.withdrawMethods : [];
        can = can && methods.length > 0 && !state.withdrawMethodsLoading && !(state.errors && state.errors.withdrawMethods);
      }
      btn.disabled = !can;
      if (can) btn.innerHTML = icon('send') + '<span>' + esc(currentSubmitLabel()) + '</span>';
      }
    }
    var gateOpen = state.gate && state.gate.type === 'rate_limited';
    if (gateOpen) {
      var gt = $('gateRateText');
      if (gt) gt.textContent = 'صار فيك تعيد المحاولة الآن.';
      var gb = $('gateRetry');
      if (gb) { gb.disabled = false; gb.textContent = 'إعادة المحاولة'; }
    }
    if (had && (btn || gateOpen)) toast('صار فيك تعيد المحاولة الآن.');
  }

  function handleBridgeError(err, opts) {
    opts = opts || {};
    var info = B.toErrorInfo(err);
    var code = info.code;
    if (code === 'rate_limited') { startRateLimit(info); return true; }
    if (code === 'unauthorized') { showGate({ type: 'unauthorized' }); return true; }
    if (code === 'banned') { showGate({ type: 'banned', reason: (info.extra && info.extra.reason) || '' }); return true; }
    if (code === 'not_configured' && !opts.formError) { showGate({ type: 'not_configured', message: info.message }); return true; }
    var msg = info.message || 'صار خطأ غير متوقع.';
    if (code === 'restricted') {
      msg = (info.extra && info.extra.reason) ? 'الحساب تحت المراجعة: ' + info.extra.reason : 'الحساب تحت المراجعة، ما فيك تنفّذ عمليات حاليًا.';
    }
    if (code === 'below_minimum' && info.extra && info.extra.min_syp) {
      msg = 'المبلغ أقل من الحد الأدنى للسحب (' + fmtSyp(info.extra.min_syp) + ' ل.س).';
    }
    if (code === 'network') msg = 'تعذّر الاتصال بالخدمة. تحقّق من الإنترنت وحاول مرة أخرى.';
    if (opts.formError) showFormError(opts.formError, msg);
    else toast(msg);
    if (opts.refresh) opts.refresh();
    return false;
  }

  /* ================= إرسال الطلبات ================= */
  async function handleSubmitDeposit(btn) {
    if (state.busy) return;
    if (state.isPreview) { toast('وضع المعاينة لا يرسل طلبات إلى الخادم.'); return; }
    if (!canSubmit()) { showFormError('depositError', 'الطلب غير متاح لهذا الحساب حاليًا.'); return; }
    var input = $('depositAmount');
    var amount = parseAmountInput(input ? input.value : '');
    if (amount === null) {
      showFormError('depositError', 'أدخل مبلغًا صحيحًا أكبر من صفر (منزلتان عشريتان كحد أقصى).');
      if (input) input.focus();
      return;
    }
    clearFormError('depositError');
    state.busy = 'deposit';
    setButtonBusy(btn, true, 'جارٍ إنشاء الطلب...');
    try {
      var res = await B.createDeposit(amount, 'sham_cash');
      state.busy = null;
      openSheet('deposit-success', { reference: res.reference, amount: amount });
      toast('أُنشئ طلب الإيداع. الرصيد لا يُضاف إلا بعد التأكيد.');
      refreshQuiet(['profile', 'transactions']);
    } catch (e) {
      state.busy = null;
      var handled = handleBridgeError(e, { formError: 'depositError' });
      if (!handled) setButtonBusy(btn, false, 'إرسال طلب الإيداع');
    }
  }

  async function handleSubmitWithdraw(btn) {
    if (state.busy) return;
    if (state.isPreview) { toast('وضع المعاينة لا يرسل طلبات إلى الخادم.'); return; }
    if (!canSubmit()) { showFormError('withdrawError', 'الطلب غير متاح لهذا الحساب حاليًا.'); return; }
    var input = $('withdrawAmount');
    var amount = parseAmountInput(input ? input.value : '');
    if (amount === null) {
      showFormError('withdrawError', 'أدخل مبلغًا صحيحًا أكبر من صفر (منزلتان عشريتان كحد أقصى).');
      if (input) input.focus();
      return;
    }
    var methodEl = document.querySelector('input[name="withdrawMethod"]:checked');
    if (!methodEl) {
      showFormError('withdrawError', 'اختر طريقة السحب.');
      return;
    }
    var balance = state.profile && state.profile.balanceSyp !== null && state.profile.balanceSyp !== undefined ? Number(state.profile.balanceSyp) : NaN;
    if (isFinite(balance) && amount > balance) {
      showFormError('withdrawError', 'المبلغ أكبر من رصيدك المتاح (' + fmtSyp(balance) + ' ل.س).');
      return;
    }
    var addressEl = $('withdrawAddress');
    var address = addressEl ? addressEl.value.trim() : '';
    if (address.length < 3 || address.length > 500) {
      showFormError('withdrawError', 'أدخل عنوان استلام صحيحًا (من 3 إلى 500 حرف).');
      if (addressEl) addressEl.focus();
      return;
    }
    clearFormError('withdrawError');
    state.busy = 'withdraw';
    setButtonBusy(btn, true, 'جارٍ إرسال الطلب...');
    try {
      var res = await B.createWithdraw(amount, methodEl.value, address);
      state.busy = null;
      if (res.balanceSyp !== null && res.balanceSyp !== undefined && state.profile) {
        state.profile.balanceSyp = res.balanceSyp;
        saveCache();
      }
      if (res.withdrawal) {
        state.withdrawals = [res.withdrawal].concat(state.withdrawals.filter(function (w) { return w.id !== res.withdrawal.id; }));
      }
      var mName = methodNameFor({ methodId: methodEl.value, methodName: '' });
      openSheet('withdraw-success', { amount: amount, methodName: mName, address: address, balanceSyp: res.balanceSyp });
      toast('استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.');
      refreshQuiet(['profile', 'transactions', 'withdrawals']);
    } catch (e) {
      state.busy = null;
      var handled = handleBridgeError(e, { formError: 'withdrawError' });
      if (!handled) {
        setButtonBusy(btn, false, 'إرسال طلب السحب');
        if (e && (e.code === 'insufficient_balance' || e.code === 'method_not_found' || e.code === 'below_minimum')) {
          refreshQuiet(['profile', 'withdrawMethods']);
        }
      }
    }
  }

  async function handleSubmitTask(taskId, btn) {
    if (state.busy) return;
    if (state.isPreview) { toast('وضع المعاينة لا يرسل طلبات إلى الخادم.'); return; }
    if (!canSubmit()) { showFormError('taskError', 'الإرسال غير متاح لهذا الحساب حاليًا.'); return; }
    var task = state.tasks.filter(function (t) { return t.id === taskId; })[0];
    var proofEl = $('taskProof');
    var proof = proofEl ? proofEl.value.trim() : '';
    if (proof.length > 2000) {
      showFormError('taskError', 'الإثبات طويل جدًا (الحد 2000 حرف).');
      return;
    }
    if (task && task.proofRequired && !proof) {
      showFormError('taskError', 'هذه المهمة تتطلب إثباتًا أو ملاحظة قبل الإرسال.');
      if (proofEl) proofEl.focus();
      return;
    }
    clearFormError('taskError');
    state.busy = 'task';
    setButtonBusy(btn, true, 'جارٍ الإرسال...');
    try {
      var res = await B.submitTask(taskId, proof);
      state.busy = null;
      state.tasks = state.tasks.map(function (t) {
        if (t.id !== taskId) return t;
        return Object.assign({}, t, {
          status: res.status === 'approved' ? 'approved' : (res.status || 'pending'),
          submissionId: res.submissionId || t.submissionId
        });
      });
      saveCache();
      openSheet('task', { id: taskId });
      toast('أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.');
      refreshQuiet(['profile', 'tasks', 'transactions']);
    } catch (e) {
      state.busy = null;
      var handled = handleBridgeError(e, { formError: 'taskError' });
      if (!handled) {
        setButtonBusy(btn, false, 'إرسال المهمة');
        if (e && (e.code === 'already_submitted' || e.code === 'task_not_found')) {
          refreshQuiet(['tasks', 'profile']);
        }
      }
    }
  }

  /* ================= إجراءات أخرى ================= */
  function openTaskUrl(id) {
    var task = state.tasks.filter(function (t) { return t.id === id; })[0];
    var url = task && safeUrl(task.url);
    if (!url) { toast('رابط المهمة غير متاح.'); return; }
    var tg = B.getTelegram();
    try {
      if (tg && typeof tg.openLink === 'function') tg.openLink(url);
      else window.open(url, '_blank', 'noopener');
    } catch (e) {
      try { window.open(url, '_blank', 'noopener'); } catch (e2) {}
    }
  }

  function copyText(text) {
    if (!text) return;
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast('تم النسخ.');
      } catch (e) { toast('تعذّر النسخ تلقائيًا.'); }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () { toast('تم النسخ.'); }, fallback);
    } else fallback();
  }

  function exportData() {
    var payload = {
      exported_at: new Date().toISOString(),
      mode: state.isPreview ? 'preview' : 'live',
      profile: state.profile,
      tasks: state.tasks,
      rewards: state.rewards,
      withdraw_methods: state.withdrawMethods,
      transactions: state.transactions,
      withdrawals: state.withdrawals,
      notifications: state.notifications
    };
    try {
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'tamnha-data-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      toast('تم تجهيز ملف البيانات للتنزيل.');
    } catch (e) {
      toast('تعذّر تجهيز ملف التصدير.');
    }
  }

  function clearLocal() {
    lsDel(LS_PREF);
    lsDel(LS_CACHE);
    lsDel(LS_READ);
    state.balanceHidden = false;
    state.expandTx = false;
    applyNotificationRead();
    closeSheet();
    renderAll();
    toast('تم مسح البيانات المحلية من هذا الجهاز.');
  }

  function markNotificationsRead() {
    if (!Array.isArray(state.notifications)) return;
    var read = lsGet(LS_READ, []);
    if (!Array.isArray(read)) read = [];
    state.notifications.forEach(function (n) {
      if (n.unread && n.id && read.indexOf(n.id) === -1) read.push(n.id);
      n.unread = false;
    });
    lsSet(LS_READ, read);
    renderTopbar();
    if (state.sheet && state.sheet.type === 'notifications') renderSheet();
    toast('تم تعليم كل الإشعارات كمقروءة.');
  }

  async function refreshAll() {
    if (state.isPreview) { toast('وضع المعاينة لا يتصل بالخادم.'); return; }
    if (state.refreshing) return;
    if (state.rateLimit && Date.now() < state.rateLimit.until) { toast('انتظر قليلًا ثم حاول مرة أخرى.'); return; }
    state.refreshing = true;
    renderAccount();
    try {
      await loadData();
      if (state.gate) return;
      toast(state.staleAt ? 'تعذّر التحديث؛ نعرض آخر نسخة محفوظة.' : 'تم تحديث البيانات.');
    } finally {
      state.refreshing = false;
      renderAll();
    }
  }

  function retryLoad() {
    if (state.rateLimit && Date.now() < state.rateLimit.until) {
      toast('انتظر قليلًا ثم حاول مرة أخرى.');
      return;
    }
    state.gate = null;
    hideGate();
    if (state.status !== 'ready') state.status = 'loading';
    renderAll();
    loadData();
  }

  async function handleToggleFriendNotify() {
    if (state.settingsSaving) return;
    if (state.isPreview || !(B.isSettingsAvailable && B.isSettingsAvailable())) {
      toast('إعدادات الحساب غير متاحة حاليًا: مسار الإعدادات غير مهيأ على الخادم.');
      return;
    }
    if (!state.profile) return;
    var next = !state.profile.notifyFriendJoin;
    state.settingsSaving = true;
    state.settingsError = null;
    renderAccount();
    translateDom($('view-account'));
    try {
      var res = await B.setSettings({ notify_friend_join: next });
      state.profile.notifyFriendJoin = res && typeof res.notifyFriendJoin === 'boolean' ? res.notifyFriendJoin : next;
      state.settingsSaving = false;
      state.settingsError = null;
      saveCache();
      renderAll();
      toast('تم حفظ الإعداد.');
    } catch (err) {
      state.settingsSaving = false;
      var info = B.toErrorInfo ? B.toErrorInfo(err) : null;
      state.settingsError = (info && info.message) ? info.message : 'تعذّر حفظ الإعداد. حاول مرة أخرى.';
      renderAll();
      toast(state.settingsError);
    }
  }

  function applyPreset(btn) {
    var target = btn.getAttribute('data-target');
    var value = btn.getAttribute('data-value');
    var input = $(target);
    if (!input) return;
    input.value = value;
    var wrap = btn.parentNode;
    if (wrap) {
      var all = wrap.querySelectorAll('.preset');
      for (var i = 0; i < all.length; i++) all[i].classList.remove('active');
    }
    btn.classList.add('active');
    updateAmountSummary(target);
  }

  function updateAmountSummary(id) {
    var input = $(id);
    if (!input) return;
    var val = parseAmountInput(input.value);
    var targetId = id === 'depositAmount' ? 'depositSummary' : 'withdrawSummary';
    var el = $(targetId);
    if (el) {
      el.textContent = val === null ? '—' : (id === 'withdrawAmount' ? '-' : '') + fmtSyp(val) + ' ل.س';
      translateDom(el);
    }
    var field = input.closest ? input.closest('.field') : null;
    if (field) {
      var presets = field.querySelectorAll('.preset');
      for (var i = 0; i < presets.length; i++) {
        var pv = Number(presets[i].getAttribute('data-value'));
        presets[i].classList.toggle('active', val !== null && isFinite(pv) && pv === val);
      }
    }
  }

  /* ================= الأحداث ================= */
  function isImageTarget(t) {
    return Boolean(t && (t.tagName === 'IMG' || (t.closest && t.closest('img'))));
  }
  function bindEvents() {
    var phone = $('phone');
    if (!phone) return;

    phone.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el || !phone.contains(el)) return;
      var action = el.getAttribute('data-action');
      if (action === 'tab') { setTab(el.getAttribute('data-tab')); return; }
      if (action === 'go-home') { setTab('home'); var sc = $('screen'); if (sc) sc.scrollTop = 0; return; }
      if (action === 'go-account') { setTab('account'); return; }
      if (action === 'toggle-eye') {
        state.balanceHidden = !state.balanceHidden;
        savePrefs();
        renderHome();
        toast(state.balanceHidden ? 'تم إخفاء الرصيد.' : 'تم إظهار الرصيد.');
        var eye = $('eyeBtn'); if (eye) { try { eye.focus({ preventScroll: true }); } catch (err) {} }
        return;
      }
      if (action === 'open-deposit') { openSheet('deposit'); return; }
      if (action === 'open-diamond-deposit') { openSheet('diamond-deposit'); return; }
      if (action === 'open-withdraw') { openWithdrawSheet(); return; }
      if (action === 'open-task') { openSheet('task', { id: el.getAttribute('data-id') }); return; }
      if (action === 'open-reward') { openSheet('reward', { id: el.getAttribute('data-id') }); return; }
      if (action === 'open-notifications') { openSheet('notifications'); return; }
      if (action === 'close-sheet') { closeSheet(); return; }
      if (action === 'retry-load') { retryLoad(); return; }
      if (action === 'refresh-all') { refreshAll(); return; }
      if (action === 'set-filter') {
        state.filter = el.getAttribute('data-filter') || 'all';
        renderTasks();
        return;
      }
      if (action === 'set-tx-filter') {
        state.txFilter = el.getAttribute('data-filter') || 'all';
        renderTransactions();
        translateDom($('view-transactions'));
        return;
      }
      if (action === 'set-lang') { setLang(el.getAttribute('data-lang')); return; }
      if (action === 'toggle-friend-notify') { handleToggleFriendNotify(); return; }
      if (action === 'open-data-policy') { openSheet('data-policy'); return; }
      if (action === 'clear-local') { openSheet('confirm-clear'); return; }
      if (action === 'confirm-clear-local') { clearLocal(); return; }
      if (action === 'export-data') { exportData(); return; }
      if (action === 'toggle-tx') { state.expandTx = !state.expandTx; renderAccount(); return; }
      if (action === 'preset') { applyPreset(el); return; }
      if (action === 'submit-deposit') { handleSubmitDeposit(el); return; }
      if (action === 'select-star-pack') { selectStarPack(el.getAttribute('data-diamonds')); return; }
      if (action === 'submit-star-deposit') { handleSubmitStarDeposit(el); return; }
      if (action === 'retry-withdraw-methods') { fetchWithdrawMethods(); return; }
      if (action === 'submit-withdraw') { handleSubmitWithdraw(el); return; }
      if (action === 'submit-task') { handleSubmitTask(el.getAttribute('data-id'), el); return; }
      if (action === 'open-task-url') { openTaskUrl(el.getAttribute('data-id')); return; }
      if (action === 'copy-ref') { copyText(el.getAttribute('data-text')); return; }
      if (action === 'mark-read') { markNotificationsRead(); return; }
    });

    phone.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id === 'depositAmount' || t.id === 'withdrawAmount') updateAmountSummary(t.id);
      if (state.rateLimit) return;
      if (t.id === 'taskProof') clearFormError('taskError');
      if (t.id === 'withdrawAddress') clearFormError('withdrawError');
    });

    phone.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'withdrawMethod' && !state.rateLimit) clearFormError('withdrawError');
    });

    document.addEventListener('keydown', function (e) {
      if (!state.sheet) return;
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
      if (e.key === 'Tab') {
        var layer = $('sheetLayer');
        if (!layer) return;
        var nodes = layer.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
        var focusables = [];
        for (var i = 0; i < nodes.length; i++) if (nodes[i].offsetParent !== null) focusables.push(nodes[i]);
        if (!focusables.length) { e.preventDefault(); return; }
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        var inside = layer.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
      }
    });

    window.addEventListener('resize', layoutIndicator);
    window.addEventListener('orientationchange', function () { setTimeout(layoutIndicator, 220); });

    // حماية النسخ/سحب الصور مع إبقاء زر نسخ المرجع يعمل.
    document.addEventListener('contextmenu', function (e) {
      if (isImageTarget(e.target)) e.preventDefault();
    });
    document.addEventListener('dragstart', function (e) {
      if (isImageTarget(e.target)) e.preventDefault();
    });
    document.addEventListener('selectstart', function (e) {
      var t = e.target;
      if (isImageTarget(t)) { e.preventDefault(); return; }
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (t && t.closest && t.closest('.ref-box code')) e.preventDefault();
    });
  }

  /* ================= التشغيل ================= */
  function boot() {
    readPrefs();
    applyDocumentLang();
    if (!B.isInsideTelegram()) {
      showGate({ type: 'telegram_required' });
      return;
    }
    B.initTelegram();
    bindEvents();

    if (state.isPreview) {
      state.status = 'ready';
      state.errors = {};
      applySnapshot(B.previewSnapshot());
      renderAll();
      setTab('home', { keepScroll: true });
      requestAnimationFrame(layoutIndicator);
      setTimeout(layoutIndicator, 260);
      return;
    }

    var cache = readCache();
    if (cache && cache.snapshot) {
      applySnapshot(cache.snapshot);
      state.staleAt = cache.savedAt || Date.now();
      state.status = 'ready';
    }
    renderAll();
    setTab('home', { keepScroll: true });
    loadData();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { layoutIndicator(); });
    }
    setTimeout(layoutIndicator, 260);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

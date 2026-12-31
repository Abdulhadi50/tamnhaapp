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
    referral: null,
    referralCreating: false,
    vouchers: null,
    myVouchers: null,
    vouchersLoading: false,
    myVouchersLoading: false,
    lastPurchased: null,
    voucherBuying: null,
    redeemBusy: false,
    redeemSuccess: null,
    redeemDraft: '',
    transferBusy: false,
    transferSuccess: null,
    transferFailed: null,
    transferConfirm: null,
    transferSelected: null,
    transferQuery: '',
    transferResults: null,
    transferSearching: false,
    transferError: null,
    transferAmountValue: '',
    transactions: [],
    withdrawals: [],
    notifications: null,
    errors: {},
    staleAt: null,
    loading: false,
    refreshing: false,
    loaded: {},
    loadingKeys: {},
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
    settingsError: null,
    depositTab: 'stars',
    ton: {
      loading: false,
      ready: false,
      unavailable: false,
      address: '',
      memo: '',
      rate: 150,
      minTon: 0.01,
      status: '',
      statusKind: '',
      checking: false,
      timer: null
    },
    wheel: null,
    wheelSpinning: false,
    wheelError: null,
    wheelResult: null,
    wheelAngle: 0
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
    'الإشعارات': 'Notifications',
    'الحساب': 'Account',
    'الرئيسية': 'Home',
    'تحويل': 'Transfer',
    'بطاقاتي': 'My cards',
    'استرداد كود': 'Redeem code',
    'القسائم': 'Vouchers',
    'اشترِ قسيمة واستلم الرمز فورًا.': 'Buy a voucher and get the code instantly.',
    'القسائم غير متاحة حاليًا.': 'Vouchers are unavailable right now.',
    'ما في قسائم متاحة حاليًا': 'No vouchers available right now',
    'عندما تُضاف قسائم جديدة ستظهر هنا.': 'New vouchers will appear here once added.',
    'المبلغ:': 'Value:',
    'السعر:': 'Price:',
    'المتاح:': 'Available:',
    'غير متوفرة حاليًا': 'Unavailable right now',
    'شراء': 'Buy',
    'جارٍ الشراء...': 'Buying...',
    'تم الشراء — رمز القسيمة': 'Purchased — voucher code',
    'تم شراء القسيمة.': 'Voucher purchased.',
    'بطاقات القسائم التي اشتريتها مع رموزها.': 'The voucher cards you bought, with their codes.',
    'بطاقاتي غير متاحة حاليًا.': 'Your cards are unavailable right now.',
    'ما عندك بطاقات بعد': 'You have no cards yet',
    'اشترِ قسيمة من صفحة القسائم وستظهر بطاقتها هنا مع رمزها.': 'Buy a voucher from the vouchers page and its card will appear here with its code.',
    'تصفّح القسائم': 'Browse vouchers',
    'القيمة:': 'Value:',
    'أدخل الكود كما وصلك بالضبط. كل كود له عدد استخدامات وصلاحية محددة.': 'Enter the code exactly as you received it. Each code has its own usage limit and expiry.',
    'كود الاسترداد': 'Redemption code',
    'أدخل الكود هنا': 'Enter the code here',
    'استرداد': 'Redeem',
    'جارٍ الاسترداد...': 'Redeeming...',
    'أدخل الكود أولًا.': 'Enter the code first.',
    'تم استرداد الكود.': 'Code redeemed.',
    'تعذّر استرداد الكود.': 'Could not redeem the code.',
    'أدخل كود القسيمة لإضافة قيمته إلى رصيدك.': 'Enter the voucher code to add its value to your balance.',
    'حوّل مبلغًا من رصيدك إلى مستخدم آخر.': 'Send an amount from your balance to another user.',
    'المبلغ (ل.س)': 'Amount (SYP)',
    'متابعة': 'Continue',
    'رجوع': 'Back',
    'تأكيد التحويل': 'Confirm transfer',
    'جارٍ التحويل...': 'Transferring...',
    'تم التحويل بنجاح.': 'Transfer completed.',
    'تعذّر التحويل.': 'Transfer failed.',
    'أدخل مبلغًا صحيحًا أكبر من صفر.': 'Enter a valid amount greater than zero.',
    'ابحث عن المستخدم': 'Find a user',
    'ID أو @username': 'ID or @username',
    'ابحث بالمعرّف (ID) أو اسم المستخدم (@username).': 'Search by ID or username (@username).',
    'جارٍ البحث...': 'Searching...',
    'ما في مستخدم بهذا الاسم أو المعرّف.': 'No user matches this name or ID.',
    'لازم يكون مسجّل بالتطبيق.': 'The user must be registered in the app.',
    'تعذّر البحث.': 'Search failed.',
    'المستخدم المختار': 'Selected user',
    'تغيير': 'Change',
    'تحويل إلى': 'Send to',
    'تم التحويل بنجاح': 'Transfer completed',
    'تعذّر التحويل': 'Transfer failed',
    'حاول مرة أخرى': 'Try again',
    'إغلاق': 'Close',
    'رصيدك الحالي:': 'Your balance:',
    'الرصيد بعد التحويل:': 'Balance after transfer:',
    'تأكيد التحويل إلى': 'Confirm transfer to',
    'هذه العملية غير متاحة لحسابك حاليًا.': 'This operation is unavailable for your account right now.',
    'شراء قسيمة': 'Voucher purchase',
    'استرداد كود': 'Code redemption',
    'تحويل وارد': 'Transfer in',
    'تحويل صادر': 'Transfer out',
    'إحالة الأصدقاء': 'Refer friends',
    'ادعُ أصدقاءك واربح ماسات': 'Invite friends and earn diamonds',
    'دعوة الأصدقاء': 'Invite friends',
    'اربح مكافأة عن كل صديق ينضم عبر رابطك.': 'Earn a reward for every friend who joins with your link.',
    'عدد المدعوين': 'Invited friends',
    'الأرباح (ماسة)': 'Earnings (diamonds)',
    'مكافأة صديقك (ماسة)': 'Your friend reward (diamonds)',
    'رابط المشاركة': 'Share link',
    'مشاركة الرابط': 'Share link',
    'فتح التطبيق عبر الرابط': 'Open the app via link',
    'إنشاء رابط الإحالة': 'Create referral link',
    'جارٍ الإنشاء...': 'Creating...',
    'الإحالة غير متاحة حاليًا.': 'Referrals are unavailable right now.',
    'لم يتم إنشاء رابط الإحالة بعد.': 'The referral link has not been created yet.',
    'تحصل أنت وصديقك على مكافأة عند انضمامه عبر رابطك.': 'You and your friend both get a reward when they join through your link.',
    'تظهر المكافأة عند تفعيل برنامج الإحالة.': 'The reward appears once the referral program is enabled.',
    'مهمة يومية': 'Daily task',
    'إتمام المهمة': 'Complete task',
    'المهمة اليومية تُحتسب فورًا بدون مراجعة.': 'The daily task is credited instantly with no review.',
    'أكمل الخطوات في الرابط ثم ارجع واضغط إتمام المهمة.': 'Finish the steps in the link, then come back and tap Complete task.',
    'تم إتمام المهمة اليومية وأُضيفت المكافأة.': 'Daily task completed and reward added.',
    'أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.': 'Task sent for review. The reward is added after approval.',
    'المهمة قيد المراجعة. لا تُضاف المكافأة حتى يتم اعتمادها.': 'The task is under review. The reward is added only after approval.',
    'المهام': 'Tasks',
    'الجوائز': 'Rewards',
    'السجل': 'History',
    'حسابي': 'My account',
    'التنقل الرئيسي': 'Main navigation',
    'فلتر المهام': 'Task filter',
    'رصيدك': 'Your balance',
    'رصيد الماسات': 'Diamond balance',
    'تحديث المعلومات': 'Refresh data',
    'يعيد جلب الرصيد والمهام والسجل من جديد.': 'Reloads your balance, tasks and history.',
    'رصيدك من الماسات': 'Your diamond balance',
    'إيداع الماسات بالنجوم': 'Deposit diamonds with Stars',
    'إيداع الماسات بنجوم تيليجرام': 'Deposit diamonds with Telegram Stars',
    'إيداع الماسات عبر TON': 'Deposit diamonds via TON',
    'إيداع الماسات': 'Deposit diamonds',
    'تمت إضافة ماساتك': 'Diamonds added',
    'تم الإيداع': 'Deposit complete',
    'الماسات المضافة': 'Diamonds added',
    'النجوم المدفوعة': 'Stars paid',
    'رصيدك بعد الإيداع': 'Balance after deposit',
    'المرجع': 'Reference',
    'أُكّد الدفع من تيليجرام وأُضيفت الماسات إلى رصيدك.': 'Telegram confirmed the payment and the diamonds were added to your balance.',
    'أُضيفت الماسات إلى رصيدك بعد تأكيد التحويل.': 'The diamonds were added to your balance after the transfer was confirmed.',
    'إذا لم يظهر الرصيد الجديد فورًا فسيُحدَّث تلقائيًا خلال ثوانٍ.': 'If the new balance does not appear right away, it updates automatically within seconds.',
    'إيداع': 'Deposit',
    'سحب': 'Withdraw',
    'نجوم تيليجرام': 'Telegram Stars',
    'TON': 'TON',
    'إيداع TON': 'TON deposit',
    'الميمو (مطلوب)': 'Memo (required)',
    'عنوان الاستلام (TON)': 'TON receive address',
    'نسخ': 'Copy',
    'تحقّق من الإيداع': 'Check deposit',
    'جارٍ التحقق...': 'Checking...',
    'إيداع TON غير متاح حاليًا.': 'TON deposit is unavailable right now.',
    'أرسل المبلغ إلى العنوان مع كتابة الميمو كما هو. الإيداع بدون الميمو قد لا يُحتسب.': 'Send the amount to the address and include the memo exactly as shown. A transfer without the memo may not be credited.',
    'أرسل المبلغ ثم اضغط «تحقّق من الإيداع». نتحقق تلقائيًا كل بضع ثوانٍ.': 'Send the amount, then tap Check deposit. We check automatically every few seconds.',
    'لم يصل إيداع بعد. سنتحقق تلقائيًا كل بضع ثوانٍ.': 'No deposit found yet. We will check again automatically every few seconds.',
    'تمت إضافة ماساتك.': 'Your diamonds were added.',
    'الحد الأدنى': 'Minimum',
    'قريبًا': 'Soon',
    'العمليات المالية غير متاحة حاليًا.': 'Money operations are unavailable right now.',
    '100 ماسة = 10 نجوم': '100 diamonds = 10 Stars',
    '10 ماسات لكل نجمة · الدفع عبر Telegram Stars': '10 diamonds per Star · Paid with Telegram Stars',
    '10 ماسات لكل نجمة': '10 diamonds per Star',
    'غير متاح حاليًا': 'Unavailable right now',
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
    'عندما تُضاف مهام جديدة ستظهر هنا مع مكافأة كل مهمة.': 'New tasks will appear here with their rewards.',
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
    'تم إخفاء الرصيد.': 'Balance hidden.',
    'تم إظهار الرصيد.': 'Balance shown.',
    'أنجز المهام المتاحة واحصل على ماسات. المكافأة تُضاف فقط بعد اعتماد المهمة.': 'Complete available tasks and earn diamonds. Rewards are added only after the task is approved.',
    'الكل': 'All',
    'متاحة': 'Available',
    'مراجعة': 'Review',
    'مكتملة': 'Completed',
    'قيد المراجعة': 'Under review',
    'غير مقبولة': 'Rejected',
    'إنجاز المهمة': 'Complete task',
    'التفاصيل': 'Details',
    'لا توجد مهام في هذا القسم': 'No tasks in this section',
    'جرّب فلترًا آخر أو حدّث لاحقًا.': 'Try another filter or refresh later.',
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
    'اجمع الماسات واستبدلها بجوائز. الاستبدال لا يكتمل إلا بعد التأكيد.': 'Collect diamonds and redeem rewards. Redemption completes only after confirmation.',
    'الماسات تُضاف بعد اعتماد المهام. الاستبدال يتم من متجر الجوائز عند توفّره.': 'Diamonds are added after task approval. Redemptions open when the rewards store is available.',
    'متجر الجوائز قيد التجهيز': 'Rewards store coming soon',
    'لم تُضف جوائز بعد. عندما تتوفر ستظهر هنا مع تكلفة كل جائزة، والاستبدال يتم بعد التأكيد.': 'No rewards have been added yet. They will appear here with their cost once available.',
    'متجر الجوائز': 'Rewards store',
    'كيف تجمع الماسات؟': 'How to earn diamonds',
    'اختر مهمة متاحة': 'Pick an available task',
    'افتح تبويب المهام واقرأ شروط المهمة ومكافأتها.': 'Open Tasks and read the task terms and reward.',
    'أرسل المهمة للمراجعة': 'Submit the task for review',
    'بعد الإرسال تصبح حالتها «قيد المراجعة» ولا تُضاف المكافأة فورًا.': 'After submitting, it becomes Under review; the reward is not added immediately.',
    'استبدل عند الجاهزية': 'Redeem when ready',
    'عند اعتماد المهمة تُضاف الماسات، وعندها يمكنك اختيار جائزة من المتجر.': 'When approved, diamonds are added and you can choose a reward.',
    'جائزة': 'Reward',
    'معلومات حسابك وسجل عملياتك وإعداداتك.': 'Your profile, activity, and settings.',
    'عضو منذ': 'Member since',
    'نشط': 'Active',
    'رصيد ل.س': 'SYP balance',
    'سحب قيد المراجعة': 'Pending withdrawals',
    'طلبات السحب': 'Withdrawal requests',
    'لا توجد طلبات سحب': 'No withdrawal requests',
    'عند إرسال طلب سحب سيظهر هنا مع حالته.': 'Your withdrawal requests will appear here with their status.',
    'الإصدار': 'Version',
    'الإعدادات': 'Settings',
    'إشعار انضمام صديق': 'Friend join notification',
    'أرسل إشعارًا عند انضمام صديق عبر رابط الدعوة.': 'Notify me when a friend joins through my invite link.',
    'اللغة': 'Language',
    'العربية': 'Arabic',
    'جارٍ الحفظ...': 'Saving...',
    'تم حفظ الإعداد.': 'Setting saved.',
    'تعذّر حفظ الإعداد. حاول مرة أخرى.': 'Could not save the setting. Try again.',
    'إعدادات الحساب غير متاحة حاليًا.': 'Account settings are unavailable right now.',
    'عبر تيليجرام': 'via Telegram',
    'إغلاق': 'Close',
    'المبلغ': 'Amount',
    'طريقة السحب': 'Withdrawal method',
    'عنوان الاستلام': 'Payout address',
    'إرسال طلب السحب': 'Submit withdrawal request',
    'الرصيد المتاح': 'Available balance',
    'سيُحجز من رصيدك': 'Will be held from your balance',
    'اختر الباقة': 'Choose a package',
    'ستحصل على': 'You receive',
    'التكلفة بالنجوم': 'Cost in Stars',
    'رصيدك الحالي': 'Current balance',
    'جارٍ تجهيز الفاتورة...': 'Preparing invoice...',
    'طرق السحب غير متاحة': 'Withdrawal methods unavailable',
    'جارٍ تحميل الطرق...': 'Loading methods...',
    'تعذّر تحميل الطرق': 'Could not load methods',
    'لا توجد طرق متاحة': 'No methods available',
    'الطلب غير متاح': 'Request unavailable',
    'إعادة المحاولة': 'Try again',
    'لوحة الإدارة': 'Admin panel',
    'إدارة المستخدمين والمهام والطلبات': 'Manage users, tasks, and requests',
    'جارٍ تحميل طرق السحب...': 'Loading withdrawal methods...',
    'اختر طريقة السحب.': 'Choose a withdrawal method.',
    'اختر المبلغ وطريقة الاستلام وأدخل العنوان.': 'Enter the amount, method, and payout address.',
    'افتح التطبيق من تيليجرام': 'Open the app from Telegram',
    'تعذّر فتح التطبيق': 'Could not open the app',
    'افتح التطبيق من داخل تيليجرام': 'Open the app inside Telegram',
    'لازم تفتح الرابط من بوت تمنّها داخل تيليجرام حتى نتأكد من حسابك. ما منعرض أي أرقام بدون حساب موثّق.': 'Open the link from the Tamnha bot inside Telegram so we can verify your account. No balances are shown without a verified account.',
    'التطبيق يعمل فقط داخل تيليجرام. افتح الرابط من بوت تمنّها داخل التطبيق للمتابعة.': 'The app works only inside Telegram. Open the link from the Tamnha bot to continue.',
    'هذا الحساب موقوف': 'This account is suspended',
    'لا يمكن استخدام التطبيق بهذا الحساب حاليًا.': 'This account cannot use the app right now.',
    'الخدمة غير متاحة حاليًا': 'Service unavailable',
    'الخدمة غير متاحة حاليًا. حاول لاحقًا أو تواصل مع الدعم.': 'The service is unavailable right now. Try later or contact support.',
    'طلبات كثيرة حاليًا': 'Too many requests',
    'تم تجاوز عدد الطلبات المسموح به. أعد المحاولة بعد قليل.': 'Too many requests. Try again shortly.',
    'تعذّر الاتصال بالخدمة': 'Could not connect to the service',
    'تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.': 'Check your connection and try again.',
    'السبب:': 'Reason:',
    'انتظر قليلًا': 'Please wait',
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
    'جرّب تصنيفًا آخر أو حدّث الصفحة.': 'Try another category or refresh.',
    'تصنيف المعاملات': 'Transaction categories',
    'عرض السجل الكامل': 'Open full history',
    'كل الحركات ما عدا الإيداع والسحب.': 'All activity except deposits and withdrawals.',
    'اختر لغة الواجهة': 'Choose the interface language',
    'تعذّر تحديث المعلومات الآن.': 'Could not refresh right now.',
    'تم تحديث المعلومات.': 'Information updated.',
    'عملية': 'transaction',
    'عمليات': 'transactions',
    'طلب': 'requests',
    'تم النسخ.': 'Copied.',
    'تعذّر النسخ تلقائيًا.': 'Could not copy automatically.',
    'تم استلام طلب السحب': 'Withdrawal request received',
    'طلبك مسجّل قيد المراجعة. المبلغ محجوز من رصيدك، ولا يُعتبر السحب مكتملًا حتى تتم معالجته.': 'Your request is under review. The amount is held from your balance, and the withdrawal is not complete until it is processed.',
    'الرصيد بعد الحجز': 'Balance after hold',
    'الحالة': 'Status',
    'الطريقة': 'Method',
    'العنوان': 'Address',
    'تفاصيل المهمة': 'Task details',
    'فتح رابط المهمة': 'Open task link',
    'الإثبات (مطلوب)': 'Proof (required)',
    'ملاحظة أو إثبات (اختياري)': 'Note or proof (optional)',
    'إرسال المهمة': 'Submit task',
    'الإرسال غير متاح': 'Submission unavailable',
    'تفاصيل الجائزة': 'Reward details',
    'استبدال الجوائز غير مفعّل حاليًا؛ لا يمكن إتمام الاستبدال من الواجهة الآن.': 'Reward redemption is not available right now.',
    'المكافأة': 'Reward',
    'جواهر': 'Gems',
    'مكافأة نقدية': 'Cash reward',
    'غير محددة': 'Not specified',
    'حالة المهمة: مكتملة.': 'Task status: completed.',
    'لم تُقبل المهمة.': 'The task was not accepted.',
    'لا توجد إشعارات': 'No notifications',
    'ستظهر هنا تحديثات المهام وطلبات السحب والجوائز عند توفّرها.': 'Task, withdrawal, and reward updates will appear here when available.',
    'تحديثات حسابك': 'Your account updates',
    'جديد': 'New',
    'تعليم الكل كمقروء': 'Mark all as read',
    'تم تعليم كل الإشعارات كمقروءة.': 'All notifications marked as read.',
    'لا يوجد وصف إضافي لهذه المهمة.': 'No extra description for this task.',
    'أكمل الخطوات في الرابط ثم ارجع وأرسل المهمة للمراجعة.': 'Complete the steps in the link, then come back and submit the task for review.',
    'الحد الأقصى 2000 حرف. الإرسال لا يضيف المكافأة فورًا؛ المهمة تصبح قيد المراجعة.': 'Maximum 2000 characters. Submitting does not add the reward immediately; the task becomes under review.',
    'اكتب رقم العملية أو أي تفاصيل تساعد في المراجعة.': 'Write the transaction number or any details that help the review.',
    'رقم المحفظة أو عنوان الاستلام (3 أحرف على الأقل)': 'Wallet number or payout address (at least 3 characters)',
    'يُطلب عنوان بطول 3 إلى 500 حرف.': 'An address of 3 to 500 characters is required.',
    'يُحجز المبلغ فور إرسال الطلب ويبقى قيد المراجعة. وصول المبلغ لا يُعتبر مؤكدًا حتى تتم معالجة الطلب.': 'The amount is held once the request is sent and stays under review. It is not considered received until the request is processed.',
    'تُفتح فاتورة نجوم تيليجرام الرسمية. لا تُضاف الماسات إلا بعد تأكيد الدفع؛ وإن أُلغيت الفاتورة لا يُخصم شيء.': 'The official Telegram Stars invoice opens. Diamonds are added only after payment is confirmed; if the invoice is cancelled, nothing is charged.',
    'إيداع الماسات بالنجوم غير متاح حاليًا.': 'Diamond deposit with Stars is unavailable right now.',
    'اختر باقة صحيحة من الباقات المتاحة.': 'Choose a valid package.',
    'الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.': 'Star payment is available only inside the Telegram app.',
    'فشلت عملية الدفع. لم تُضف أي ماسة. جرّب مرة أخرى.': 'Payment failed. No diamonds were added. Try again.',
    'أُلغيت عملية الدفع. لم تُضف أي ماسة.': 'Payment cancelled. No diamonds were added.',
    'تعذّر فتح نافذة الدفع. حدّث تيليجرام وحاول مرة أخرى.': 'Could not open the payment window. Update Telegram and try again.',
    'جارٍ إنشاء الطلب...': 'Creating request...',
    'جارٍ إرسال الطلب...': 'Sending request...',
    'جارٍ الإرسال...': 'Sending...',
    'الإرسال': 'Send',
    'إرسال': 'Send',
    'أدخل مبلغًا صحيحًا أكبر من صفر (منزلتان عشريتان كحد أقصى).': 'Enter a valid amount greater than zero (up to two decimals).',
    'المبلغ أكبر من رصيدك المتاح': 'The amount is more than your available balance',
    'أدخل عنوان استلام صحيحًا (من 3 إلى 500 حرف).': 'Enter a valid payout address (3 to 500 characters).',
    'الإثبات طويل جدًا (الحد 2000 حرف).': 'The proof is too long (limit 2000 characters).',
    'هذه المهمة تتطلب إثباتًا أو ملاحظة قبل الإرسال.': 'This task requires proof or a note before submitting.',
    'الطلب غير متاح لهذا الحساب حاليًا.': 'This request is unavailable for this account right now.',
    'الإرسال غير متاح لهذا الحساب حاليًا.': 'Submission is unavailable for this account right now.',
    'أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.': 'The task was submitted for review. The reward is added after approval.',
    'استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.': 'We received the withdrawal request. The amount is held under review.',
    'رابط المهمة غير متاح.': 'The task link is unavailable.',
    'تمت إضافة ماساتك.': 'Your diamonds were added.',
    'الرصيد الحالي': 'Current balance',
    'إضافة أموال': 'Add money',
    'العمليات': 'Activity',
    'الخدمات': 'Services',
    'عجلة الحظ': 'Lucky wheel',
    'جرّب حظك': 'Try your luck',
    'حظ أوفر المرة الجاية': 'Better luck next time',
    'مرة كل يوم': 'Once a day',
    'متاحة اليوم': 'Available today',
    'رجّع غدًا': 'Back tomorrow',
    'جرّبت اليوم — رجّع غدًا': 'You played today — come back tomorrow',
    'جرّب حظك مرة كل يوم': 'Try your luck once a day',
    'عجلة الحظ غير متاحة حاليًا.': 'The wheel is unavailable right now.',
    'جارٍ الدوران...': 'Spinning...',
    'تعذّر تدوير العجلة. حاول مرة أخرى.': 'Could not spin. Try again.',
    'جائزة العجلة': 'Wheel prize',
    'ربحت': 'You won',
    'دوّر العجلة واربح ماسات أو رصيدًا.': 'Spin the wheel and win diamonds or balance.',
    'دوّر العجلة مرة كل يوم': 'Spin the wheel once a day'
  };
  var EN_KEYS = Object.keys(EN_TEXT).sort(function (a, b) { return b.length - a.length; });
  var EN_RULES = [
    [/^([\d,]+) ماسة$/g, '$1 Diamonds'],
    [/^([\d,]+) ل\.س$/g, '$1 SYP'],
    [/^([\d,]+) عملية$/g, '$1 transactions'],
    [/^([\d,]+) طلب$/g, '$1 requests'],
    [/^([\d,]+) جوائز$/g, '$1 rewards'],
    [/^عضو منذ (.+)$/, 'Member since $1'],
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
    var attrs = ['placeholder', 'aria-label', 'title', 'alt'];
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
  var DIAMOND_PACKS = [100, 200, 300, 500, 750, 1000, 2000, 5000];
  var TON_ADDRESS_FALLBACK = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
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
  // عرض مبالغ الليرة بالواجهة: الجزء الصحيح كبير والكسر الصغير مرتفع (نمط بطاقة الرصيد).
  function fmtSypHtml(n) {
    var s = fmtSyp(n);
    if (s === '—') return '—';
    var dot = s.lastIndexOf('.');
    var whole = dot >= 0 ? s.slice(0, dot) : s;
    var frac = dot >= 0 ? s.slice(dot) : '';
    return '<span class="syp" dir="ltr"><b class="syp-int">' + esc(whole) + '</b>' + (frac ? '<sup class="syp-frac">' + esc(frac) + '</sup>' : '') + '</span>';
  }
  function fmtNum(n) { return fmtInt(n); }
  function maskCls() { return state.balanceHidden ? ' masked' : ''; }
  function fmtTon(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    return String(Math.round(v * 10000) / 10000);
  }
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
        referral: state.referral,
        vouchers: state.vouchers,
        myVouchers: state.myVouchers,
        transactions: state.transactions,
        withdrawals: state.withdrawals,
        notifications: state.notifications,
        wheel: state.wheel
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
      return '<span class="task-reward">' + icon('gem') + '<span dir="ltr" class="masked-value' + maskCls() + '">+' + fmtNum(t.rewardDiamonds) + '</span></span>';
    }
    if (t.rewardGems && t.rewardGems > 0) {
      return '<span class="task-reward">' + icon('gem') + '<span dir="ltr" class="masked-value' + maskCls() + '">+' + fmtNum(t.rewardGems) + '</span></span>';
    }
    if (t.rewardSyp && t.rewardSyp > 0) {
      return '<span class="task-reward"><span dir="ltr" class="masked-value' + maskCls() + '">+' + fmtSypHtml(t.rewardSyp) + '</span><span>ل.س</span></span>';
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
    if (snap.referral !== undefined) state.referral = snap.referral;
    if (snap.vouchers !== undefined) state.vouchers = snap.vouchers;
    if (snap.myVouchers !== undefined) state.myVouchers = snap.myVouchers;
    if (Array.isArray(snap.transactions)) state.transactions = snap.transactions;
    if (Array.isArray(snap.withdrawals)) state.withdrawals = snap.withdrawals;
    if (snap.notifications !== undefined) state.notifications = snap.notifications;
    if (snap.wheel !== undefined) state.wheel = snap.wheel;
    applyNotificationRead();
  }

  // جلب كل صفحة عند زيارتها فقط؛ ما يُجلب يبقى بالذاكرة (+ localStorage) ولا يُعاد جلبه بنفس الجلسة.
  var LOADERS = {
    profile: function () { return B.loadProfile(); },
    tasks: function () { return B.loadTasks(); },
    transactions: function () { return B.loadTransactions(); },
    withdrawals: function () { return B.loadWithdrawals(); },
    rewards: function () { return B.loadRewards(); },
    withdrawMethods: function () { return B.loadWithdrawMethods(); },
    notifications: function () { return B.loadNotifications(); },
    referral: function () { return B.loadReferral(); },
    vouchers: function () { return B.loadVouchers(); },
    myVouchers: function () { return B.loadMyVouchers(); },
    wheel: function () { return B.loadWheel(); }
  };
  function applyKey(k, value) {
    if (k === 'profile') state.profile = value;
    else if (k === 'withdrawMethods') state.withdrawMethods = Array.isArray(value) ? value : [];
    else state[k] = value;
  }
  async function ensureData(keys, opts) {
    opts = opts || {};
    var list = (Array.isArray(keys) ? keys : [keys]).filter(function (k) { return Boolean(LOADERS[k]); });
    var jobs = [];
    list.forEach(function (k) {
      if (state.loadingKeys[k]) return;
      if (!opts.force && state.loaded[k]) return;
      if (state.isPreview) { state.loaded[k] = true; return; }
      state.loadingKeys[k] = true;
      jobs.push({
        k: k,
        p: LOADERS[k]().then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; })
      });
    });
    var errors = {};
    if (!jobs.length) return { errors: errors };
    var out = await Promise.all(jobs.map(function (j) { return j.p; }));
    state.errors = state.errors || {};
    out.forEach(function (r, i) {
      var k = jobs[i].k;
      state.loadingKeys[k] = false;
      if (r.ok) {
        applyKey(k, r.v);
        state.loaded[k] = true;
        delete state.errors[k];
      } else {
        errors[k] = B.toErrorInfo(r.e);
        state.errors[k] = errors[k];
      }
    });
    if (Object.keys(errors).length === 0) state.staleAt = null;
    saveCache();
    return { errors: errors };
  }
  // الرئيسية: profile + آخر العمليات. المهام/الجوائز/السجل/حسابي: بيانات صفحتها فقط.
  function tabKeys(tab) {
    if (tab === 'home') return ['profile', 'transactions', 'wheel'];
    if (tab === 'tasks') return ['tasks'];
    if (tab === 'rewards') return ['rewards', 'wheel'];
    if (tab === 'transactions') return ['transactions'];
    if (tab === 'account') return ['profile', 'transactions', 'withdrawals'];
    return [];
  }
  async function loadTabData(tab, force) {
    if (state.isPreview || state.gate || state.status !== 'ready') return;
    var keys = tabKeys(tab).filter(function (k) { return force || !state.loaded[k]; });
    if (!keys.length) return;
    await ensureData(keys, { force: !!force });
    if (state.tab === tab) renderAll();
  }
  async function loadData(force) {
    if (state.loading) return;
    state.loading = true;
    if (state.status !== 'ready') {
      state.status = 'loading';
      renderAll();
    }
    var res;
    try {
      res = await ensureData(['profile', 'transactions', 'wheel'], { force: force !== false });
    } catch (e) {
      res = { errors: { profile: B.toErrorInfo(e) } };
    }
    var errs = res.errors || {};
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
      // فشل اتصال: إن وُجدت نسخة محفوظة نعرضها بوضوح كنسخة غير محدثة
      if (state.profile) {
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
    if (state.profile && state.profile.status === 'banned') {
      state.loading = false;
      showGate({ type: 'banned', reason: state.profile.statusReason || '' });
      return;
    }
    state.status = 'ready';
    hideGate();
    state.loading = false;
    renderAll();
    bootstrapAdmin();
  }
  async function fetchWithdrawMethods(force) {
    if (state.isPreview || state.withdrawMethodsLoading) return;
    state.withdrawMethodsLoading = true;
    if (state.sheet && state.sheet.type === 'withdraw') renderSheet();
    try {
      await ensureData(['withdrawMethods'], { force: force !== false });
    } finally {
      state.withdrawMethodsLoading = false;
      if (state.sheet && state.sheet.type === 'withdraw') renderSheet();
      else renderAll();
    }
  }
  // تحديث مستهدف بعد العمليات المالية: الرصيد/السجل المتأثر فقط (وليس كل البيانات).
  async function refreshQuiet(keys) {
    if (state.isPreview || !Array.isArray(keys)) return;
    await ensureData(keys, { force: true });
    if (!state.sheet) renderAll();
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
      title = 'الخدمة غير متاحة حاليًا';
      text = g.message || 'الخدمة غير متاحة حاليًا. حاول لاحقًا أو تواصل مع الدعم.';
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
      '<div class="gate-head">' +
        '<span class="gate-ico ' + cls + '" aria-hidden="true">' + icon(ico, 'icon-lg') + '</span>' +
        '<h2>' + esc(title) + '</h2>' +
      '</div>' +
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

  function quickActionsHtml() {
    var items = [
      { action: 'open-transfer', icon: 'send', label: 'تحويل' },
      { action: 'open-my-vouchers', icon: 'wallet', label: 'بطاقاتي' },
      { action: 'open-redeem', icon: 'receipt', label: 'استرداد كود' },
      { action: 'open-vouchers', icon: 'gift', label: 'القسائم' }
    ];
    return '<div class="quick-grid">' + items.map(function (it) {
      return '<button class="quick-btn" type="button" data-action="' + it.action + '">' +
        '<span class="quick-ico">' + icon(it.icon) + '</span><span class="quick-label">' + it.label + '</span></button>';
    }).join('') + '</div>';
  }
  /* ================= عجلة الحظ ================= */
  var WHEEL_PALETTE = ['#0F8B8D', '#FF9F1C', '#F0526B', '#A78BFA', '#22C55E', '#38BDF8'];
  var WHEEL_NONE_COLOR = '#E9EDF7';
  function wheelPrizes() {
    var w = state.wheel;
    return (w && Array.isArray(w.prizes) && w.prizes.length) ? w.prizes.slice(0, 10) : [];
  }
  function wheelPoint(cx, cy, r, deg) {
    var rad = deg * Math.PI / 180;
    return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
  }
  function wheelSegmentsSvg(prizes, winIdx) {
    var n = prizes.length;
    var seg = 360 / n;
    var cx = 100, cy = 100, r = 97;
    var parts = ['<circle cx="100" cy="100" r="99" fill="#ffffff" stroke="#E6EAF5" stroke-width="1.6"/>'];
    for (var i = 0; i < n; i++) {
      var p = prizes[i];
      var mid = i * seg;
      var a0 = mid - seg / 2, a1 = mid + seg / 2;
      var s = wheelPoint(cx, cy, r, a0), e = wheelPoint(cx, cy, r, a1);
      var color = p.kind === 'none' ? WHEEL_NONE_COLOR : WHEEL_PALETTE[i % WHEEL_PALETTE.length];
      parts.push('<path' + (winIdx === i ? ' class="wheel-seg-win"' : '') + ' d="M' + cx + ' ' + cy + ' L' + s.x.toFixed(2) + ' ' + s.y.toFixed(2) +
        ' A' + r + ' ' + r + ' 0 0 1 ' + e.x.toFixed(2) + ' ' + e.y.toFixed(2) + ' Z" fill="' + color + '" stroke="#ffffff" stroke-width="2"/>');
      if (p.kind === 'none') {
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-70)">' +
          '<circle r="12" fill="#F7F9FE"/>' +
          '<use href="#i-gift" x="-9" y="-9" width="18" height="18" style="color:#9AA0B6"/></g>');
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-50)">' +
          '<text x="0" y="4" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8A8F98" font-family="Tajarib, system-ui, sans-serif">' + esc(L('حظ', 'No')) + '</text></g>');
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-39)">' +
          '<text x="0" y="4" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8A8F98" font-family="Tajarib, system-ui, sans-serif">' + esc(L('أوفر', 'luck')) + '</text></g>');
      } else {
        var ico = p.kind === 'syp' ? 'coin' : 'gem';
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-74)">' +
          '<circle r="11" fill="#ffffff" fill-opacity="0.94"/>' +
          '<use href="#i-' + ico + '" x="-8" y="-8" width="16" height="16"/></g>');
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-54)">' +
          '<text x="0" y="4" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff" font-family="Tajarib, system-ui, sans-serif">' + esc(fmtNum(p.amount)) + '</text></g>');
        parts.push('<g transform="translate(100 100) rotate(' + mid + ') translate(0,-41)">' +
          '<text x="0" y="4" text-anchor="middle" font-size="8.5" font-weight="700" fill="rgba(255,255,255,0.92)" font-family="Tajarib, system-ui, sans-serif">' + (p.kind === 'syp' ? esc(L('ل.س', 'SYP')) : esc(L('ماسة', 'gems'))) + '</text></g>');
      }
      var d = wheelPoint(cx, cy, 99, a0);
      parts.push('<circle cx="' + d.x.toFixed(2) + '" cy="' + d.y.toFixed(2) + '" r="1.9" fill="#DCE3F1"/>');
    }
    return parts.join('');
  }
  // رسمة العجلة (تُستخدم في بطاقة الرئيسية وبطاقة المكافآت).
  function wheelArtSvg(prizes) {
    if (prizes && prizes.length) return '<svg viewBox="0 0 200 200" aria-hidden="true">' + wheelSegmentsSvg(prizes, -1) + '</svg>';
    return '<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="96" fill="#ffffff" stroke="#E6EAF5" stroke-width="2"/><use href="#i-gem" x="68" y="68" width="64" height="64"/></svg>';
  }
  function wheelStageHtml(prizes, winIdx) {
    return '<div class="wheel-stage">' +
        '<svg class="wheel-pointer" width="36" height="30" viewBox="0 0 36 30" aria-hidden="true">' +
          '<path d="M18 30 3.5 6.4C2.2 4.3 3.7 1.6 6.2 1.6h23.6c2.5 0 4 2.7 2.7 4.8Z" fill="#0a0a0a"/>' +
        '</svg>' +
        '<div class="wheel-disc" style="transform:rotate(' + Number(state.wheelAngle || 0).toFixed(2) + 'deg)">' +
          '<svg viewBox="0 0 200 200" aria-hidden="true">' + wheelSegmentsSvg(prizes, winIdx) + '</svg>' +
        '</div>' +
        '<span class="wheel-hub" aria-hidden="true">' + icon('sparkles') + '</span>' +
      '</div>';
  }
  function wheelResultHtml() {
    var r = state.wheelResult;
    if (!r || !r.prize) return '';
    var p = r.prize;
    var m = state.balanceHidden ? ' masked' : '';
    if (p.kind === 'none') {
      return '<div class="wheel-win is-none">' + icon('gift') + '<span>' + L('حظ أوفر المرة الجاية', 'Better luck next time') + '</span></div>';
    }
    if (p.kind === 'syp') {
      return '<div class="wheel-win">' + icon('coin') + '<span>' + L('ربحت', 'You won') + ' ' + (state.balanceHidden ? '<b class="masked">' + fmtSypHtml(p.amount) + '</b>' : fmtSypHtml(p.amount)) + ' ' + L('ل.س', 'SYP') + '</span></div>';
    }
    return '<div class="wheel-win">' + icon('gem') + '<span>' + L('ربحت', 'You won') + ' <b class="' + m + '" dir="ltr">' + esc(fmtNum(p.amount)) + '</b> ' + L('ماسة', 'diamonds') + '</span></div>';
  }
  function wheelCardHtml(opts) {
    opts = opts || {};
    var w = state.wheel;
    if (!w) return '';
    var prizes = wheelPrizes();
    if (!prizes.length) return '';
    var spinning = state.wheelSpinning;
    var winIdx = -1;
    if (!spinning && state.wheelResult && state.wheelResult.prize) winIdx = wheelPrizeIndex(prizes, state.wheelResult.prize);
    var action;
    if (spinning) {
      action = '<button class="wheel-btn" type="button" disabled>' + L('جارٍ الدوران...', 'Spinning...') + '</button>';
    } else if (w.spinsLeft > 0) {
      action = '<button class="wheel-btn" type="button" data-action="wheel-spin"' + (state.isPreview ? ' disabled' : '') + '>' + L('جرّب حظك', 'Try your luck') + '</button>';
    } else {
      action = '<div class="wheel-done" role="status">' + L('جرّبت اليوم — رجّع غدًا', 'You played today — come back tomorrow') + '</div>';
    }
    var head = opts.head === false ? '' :
      '<div class="wheel-head">' +
        '<h2>' + L('عجلة الحظ', 'Lucky wheel') + '</h2>' +
        '<span class="wheel-tag">' + L('مرة كل يوم', 'Once a day') + '</span>' +
      '</div>';
    return '<section class="wheel-card' + (spinning ? ' is-spinning' : '') + '" aria-label="' + esc(L('عجلة الحظ', 'Lucky wheel')) + '">' +
      head +
      wheelStageHtml(prizes, winIdx) +
      (state.wheelError ? '<div class="wheel-err" role="alert">' + esc(state.wheelError) + '</div>' : '') +
      wheelResultHtml() +
      action +
    '</section>';
  }
  // صفحة عجلة الحظ المنفصلة (تُفتح من بطاقة الرئيسية أو من المكافآت).
  function wheelSheet() {
    var title = L('عجلة الحظ', 'Lucky wheel');
    var sub = L('جرّب حظك مرة كل يوم', 'Try your luck once a day');
    var w = state.wheel;
    var body;
    if (!w && state.loadingKeys && state.loadingKeys.wheel) {
      body = '<div class="list-state"><span class="spinner"></span><span>' + esc(L('جارٍ التحميل...', 'Loading...')) + '</span></div>';
    } else if (!w) {
      body = formNote(L('عجلة الحظ غير متاحة حاليًا.', 'The wheel is unavailable right now.'), 'danger') +
        '<button class="btn light block retry-methods" type="button" data-action="retry-wheel">' + esc(L('إعادة المحاولة', 'Try again')) + '</button>';
    } else {
      body = wheelCardHtml({ head: false });
    }
    return sheetShell(title, sub, body, '', { page: true });
  }
  // بطاقة عجلة الحظ في الرئيسية: خلفية فاتحة، رسمة العجلة بجانب العنوان، وزر «جرّب حظك».
  function wheelPromoHtml() {
    var prizes = wheelPrizes();
    var w = state.wheel;
    var spinsLeft = w ? Number(w.spinsLeft || 0) : 0;
    var tag = w ? (spinsLeft > 0 ? L('متاحة اليوم', 'Available today') : L('رجّع غدًا', 'Back tomorrow')) : L('مرة كل يوم', 'Once a day');
    return '<section class="wheel-promo" aria-label="' + esc(L('عجلة الحظ', 'Lucky wheel')) + '">' +
      '<div class="wheel-promo-top">' +
        '<div class="wheel-promo-txt">' +
          '<h2>' + L('عجلة الحظ', 'Lucky wheel') + '</h2>' +
          '<p>' + L('دوّر العجلة واربح ماسات أو رصيدًا.', 'Spin the wheel and win diamonds or balance.') + '</p>' +
          '<span class="wheel-promo-tag">' + tag + '</span>' +
        '</div>' +
        '<div class="wheel-promo-art" aria-hidden="true">' + wheelArtSvg(prizes) + '</div>' +
      '</div>' +
      '<button class="btn primary wheel-promo-btn" type="button" data-action="open-wheel">' + L('جرّب حظك', 'Try your luck') + '</button>' +
    '</section>';
  }
  // مدخل عجلة الحظ في صفحة المكافآت.
  function wheelEntryHtml() {
    var prizes = wheelPrizes();
    return '<button class="wheel-entry" type="button" data-action="open-wheel">' +
      '<span class="wheel-entry-art" aria-hidden="true">' + wheelArtSvg(prizes) + '</span>' +
      '<span class="wheel-entry-txt"><b>' + L('عجلة الحظ', 'Lucky wheel') + '</b><span>' + L('دوّر العجلة مرة كل يوم', 'Spin the wheel once a day') + '</span></span>' +
      '<span class="wheel-entry-go">' + L('جرّب حظك', 'Try your luck') + '</span>' +
    '</button>';
  }
  function wheelPrizeIndex(prizes, prize) {
    var i;
    for (i = 0; i < prizes.length; i++) {
      if (prizes[i].kind === prize.kind && (prize.kind === 'none' || Math.abs(Number(prizes[i].amount) - Number(prize.amount)) < 0.005)) return i;
    }
    if (prize.kind === 'none') {
      for (i = 0; i < prizes.length; i++) if (prizes[i].kind === 'none') return i;
    }
    return 0;
  }
  function wheelTargetAngle(current, index, count) {
    var seg = 360 / Math.max(1, count);
    // منتصف القطاع index محليًا عند الزاوية index*seg (من أعلى العجلة مع عقارب الساعة)
    var desired = (360 - (index * seg)) % 360;
    var base = ((current % 360) + 360) % 360;
    var delta = (desired - base + 360) % 360;
    return current + 5 * 360 + delta;
  }
  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function rerenderWheel() {
    renderAll();
    if (state.sheet && state.sheet.type === 'wheel') renderSheet();
  }
  function applyWheelOutcome(res) {
    var w = state.wheel || { prizes: wheelPrizes(), spinsLeft: 0, dailySpins: 0 };
    if (res.spinsLeft !== null && res.spinsLeft !== undefined) w.spinsLeft = res.spinsLeft;
    else w.spinsLeft = 0;
    state.wheel = w;
    if (state.profile) {
      if (res.balanceSyp !== null && res.balanceSyp !== undefined) state.profile.balanceSyp = res.balanceSyp;
      if (res.diamonds !== null && res.diamonds !== undefined) state.profile.diamonds = res.diamonds;
    }
    state.wheelResult = { prize: res.prize, spinsLeft: w.spinsLeft };
    saveCache();
    rerenderWheel();
  }
  async function handleWheelSpin() {
    if (state.wheelSpinning) return;
    if (state.isPreview) { toast(L('لا يمكن الدوران الآن.', 'Cannot spin right now.')); return; }
    var w = state.wheel;
    if (!w) return;
    if (!(w.spinsLeft > 0)) { toast(L('جرّبت اليوم — رجّع غدًا', 'You played today — come back tomorrow')); return; }
    if (!(B.isWheelAvailable && B.isWheelAvailable())) { toast(L('عجلة الحظ غير متاحة حاليًا.', 'The wheel is unavailable right now.')); return; }
    var prizes = wheelPrizes();
    if (!prizes.length) return;
    state.wheelSpinning = true;
    state.wheelError = null;
    state.wheelResult = null;
    rerenderWheel();
    var res;
    try {
      res = await B.spinWheel();
    } catch (err) {
      state.wheelSpinning = false;
      var info = (B.toErrorInfo ? B.toErrorInfo(err) : null) || {};
      if (info.code === 'no_spins') {
        if (state.wheel) state.wheel.spinsLeft = 0;
        state.wheelError = null;
        toast(L('جرّبت اليوم — رجّع غدًا', 'You played today — come back tomorrow'));
      } else {
        state.wheelError = info.message || L('تعذّر تدوير العجلة. حاول مرة أخرى.', 'Could not spin. Try again.');
        toast(state.wheelError);
      }
      saveCache();
      rerenderWheel();
      return;
    }
    // الخادم أكّد الجائزة: ندير العجلة نحو القطاع المطابق ثم نعرض النتيجة.
    var idx = wheelPrizeIndex(prizes, res.prize);
    var target = wheelTargetAngle(Number(state.wheelAngle || 0), idx, prizes.length);
    state.wheelAngle = target;
    var discs = document.querySelectorAll('.wheel-disc');
    var wait = prefersReducedMotion() ? 0 : 3000;
    if (discs.length && wait) {
      Array.prototype.forEach.call(discs, function (disc) {
        disc.classList.add('is-rotating');
        void disc.offsetWidth;
        disc.style.transform = 'rotate(' + target.toFixed(2) + 'deg)';
      });
    }
    await new Promise(function (resolve) { setTimeout(resolve, wait); });
    state.wheelSpinning = false;
    applyWheelOutcome(res);
    refreshQuiet(['transactions']);
  }
  async function fetchWheel(force) {
    if (!B.isWheelAvailable || !B.isWheelAvailable()) {
      state.wheel = null;
      if (state.sheet && state.sheet.type === 'wheel') renderSheet();
      return;
    }
    try {
      await ensureData(['wheel'], { force: force !== false });
    } catch (e) { /* الخطأ محفوظ في state.errors.wheel */ }
    if (state.sheet && state.sheet.type === 'wheel') renderSheet();
  }
  function openWheel() {
    openSheet('wheel');
    if (!state.isPreview) fetchWheel(true);
  }
  function renderHome() {
    var el = $('view-home');
    if (!el) return;
    if (state.status === 'loading' && !state.profile) { el.innerHTML = skeletonHome(); return; }

    var p = state.profile || {};
    var avail = availableCount();
    var hidden = state.balanceHidden;
    var balanceText = p.balanceSyp === null || p.balanceSyp === undefined ? '—' : fmtSypHtml(p.balanceSyp);
    var diamondText = p.diamonds === null || p.diamonds === undefined ? '—' : fmtNum(p.diamonds);
    var greetLine;
    if (state.errors.tasks) {
      greetLine = 'تعذّر جلب مهام اليوم حاليًا.';
    } else if (avail > 0) {
      greetLine = 'جاهز تجمع ماسات اليوم؟ لديك <b>' + fmtNum(avail) + '</b> ' + (avail === 1 ? 'مهمة متاحة' : 'مهام متاحة');
    } else {
      greetLine = 'ما في مهام متاحة حاليًا. عُد لاحقًا أو حدّث الصفحة.';
    }
    // بطاقة الرصيد الداكنة (نمط برق): الرصيد بكسور صغيرة + الماسات + 3 إجراءات.
    var card =
      '<section class="balance-card" aria-label="بطاقة الرصيد">' +
        '<div class="card-top">' +
          '<span class="card-label-wrap"><span class="card-label">الرصيد الحالي</span></span>' +
          '<button class="eye-btn' + (hidden ? ' hidden' : '') + '" id="eyeBtn" type="button" data-action="toggle-eye" aria-label="' + (hidden ? 'إظهار الرصيد' : 'إخفاء الرصيد') + '" aria-pressed="' + (hidden ? 'true' : 'false') + '">' +
            '<svg class="on" aria-hidden="true"><use href="#i-eye"/></svg><svg class="off" aria-hidden="true"><use href="#i-eye-off"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="amount">' +
          '<span class="amount-num' + (hidden ? ' masked' : '') + '" id="balanceNum">' + balanceText + '</span>' +
          '<span class="amount-cur">SYP</span>' +
        '</div>' +
        '<div class="bc-gems">' +
          gemBox('home', 'gem-tile') +
          '<span class="gem-value"><b class="' + (hidden ? 'masked' : '') + '">' + esc(diamondText) + '</b><span>ماسة</span></span>' +
        '</div>' +
        '<div class="bc-actions">' +
          '<button class="bc-act" type="button" data-action="open-diamond-deposit"><span class="bc-act-ico">' + icon('plus') + '</span><span>إضافة أموال</span></button>' +
          '<button class="bc-act" type="button" data-action="tab" data-tab="transactions"><span class="bc-act-ico">' + icon('list') + '</span><span>العمليات</span></button>' +
          '<button class="bc-act" type="button" data-action="go-account"><span class="bc-act-ico">' + icon('user') + '</span><span>الحساب</span></button>' +
        '</div>' +
      '</section>';

    var tasksHtml = '';
    if (state.errors.tasks) {
      tasksHtml = '<div class="notice">' + icon('alert') + '<span>' + esc(state.errors.tasks.message || 'تعذّر جلب المهام.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!state.tasks.length) {
      tasksHtml = '<div class="empty"><span class="empty-ico">' + icon('tasks') + '</span><h3>لا توجد مهام بعد</h3><p>عندما تُضاف مهام جديدة ستظهر هنا مع مكافأة كل مهمة.</p></div>';
    } else {
      var homeTasks = sortedTasks().slice(0, 3);
      tasksHtml = '<div class="tasks">' + homeTasks.map(function (t) {
        var done = t.status === 'approved';
        var sub = t.isDaily ? (t.status === 'available' ? 'مهمة يومية' : statusInfo(t.status).label) : (t.status === 'available' ? (t.description || 'مهمة متاحة') : statusInfo(t.status).label + (t.note ? ' — ' + t.note : ''));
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
      quickActionsHtml() +
      wheelPromoHtml() +
      starCtaHtml() +
      '<div class="sec-head">' +
        '<div class="sec-title"><h2>مهام اليوم</h2>' + (avail ? '<span class="chip">' + fmtNum(avail) + ' متاحة</span>' : '') + '</div>' +
        '<button class="link" type="button" data-action="tab" data-tab="tasks"><span>عرض الكل</span>' + icon('chev-left') + '</button>' +
      '</div>' +
      tasksHtml +
      txHtml;
    translateDom(el);
  }

  function txKindLabel(kind) {
    switch (String(kind || '').toLowerCase()) {
      case 'deposit': return 'إيداع';
      case 'diamond_deposit': return 'إيداع ماسات';
      case 'withdraw': return 'سحب';
      case 'task': return 'مكافأة مهمة';
      case 'reward': return 'استبدال جائزة';
      case 'voucher_buy': return 'شراء قسيمة';
      case 'voucher_redeem': return 'استرداد كود';
      case 'transfer_in': return 'تحويل وارد';
      case 'transfer_out': return 'تحويل صادر';
      case 'wheel': return 'جائزة العجلة';
      default: return '';
    }
  }
  function txRow(t) {
    var ico = 'receipt';
    var cls = '';
    if (t.kind === 'deposit') { ico = 'deposit'; }
    else if (t.kind === 'diamond_deposit') { ico = 'gem'; }
    else if (t.kind === 'withdraw') { ico = 'withdraw'; cls = 'out'; }
    else if (t.kind === 'task' || t.kind === 'wheel') { ico = 'gem'; }
    else if (t.kind === 'reward') { ico = 'gift'; cls = 'warn'; }
    else if (t.kind === 'voucher_buy') { ico = 'gift'; }
    else if (t.kind === 'voucher_redeem') { ico = 'receipt'; }
    else if (t.kind === 'transfer_out') { ico = 'send'; cls = 'out'; }
    else if (t.kind === 'transfer_in') { ico = 'download'; }
    var amount = '';
    if (t.amountDiamonds !== null && t.amountDiamonds !== undefined) {
      var dSign = t.amountDiamonds > 0 ? '+' : '';
      amount = '<span class="tx-amount ' + (t.amountDiamonds > 0 ? 'pos' : 'neg') + '"><span class="gem">' + icon('gem') + '<span dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + dSign + fmtNum(t.amountDiamonds) + '</span></span><small>ماسة</small></span>';
    } else if (t.amountSyp !== null && t.amountSyp !== undefined) {
      var sSign = t.amountSyp > 0 ? '+' : '';
      amount = '<span class="tx-amount ' + (t.amountSyp > 0 ? 'pos' : 'neg') + '"><span dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + sSign + fmtSypHtml(t.amountSyp) + '</span><small>ل.س</small></span>';
    }
    var txTitle = t.title ? String(t.title).trim() : '';
    if (!txTitle) txTitle = txKindLabel(t.kind);
    var txDate = fmtDate(t.createdAt) || '';
    return '<div class="tx">' +
      '<span class="tx-ico ' + cls + '">' + icon(ico) + '</span>' +
      '<div class="tx-txt">' + (txTitle ? '<div class="tx-title">' + esc(txTitle) + '</div>' : '') + (txDate ? '<div class="tx-sub">' + esc(txDate) + '</div>' : '') + '</div>' +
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
        var sub = t.isDaily ? (t.status === 'available' ? 'مهمة يومية' : '') : (t.description || (k ? 'نوع المهمة: ' + k : 'مهمة'));
        var actionLabel = t.status === 'available' ? 'إنجاز المهمة' : 'التفاصيل';
        var actionCls = (t.status === 'available' || t.status === 'approved') ? 'dark' : 'light';
        var img = safeImage(t.imageUrl);
        return '<article class="task-card ' + s.cls + '" data-task-id="' + esc(t.id) + '">' +
          '<div class="task-card-top">' +
            '<span class="task-ico' + (t.status === 'approved' || t.status === 'rejected' ? ' gray' : '') + '">' + icon(t.icon || 'tasks') + '</span>' +
            '<div class="task-txt"><div class="task-title">' + esc(t.title) + '</div>' + (sub ? '<p class="task-sub">' + esc(sub) + '</p>' : '') + '</div>' +
            taskRewardHtml(t) +
          '</div>' +
          (img ? '<img class="task-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer" data-task-img>' : '') +
          '<div class="task-card-foot">' +
            statusPill(t.status) +
            '<button class="btn small ' + actionCls + '" type="button" data-action="open-task" data-id="' + esc(t.id) + '">' + esc(actionLabel) + '</button>' +
          '</div>' +
        '</article>';
      }).join('') + '</div>';
    }

    el.innerHTML =
      '<header class="page-head"><h1>المهام</h1><p>أنجز المهام المتاحة واحصل على ماسات. المكافأة تُضاف فقط بعد اعتماد المهمة.</p></header>' +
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
      catalog = '<div class="empty"><span class="empty-ico">' + icon('gift') + '</span><h3>متجر الجوائز قيد التجهيز</h3><p>لم تُضف جوائز بعد. عندما تتوفر ستظهر هنا مع تكلفة كل جائزة، والاستبدال يتم بعد التأكيد.</p></div>';
    } else {
      catalog = '<div class="reward-grid">' + state.rewards.map(function (r) {
        return '<button class="reward-card' + (r.available ? '' : ' disabled') + '" type="button" data-action="open-reward" data-id="' + esc(r.id) + '">' +
          '<span class="reward-ico">' + icon(r.icon || 'gift') + '</span>' +
          '<h3>' + esc(r.title) + '</h3>' +
          '<p>' + esc(r.description || '') + '</p>' +
          '<span class="reward-cost">' + icon('gem') + '<span dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtNum(r.cost) + '</span><span>ماسة</span></span>' +
        '</button>';
      }).join('') + '</div>';
    }
    el.innerHTML =
      '<header class="page-head"><h1>الجوائز</h1><p>اجمع الماسات واستبدلها بجوائز. الاستبدال لا يكتمل إلا بعد التأكيد.</p></header>' +
      '<section class="gems-card" aria-label="رصيد الماسات">' +
        '<span class="gems-card-ico">' + icon('gem') + '</span>' +
        '<div class="gems-card-txt">' +
          '<span class="gems-card-label">رصيدك من الماسات</span>' +
          '<b class="gems-card-value' + (state.balanceHidden ? ' masked' : '') + '" dir="ltr">' + esc(diamondText) + '</b>' +
        '</div>' +
        '<span class="gems-card-unit">ماسة</span>' +
      '</section>' +
      wheelEntryHtml() +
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
      '<div class="tx-txt"><div class="tx-title">' + esc(methodNameFor(w)) + ' · <span class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtSypHtml(w.amountSyp) + '</span> ل.س</div>' +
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
    var usernameLine = p.username ? '@' + p.username : 'عبر تيليجرام';
    var memberSince = fmtDate(p.createdAt);
    var statusChip = isRestricted() ? '<span class="chip warn">قيد المراجعة</span>' : '<span class="chip success">نشط</span>';

    var logTx = logTransactions();

    var withdrawalsList;
    if (state.errors.withdrawals) {
      withdrawalsList = '<div class="notice" style="margin:6px 0 10px">' + icon('alert') + '<span>' + esc(state.errors.withdrawals.message || 'تعذّر جلب طلبات السحب.') + '</span><button type="button" data-action="retry-load">إعادة</button></div>';
    } else if (!state.withdrawals.length) {
      withdrawalsList = '<div class="tx"><div class="tx-txt"><div class="tx-title muted">لا توجد طلبات سحب</div><div class="tx-sub">عند إرسال طلب سحب سيظهر هنا مع حالته.</div></div></div>';
    } else {
      withdrawalsList = state.withdrawals.slice(0, 4).map(withdrawalRow).join('');
    }

    var pendingWd = state.withdrawals.filter(function (w) { return w.status === 'pending'; }).length;
    var settingsAvailable = !state.isPreview && Boolean(B.isSettingsAvailable && B.isSettingsAvailable());
    var friendOn = Boolean(p.notifyFriendJoin);
    var friendDisabled = state.settingsSaving || !settingsAvailable || !state.profile || isRestricted();
    var friendNote = '';
    if (state.settingsError) {
      friendNote = '<div class="form-error setting-note" role="alert">' + esc(state.settingsError) + '</div>';
    } else if (!settingsAvailable) {
      friendNote = '<div class="hint setting-note">إعدادات الحساب غير متاحة حاليًا.</div>';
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
          '<span class="row-ico">' + icon('globe') + '</span>' +
          '<span class="row-txt"><span class="row-title">اللغة</span><span class="row-sub">اختر لغة الواجهة</span></span>' +
          '<span class="lang-switch" role="group" aria-label="اللغة">' +
            '<button type="button" class="lang-opt' + (state.lang === 'ar' ? ' active' : '') + '" data-action="set-lang" data-lang="ar" aria-pressed="' + (state.lang === 'ar' ? 'true' : 'false') + '">العربية</button>' +
            '<button type="button" class="lang-opt' + (state.lang === 'en' ? ' active' : '') + '" data-action="set-lang" data-lang="en" aria-pressed="' + (state.lang === 'en' ? 'true' : 'false') + '">English</button>' +
          '</span>' +
        '</div>' +
      '</section>';

    el.innerHTML =
      '<header class="page-head"><h1>حسابي</h1><p>معلومات حسابك وسجل عملياتك وإعداداتك.</p></header>' +
      '<section class="profile-card">' +
        '<span class="profile-avatar" data-avatar-wrap>' + avatarHtml + '</span>' +
        '<div class="profile-info">' +
          '<div class="profile-name">' + esc(displayName()) + '</div>' +
          '<div class="profile-user" dir="ltr">' + esc(usernameLine) + '</div>' +
          '<div class="profile-meta">' + statusChip + (memberSince ? '<span class="chip neutral">عضو منذ ' + esc(memberSince) + '</span>' : '') + '</div>' +
        '</div>' +
      '</section>' +
      '<div class="stats-row">' +
        '<div class="stat"><b dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + (p.balanceSyp === null || p.balanceSyp === undefined ? '—' : fmtSypHtml(p.balanceSyp)) + '</b><span>رصيد ل.س</span></div>' +
        '<div class="stat"><b dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + esc(p.diamonds === null || p.diamonds === undefined ? '—' : fmtNum(p.diamonds)) + '</b><span>ماسة</span></div>' +
        '<div class="stat"><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtNum(pendingWd) + '</b><span>سحب قيد المراجعة</span></div>' +
      '</div>' +
      '<div class="money-actions">' +
        '<button class="btn primary" type="button" data-action="open-diamond-deposit">' + icon('deposit') + '<span>إيداع الماسات</span></button>' +
        '<button class="btn light" type="button" data-action="open-withdraw">' + icon('withdraw') + '<span>سحب</span></button>' +
      '</div>' +
      '<section class="section-card">' +
        '<button class="row-btn" type="button" data-action="tab" data-tab="transactions">' +
          '<span class="row-ico">' + icon('receipt') + '</span>' +
          '<span class="row-txt"><span class="row-title">سجل المعاملات</span><span class="row-sub">' + fmtNum(logTx.length) + ' عملية · كل الحركات ما عدا الإيداع والسحب.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
      '</section>' +
      '<section class="section-card">' +
        '<div class="section-card-head"><h2>طلبات السحب</h2><span>' + fmtNum(state.withdrawals.length) + ' طلب</span></div>' +
        '<div class="tx-list">' + withdrawalsList + '</div>' +
      '</section>' +
      '<section class="section-card" id="referralSection">' +
        '<div class="section-card-head"><h2>إحالة الأصدقاء</h2></div>' +
        '<button class="row-btn" type="button" data-action="open-referral">' +
          '<span class="row-ico">' + icon('user-plus') + '</span>' +
          '<span class="row-txt"><span class="row-title">دعوة الأصدقاء</span><span class="row-sub">اربح مكافأة عن كل صديق ينضم عبر رابطك.</span></span>' +
          icon('chev-left', 'row-arrow') +
        '</button>' +
      '</section>' +
      settingsHtml +
      '<div class="about-line"><span>الإصدار</span><b>1.0 · تمنّها</b></div>';
    translateDom(el);
  }

  /* ================= الشيت السفلي ================= */
  function sheetShell(title, sub, body, foot, opts) {
    opts = opts || {};
    if (opts.page) {
      var backIcon = state.lang === 'en' ? 'chev-left' : 'chev-right';
      return '<div class="page-sheet-head">' +
          '<button class="sheet-back" type="button" data-action="close-sheet" aria-label="رجوع">' + icon(backIcon) + '</button>' +
          '<div class="page-sheet-title"><h2 id="sheetTitle">' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' +
        '</div>' +
        '<div class="sheet-body">' + body + '</div>' +
        (foot ? '<div class="sheet-foot">' + foot + '</div>' : '');
    }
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
    if (state.isPreview) return formNote('العمليات المالية غير متاحة حاليًا.', '');
    if (isRestricted()) return formNote('الحساب تحت المراجعة: يمكنك التصفح لكن العمليات المالية والمهام غير متاحة حاليًا.', 'danger');
    if (!state.profile) return formNote('تعذّر تحميل الحساب. حدّث الصفحة أولًا.', 'danger');
    return '';
  }
  function canSubmit() {
    return Boolean(state.profile) && !state.isPreview && !isRestricted();
  }

  /* ================= صفحة الإيداع ================= */
  function depositTabsHtml() {
    var tab = state.depositTab === 'ton' ? 'ton' : 'stars';
    return '<div class="deposit-tabs" role="tablist" aria-label="طريقة الإيداع">' +
      '<button class="deposit-tab' + (tab === 'stars' ? ' active' : '') + '" type="button" role="tab" aria-selected="' + (tab === 'stars' ? 'true' : 'false') + '" data-action="deposit-tab" data-tab="stars">' +
        starImg('star-img-btn') + '<span>نجوم تيليجرام</span></button>' +
      '<button class="deposit-tab' + (tab === 'ton' ? ' active' : '') + '" type="button" role="tab" aria-selected="' + (tab === 'ton' ? 'true' : 'false') + '" data-action="deposit-tab" data-tab="ton">' +
        icon('wallet', 'icon-sm') + '<span>TON</span></button>' +
    '</div>';
  }

  function starsPanelHtml() {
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
    return '<div class="star-hero">' +
        '<span class="star-hero-ico">' + starImg('star-img star-img-lg') + '</span>' +
        '<span><div class="star-rate">' + icon('gem', 'star-gem star-gem-lg') + '<span>100 ماسة = 10 نجوم</span></div><div class="star-rate-sub">10 ماسات لكل نجمة · الدفع عبر Telegram Stars</div></span>' +
      '</div>' +
      '<div class="field"><span class="field-label" id="starPackLabel">اختر الباقة</span>' +
        '<div class="star-packs" role="radiogroup" aria-labelledby="starPackLabel">' + packsHtml + '</div>' +
      '</div>' +
      '<div class="star-summary">' +
        '<div class="star-summary-row"><span>ستحصل على</span><b id="starSummaryDiamonds">' + icon('gem', 'star-gem') + '<span>' + fmtNum(state.starPack) + ' ماسة</span></b></div>' +
        '<div class="star-summary-row"><span>التكلفة بالنجوم</span><b id="starSummaryStars">' + starImg('star-img-btn') + '<span>' + fmtNum(diamondStars(state.starPack)) + ' نجوم</span></b></div>' +
        '<div class="star-summary-row"><span>رصيدك الحالي</span><b id="starSummaryBalance" class="' + (state.balanceHidden ? 'masked' : '') + '">' + balText + '</b></div>' +
      '</div>' +
      '<p class="hint">تُفتح فاتورة نجوم تيليجرام الرسمية. لا تُضاف الماسات إلا بعد تأكيد الدفع؛ وإن أُلغيت الفاتورة لا يُخصم شيء.</p>' +
      (endpoint ? '' : formNote('إيداع الماسات بالنجوم غير متاح حاليًا.', 'danger')) +
      previewBlockedNote() +
      errorBox('starError');
  }

  function starFootHtml() {
    var payable = starDepositAvailable();
    return '<button class="btn primary pill block" id="starSubmit" type="button" data-action="submit-star-deposit"' + (payable ? '' : ' disabled') + '>' +
      starImg('star-img-btn') + '<span>' + esc(payable ? starPayLabel() : starDisabledLabel()) + '</span></button>';
  }

  function stopTonPolling() {
    if (state.ton && state.ton.timer) {
      clearInterval(state.ton.timer);
      state.ton.timer = null;
    }
  }

  function resetTonState() {
    stopTonPolling();
    state.ton.loading = false;
    state.ton.ready = false;
    state.ton.unavailable = false;
    state.ton.address = '';
    state.ton.memo = '';
    state.ton.rate = 150;
    state.ton.minTon = 0.01;
    state.ton.status = '';
    state.ton.statusKind = '';
    state.ton.checking = false;
  }

  function startTonPolling() {
    if (!state.ton || state.ton.timer) return;
    state.ton.timer = setInterval(function () {
      if (!state.sheet || state.sheet.type !== 'diamond-deposit' || state.depositTab !== 'ton') { stopTonPolling(); return; }
      if (!state.ton.ready || state.ton.unavailable || state.ton.checking) return;
      runTonCheck(true);
    }, 6000);
  }

  function updateTonCheckUi() {
    var statusEl = $('tonStatus');
    if (statusEl) {
      statusEl.textContent = translateString(state.ton.status || '');
      statusEl.className = 'ton-status' + (state.ton.statusKind ? ' ' + state.ton.statusKind : '');
    }
    var btn = $('tonCheck');
    if (btn) {
      btn.disabled = Boolean(state.ton.unavailable || state.ton.loading || state.ton.checking || !state.ton.ready);
      btn.innerHTML = icon('refresh') + '<span>' + esc(state.ton.unavailable ? 'غير متاح حاليًا' : (state.ton.loading ? 'جارٍ التجهيز...' : (state.ton.checking ? 'جارٍ التحقق...' : 'تحقّق من الإيداع'))) + '</span>';
    }
  }

  function tonPanelHtml() {
    if (state.ton.loading) return formNote('جارٍ تجهيز عنوان الإيداع...', '');
    if (state.ton.unavailable) return formNote('إيداع TON غير متاح حاليًا.', 'danger');
    if (!state.ton.ready) {
      return formNote('تعذّر تجهيز عنوان الإيداع. حاول مرة أخرى.', 'danger') +
        '<button class="btn light block retry-methods" type="button" data-action="ton-retry">إعادة المحاولة</button>';
    }
    var t = state.ton;
    var status = t.status || 'أرسل المبلغ ثم اضغط «تحقّق من الإيداع». نتحقق تلقائيًا كل بضع ثوانٍ.';
    return '<div class="ton-rate">' +
        '<span class="ton-rate-main">' + icon('gem', 'star-gem') + '<span>1 TON = ' + fmtTon(t.rate) + ' ماسة</span></span>' +
        '<span class="ton-rate-min">الحد الأدنى ' + fmtTon(t.minTon) + ' TON</span>' +
      '</div>' +
      '<div class="field"><span class="field-label">عنوان الاستلام (TON)</span>' +
        '<div class="ton-box"><code id="tonAddress" dir="ltr">' + esc(t.address) + '</code>' +
          '<button class="ton-copy" type="button" data-action="copy-ref" data-text="' + esc(t.address) + '" aria-label="نسخ عنوان الاستلام">' + icon('copy') + '<span>نسخ</span></button></div>' +
      '</div>' +
      '<div class="field"><span class="field-label">الميمو (مطلوب)</span>' +
        '<div class="ton-box"><code id="tonMemo" dir="ltr">' + esc(t.memo) + '</code>' +
          '<button class="ton-copy" type="button" data-action="copy-ref" data-text="' + esc(t.memo) + '" aria-label="نسخ الميمو">' + icon('copy') + '<span>نسخ</span></button></div>' +
      '</div>' +
      formNote('أرسل المبلغ إلى العنوان مع كتابة الميمو كما هو. الإيداع بدون الميمو قد لا يُحتسب.', '') +
      '<div class="ton-status' + (t.statusKind ? ' ' + t.statusKind : '') + '" id="tonStatus">' + esc(status) + '</div>';
  }

  function tonFootHtml() {
    var t = state.ton;
    var disabled = t.unavailable || t.loading || t.checking || !t.ready;
    var label = t.unavailable ? 'غير متاح حاليًا' : (t.loading ? 'جارٍ التجهيز...' : (t.checking ? 'جارٍ التحقق...' : 'تحقّق من الإيداع'));
    return '<button class="btn primary block" id="tonCheck" type="button" data-action="ton-check"' + (disabled ? ' disabled' : '') + '>' +
      icon('refresh') + '<span>' + esc(label) + '</span></button>';
  }

  async function loadTonIntent() {
    if (state.ton.loading) return;
    if (state.isPreview || !B.isTonAvailable()) {
      state.ton.unavailable = true;
      state.ton.ready = false;
      state.ton.status = 'إيداع TON غير متاح حاليًا.';
      state.ton.statusKind = 'danger';
      if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
      return;
    }
    state.ton.loading = true;
    state.ton.unavailable = false;
    state.ton.ready = false;
    state.ton.status = '';
    state.ton.statusKind = '';
    if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
    try {
      var intent = await B.createTonIntent();
      if (!state.sheet || state.sheet.type !== 'diamond-deposit' || state.depositTab !== 'ton') { state.ton.loading = false; return; }
      state.ton.loading = false;
      state.ton.ready = true;
      state.ton.unavailable = false;
      state.ton.address = intent.address || TON_ADDRESS_FALLBACK;
      state.ton.memo = intent.memo || '';
      state.ton.rate = intent.diamondsPerTon || 150;
      state.ton.minTon = intent.minTon || 0.01;
      state.ton.status = 'أرسل المبلغ ثم اضغط «تحقّق من الإيداع». نتحقق تلقائيًا كل بضع ثوانٍ.';
      state.ton.statusKind = '';
      if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
      startTonPolling();
    } catch (e) {
      state.ton.loading = false;
      var info = B.toErrorInfo(e);
      if (info.code === 'ton_unavailable' || info.code === 'not_configured' || info.status === 404 || info.code === 'not_found') {
        state.ton.unavailable = true;
        state.ton.ready = false;
        state.ton.status = 'إيداع TON غير متاح حاليًا.';
        state.ton.statusKind = 'danger';
      } else {
        state.ton.ready = false;
        state.ton.status = info.message || 'تعذّر تجهيز عنوان الإيداع.';
        state.ton.statusKind = 'danger';
      }
      if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
    }
  }

  async function runTonCheck(auto) {
    if (state.ton.checking || !state.ton.ready || state.ton.unavailable) return;
    state.ton.checking = true;
    state.ton.status = 'جارٍ التحقق...';
    state.ton.statusKind = '';
    updateTonCheckUi();
    try {
      var res = await B.checkTonDeposit();
      state.ton.checking = false;
      if (res.creditedDiamonds > 0) {
        stopTonPolling();
        if (state.profile) {
          if (res.balance !== null && res.balance !== undefined && isFinite(Number(res.balance))) state.profile.diamonds = Number(res.balance);
          else state.profile.diamonds = currentDiamonds() + res.creditedDiamonds;
          saveCache();
        }
        var ref = res.credited && res.credited.length && res.credited[0].reference ? res.credited[0].reference : '';
        openSheet('star-deposit-success', { via: 'ton', diamonds: res.creditedDiamonds, stars: 0, reference: ref });
        toast('تمت إضافة ماساتك.');
        refreshQuiet(['profile', 'transactions']);
        return;
      }
      state.ton.status = 'لم يصل إيداع بعد. سنتحقق تلقائيًا كل بضع ثوانٍ.';
      state.ton.statusKind = '';
      updateTonCheckUi();
    } catch (e) {
      state.ton.checking = false;
      var info = B.toErrorInfo(e);
      if (info.code === 'ton_unavailable' || info.code === 'not_configured' || info.status === 404 || info.code === 'not_found') {
        state.ton.unavailable = true;
        state.ton.ready = false;
        state.ton.status = 'إيداع TON غير متاح حاليًا.';
        state.ton.statusKind = 'danger';
        stopTonPolling();
        if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
        return;
      }
      state.ton.status = info.message || 'تعذّر التحقق الآن. حاول مرة أخرى.';
      state.ton.statusKind = 'danger';
      updateTonCheckUi();
    }
  }

  function setDepositTab(tab) {
    tab = tab === 'ton' ? 'ton' : 'stars';
    if (state.depositTab === tab) return;
    state.depositTab = tab;
    if (tab === 'ton') {
      if (!state.ton.ready && !state.ton.loading && !state.ton.unavailable) { loadTonIntent(); return; }
      if (state.ton.ready) startTonPolling();
    } else {
      stopTonPolling();
    }
    if (state.sheet && state.sheet.type === 'diamond-deposit') renderSheet();
  }

  function diamondDepositSheet() {
    var tab = state.depositTab === 'ton' ? 'ton' : 'stars';
    var curDiamonds = (state.profile && state.profile.diamonds !== null && state.profile.diamonds !== undefined) ? fmtNum(state.profile.diamonds) : '—';
    var hero = '<div class="deposit-hero">' + gemBox('deposit', 'gem-hero-box') +
      '<span class="deposit-hero-txt"><b>رصيد الماسات</b><span class="' + (state.balanceHidden ? 'masked' : '') + '">' + esc(curDiamonds) + ' ماسة</span></span></div>';
    var body = hero + depositTabsHtml() + (tab === 'ton' ? tonPanelHtml() : starsPanelHtml());
    var foot = tab === 'ton' ? tonFootHtml() : starFootHtml();
    return sheetShell('إيداع الماسات', tab === 'ton' ? 'إيداع الماسات عبر TON' : 'إيداع الماسات بنجوم تيليجرام', body, foot, { page: true });
  }

  /* ================= صفحة السحب ================= */
  function withdrawOption(raw, extra) {
    extra = extra || {};
    return {
      id: raw.id || extra.id || '',
      name: raw.name || extra.name || 'طريقة سحب',
      minSyp: raw.minSyp || 0,
      note: raw.note || '',
      active: extra.active !== undefined ? extra.active : raw.active !== false,
      locked: Boolean(extra.locked),
      soon: Boolean(extra.soon),
      placeholder: Boolean(extra.placeholder)
    };
  }

  function withdrawOptions() {
    var list = Array.isArray(state.withdrawMethods) ? state.withdrawMethods : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var raw = list[i] || {};
      var hay = String(raw.id || '') + ' ' + String(raw.name || '');
      var isLtc = /litecoin|\bltc\b|ليرتك|لايتكوين/i.test(hay);
      if (isLtc) out.push(withdrawOption(raw, { active: false, locked: true, soon: true }));
      else if (raw.active === false) out.push(withdrawOption(raw, { active: false, locked: true }));
      else out.push(withdrawOption(raw, { active: true }));
    }
    return out;
  }
  function withdrawMethodsHtml() {
    var loading = Boolean(state.withdrawMethodsLoading);
    var err = state.errors ? state.errors.withdrawMethods : null;
    var retryBtn = '<button class="btn light block retry-methods" type="button" data-action="retry-withdraw-methods">إعادة المحاولة</button>';
    if (loading) return formNote('جارٍ تحميل طرق السحب...', '');
    var cached = Array.isArray(state.withdrawMethods) && state.withdrawMethods.length;
    if (err && !cached) return formNote('تعذّر جلب طرق السحب: ' + esc(err.message || 'حاول مرة أخرى.'), 'danger') + retryBtn;
    var options = withdrawOptions();
    var activeIds = options.filter(function (m) { return m.active && !m.locked; }).map(function (m) { return m.id; });
    var firstActive = activeIds.length ? activeIds[0] : '';
    var html = err ? formNote('تعذّر تحديث طرق السحب: ' + esc(err.message || 'حاول مرة أخرى.'), 'danger') + retryBtn : '';
    html += '<div class="radio-list">' + options.map(function (m) {
      var disabled = m.locked || !m.active;
      var checked = !disabled && m.id === firstActive;
      var badge = m.soon ? '<span class="soon-badge">قريبًا</span>' : (disabled ? '<span class="soon-badge">غير متاح حاليًا</span>' : '');
      var sub = m.minSyp ? 'الحد الأدنى ' + fmtSyp(m.minSyp) + ' ل.س' : (disabled ? (m.soon ? 'الطريقة مقفلة مؤقتًا.' : 'الطريقة غير متاحة حاليًا.') : 'بدون حد أدنى محدد');
      return '<label class="radio-card' + (disabled ? ' disabled' : '') + '">' +
        '<input type="radio" name="withdrawMethod" value="' + esc(m.id) + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="radio-mark" aria-hidden="true"></span>' +
        '<span class="radio-txt"><b>' + esc(m.name) + badge + '</b><span>' + esc(sub) + '</span></span>' +
      '</label>';
    }).join('') + '</div>';
    if (!options.length) {
      html += formNote('لا توجد طرق سحب نشطة حاليًا. يمكنك إعادة المحاولة لاحقًا.', '') + retryBtn;
    } else if (!activeIds.length) {
      html += formNote('لا توجد طرق سحب متاحة حاليًا. يمكنك إعادة المحاولة لاحقًا.', '') + retryBtn;
    }
    return html;
  }

  function withdrawSheet() {
    var can = canSubmit();
    var p = state.profile || {};
    var methodsLoading = Boolean(state.withdrawMethodsLoading);
    var methodsErr = state.errors ? state.errors.withdrawMethods : null;
    var options = withdrawOptions();
    var hasActive = options.some(function (m) { return m.active && !m.locked; });
    var hasCached = Array.isArray(state.withdrawMethods) && state.withdrawMethods.length > 0;
    var methodsBlocked = methodsLoading || !hasActive || (methodsErr && !hasCached);
    var balance = p.balanceSyp === null || p.balanceSyp === undefined ? null : Number(p.balanceSyp);
    var presets = '';
    if (balance && balance > 0) {
      presets += '<button class="preset" type="button" data-action="preset" data-target="withdrawAmount" data-value="' + esc(balance) + '">الكل</button>';
    }
    [5000, 10000, 25000].forEach(function (v) {
      if (balance === null || v <= balance) presets += '<button class="preset" type="button" data-action="preset" data-target="withdrawAmount" data-value="' + v + '">' + fmtSyp(v) + '</button>';
    });
    var body =
      '<div class="amount-summary"><span>الرصيد المتاح</span><b dir="ltr" class="' + (state.balanceHidden ? 'masked' : '') + '">' + (balance === null ? '—' : fmtSypHtml(balance)) + ' ل.س</b></div>' +
      '<div class="field"><label for="withdrawAmount">المبلغ</label>' +
        '<div class="input-wrap"><input id="withdrawAmount" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" value=""><span class="suffix">SYP</span></div>' +
        (presets ? '<div class="presets">' + presets + '</div>' : '') +
      '</div>' +
      '<div class="field"><span class="field-label">طريقة السحب</span>' + withdrawMethodsHtml() + '</div>' +
      '<div class="field"><label for="withdrawAddress">عنوان الاستلام</label>' +
        '<textarea class="input" id="withdrawAddress" maxlength="500" autocomplete="off" placeholder="رقم المحفظة أو عنوان الاستلام (3 أحرف على الأقل)"></textarea>' +
        '<p class="hint">يُطلب عنوان بطول 3 إلى 500 حرف.</p>' +
      '</div>' +
      '<div class="amount-summary"><span>سيُحجز من رصيدك</span><b class="neg" id="withdrawSummary">—</b></div>' +
      '<p class="hint">يُحجز المبلغ فور إرسال الطلب ويبقى قيد المراجعة. وصول المبلغ لا يُعتبر مؤكدًا حتى تتم معالجة الطلب.</p>' +
      previewBlockedNote() +
      errorBox('withdrawError');
    var canW = can && !methodsBlocked;
    var wLabel;
    if (methodsLoading) wLabel = 'جارٍ تحميل الطرق...';
    else if (!hasActive) wLabel = 'لا توجد طرق متاحة';
    else if (methodsErr && !hasCached) wLabel = 'تعذّر تحميل الطرق';
    else if (!can) wLabel = 'الطلب غير متاح';
    else wLabel = 'إرسال طلب السحب';
    var foot = '<button class="btn primary block" id="withdrawSubmit" type="button" data-action="submit-withdraw"' + (canW ? '' : ' disabled') + '>' +
      icon('send') + '<span>' + esc(wLabel) + '</span></button>';
    return sheetShell('سحب', 'اختر المبلغ وطريقة الاستلام وأدخل العنوان.', body, foot, { page: true });
  }

  function taskBlockedNote() {
    if (state.isPreview) return formNote('الإرسال غير متاح حاليًا.', '');
    if (isRestricted()) return formNote('الحساب تحت المراجعة: يمكنك التصفح لكن العمليات المالية والمهام غير متاحة حاليًا.', 'danger');
    if (!state.profile) return formNote('تعذّر تحميل الحساب. حدّث الصفحة أولًا.', 'danger');
    return '';
  }
  function taskSheet(task) {
    var s = statusInfo(task.status);
    var k = kindLabel(task.kind);
    var url = safeUrl(task.url);
    var img = safeImage(task.imageUrl);
    var daily = Boolean(task.isDaily);
    var rewardFacts = '';
    if (task.rewardDiamonds && task.rewardDiamonds > 0) rewardFacts += '<div class="success-fact"><span>المكافأة</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtNum(task.rewardDiamonds) + ' ماسة</b></div>';
    if (task.rewardGems && task.rewardGems > 0) rewardFacts += '<div class="success-fact"><span>جواهر</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtNum(task.rewardGems) + ' ماسة</b></div>';
    if (task.rewardSyp && task.rewardSyp > 0) rewardFacts += '<div class="success-fact"><span>مكافأة نقدية</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtSypHtml(task.rewardSyp) + ' ل.س</b></div>';
    if (!rewardFacts) rewardFacts = '<div class="success-fact"><span>المكافأة</span><b>غير محددة</b></div>';
    var body =
      '<div class="task-detail">' +
        '<span class="task-ico" style="width:54px;height:54px;border-radius:18px">' + icon(task.icon || 'tasks', 'icon-lg') + '</span>' +
        '<div class="task-detail-txt"><div class="task-detail-title">' + esc(task.title) + '</div>' +
        (daily || !task.description ? '' : '<p>' + esc(task.description) + '</p>') + '</div>' +
      '</div>' +
      (img ? '<img class="task-img task-sheet-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer" data-task-img>' : '') +
      '<div class="success-facts">' +
        '<div class="success-fact"><span>الحالة</span><b>' + esc(s.label) + '</b></div>' +
        (k && !daily ? '<div class="success-fact"><span>النوع</span><b>' + esc(k) + '</b></div>' : '') +
        rewardFacts +
      '</div>';
    if (task.status === 'available') {
      if (url) {
        body += '<button class="btn light block" type="button" data-action="open-task-url" data-id="' + esc(task.id) + '" style="margin-top:14px">' + icon('external') + '<span>فتح رابط المهمة</span></button>' +
          '<p class="hint">' + (daily ? 'أكمل الخطوات في الرابط ثم ارجع واضغط إتمام المهمة.' : 'أكمل الخطوات في الرابط ثم ارجع وأرسل المهمة للمراجعة.') + '</p>';
      }
      if (daily) {
        body += formNote('المهمة اليومية تُحتسب فورًا بدون مراجعة.', 'info') + taskBlockedNote() + errorBox('taskError');
      } else {
        body += '<div class="field"><label for="taskProof">' + (task.proofRequired ? 'الإثبات (مطلوب)' : 'ملاحظة أو إثبات (اختياري)') + '</label>' +
          '<textarea class="input" id="taskProof" maxlength="2000" autocomplete="off" placeholder="اكتب رقم العملية أو أي تفاصيل تساعد في المراجعة."></textarea>' +
          '<p class="hint">الحد الأقصى 2000 حرف. الإرسال لا يضيف المكافأة فورًا؛ المهمة تصبح قيد المراجعة.</p></div>' +
          taskBlockedNote() + errorBox('taskError');
      }
    } else {
      var noteText = '';
      if (task.status === 'pending') noteText = 'المهمة قيد المراجعة. لا تُضاف المكافأة حتى يتم اعتمادها.';
      else if (task.status === 'approved') noteText = 'حالة المهمة: مكتملة.';
      else if (task.status === 'rejected') noteText = 'لم تُقبل المهمة.' + (task.note ? ' السبب: ' + task.note : '');
      body += formNote(esc(noteText), task.status === 'rejected' ? 'danger' : 'info');
    }
    var foot;
    if (task.status === 'available') {
      var can = canSubmit();
      var idleLabel = daily ? 'إتمام المهمة' : 'إرسال المهمة';
      foot = '<button class="btn primary block" id="taskSubmit" type="button" data-action="submit-task" data-id="' + esc(task.id) + '"' + (can ? '' : ' disabled') + '>' +
        icon('send') + '<span>' + (can ? idleLabel : 'الإرسال غير متاح') + '</span></button>';
    } else {
      foot = '<button class="btn light block" type="button" data-action="close-sheet">إغلاق</button>';
    }
    return sheetShell(task.title, daily ? 'مهمة يومية' : 'تفاصيل المهمة', body, foot);
  }
  function rewardSheet(r) {
    var body =
      '<div class="success-view" style="padding-top:6px">' +
        '<span class="reward-ico" style="width:68px;height:68px;border-radius:23px">' + icon(r.icon || 'gift', 'icon-lg') + '</span>' +
        '<h3>' + esc(r.title) + '</h3>' +
        '<p>' + esc(r.description || '') + '</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>التكلفة</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtNum(r.cost) + ' ماسة</b></div>' +
          '<div class="success-fact"><span>رصيدك الحالي</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + esc((state.profile && state.profile.diamonds !== null && state.profile.diamonds !== undefined) ? fmtNum(state.profile.diamonds) + ' ماسة' : '—') + '</b></div>' +
        '</div>' +
        formNote('استبدال الجوائز غير مفعّل حاليًا؛ لا يمكن إتمام الاستبدال من الواجهة الآن.', '') +
      '</div>';
    var foot = '<button class="btn light block" type="button" data-action="close-sheet">إغلاق</button>';
    return sheetShell('تفاصيل الجائزة', '', body, foot);
  }

  function withdrawSuccessSheet(payload) {
    var body =
      '<div class="success-view">' +
        '<span class="success-ico">' + icon('check') + '</span>' +
        '<h3>تم استلام طلب السحب</h3>' +
        '<p>طلبك مسجّل قيد المراجعة. المبلغ محجوز من رصيدك، ولا يُعتبر السحب مكتملًا حتى تتم معالجته.</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>المبلغ</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtSypHtml(payload.amount) + ' ل.س</b></div>' +
          '<div class="success-fact"><span>الطريقة</span><b>' + esc(payload.methodName || 'طلب سحب') + '</b></div>' +
          '<div class="success-fact"><span>العنوان</span><b style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(payload.address || '—') + '</b></div>' +
          (payload.balanceSyp !== null && payload.balanceSyp !== undefined ? '<div class="success-fact"><span>الرصيد بعد الحجز</span><b class="' + (state.balanceHidden ? 'masked' : '') + '">' + fmtSypHtml(payload.balanceSyp) + ' ل.س</b></div>' : '') +
          '<div class="success-fact"><span>الحالة</span><b>قيد المراجعة</b></div>' +
        '</div>' +
      '</div>';
    var foot = '<button class="btn primary block" type="button" data-action="close-sheet">تم</button>';
    return sheetShell('طلب السحب', '', body, foot, { page: true });
  }

  function notificationsSheet() {
    var list = Array.isArray(state.notifications) ? state.notifications : [];
    var body;
    if (!list.length) {
      body = '<div class="empty" style="margin-top:6px"><span class="empty-ico">' + icon('bell') + '</span><h3>لا توجد إشعارات</h3><p>ستظهر هنا تحديثات المهام وطلبات السحب والجوائز عند توفّرها.</p></div>';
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
    return sheetShell('الإشعارات', 'تحديثات حسابك', body, foot);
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
    if (!B.isDiamondDepositAvailable()) return 'غير متاح حاليًا';
    if (state.isPreview) return 'غير متاح حاليًا';
    if (!state.profile) return 'تعذّر تحميل الحساب';
    if (isRestricted()) return 'الدفع غير متاح لهذا الحساب';
    return 'الدفع غير متاح';
  }
  function starCtaHtml() {
    var avail = starDepositAvailable();
    var sub = B.isDiamondDepositAvailable()
      ? '100 ماسة = 10 نجوم · 10 ماسات لكل نجمة'
      : 'غير متاح حاليًا';
    return '<button class="star-cta" type="button" data-action="open-diamond-deposit">' +
      '<span class="star-cta-ico">' + starImg('star-img') + '</span>' +
      '<span class="star-cta-txt"><span class="star-cta-title">إيداع الماسات بالنجوم</span><span class="star-cta-sub">' + esc(sub) + '</span></span>' +
      '<span class="star-cta-badge">' + (avail ? 'متاح' : 'غير متاح') + '</span>' +
    '</button>';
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
      bEl.classList.toggle('masked', Boolean(state.balanceHidden));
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
    if (!B.isDiamondDepositAvailable()) { showFormError('starError', 'إيداع الماسات بالنجوم غير متاح حاليًا.'); return; }
    if (state.isPreview) { showFormError('starError', 'العمليات المالية غير متاحة حاليًا.'); return; }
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
  // ==== أيقونة الماسات: الأيقونة الملوّنة الأصلية فقط (بلا Lottie ولا أيقونة رمادية) ====
  function gemBox(key, cls) {
    return '<span class="gem-live ' + (cls || '') + '" data-gem="' + esc(key) + '">' +
      '<span class="gem-static">' + icon('gem') + '</span>' +
    '</span>';
  }
  // لا توجد حركة Lottie للماسات؛ نُبقي الدالة فارغة لأن الرسم يستدعيها بعد كل تحديث.
  function refreshGems() {}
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
    var viaTon = payload.via === 'ton';
    var m = state.balanceHidden ? 'masked' : '';
    var body =
      '<div class="success-view diamond-success">' +
        '<div class="diamond-anim" id="diamondAnim" aria-hidden="true">' + diamondFallbackSvg() + '</div>' +
        '<h3>تمت إضافة ماساتك</h3>' +
        '<p>' + (viaTon ? 'أُضيفت الماسات إلى رصيدك بعد تأكيد التحويل.' : 'أُكّد الدفع من تيليجرام وأُضيفت الماسات إلى رصيدك.') + '</p>' +
        '<div class="success-facts">' +
          '<div class="success-fact"><span>الماسات المضافة</span><b class="' + m + '">' + gemBox('success', 'gem-inline') + esc(fmtNum(d)) + ' ماسة</b></div>' +
          (s > 0 ? '<div class="success-fact"><span>النجوم المدفوعة</span><b class="' + m + '">' + esc(fmtNum(s)) + ' نجمة</b></div>' : '') +
          '<div class="success-fact"><span>رصيدك بعد الإيداع</span><b id="starSuccessBalance" class="' + m + '">' + esc(starSuccessBalanceText()) + '</b></div>' +
          (payload.reference ? '<div class="success-fact"><span>المرجع</span><b style="font-size:11px;direction:ltr;unicode-bidi:plaintext">' + esc(payload.reference) + '</b></div>' : '') +
        '</div>' +
        '<p class="hint">إذا لم يظهر الرصيد الجديد فورًا فسيُحدَّث تلقائيًا خلال ثوانٍ.</p>' +
      '</div>';
    var foot = '<button class="btn primary block" type="button" data-action="close-sheet">' + icon('check') + '<span>تم</span></button>';
    return sheetShell('تم الإيداع', viaTon ? 'إيداع الماسات عبر TON' : 'إيداع الماسات بنجوم تيليجرام', body, foot, { page: true });
  }
  /* ================= القسائم والاسترداد والتحويل ================= */
  function rerenderIfSheet(type) {
    if (state.sheet && state.sheet.type === type) renderSheet();
  }
  function voucherTitle(v) {
    if (!v) return 'قسيمة';
    if (state.lang === 'en' && v.titleEn) return v.titleEn;
    return v.titleAr || v.titleEn || 'قسيمة';
  }
  function purchasedBoxHtml(p) {
    if (!p || !p.code) return '';
    return '<div class="purchased-box" id="purchasedBox">' +
      '<div class="purchased-head">' + icon('check') + '<span>تم الشراء — رمز القسيمة</span></div>' +
      '<div class="ton-box"><code id="purchasedCode" dir="ltr">' + esc(p.code) + '</code>' +
        '<button class="ton-copy" type="button" data-action="copy-ref" data-text="' + esc(p.code) + '" aria-label="نسخ الرمز">' + icon('copy') + '<span>نسخ</span></button></div>' +
      (p.voucher && (p.voucher.titleAr || p.voucher.titleEn) ? '<p class="hint">' + esc(voucherTitle(p.voucher)) + '</p>' : '') +
    '</div>';
  }
  function voucherCardHtml(v) {
    var img = safeImage(v.imageUrl);
    var soldOut = !(v.availableCount > 0);
    var buying = state.voucherBuying === v.id;
    return '<article class="voucher-card" data-voucher-id="' + esc(v.id) + '">' +
      (img ? '<img class="voucher-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer" data-task-img>' : '<span class="voucher-img placeholder">' + icon('gift') + '</span>') +
      '<div class="voucher-info">' +
        '<div class="voucher-name">' + esc(voucherTitle(v)) + '</div>' +
        '<div class="voucher-meta"><span>المبلغ: <b dir="ltr" class="' + maskCls() + '">' + fmtSyp(v.amountSyp) + '</b> ل.س</span>' +
        '<span>السعر: <b dir="ltr" class="' + maskCls() + '">' + fmtSyp(v.priceSyp) + '</b> ل.س</span></div>' +
        '<div class="voucher-stock">' + (soldOut ? 'غير متوفرة حاليًا' : 'المتاح: ' + fmtNum(v.availableCount)) + '</div>' +
      '</div>' +
      '<button class="btn small dark voucher-buy" type="button" data-action="buy-voucher" data-id="' + esc(v.id) + '"' + (soldOut || buying ? ' disabled' : '') + '>' +
        (buying ? 'جارٍ الشراء...' : 'شراء') + '</button>' +
    '</article>';
  }
  function vouchersSheet() {
    var body;
    if (state.vouchersLoading && !state.vouchers) {
      body = '<div class="skeleton" style="height:132px;border-radius:22px"></div>' +
        '<div class="skeleton" style="height:132px;border-radius:22px;margin-top:12px"></div>';
    } else if (state.errors.vouchers || state.vouchers === null) {
      body = formNote('القسائم غير متاحة حاليًا.', 'danger') +
        '<button class="btn light block" type="button" data-action="retry-vouchers" style="margin-top:10px">إعادة المحاولة</button>';
    } else if (!state.vouchers.length) {
      body = '<div class="empty"><span class="empty-ico">' + icon('gift') + '</span><h3>ما في قسائم متاحة حاليًا</h3><p>عندما تُضاف قسائم جديدة ستظهر هنا.</p></div>';
    } else {
      body = purchasedBoxHtml(state.lastPurchased) +
        '<div class="voucher-grid">' + state.vouchers.map(voucherCardHtml).join('') + '</div>';
    }
    return sheetShell('القسائم', 'اشترِ قسيمة واستلم الرمز فورًا.', body, '', { page: true });
  }
  function myVoucherCardHtml(v) {
    var img = safeImage(v.imageUrl);
    return '<article class="my-voucher" data-my-voucher-id="' + esc(v.id) + '">' +
      '<div class="my-voucher-top">' +
        (img ? '<img class="my-voucher-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer" data-task-img>' : '<span class="my-voucher-img placeholder">' + icon('gift') + '</span>') +
        '<div class="my-voucher-info">' +
          '<div class="voucher-name">' + esc(voucherTitle(v)) + '</div>' +
          '<div class="voucher-meta"><span>القيمة: <b dir="ltr" class="' + maskCls() + '">' + fmtSyp(v.amountSyp) + '</b> ل.س</span></div>' +
          (v.purchasedAt ? '<div class="voucher-stock">' + esc(fmtDate(v.purchasedAt) || '') + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="ton-box"><code dir="ltr" data-voucher-code>' + esc(v.code || '—') + '</code>' +
        (v.code ? '<button class="ton-copy" type="button" data-action="copy-ref" data-text="' + esc(v.code) + '" aria-label="نسخ الرمز">' + icon('copy') + '<span>نسخ</span></button>' : '') +
      '</div>' +
    '</article>';
  }
  function myVouchersSheet() {
    var body;
    if (state.myVouchersLoading && !state.myVouchers) {
      body = '<div class="skeleton" style="height:150px;border-radius:22px"></div>' +
        '<div class="skeleton" style="height:150px;border-radius:22px;margin-top:12px"></div>';
    } else if (state.errors.myVouchers || state.myVouchers === null) {
      body = formNote('بطاقاتي غير متاحة حاليًا.', 'danger') +
        '<button class="btn light block" type="button" data-action="retry-my-vouchers" style="margin-top:10px">إعادة المحاولة</button>';
    } else if (!state.myVouchers.length) {
      body = '<div class="empty"><span class="empty-ico">' + icon('wallet') + '</span><h3>ما عندك بطاقات بعد</h3><p>اشترِ قسيمة من صفحة القسائم وستظهر بطاقتها هنا مع رمزها.</p>' +
        '<button class="btn dark" type="button" data-action="open-vouchers" style="margin-top:12px">تصفّح القسائم</button></div>';
    } else {
      body = '<div class="my-voucher-list">' + state.myVouchers.map(myVoucherCardHtml).join('') + '</div>';
    }
    return sheetShell('بطاقاتي', 'بطاقات القسائم التي اشتريتها مع رموزها.', body, '', { page: true });
  }
  function redeemSheet() {
    var body = '';
    if (state.redeemSuccess) {
      body += formNote('تم استرداد الكود وإضافة <b dir="ltr" class="' + maskCls() + '">' + fmtSypHtml(state.redeemSuccess.amountSyp) + '</b> ل.س إلى رصيدك.', 'info');
    }
    body += '<div class="field"><label for="redeemCode">كود الاسترداد</label>' +
        '<div class="input-wrap"><input id="redeemCode" type="text" dir="ltr" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="أدخل الكود هنا" maxlength="64" value="' + esc(state.redeemDraft || '') + '"></div>' +
        '<p class="hint">أدخل الكود كما وصلك بالضبط. كل كود له عدد استخدامات وصلاحية محددة.</p></div>' +
      errorBox('redeemError') +
      previewBlockedNote() +
      '<button class="btn primary block' + (state.redeemSuccess ? ' is-done' : '') + '" id="redeemSubmit" type="button" data-action="submit-redeem"' + (state.redeemBusy || !canSubmit() ? ' disabled' : '') + '>' +
        (state.redeemBusy ? '<span class="spinner"></span><span>جارٍ الاسترداد...</span>' : icon('check') + '<span>استرداد</span>') +
      '</button>';
    return sheetShell('استرداد كود', 'أدخل كود القسيمة لإضافة قيمته إلى رصيدك.', body, '', { page: true });
  }
  function diamondWord(n) {
    n = Number(n) || 0;
    return (n >= 3 && n <= 10) ? 'ماسات' : 'ماسة';
  }
  // شارّة النتيجة: الصورتان الوحيدتان المسموح لهما بالألوان (أخضر/أحمر) — مع alt وبديل SVG إن فشل التحميل.
  function resultBadge(kind) {
    var ok = kind === 'ok';
    var src = ok ? 'https://img.icons8.com/3d-fluent/999/ok--v1.png' : 'https://img.icons8.com/3d-fluent/999/error.png';
    var alt = ok ? 'تم بنجاح' : 'فشل';
    var fb = ok
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1aa260"/><path d="M6.6 12.4l3.6 3.6 7.2-7.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#d93025"/><path d="M8 8l8 8M16 8l-8 8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
    return '<span class="result-badge ' + (ok ? 'ok' : 'error') + '" role="img" aria-label="' + alt + '">' +
      '<img src="' + src + '" alt="' + alt + '" width="76" height="76" data-allow-color="1" data-badge-img>' +
      '<span class="result-badge-fb" hidden>' + fb + '<span class="result-badge-alt">' + alt + '</span></span></span>';
  }
  function bindResultBadges(root) {
    if (!root) return;
    var imgs = root.querySelectorAll('img[data-badge-img]');
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        function swap() {
          img.style.display = 'none';
          var fb = img.parentNode ? img.parentNode.querySelector('.result-badge-fb') : null;
          if (fb) fb.hidden = false;
        }
        img.addEventListener('error', swap);
        // إن فشل تحميل الصورة قبل ربط المستمع (بلا إنترنت) نبدّل فورًا للبديل المحلي.
        if (img.complete && !img.naturalWidth) swap();
      })(imgs[i]);
    }
  }
  function userCardHtml(u) {
    u = u || {};
    var photo = safePhoto(u.photoUrl || u.photo_url || '');
    var name = u.name || u.first_name || u.username || 'مستخدم';
    var uname = String(u.username || '').replace(/^@/, '');
    var sub = [];
    if (uname) sub.push('@' + uname);
    if (u.telegramId) sub.push('ID ' + u.telegramId);
    var av = photo ? '<img class="user-photo" src="' + esc(photo) + '" alt="" referrerpolicy="no-referrer">' : icon('user');
    return '<span class="user-avatar">' + av + '</span>' +
      '<span class="user-meta"><b>' + esc(name) + '</b><small dir="ltr">' + esc(sub.join(' · ')) + '</small></span>';
  }
  function transferResultsHtml() {
    var q = String(state.transferQuery || '').trim();
    if (!q) return '<p class="hint center">' + esc(L('ابحث بالمعرّف (ID) أو اسم المستخدم (@username).', 'Search by ID or username (@username).')) + '</p>';
    if (state.transferSearching) return '<div class="list-state"><span class="spinner"></span><span>' + esc(L('جارٍ البحث...', 'Searching...')) + '</span></div>';
    if (state.transferError) return formNote(esc((state.transferError && state.transferError.message) || L('تعذّر البحث.', 'Search failed.')), 'danger');
    if (!state.transferResults) return '';
    if (!state.transferResults.length) return '<div class="list-state"><span>' + esc(L('ما في مستخدم بهذا الاسم أو المعرّف.', 'No user matches this name or ID.')) + '</span><small>' + esc(L('لازم يكون مسجّل بالتطبيق.', 'The user must be registered in the app.')) + '</small></div>';
    var rows = state.transferResults.map(function (u, i) {
      return '<button class="user-row" type="button" data-action="pick-transfer-user" data-index="' + i + '">' + userCardHtml(u) + '</button>';
    }).join('');
    return '<div class="user-list">' + rows + '</div>';
  }
  function renderTransferResults() {
    var box = $('transferResults');
    if (!box) return;
    box.innerHTML = transferResultsHtml();
    translateDom(box);
  }
  function resetTransferState() {
    if (transferSearchTimer) { clearTimeout(transferSearchTimer); transferSearchTimer = null; }
    state.transferBusy = false;
    state.transferSuccess = null;
    state.transferFailed = null;
    state.transferConfirm = null;
    state.transferSelected = null;
    state.transferQuery = '';
    state.transferResults = null;
    state.transferSearching = false;
    state.transferError = null;
    state.transferAmountValue = '';
  }
  var transferSearchTimer = null;
  function scheduleUserSearch(value) {
    var q = String(value || '').trim();
    state.transferQuery = value || '';
    if (transferSearchTimer) { clearTimeout(transferSearchTimer); transferSearchTimer = null; }
    if (!q) { state.transferResults = null; state.transferError = null; state.transferSearching = false; renderTransferResults(); return; }
    state.transferSearching = true;
    state.transferError = null;
    renderTransferResults();
    transferSearchTimer = setTimeout(function () { transferSearchTimer = null; runUserSearch(q); }, 320);
  }
  async function runUserSearch(q) {
    try {
      var list = await B.searchUsers(q);
      if (String(state.transferQuery || '').trim() !== q) return;
      state.transferResults = Array.isArray(list) ? list : [];
      state.transferError = null;
    } catch (e) {
      if (String(state.transferQuery || '').trim() !== q) return;
      state.transferResults = null;
      state.transferError = B.toErrorInfo(e);
    }
    state.transferSearching = false;
    renderTransferResults();
  }
  function transferSheet() {
    var title = 'تحويل';
    var sub = 'حوّل مبلغًا من رصيدك إلى مستخدم آخر.';
    var body = '';
    if (state.transferSuccess) {
      var s = state.transferSuccess;
      var to = s.to || {};
      body = '<div class="result-box ok">' +
          resultBadge('ok') +
          '<h3 class="result-title">' + esc(L('تم التحويل بنجاح', 'Transfer completed')) + '</h3>' +
          '<p class="result-text">' + esc(L('تم تحويل', 'Sent')) + ' <b dir="ltr" class="' + maskCls() + '">' + fmtSypHtml(s.amountSyp) + '</b> ' + esc(L('ل.س إلى', 'SYP to')) + ' ' + esc(to.name || 'المستخدم') + '.</p>' +
          '<div class="user-row static">' + userCardHtml(to) + '</div>' +
          (s.balance !== null && s.balance !== undefined ? '<p class="result-sub">' + esc(L('الرصيد بعد التحويل:', 'Balance after transfer:')) + ' <b dir="ltr" class="' + maskCls() + '">' + fmtSypHtml(s.balance) + '</b> ' + esc(L('ل.س', 'SYP')) + '</p>' : '') +
        '</div>' +
        '<button class="btn light block" type="button" data-action="close-sheet">' + esc(L('إغلاق', 'Close')) + '</button>';
      return sheetShell(title, sub, body, '', { page: true });
    }
    if (state.transferFailed) {
      body = '<div class="result-box error">' +
          resultBadge('error') +
          '<h3 class="result-title">' + esc(L('تعذّر التحويل', 'Transfer failed')) + '</h3>' +
          '<p class="result-text">' + esc(state.transferFailed.message || L('تعذّر التحويل.', 'Transfer failed.')) + '</p>' +
        '</div>' +
        '<button class="btn primary block" type="button" data-action="retry-transfer">' + esc(L('حاول مرة أخرى', 'Try again')) + '</button>';
      return sheetShell(title, sub, body, '', { page: true });
    }
    if (state.transferConfirm) {
      var c = state.transferConfirm;
      body = '<div class="confirm-box">' +
          '<p>' + esc(L('تأكيد التحويل إلى', 'Confirm transfer to')) + ':</p>' +
          '<div class="user-row static">' + userCardHtml(c.user) + '</div>' +
          '<p class="confirm-amount">' + fmtSypHtml(c.amountSyp) + ' ' + esc(L('ل.س', 'SYP')) + '</p>' +
          '<div class="confirm-actions">' +
            '<button class="btn light" type="button" data-action="cancel-transfer">' + esc(L('رجوع', 'Back')) + '</button>' +
            '<button class="btn dark" id="transferConfirmBtn" type="button" data-action="confirm-transfer"' + (state.transferBusy || !canSubmit() ? ' disabled' : '') + '>' +
              (state.transferBusy ? '<span class="spinner"></span><span>' + esc(L('جارٍ التحويل...', 'Transferring...')) + '</span>' : icon('send') + '<span>' + esc(L('تأكيد التحويل', 'Confirm transfer')) + '</span>') +
            '</button>' +
          '</div></div>';
      return sheetShell(title, sub, body, '', { page: true });
    }
    if (state.transferSelected) {
      var u = state.transferSelected;
      body = '<div class="field"><span class="field-label">' + esc(L('المستخدم المختار', 'Selected user')) + '</span>' +
          '<div class="user-row static">' + userCardHtml(u) +
            '<button class="btn light small" type="button" data-action="change-transfer-user">' + esc(L('تغيير', 'Change')) + '</button>' +
          '</div></div>' +
        '<div class="field"><label for="transferAmount">' + esc(L('المبلغ (ل.س)', 'Amount (SYP)')) + '</label>' +
          '<div class="input-wrap"><input id="transferAmount" type="text" inputmode="decimal" enterkeyhint="done" dir="ltr" autocomplete="off" placeholder="0.00" maxlength="16" value="' + esc(state.transferAmountValue || '') + '"><span class="suffix">SYP</span></div></div>' +
        errorBox('transferError') +
        previewBlockedNote() +
        '<button class="btn primary block" id="transferSubmit" type="button" data-action="submit-transfer"' + (!canSubmit() ? ' disabled' : '') + '>' +
          icon('send') + '<span>' + esc(L('متابعة', 'Continue')) + '</span></button>';
      return sheetShell(title, sub, body, '', { page: true });
    }
    body = '<div class="field"><label for="transferSearch">' + esc(L('ابحث عن المستخدم', 'Find a user')) + '</label>' +
        '<div class="input-wrap search-wrap">' + icon('search', 'input-ico') +
          '<input id="transferSearch" type="text" dir="auto" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' + esc(L('ID أو @username', 'ID or @username')) + '" maxlength="64" value="' + esc(state.transferQuery || '') + '">' +
        '</div></div>' +
      '<div id="transferResults" class="transfer-results">' + transferResultsHtml() + '</div>';
    return sheetShell(title, sub, body, '', { page: true });
  }
  async function fetchVouchers(force) {
    if (state.vouchersLoading) return;
    state.vouchersLoading = true;
    rerenderIfSheet('vouchers');
    try {
      await ensureData(['vouchers'], { force: force !== false });
    } finally {
      state.vouchersLoading = false;
      rerenderIfSheet('vouchers');
    }
  }
  async function fetchMyVouchers(quiet, force) {
    if (state.myVouchersLoading) return;
    state.myVouchersLoading = true;
    if (!quiet) rerenderIfSheet('my-vouchers');
    try {
      await ensureData(['myVouchers'], { force: force !== false });
    } finally {
      state.myVouchersLoading = false;
      rerenderIfSheet('my-vouchers');
    }
  }
  function openVouchersPage() {
    openSheet('vouchers');
    if (!state.isPreview && (!state.loaded.vouchers || (state.errors && state.errors.vouchers))) fetchVouchers();
  }
  function openMyVouchersPage() {
    openSheet('my-vouchers');
    if (!state.isPreview && (!state.loaded.myVouchers || (state.errors && state.errors.myVouchers))) fetchMyVouchers();
  }
  async function handleBuyVoucher(id) {
    if (state.voucherBuying || !id) return;
    state.voucherBuying = id;
    rerenderIfSheet('vouchers');
    try {
      var res = await B.buyVoucher(id);
      state.lastPurchased = res;
      if (res && res.balance !== undefined && res.balance !== null && state.profile) state.profile.balanceSyp = res.balance;
      if (state.vouchers) {
        state.vouchers.forEach(function (v) { if (v.id === id && v.availableCount > 0) v.availableCount -= 1; });
      }
      if (res && res.code && state.myVouchers) {
        state.myVouchers.unshift({ id: 'new-' + Date.now(), code: res.code, titleAr: (res.voucher && res.voucher.titleAr) || 'قسيمة', titleEn: (res.voucher && res.voucher.titleEn) || '', imageUrl: (res.voucher && res.voucher.imageUrl) || '', amountSyp: (res.voucher && res.voucher.amountSyp) || 0, priceSyp: (res.voucher && res.voucher.priceSyp) || 0, purchasedAt: new Date().toISOString(), status: 'active' });
      }
      state.voucherBuying = null;
      toast('تم شراء القسيمة.');
      saveCache();
      refreshQuiet(['transactions', 'profile']);
      renderAll();
      rerenderIfSheet('vouchers');
    } catch (e) {
      state.voucherBuying = null;
      var info = B.toErrorInfo(e);
      rerenderIfSheet('vouchers');
      toast((info && info.message) || 'تعذّر شراء القسيمة.');
    }
  }
  async function handleSubmitRedeem() {
    if (state.redeemBusy) return;
    var input = $('redeemCode');
    var code = input ? String(input.value || '').trim() : String(state.redeemDraft || '').trim();
    state.redeemDraft = code;
    if (!code) { showFormError('redeemError', 'أدخل الكود أولًا.'); return; }
    if (!canSubmit()) { showFormError('redeemError', state.isPreview ? 'العمليات المالية غير متاحة حاليًا.' : 'هذه العملية غير متاحة لحسابك حاليًا.'); return; }
    clearFormError('redeemError');
    state.redeemBusy = true;
    state.redeemSuccess = null;
    rerenderIfSheet('redeem');
    try {
      var res = await B.redeemCode(code);
      if (res && res.balance !== undefined && state.profile) state.profile.balanceSyp = res.balance;
      state.redeemBusy = false;
      state.redeemSuccess = res;
      state.redeemDraft = '';
      toast('تم استرداد الكود.');
      saveCache();
      refreshQuiet(['transactions', 'profile']);
      renderAll();
      rerenderIfSheet('redeem');
    } catch (e) {
      state.redeemBusy = false;
      var info = B.toErrorInfo(e);
      rerenderIfSheet('redeem');
      showFormError('redeemError', (info && info.message) || 'تعذّر استرداد الكود.');
    }
  }
  function pickTransferUser(index) {
    var list = state.transferResults || [];
    var u = list[Number(index)];
    if (!u) return;
    state.transferSelected = u;
    state.transferConfirm = null;
    state.transferFailed = null;
    state.transferSuccess = null;
    state.transferAmountValue = '';
    rerenderIfSheet('transfer');
  }
  function handleSubmitTransfer() {
    var amtEl = $('transferAmount');
    var rawAmt = amtEl ? String(amtEl.value || '').trim().replace(/,/g, '') : '';
    state.transferAmountValue = rawAmt;
    clearFormError('transferError');
    if (!state.transferSelected) return;
    if (!canSubmit()) { showFormError('transferError', state.isPreview ? 'العمليات المالية غير متاحة حاليًا.' : 'هذه العملية غير متاحة لحسابك حاليًا.'); return; }
    if (!/^\d+(\.\d{1,2})?$/.test(rawAmt) || Number(rawAmt) <= 0) { showFormError('transferError', 'أدخل مبلغًا صحيحًا أكبر من صفر.'); return; }
    state.transferConfirm = { user: state.transferSelected, amountSyp: Number(rawAmt) };
    state.transferFailed = null;
    rerenderIfSheet('transfer');
  }
  async function handleConfirmTransfer() {
    if (state.transferBusy || !state.transferConfirm) return;
    var c = state.transferConfirm;
    state.transferBusy = true;
    rerenderIfSheet('transfer');
    try {
      var res = await B.transferAmount({ username: c.user.username || null, telegramId: c.user.telegramId || null, amountSyp: c.amountSyp });
      if (res && res.balance !== undefined && state.profile) state.profile.balanceSyp = res.balance;
      state.transferBusy = false;
      state.transferConfirm = null;
      state.transferFailed = null;
      state.transferSuccess = { amountSyp: (res && res.amountSyp) || c.amountSyp, to: (res && res.to) || c.user, balance: res ? res.balance : null };
      state.transferSelected = null;
      state.transferQuery = '';
      state.transferResults = null;
      toast('تم التحويل بنجاح.');
      saveCache();
      refreshQuiet(['transactions', 'profile']);
      renderAll();
      rerenderIfSheet('transfer');
    } catch (e) {
      state.transferBusy = false;
      state.transferConfirm = null;
      var info = B.toErrorInfo(e);
      state.transferFailed = { code: (info && info.code) || 'error', message: (info && info.message) || 'تعذّر التحويل.' };
      rerenderIfSheet('transfer');
    }
  }
  function referralSheet() {
    var r = state.referral;
    var body = '';
    var retry = '<button class="btn light block retry-methods" type="button" data-action="retry-referral">' + esc(L('إعادة المحاولة', 'Try again')) + '</button>';
    if (!r && state.loadingKeys && state.loadingKeys.referral) {
      body = '<div class="list-state"><span class="spinner"></span><span>' + esc(L('جارٍ التحميل...', 'Loading...')) + '</span></div>';
      return sheetShell('إحالة الأصدقاء', 'ادعُ أصدقاءك واربح ماسات', body, '', { page: true });
    }
    if (!r) {
      body = formNote('الإحالة غير متاحة حاليًا.', 'danger') + retry;
      return sheetShell('إحالة الأصدقاء', 'ادعُ أصدقاءك واربح ماسات', body, '', { page: true });
    }
    if (!r.code || !r.link) {
      body = formNote('لم يتم إنشاء رابط الإحالة بعد.', '') +
        '<button class="btn primary block" id="referralCreate" type="button" data-action="create-referral"' + (state.referralCreating ? ' disabled' : '') + '>' +
        icon('user-plus') + '<span>' + esc(state.referralCreating ? L('جارٍ الإنشاء...', 'Creating...') : L('إنشاء رابط الإحالة', 'Create referral link')) + '</span></button>';
      return sheetShell('إحالة الأصدقاء', 'ادعُ أصدقاءك واربح ماسات', body, '', { page: true });
    }
    var rewardMe = Number(r.rewardReferrerDiamonds) || 0;
    var rewardFriend = Number(r.rewardReferredDiamonds) || 0;
    var hasRewards = rewardMe > 0 || rewardFriend > 0;
    var m = state.balanceHidden ? ' masked' : '';
    var phrase = hasRewards
      ? L('ادعُ صديقك: لك ' + fmtInt(rewardMe) + ' ' + diamondWord(rewardMe) + ' ولكل صديق ' + fmtInt(rewardFriend) + ' ' + diamondWord(rewardFriend),
          'Invite a friend: you get ' + fmtInt(rewardMe) + ' diamonds and each friend gets ' + fmtInt(rewardFriend) + ' diamonds')
      : L('ادعُ صديقك واربح ماسات عن كل صديق ينضم عبر رابطك.', 'Invite a friend and earn diamonds for every friend who joins with your link.');
    body =
      '<div class="referral-hero"><p class="referral-hero-text">' + esc(phrase) + '</p></div>' +
      '<div class="stats-row">' +
        '<div class="stat"><b>' + fmtNum(r.invitedCount) + '</b><span>' + esc(L('عدد المدعوين', 'Invited friends')) + '</span></div>' +
        '<div class="stat"><b dir="ltr" class="' + m + '">' + fmtNum(r.earningsDiamonds) + '</b><span>' + esc(L('الأرباح (ماسة)', 'Earnings (diamonds)')) + '</span></div>' +
        '<div class="stat"><b dir="ltr" class="' + m + '">' + (hasRewards ? fmtNum(rewardFriend) : '—') + '</b><span>' + esc(L('مكافأة صديقك (ماسة)', 'Your friend reward (diamonds)')) + '</span></div>' +
      '</div>' +
      (r.earningsSyp !== null && r.earningsSyp !== undefined
        ? '<p class="hint">' + esc(L('ما يعادل', 'Equivalent to')) + ' <b dir="ltr" class="' + m + '">' + fmtSypHtml(r.earningsSyp) + '</b> ' + esc(L('ل.س', 'SYP')) + '</p>'
        : '') +
      (hasRewards ? '' : '<p class="hint">' + esc(L('تظهر المكافأة عند تفعيل برنامج الإحالة.', 'The reward appears once the referral program is enabled.')) + '</p>') +
      '<div class="field"><span class="field-label">' + esc(L('رابط المشاركة', 'Share link')) + '</span>' +
        '<div class="ton-box"><code id="referralLink" dir="ltr">' + esc(r.link) + '</code>' +
          '<button class="ton-copy" type="button" data-action="copy-ref" data-text="' + esc(r.link) + '" aria-label="نسخ رابط الإحالة">' + icon('copy') + '<span>نسخ</span></button></div>' +
      '</div>' +
      '<button class="btn primary block" type="button" data-action="share-referral">' + icon('share') + '<span>' + esc(L('مشاركة الرابط', 'Share link')) + '</span></button>' +
      '<a class="btn light block" href="' + esc(r.link) + '" data-action="open-referral-link" style="margin-top:10px">' + icon('external') + '<span>' + esc(L('فتح التطبيق عبر الرابط', 'Open the app via link')) + '</span></a>';
    return sheetShell('إحالة الأصدقاء', 'ادعُ أصدقاءك واربح ماسات', body, '', { page: true });
  }
  function renderSheet() {
    var sheet = $('sheet');
    if (!sheet) return;
    if (!state.sheet) { sheet.innerHTML = ''; return; }
    var type = state.sheet.type;
    var payload = state.sheet.payload || {};
    if (type === 'diamond-deposit') { sheet.innerHTML = diamondDepositSheet(); if (state.depositTab === 'stars') renderStarSummary(); }
    else if (type === 'star-deposit-success') { sheet.innerHTML = starSuccessSheet(payload); mountDiamondAnim(); }
    else if (type === 'withdraw') sheet.innerHTML = withdrawSheet();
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
    else if (type === 'referral') sheet.innerHTML = referralSheet();
    else if (type === 'wheel') sheet.innerHTML = wheelSheet();
    else if (type === 'vouchers') sheet.innerHTML = vouchersSheet();
    else if (type === 'my-vouchers') sheet.innerHTML = myVouchersSheet();
    else if (type === 'redeem') sheet.innerHTML = redeemSheet();
    else if (type === 'transfer') sheet.innerHTML = transferSheet();
    else sheet.innerHTML = '';
    translateDom(sheet);
    bindResultBadges(sheet);
    refreshGems();
  }

  /* ================= تنظيم العرض ================= */
  var TABS = ['home', 'tasks', 'rewards', 'transactions', 'account'];

  function renderGlobalNotice() {
    var el = $('globalNotice');
    if (!el) return;
    if (state.isPreview || !state.staleAt || state.gate) { el.innerHTML = ''; return; }
    var when = fmtDateTime(new Date(state.staleAt).toISOString());
    el.innerHTML = '<div class="notice info">' + icon('info') +
      '<span>تعذّر تحديث المعلومات الآن' + (when ? ' (' + esc(when) + ')' : '') + '.</span>' +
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
        : '<svg aria-hidden="true"><use href="#i-user"/></svg>';
    }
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
    refreshGems();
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
    if (changed && !opts.silent) loadTabData(tab, false);
    refreshGems();
  }

  var PAGE_SHEETS = ['diamond-deposit', 'withdraw', 'withdraw-success', 'star-deposit-success', 'referral', 'vouchers', 'my-vouchers', 'redeem', 'transfer', 'wheel'];
  function openWithdrawSheet() {
    if (!state.isPreview && !state.withdrawMethodsLoading) {
      fetchWithdrawMethods();
    }
    openSheet('withdraw');
  }
  function openSheet(type, payload) {
    if (!state.sheet) state.lastFocus = document.activeElement;
    if (type === 'diamond-deposit') {
      state.starPack = DIAMOND_PACKS[0];
      state.depositTab = 'stars';
      resetTonState();
    }
    state.sheet = { type: type, payload: payload || {} };
    renderSheet();
    var layer = $('sheetLayer');
    var phone = $('phone');
    var sheet = $('sheet');
    if (layer) {
      layer.classList.toggle('page-mode', PAGE_SHEETS.indexOf(type) !== -1);
      layer.classList.add('open');
      layer.setAttribute('aria-hidden', 'false');
    }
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
    stopTonPolling();
    if (layer) { layer.classList.remove('open'); layer.classList.remove('page-mode'); layer.setAttribute('aria-hidden', 'true'); }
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

  /* ================= كبسولة المقطع المنزلقة (بصري فقط) ================= */
  function syncSegThumb(seg) {
    if (!seg) return;
    var active = seg.querySelector('button.active');
    var thumb = seg.querySelector('.seg-thumb');
    if (!active) {
      if (thumb) thumb.parentNode.removeChild(thumb);
      seg.classList.remove('has-thumb');
      return;
    }
    if (!thumb) {
      thumb = document.createElement('span');
      thumb.className = 'seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      seg.insertBefore(thumb, seg.firstChild);
    }
    seg.classList.add('has-thumb');
    thumb.style.width = active.offsetWidth + 'px';
    thumb.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  }
  function syncAllSegThumbs() {
    var segs = document.querySelectorAll('.seg');
    for (var i = 0; i < segs.length; i++) syncSegThumb(segs[i]);
  }
  function watchSegThumbs() {
    if (typeof MutationObserver === 'undefined') return;
    var pending = false;
    var run = function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; syncAllSegThumbs(); });
    };
    try {
      new MutationObserver(run).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    } catch (e) {}
    window.addEventListener('resize', run);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  }
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.innerHTML = '<span class="toast-ico" aria-hidden="true">' + icon('check') + '</span><span class="toast-txt">' + esc(translateString(msg)) + '</span>';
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
    return $('starError') || $('withdrawError') || $('taskError');
  }
  function activeSubmitBtn() {
    return $('starSubmit') || $('withdrawSubmit') || $('taskSubmit');
  }
  function currentSubmitLabel() {
    if (!state.sheet) return 'إعادة المحاولة';
    if (state.sheet.type === 'diamond-deposit') return starPayLabel();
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
        var opts = withdrawOptions();
        var hasActive = opts.some(function (m) { return m.active && !m.locked; });
        var cached = Array.isArray(state.withdrawMethods) && state.withdrawMethods.length > 0;
        can = can && hasActive && !state.withdrawMethodsLoading && !((state.errors && state.errors.withdrawMethods) && !cached);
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
  async function handleSubmitWithdraw(btn) {
    if (state.busy) return;
    if (state.isPreview) { toast('العمليات المالية غير متاحة حاليًا.'); return; }
    if (!canSubmit()) { showFormError('withdrawError', 'الطلب غير متاح لهذا الحساب حاليًا.'); return; }
    var input = $('withdrawAmount');
    var amount = parseAmountInput(input ? input.value : '');
    if (amount === null) {
      showFormError('withdrawError', 'أدخل مبلغًا صحيحًا أكبر من صفر (منزلتان عشريتان كحد أقصى).');
      if (input) input.focus();
      return;
    }
    var methodEl = document.querySelector('input[name="withdrawMethod"]:checked');
    var chosen = null;
    var optsW = withdrawOptions();
    if (methodEl) {
      for (var mi = 0; mi < optsW.length; mi++) {
        if (optsW[mi].id === methodEl.value) { chosen = optsW[mi]; break; }
      }
    }
    if (!methodEl || !chosen) {
      showFormError('withdrawError', 'اختر طريقة السحب.');
      return;
    }
    if (!chosen.active || chosen.locked) {
      showFormError('withdrawError', 'طريقة السحب المختارة غير متاحة حاليًا.');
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
      var res = await B.createWithdraw(amount, chosen.id, address);
      state.busy = null;
      if (res.balanceSyp !== null && res.balanceSyp !== undefined && state.profile) {
        state.profile.balanceSyp = res.balanceSyp;
        saveCache();
      }
      if (res.withdrawal) {
        state.withdrawals = [res.withdrawal].concat(state.withdrawals.filter(function (w) { return w.id !== res.withdrawal.id; }));
      }
      var mName = chosen.name || methodNameFor({ methodId: chosen.id, methodName: '' });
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
    if (state.isPreview) { toast('الإرسال غير متاح حاليًا.'); return; }
    if (!canSubmit()) { showFormError('taskError', 'الإرسال غير متاح لهذا الحساب حاليًا.'); return; }
    var task = state.tasks.filter(function (t) { return t.id === taskId; })[0];
    var proofEl = $('taskProof');
    var proof = proofEl ? proofEl.value.trim() : '';
    if (proof.length > 2000) {
      showFormError('taskError', 'الإثبات طويل جدًا (الحد 2000 حرف).');
      return;
    }
    if (task && !task.isDaily && task.proofRequired && !proof) {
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
      var dailyTask = state.tasks.filter(function (t) { return t.id === taskId; })[0];
      if (res.status === 'approved') toast(dailyTask && dailyTask.isDaily ? 'تم إتمام المهمة اليومية وأُضيفت المكافأة.' : 'تم اعتماد المهمة وأُضيفت المكافأة.');
      else toast('أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.');
      refreshQuiet(['profile', 'tasks', 'transactions']);
    } catch (e) {
      state.busy = null;
      var handled = handleBridgeError(e, { formError: 'taskError' });
      if (!handled) {
        setButtonBusy(btn, false, 'إرسال المهمة');
        var curTask = state.tasks.filter(function (t) { return t.id === taskId; })[0];
        if (curTask && curTask.isDaily) { var lbl = btn && btn.querySelector('span'); if (lbl) lbl.textContent = 'إتمام المهمة'; }
        if (e && (e.code === 'already_submitted' || e.code === 'task_not_found')) {
          refreshQuiet(['tasks', 'profile']);
        }
      }
    }
  }

  /* ================= إجراءات أخرى ================= */
  function openExternal(url) {
    if (!url) return;
    var tg = B.getTelegram();
    try {
      if (tg && typeof tg.openTelegramLink === 'function') { tg.openTelegramLink(url); return; }
    } catch (e) { /* fallback */ }
    try { window.open(url, '_blank', 'noopener'); } catch (e2) {}
  }
  function shareReferral() {
    var r = state.referral;
    if (!r || !r.link) return;
    var shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(r.link) + '&text=' + encodeURIComponent('انضم إلى تمنّها عبر رابطي: ' + r.link);
    openExternal(shareUrl);
  }
  async function fetchReferral(force) {
    if (!B.isReferralAvailable || !B.isReferralAvailable()) {
      state.referral = null;
      if (state.sheet && state.sheet.type === 'referral') renderSheet();
      return;
    }
    try {
      await ensureData(['referral'], { force: force !== false });
    } catch (e) { /* الخطأ محفوظ في state.errors.referral */ }
    if (state.sheet && state.sheet.type === 'referral') renderSheet();
  }
  async function handleCreateReferral() {
    if (state.referralCreating) return;
    state.referralCreating = true;
    if (state.sheet && state.sheet.type === 'referral') renderSheet();
    try {
      state.referral = await B.createReferral();
      state.referralCreating = false;
      if (state.errors) delete state.errors.referral;
      if (state.sheet && state.sheet.type === 'referral') renderSheet();
      toast('تم إنشاء رابط الإحالة.');
    } catch (e) {
      state.referralCreating = false;
      if (state.sheet && state.sheet.type === 'referral') renderSheet();
      var info = B.toErrorInfo ? B.toErrorInfo(e) : null;
      toast((info && info.message) ? info.message : 'تعذّر إنشاء رابط الإحالة.');
    }
  }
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

  function safeImage(u) {
    if (!u) return null;
    var raw = String(u).trim();
    if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(raw)) return raw;
    return safeUrl(raw);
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
    if (state.isPreview) { toast('لا يمكن التحديث الآن.'); return; }
    if (state.refreshing) return;
    if (state.rateLimit && Date.now() < state.rateLimit.until) { toast('انتظر قليلًا ثم حاول مرة أخرى.'); return; }
    state.refreshing = true;
    renderAccount();
    try {
      await loadData(true);
      if (state.gate) return;
      await loadTabData(state.tab, true);
      toast(state.staleAt ? 'تعذّر تحديث المعلومات الآن.' : 'تم تحديث المعلومات.');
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
    loadData(true).then(function () { if (!state.gate) loadTabData(state.tab, true); });
  }

  async function handleToggleFriendNotify() {
    if (state.settingsSaving) return;
    if (state.isPreview || !(B.isSettingsAvailable && B.isSettingsAvailable())) {
      toast('إعدادات الحساب غير متاحة حاليًا.');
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
    var targetId = 'withdrawSummary';
    var el = $(targetId);
    if (el) {
      el.textContent = val === null ? '—' : '-' + fmtSyp(val) + ' ل.س';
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
        renderAll();
        toast(state.balanceHidden ? 'تم إخفاء الرصيد.' : 'تم إظهار الرصيد.');
        var eye = $('eyeBtn'); if (eye) { try { eye.focus({ preventScroll: true }); } catch (err) {} }
        return;
      }
      if (action === 'open-diamond-deposit') { openSheet('diamond-deposit'); return; }
      if (action === 'deposit-tab') { setDepositTab(el.getAttribute('data-tab')); return; }
      if (action === 'ton-check') { runTonCheck(false); return; }
      if (action === 'ton-retry') { loadTonIntent(); return; }
      if (action === 'open-withdraw') { openWithdrawSheet(); return; }
      if (action === 'open-task') { openSheet('task', { id: el.getAttribute('data-id') }); return; }
      if (action === 'open-reward') { openSheet('reward', { id: el.getAttribute('data-id') }); return; }
      if (action === 'open-notifications') { openSheet('notifications'); return; }
      if (action === 'open-wheel') { openWheel(); return; }
      if (action === 'wheel-spin') { handleWheelSpin(); return; }
      if (action === 'retry-wheel') { fetchWheel(true); return; }
      if (action === 'open-referral') {
        openSheet('referral');
        if (!state.isPreview && (!state.loaded.referral || (state.errors && state.errors.referral))) fetchReferral(true);
        return;
      }
      if (action === 'retry-referral') { fetchReferral(true); return; }
      if (action === 'create-referral') { handleCreateReferral(); return; }
      if (action === 'share-referral') { shareReferral(); return; }
      if (action === 'open-referral-link') { e.preventDefault(); if (state.referral && state.referral.link) openExternal(state.referral.link); return; }
      if (action === 'open-vouchers') { openVouchersPage(); return; }
      if (action === 'open-my-vouchers') { openMyVouchersPage(); return; }
      if (action === 'open-redeem') { state.redeemSuccess = null; state.redeemDraft = ''; openSheet('redeem'); return; }
      if (action === 'open-transfer') { resetTransferState(); openSheet('transfer'); return; }
      if (action === 'retry-vouchers') { fetchVouchers(true); return; }
      if (action === 'retry-my-vouchers') { fetchMyVouchers(false, true); return; }
      if (action === 'buy-voucher') { handleBuyVoucher(el.getAttribute('data-id')); return; }
      if (action === 'submit-redeem') { handleSubmitRedeem(); return; }
      if (action === 'submit-transfer') { handleSubmitTransfer(); return; }
      if (action === 'confirm-transfer') { handleConfirmTransfer(); return; }
      if (action === 'cancel-transfer') { state.transferConfirm = null; rerenderIfSheet('transfer'); return; }
      if (action === 'pick-transfer-user') { pickTransferUser(el.getAttribute('data-index')); return; }
      if (action === 'change-transfer-user') { state.transferSelected = null; state.transferConfirm = null; state.transferAmountValue = ''; rerenderIfSheet('transfer'); return; }
      if (action === 'retry-transfer') { state.transferFailed = null; rerenderIfSheet('transfer'); return; }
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
      if (action === 'toggle-tx') { state.expandTx = !state.expandTx; renderAccount(); return; }
      if (action === 'preset') { applyPreset(el); return; }
      if (action === 'select-star-pack') { selectStarPack(el.getAttribute('data-diamonds')); return; }
      if (action === 'submit-star-deposit') { handleSubmitStarDeposit(el); return; }
      if (action === 'retry-withdraw-methods') { fetchWithdrawMethods(true); return; }
      if (action === 'submit-withdraw') { handleSubmitWithdraw(el); return; }
      if (action === 'submit-task') { handleSubmitTask(el.getAttribute('data-id'), el); return; }
      if (action === 'open-task-url') { openTaskUrl(el.getAttribute('data-id')); return; }
      if (action === 'copy-ref') { copyText(el.getAttribute('data-text')); return; }
      if (action === 'mark-read') { markNotificationsRead(); return; }
    });

    phone.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id === 'withdrawAmount') updateAmountSummary(t.id);
      if (state.rateLimit) return;
      if (t.id === 'taskProof') clearFormError('taskError');
      if (t.id === 'withdrawAddress') clearFormError('withdrawError');
      if (t.id === 'redeemCode') { state.redeemDraft = t.value || ''; clearFormError('redeemError'); }
      if (t.id === 'transferSearch') scheduleUserSearch(t.value || '');
      if (t.id === 'transferAmount') { state.transferAmountValue = t.value || ''; clearFormError('transferError'); }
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

    var navGear = document.querySelector('[data-nav-gear]');
    if (navGear) {
      var swapGear = function () {
        navGear.hidden = true;
        var fb = navGear.parentNode ? navGear.parentNode.querySelector('.nav-gear-fb') : null;
        if (fb) fb.removeAttribute('hidden');
      };
      navGear.addEventListener('error', swapGear);
      // إن فشل تحميل صورة الترس قبل ربط المستمع نبدّل فورًا للبديل المحلي (SVG).
      if (navGear.complete && !navGear.naturalWidth) swapGear();
    }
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
    });
  }

  /* ================= التشغيل ================= */
  function boot() {
    watchSegThumbs();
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
    setTab('home', { keepScroll: true, silent: true });
    loadData(true);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { layoutIndicator(); });
    }
    setTimeout(layoutIndicator, 260);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

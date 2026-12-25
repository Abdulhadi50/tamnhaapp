/* =========================================================
   تمنّها — طبقة الربط (API / Auth / تطبيع البيانات)
   ---------------------------------------------------------
   كل ما يتعلق بالخادم أو تيليجرام موجود هنا فقط.
   الواجهة (app.js) لا تعرف شيئًا عن fetch أو initData أو أسماء
   حقول الخادم؛ تتعامل مع نموذج موحّد (camelCase) عبر هذا الجسر.

   للإنتاج: عيّن window.TAMNHA_CONFIG قبل تحميل هذا الملف:
     window.TAMNHA_CONFIG = {
       apiBase: 'https://tamnha-api.example.workers.dev',
       authScheme: 'tma',          // 'tma' | 'bearer' | 'none'
       authProvider: null,         // async () => credential | headers object
       endpoints: { ... },         // اختياري: تجاوز المسارات
       transport: null             // اختياري: دالة نقل بديلة (اختبارات/استضافة)
     };

   عقد المصادقة ما زال قابلًا للتغيير من فريق الخلفية؛ لا يوجد
   أي افتراض لعقد initData داخل app.js، والتغيير هنا فقط.
   ========================================================= */
(function () {
  'use strict';

  var DEFAULT_ENDPOINTS = {
    me: '/api/me',
    tasks: '/api/tasks',
    taskSubmit: '/api/tasks/submit',
    deposit: '/api/deposit',
    diamondDeposit: '/api/deposit/diamonds',
    withdraw: '/api/withdraw',
    transactions: '/api/transactions',
    withdrawals: '/api/withdrawals',
    settings: '/api/settings',
    // مسار طرق السحب النشطة (GET مع Authorization tma)
    withdrawMethods: '/api/withdraw-methods',
    // مسارات غير مثبتة بعد في الخلفية — تبقى null حتى يتفق عليها الفريق
    rewards: null,
    notifications: null
  };
  // باقات إيداع الماسات بنجوم تيليجرام — مطابقة لعقد الخادم (100 ماسة = 10 نجوم).
  var DIAMOND_PACKS = Object.freeze([
    { diamonds: 100, stars: 10 },
    { diamonds: 200, stars: 20 },
    { diamonds: 500, stars: 50 },
    { diamonds: 1000, stars: 100 }
  ]);

  var DEFAULT_CONFIG = {
    apiBase: '',
    authScheme: 'tma',
    authProvider: null,
    transport: null,
    endpoints: {},
    withdrawMethods: null,
    mode: 'auto'
  };

  var MESSAGES = {
    network: 'تعذّر الاتصال بالخدمة. تحقّق من الإنترنت وحاول مرة أخرى.',
    bad_response: 'وصل رد غير متوقع من الخادم. حاول مرة أخرى.',
    unauthorized: 'افتح التطبيق من داخل تيليجرام لتأكيد حسابك.',
    missing_initdata: 'افتح التطبيق من داخل تيليجرام لتأكيد حسابك.',
    invalid_initdata: 'انتهت صلاحية الجلسة. أغلق التطبيق وافتحه من جديد.',
    banned: 'هذا الحساب موقوف.',
    restricted: 'الحساب تحت المراجعة، ما فيك تنفّذ عمليات حاليًا.',
    db_error: 'تعذّر قراءة البيانات من الخادم. حاول بعد قليل.',
    server_error: 'صار خطأ غير متوقع في الخادم. جرّب مرة أخرى.',
    not_configured: 'الخدمة لم تكتمل تهيئتها بعد.',
    invalid_json: 'صيغة الطلب غير صحيحة.',
    invalid_task: 'معرّف المهمة غير صحيح.',
    task_not_found: 'هذه المهمة لم تعد متاحة.',
    already_submitted: 'قدّمت هذه المهمة من قبل.',
    invalid_amount: 'المبلغ غير صحيح.',
    invalid_method: 'طريقة السحب غير صحيحة.',
    invalid_address: 'عنوان الاستلام غير صحيح.',
    method_not_found: 'طريقة السحب غير متاحة حاليًا.',
    below_minimum: 'المبلغ أقل من الحد الأدنى للسحب.',
    insufficient_balance: 'رصيدك غير كافٍ.',
    rate_limited: 'تم تجاوز عدد الطلبات المسموح به. انتظر قليلًا ثم حاول مرة أخرى.',
    invalid_quantity: 'الكمية غير صحيحة. اختر 100 أو 200 أو 500 أو 1000 ماسة.',
    invoice_failed: 'تعذّر إنشاء فاتورة النجوم. حاول مرة أخرى.',
    invalid_currency: 'عملة الدفع غير مدعومة.',
    amount_mismatch: 'عدد النجوم المدفوع لا يطابق الطلب.',
    charge_conflict: 'عملية الدفع مستخدمة لطلب آخر.',
    deposit_not_found: 'طلب إيداع الماسات غير موجود.',
    deposit_not_pending: 'طلب إيداع الماسات لم يعد قابلًا للدفع.',
    payment_unavailable: 'الدفع بالنجوم متاح فقط من داخل تيليجرام.',
    payment_failed: 'فشلت عملية الدفع. لم تُضف أي ماسة.',
    payment_cancelled: 'أُلغيت عملية الدفع. لم تُضف أي ماسة.',
    star_deposit_unavailable: 'إيداع الماسات بالنجوم غير متاح حاليًا: مسار الدفع بالنجوم غير مهيأ.',
    preview: 'هذه معاينة تصميم فقط؛ الربط مع الخادم غير مفعّل.'
  };

  function BridgeError(code, message, extra) {
    this.name = 'BridgeError';
    this.code = code || 'error';
    this.message = message || MESSAGES[this.code] || 'صار خطأ غير متوقع.';
    this.status = extra && extra.status ? extra.status : 0;
    this.extra = extra || {};
  }
  BridgeError.prototype = Object.create(Error.prototype);
  BridgeError.prototype.constructor = BridgeError;

  function toErrorInfo(err) {
    if (err instanceof BridgeError) {
      return { code: err.code, message: err.message, status: err.status, extra: err.extra };
    }
    return { code: 'error', message: (err && err.message) || 'صار خطأ غير متوقع.', status: 0, extra: {} };
  }

  var query = new URLSearchParams(window.location.search);
  var userConfig = window.TAMNHA_CONFIG || {};
  var config = {};
  Object.keys(DEFAULT_CONFIG).forEach(function (k) { config[k] = DEFAULT_CONFIG[k]; });
  Object.keys(userConfig).forEach(function (k) { config[k] = userConfig[k]; });
  if (!config.apiBase) {
    var metaBase = document.querySelector('meta[name="tamnha-api-base"]');
    config.apiBase = window.TAMNHA_API_BASE || (metaBase && metaBase.getAttribute('content')) || '';
  }
  config.endpoints = Object.assign({}, DEFAULT_ENDPOINTS, userConfig.endpoints || {});

  // المعاينة صريحة فقط (?demo=1 أو mode:'demo')؛ أي وضع آخر يتصل بالخادم
  // ولا يعرض أرقامًا تجريبية عند الفشل.
  var isPreview = query.get('demo') === '1' || config.mode === 'demo';

  /* ---------------- تيليجرام ---------------- */
  function getTelegram() {
    try { return (window.Telegram && window.Telegram.WebApp) || null; } catch (e) { return null; }
  }

  function isInsideTelegram() {
    var tg = getTelegram();
    return Boolean(tg && typeof tg.initData === 'string' && tg.initData.trim());
  }

  function applyTelegramInsets(tg) {
    if (!tg) return;
    var safe = tg.safeAreaInset || {};
    var content = tg.contentSafeAreaInset || {};
    var top = Math.max(0, Number(safe.top) || 0) + Math.max(0, Number(content.top) || 0);
    var bottom = Math.max(0, Number(safe.bottom) || 0) + Math.max(0, Number(content.bottom) || 0);
    document.documentElement.style.setProperty('--sat', top + 'px');
    document.documentElement.style.setProperty('--sab', bottom + 'px');
  }

  function initTelegram() {
    var tg = getTelegram();
    if (!tg) return null;
    try {
      if (typeof tg.ready === 'function') tg.ready();
      if (typeof tg.expand === 'function') tg.expand();
      if (typeof tg.enableClosingConfirmation === 'function') tg.enableClosingConfirmation();
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#ffffff');
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#ffffff');
      if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes();
      applyTelegramInsets(tg);
      if (typeof tg.onEvent === 'function') {
        tg.onEvent('safeAreaChanged', function () { applyTelegramInsets(tg); });
        tg.onEvent('contentSafeAreaChanged', function () { applyTelegramInsets(tg); });
      }
    } catch (e) { /* بيئة غير تيليجرام أو نسخة قديمة */ }
    return tg;
  }

  var backHandler = null;
  var backHandlerWrapped = null;
  function setBackHandler(fn) {
    var tg = getTelegram();
    if (!tg || !tg.BackButton) return;
    try {
      if (backHandlerWrapped && typeof tg.BackButton.offClick === 'function') {
        tg.BackButton.offClick(backHandlerWrapped);
      }
      backHandler = fn || null;
      backHandlerWrapped = backHandler ? function () { backHandler(); } : null;
      if (backHandlerWrapped) {
        tg.BackButton.onClick(backHandlerWrapped);
        tg.BackButton.show();
      } else {
        tg.BackButton.hide();
      }
    } catch (e) { /* تجاهل */ }
  }

  /* ---------------- المصادقة ---------------- */
  function headerFor(credential) {
    if (!credential) return {};
    if (config.authScheme === 'none') return {};
    if (config.authScheme === 'bearer') return { Authorization: 'Bearer ' + credential };
    return { Authorization: 'tma ' + credential };
  }

  async function authHeaders() {
    if (typeof config.authProvider === 'function') {
      var provided = await config.authProvider();
      if (!provided) return {};
      if (typeof provided === 'string') return headerFor(provided);
      if (typeof provided === 'object') return provided;
      return {};
    }
    if (config.authScheme === 'none') return {};
    var tg = getTelegram();
    var initData = tg && tg.initData;
    return initData ? headerFor(initData) : {};
  }

  /* ---------------- طلبات ---------------- */
  function normalizeErrorPayload(data, status) {
    var err = (data && data.error) || {};
    var code = err.code || (status === 401 ? 'unauthorized' : 'http_' + status);
    var extra = Object.assign({ status: status }, err);
    var retryAfter = (data && (data.retryAfter || data.retry_after)) || err.retryAfter || err.retry_after;
    if (retryAfter !== undefined && retryAfter !== null && retryAfter !== '') {
      retryAfter = Number(retryAfter);
      if (isFinite(retryAfter) && retryAfter > 0) extra.retryAfter = retryAfter;
    }
    return new BridgeError(code, err.message || MESSAGES[code], extra);
  }

  async function parseResponse(res) {
    var retryAfter = null;
    try {
      if (res.headers && typeof res.headers.get === 'function') {
        var ra = res.headers.get('Retry-After');
        if (ra !== null && ra !== undefined && ra !== '') {
          ra = Number(ra);
          if (isFinite(ra) && ra > 0) retryAfter = ra;
        }
      }
    } catch (e) { /* هيدر غير متاح */ }
    var data = null;
    try {
      var text = await res.text();
      if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
    } catch (e) { /* body غير قابل للقراءة */ }
    if (!res.ok || (data && data.ok === false)) {
      var info = normalizeErrorPayload(data, res.status);
      if (retryAfter && !info.extra.retryAfter) info.extra.retryAfter = retryAfter;
      throw info;
    }
    if (data === null) throw new BridgeError('bad_response', MESSAGES.bad_response, { status: res.status });
    return data;
  }

  async function request(path, options) {
    options = options || {};
    var method = options.method || 'GET';
    var body = options.body;
    var headers = Object.assign({ Accept: 'application/json' }, await authHeaders());
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    if (typeof config.transport === 'function') {
      var out = await config.transport(path, { method: method, body: body, headers: headers });
      if (out instanceof Response) return parseResponse(out);
      if (out && out.ok === false) throw normalizeErrorPayload(out, out.status || 400);
      return out || {};
    }

    var base = String(config.apiBase || '').replace(/\/+$/, '');
    var res;
    try {
      res = await fetch(base + path, {
        method: method,
        headers: headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new BridgeError('network', MESSAGES.network);
    }
    return parseResponse(res);
  }

  /* ---------------- تطبيع البيانات ---------------- */
  function pick(obj) {
    for (var i = 1; i < arguments.length; i++) {
      var k = arguments[i];
      if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    }
    return null;
  }
  function str(v) { return typeof v === 'string' ? v.trim() : (v === null || v === undefined ? '' : String(v)); }
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeStatus(v) {
    var s = str(v).toLowerCase();
    if (s === 'approved' || s === 'confirmed' || s === 'completed' || s === 'done' || s === 'success') return 'approved';
    if (s === 'pending' || s === 'in_review' || s === 'under_review' || s === 'processing') return 'pending';
    if (s === 'rejected' || s === 'declined' || s === 'failed' || s === 'canceled' || s === 'cancelled') return 'rejected';
    return 'available';
  }

  function iconForTask(t) {
    var hay = (str(pick(t, 'type', 'kind', 'category')) + ' ' + str(pick(t, 'title', 'title_ar', 'name'))).toLowerCase();
    if (/video|ad|إعلان|فيديو|مشاهدة/.test(hay)) return 'video';
    if (/invite|refer|دعوة|صديق/.test(hay)) return 'user-plus';
    if (/daily|login|يومي|دخول/.test(hay)) return 'calendar-check';
    if (/share|مشاركة/.test(hay)) return 'share';
    if (/profile|ملف|صورة/.test(hay)) return 'user';
    if (/phone|موبايل|هاتف/.test(hay)) return 'phone';
    return 'tasks';
  }

  function normalizeProfile(raw) {
    raw = raw || {};
    var first = str(pick(raw, 'first_name', 'firstName'));
    var last = str(pick(raw, 'last_name', 'lastName'));
    var status = str(pick(raw, 'status', 'account_status'));
    if (raw.is_banned || raw.banned) status = 'banned';
    return {
      id: str(pick(raw, 'id', 'user_id')) || null,
      telegramId: num(pick(raw, 'telegram_id', 'telegramId')),
      firstName: first,
      lastName: last,
      username: str(pick(raw, 'username', 'tg_username')).replace(/^@/, ''),
      photoUrl: str(pick(raw, 'photo_url', 'photoUrl', 'avatar_url')),
      balanceSyp: num(pick(raw, 'balance_syp', 'balanceSyp', 'balance')),
      diamonds: num(pick(raw, 'diamonds', 'diamond_balance', 'diamonds_balance')),
      status: status || 'active',
      statusReason: str(pick(raw, 'status_reason', 'ban_reason')) || '',
      languageCode: str(pick(raw, 'language_code', 'languageCode')) || 'ar',
      notifyFriendJoin: raw.notify_friend_join === true || raw.notify_friend_join === 1 || raw.notify_friend_join === 'true' || raw.notifyFriendJoin === true,
      createdAt: str(pick(raw, 'created_at', 'createdAt')) || null
    };
  }

  function normalizeTask(t) {
    t = t || {};
    var status = normalizeStatus(pick(t, 'submission_status', 'submissionStatus', 'status'));
    return {
      id: str(pick(t, 'id', 'task_id', '_id')) || '',
      title: str(pick(t, 'title', 'title_ar', 'name')) || 'مهمة',
      description: str(pick(t, 'description', 'description_ar', 'desc', 'details')) || '',
      kind: str(pick(t, 'kind', 'type', 'category')) || '',
      url: str(t.url) || '',
      rewardSyp: num(pick(t, 'reward_syp', 'rewardSyp')),
      rewardDiamonds: num(pick(t, 'reward_diamonds', 'rewardDiamonds', 'reward', 'diamonds', 'reward_amount')),
      rewardGems: num(pick(t, 'reward_gems', 'rewardGems')),
      active: t.active !== false,
      icon: str(t.icon) || iconForTask(t),
      status: status,
      proofRequired: Boolean(pick(t, 'proof_required', 'requires_proof', 'need_proof')),
      submissionId: str(pick(t, 'submission_id', 'submissionId')) || null,
      note: str(pick(t, 'reject_reason', 'review_note', 'admin_note')) || '',
      createdAt: str(pick(t, 'created_at', 'createdAt')) || null
    };
  }

  function normalizeReward(r) {
    r = r || {};
    return {
      id: str(pick(r, 'id', 'reward_id')) || '',
      title: str(pick(r, 'title', 'name', 'title_ar')) || 'جائزة',
      description: str(pick(r, 'description', 'desc', 'details')) || '',
      cost: num(pick(r, 'cost_diamonds', 'cost', 'price_diamonds', 'price')) || 0,
      icon: str(r.icon) || 'gift',
      available: r.active !== false && r.available !== false && r.stock !== 0
    };
  }

  function normalizeMethod(m) {
    m = m || {};
    return {
      id: str(pick(m, 'id', 'method_id')) || '',
      name: str(pick(m, 'name', 'title', 'label')) || 'طريقة سحب',
      minSyp: num(pick(m, 'min_syp', 'minSyp', 'minimum')) || 0,
      note: str(pick(m, 'note', 'description')) || '',
      active: m.active !== false
    };
  }

  function kindLabel(kind) {
    if (kind === 'deposit') return 'إيداع';
    if (kind === 'diamond_deposit') return 'إيداع ماسات';
    if (kind === 'withdraw') return 'سحب';
    if (kind === 'task') return 'مكافأة مهمة';
    if (kind === 'reward') return 'استبدال جائزة';
    return 'حركة';
  }

  function normalizeTransaction(x) {
    x = x || {};
    var kind = str(pick(x, 'kind', 'type')) || 'other';
    var note = str(pick(x, 'note', 'title', 'description'));
    return {
      id: str(pick(x, 'id', 'transaction_id')) || '',
      kind: kind,
      title: note || kindLabel(kind),
      amountSyp: num(pick(x, 'amount_syp', 'amountSyp', 'amount')),
      amountDiamonds: num(pick(x, 'amount_diamonds', 'amountDiamonds')),
      status: normalizeStatus(pick(x, 'status', 'state')),
      createdAt: str(pick(x, 'created_at', 'createdAt')) || null,
      ref: str(pick(x, 'ref', 'reference')) || null
    };
  }

  function normalizeWithdrawal(w) {
    w = w || {};
    return {
      id: str(pick(w, 'id', 'withdrawal_id')) || '',
      amountSyp: num(pick(w, 'amount_syp', 'amountSyp', 'amount')),
      status: normalizeStatus(pick(w, 'status', 'state')),
      methodId: str(pick(w, 'method_id', 'methodId')) || '',
      methodName: str(pick(w, 'method_name', 'methodName', 'method')) || 'طلب سحب',
      address: str(pick(w, 'address', 'destination')) || '',
      createdAt: str(pick(w, 'created_at', 'createdAt')) || null,
      processedAt: str(pick(w, 'processed_at', 'processedAt')) || null,
      ref: str(pick(w, 'ref', 'reference')) || null
    };
  }

  /* ---------------- بيانات المعاينة ---------------- */
  function daysAgo(n) {
    return new Date(Date.now() - n * 86400000).toISOString();
  }

  function previewSnapshot() {
    return {
      isPreview: true,
      profile: {
        id: 'preview',
        telegramId: null,
        firstName: 'زائر',
        lastName: '',
        username: 'tamnha_preview',
        photoUrl: '',
        balanceSyp: 125000,
        diamonds: 340,
        status: 'active',
        statusReason: '',
        languageCode: 'ar',
        notifyFriendJoin: false,
        createdAt: daysAgo(54)
      },
      tasks: [
        { id: 'demo-t1', title: 'مشاهدة إعلان قصير', description: 'شاهد إعلانًا مدته 15 ثانية حتى النهاية.', kind: 'video', url: '', rewardSyp: null, rewardDiamonds: 25, rewardGems: null, active: true, icon: 'video', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(1) },
        { id: 'demo-t2', title: 'دعوة صديق', description: 'ادعُ صديقًا للانضمام إلى تمنّها واحصل على المكافأة عند أول نشاط له.', kind: 'invite', url: '', rewardSyp: null, rewardDiamonds: 150, rewardGems: null, active: true, icon: 'user-plus', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(2) },
        { id: 'demo-t3', title: 'مشاركة التطبيق', description: 'شارك رابط التطبيق مع أصدقائك.', kind: 'share', url: 'https://t.me/tamnhaapp', rewardSyp: null, rewardDiamonds: 20, rewardGems: null, active: true, icon: 'share', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(2) },
        { id: 'demo-t4', title: 'تسجيل الدخول اليومي', description: 'سجّل دخولك اليومي إلى التطبيق.', kind: 'daily', url: '', rewardSyp: null, rewardDiamonds: 10, rewardGems: null, active: true, icon: 'calendar-check', status: 'approved', proofRequired: false, submissionId: 'demo-s4', note: '', createdAt: daysAgo(3) },
        { id: 'demo-t5', title: 'إكمال الملف الشخصي', description: 'أضف اسمك وصورتك الشخصية.', kind: 'profile', url: '', rewardSyp: null, rewardDiamonds: 15, rewardGems: null, active: true, icon: 'user', status: 'pending', proofRequired: true, submissionId: 'demo-s5', note: '', createdAt: daysAgo(4) },
        { id: 'demo-t6', title: 'تجربة دعوة صديق', description: 'مهمة سابقة لم تُقبل بسبب عدم اكتمال الشرط.', kind: 'invite', url: '', rewardSyp: null, rewardDiamonds: 30, rewardGems: null, active: true, icon: 'user-plus', status: 'rejected', proofRequired: false, submissionId: 'demo-s6', note: 'لم يكتمل شرط الدعوة.', createdAt: daysAgo(6) }
      ],
      rewards: [
        { id: 'demo-r1', title: 'بطاقة رصيد 5,000 ل.س', description: 'تُرسل إلى محفظتك بعد المراجعة.', cost: 120, icon: 'wallet', available: true },
        { id: 'demo-r2', title: 'شحن موبايل 5,000 ل.س', description: 'شحن لأي خط سوري.', cost: 150, icon: 'phone', available: true },
        { id: 'demo-r3', title: 'بطاقة رصيد 10,000 ل.س', description: 'قيمة أكبر بعدد ماسات أقل.', cost: 220, icon: 'gift', available: true },
        { id: 'demo-r4', title: 'بطاقة رصيد 25,000 ل.س', description: 'جائزة تجريبية للعرض فقط.', cost: 500, icon: 'sparkles', available: true }
      ],
      withdrawMethods: [
        { id: 'demo-m1', name: 'شام كاش', minSyp: 5000, note: 'الحد الأدنى 5,000 ل.س' },
        { id: 'demo-m2', name: 'تحويل بنكي', minSyp: 10000, note: 'الحد الأدنى 10,000 ل.س' }
      ],
      transactions: [
        { id: 'demo-x1', kind: 'task', title: 'مكافأة مهمة: تسجيل الدخول اليومي', amountSyp: null, amountDiamonds: 10, status: 'approved', createdAt: daysAgo(0), ref: null },
        { id: 'demo-x2', kind: 'withdraw', title: 'طلب سحب — شام كاش', amountSyp: -25000, amountDiamonds: null, status: 'pending', createdAt: daysAgo(1), ref: 'WD-DEMO01' },
        { id: 'demo-x3', kind: 'deposit', title: 'إيداع مؤكد', amountSyp: 50000, amountDiamonds: null, status: 'approved', createdAt: daysAgo(4), ref: 'DEP-DEMO02' },
        { id: 'demo-x4', kind: 'reward', title: 'استبدال جائزة', amountSyp: null, amountDiamonds: -120, status: 'approved', createdAt: daysAgo(9), ref: null },
        { id: 'demo-x5', kind: 'diamond_deposit', title: 'إيداع ماسات بالنجوم', amountSyp: null, amountDiamonds: 100, status: 'approved', createdAt: daysAgo(2), ref: 'DIA-DEMO03' }
      ],
      withdrawals: [
        { id: 'demo-w1', amountSyp: 25000, status: 'pending', methodId: 'demo-m1', methodName: 'شام كاش', address: '•••• 0912', createdAt: daysAgo(1), processedAt: null, ref: 'WD-DEMO01' }
      ],
      notifications: [
        { id: 'demo-n1', title: 'طلب سحب قيد المراجعة', body: 'طلب سحب 25,000 ل.س عن طريق شام كاش قيد المراجعة.', time: daysAgo(1), icon: 'clock', unread: true },
        { id: 'demo-n2', title: 'أضيفت ماسة جديدة', body: 'حصلت على 10 ماسات من مهمة تسجيل الدخول اليومي.', time: daysAgo(0), icon: 'gem', unread: true }
      ]
    };
  }

  /* ---------------- واجهة الجسر ---------------- */
  async function loadProfile() {
    var data = await request(config.endpoints.me);
    return normalizeProfile(data.profile || data.user || data);
  }
  async function loadTasks() {
    var data = await request(config.endpoints.tasks);
    var list = data.tasks || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeTask);
  }
  async function loadTransactions() {
    var data = await request(config.endpoints.transactions);
    var list = data.items || data.transactions || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeTransaction);
  }
  async function loadWithdrawals() {
    var data = await request(config.endpoints.withdrawals);
    var list = data.items || data.withdrawals || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeWithdrawal);
  }
  async function loadRewards() {
    if (!config.endpoints.rewards) return null;
    var data = await request(config.endpoints.rewards);
    var list = data.rewards || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeReward);
  }
  async function loadWithdrawMethods() {
    if (Array.isArray(config.withdrawMethods)) {
      return config.withdrawMethods.map(normalizeMethod).filter(function (m) { return m.active !== false; });
    }
    if (!config.endpoints.withdrawMethods) return null;
    var data = await request(config.endpoints.withdrawMethods);
    var list = data.methods || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeMethod).filter(function (m) { return m.active !== false; });
  }
  async function loadNotifications() {
    if (!config.endpoints.notifications) return null;
    var data = await request(config.endpoints.notifications);
    var list = data.notifications || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(function (n) {
      n = n || {};
      return {
        id: str(pick(n, 'id')) || '',
        title: str(pick(n, 'title', 'name')) || 'إشعار',
        body: str(pick(n, 'body', 'text', 'message')) || '',
        time: str(pick(n, 'created_at', 'time', 'createdAt')) || null,
        icon: str(n.icon) || 'bell',
        unread: Boolean(pick(n, 'unread', 'is_unread')) || false
      };
    });
  }

  async function loadAll() {
    if (isPreview) return { snapshot: previewSnapshot(), errors: {} };
    var jobs = {
      profile: loadProfile(),
      tasks: loadTasks(),
      transactions: loadTransactions(),
      withdrawals: loadWithdrawals()
    };
    var optional = {
      rewards: loadRewards(),
      withdrawMethods: loadWithdrawMethods(),
      notifications: loadNotifications()
    };
    Object.keys(optional).forEach(function (k) { jobs[k] = optional[k]; });
    var keys = Object.keys(jobs);
    var settled = await Promise.allSettled(keys.map(function (k) { return jobs[k]; }));
    var snapshot = { isPreview: false };
    var errors = {};
    settled.forEach(function (s, i) {
      if (s.status === 'fulfilled') snapshot[keys[i]] = s.value;
      else errors[keys[i]] = toErrorInfo(s.reason);
    });
    return { snapshot: snapshot, errors: errors };
  }

  async function submitTask(taskId, proof) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    var data = await request(config.endpoints.taskSubmit, {
      method: 'POST',
      body: { task_id: taskId, proof: proof ? String(proof).trim().slice(0, 2000) : null }
    });
    return {
      submissionId: data.submission_id || null,
      status: normalizeStatus(data.status) === 'available' ? 'pending' : normalizeStatus(data.status)
    };
  }

  async function createDeposit(amountSyp, method) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    var data = await request(config.endpoints.deposit, {
      method: 'POST',
      body: { amount_syp: amountSyp, method: method || 'sham_cash' }
    });
    var dep = data.deposit || {};
    return {
      reference: data.reference || dep.ref || null,
      deposit: dep,
      status: normalizeStatus(dep.status) === 'available' ? 'pending' : normalizeStatus(dep.status)
    };
  }

  async function createWithdraw(amountSyp, methodId, address) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    var data = await request(config.endpoints.withdraw, {
      method: 'POST',
      body: { amount_syp: amountSyp, method_id: methodId, address: String(address || '').trim() }
    });
    var wd = data.withdrawal || null;
    return {
      withdrawal: wd ? normalizeWithdrawal(wd) : null,
      balanceSyp: num(data.balance_syp) !== null ? num(data.balance_syp) : (data.profile ? num(data.profile.balance_syp) : null)
    };
  }

  async function refreshProfileOnly() {
    if (isPreview) return null;
    return loadProfile();
  }

  function isSettingsAvailable() {
    return Boolean(config.endpoints && config.endpoints.settings);
  }
  async function setSettings(settings) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!isSettingsAvailable()) throw new BridgeError('settings_unavailable', 'إعدادات الحساب غير متاحة حاليًا: مسار الإعدادات غير مهيأ على الخادم.');
    var payload = {};
    if (settings && settings.notify_friend_join !== undefined) payload.notify_friend_join = Boolean(settings.notify_friend_join);
    var data = await request(config.endpoints.settings, { method: 'POST', body: payload });
    var rawProfile = data.profile || {};
    var returned = rawProfile.notify_friend_join !== undefined ? rawProfile.notify_friend_join : data.notify_friend_join;
    var notify = returned !== undefined && returned !== null
      ? (returned === true || returned === 1 || returned === 'true')
      : Boolean(payload.notify_friend_join);
    return { notifyFriendJoin: notify };
  }

  // إيداع الماسات بنجوم تيليجرام: يرجع رابط فاتورة XTR التي يفتحها Telegram.WebApp.openInvoice.
  function diamondPacks() {
    return DIAMOND_PACKS.map(function (p) { return { diamonds: p.diamonds, stars: p.stars }; });
  }
  function isDiamondDepositAvailable() {
    return Boolean(config.endpoints && config.endpoints.diamondDeposit);
  }
  async function createDiamondDeposit(diamonds) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!isDiamondDepositAvailable()) throw new BridgeError('star_deposit_unavailable', MESSAGES.star_deposit_unavailable);
    var data = await request(config.endpoints.diamondDeposit, {
      method: 'POST',
      body: { diamonds: Number(diamonds) }
    });
    var link = str(data.invoice_link);
    if (!/^https:\/\/(t\.me|telegram\.me)\//i.test(link)) {
      throw new BridgeError('bad_response', MESSAGES.bad_response, { status: 502 });
    }
    return {
      reference: str(data.reference) || null,
      diamonds: num(data.diamonds),
      stars: num(data.stars),
      currency: str(data.currency) || 'XTR',
      invoiceLink: link
    };
  }

  window.TamnhaBridge = {
    isPreview: isPreview,
    config: config,
    initTelegram: initTelegram,
    getTelegram: getTelegram,
    isInsideTelegram: isInsideTelegram,
    setBackHandler: setBackHandler,
    getTelegramUser: function () {
      var tg = getTelegram();
      return tg && tg.initDataUnsafe ? (tg.initDataUnsafe.user || null) : null;
    },
    loadAll: loadAll,
    loadProfile: loadProfile,
    loadTasks: loadTasks,
    loadTransactions: loadTransactions,
    loadWithdrawals: loadWithdrawals,
    loadRewards: loadRewards,
    loadWithdrawMethods: loadWithdrawMethods,
    loadNotifications: loadNotifications,
    refreshProfileOnly: refreshProfileOnly,
    isSettingsAvailable: isSettingsAvailable,
    setSettings: setSettings,
    submitTask: submitTask,
    createDeposit: createDeposit,
    diamondPacks: diamondPacks,
    isDiamondDepositAvailable: isDiamondDepositAvailable,
    createDiamondDeposit: createDiamondDeposit,
    createWithdraw: createWithdraw,
    BridgeError: BridgeError,
    toErrorInfo: toErrorInfo,
    previewSnapshot: previewSnapshot
  };
})();

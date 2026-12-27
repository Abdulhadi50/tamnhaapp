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
    diamondDeposit: '/api/deposit/diamonds',
    tonIntent: '/api/ton/intent',
    tonCheck: '/api/ton/check',
    // عجلة الحظ: GET /api/wheel → { prizes:[{kind,amount,weight,sort_order}], spins_left, daily_spins }
    // والتدوير POST /api/wheel/spin → { prize:{kind,amount}, spins_left, balance_syp, diamonds }
    wheel: '/api/wheel',
    wheelSpin: '/api/wheel/spin',
    withdraw: '/api/withdraw',
    transactions: '/api/transactions',
    withdrawals: '/api/withdrawals',
    settings: '/api/settings',
    // مسار طرق السحب النشطة (GET مع Authorization tma)
    withdrawMethods: '/api/withdraw-methods',
    // الإحالة: GET/POST يرجع { code, link, invited_count, earnings, reward_amount }
    referral: '/api/referral',
    // القسائم: GET /api/vouchers → { vouchers:[...] }، الشراء POST /api/vouchers/buy { voucher_id }
    vouchers: '/api/vouchers',
    voucherBuy: '/api/vouchers/buy',
    myVouchers: '/api/my-vouchers',
    // استرداد كود: POST /api/redeem { code }
    redeem: '/api/redeem',
    // بحث المستخدمين (مصادق): GET /api/users/search?q=... → [{ telegram_id, username, first_name, photo_url }]
    usersSearch: '/api/users/search',
    // تحويل: POST /api/transfer { username | telegram_id, amount_syp } → { ok, to:{ name, username, photo_url }, amount_syp, balance }
    transfer: '/api/transfer',
    // مسارات غير مثبتة بعد في الخلفية — تبقى null حتى يتفق عليها الفريق
    rewards: null,
    notifications: null
  };
  // باقات إيداع الماسات بنجوم تيليجرام — مطابقة لعقد الخادم (100 ماسة = 10 نجوم).
  var DIAMOND_PACKS = Object.freeze([
    { diamonds: 100, stars: 10 },
    { diamonds: 200, stars: 20 },
    { diamonds: 300, stars: 30 },
    { diamonds: 500, stars: 50 },
    { diamonds: 750, stars: 75 },
    { diamonds: 1000, stars: 100 },
    { diamonds: 2000, stars: 200 },
    { diamonds: 5000, stars: 500 }
  ]);

  // عنوان استلام TON المعتمد (يُستخدم إن لم يُرجعه الخادم مع الميمو).
  var TON_ADDRESS = 'UQD6aGy2f718h3kGsEAXNDwSS6-4dOgmfCOCoSZbpdHWVIur';
  var TON_DEFAULT_RATE = 150;
  var TON_MIN = 0.01;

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
    bad_response: 'وصل رد غير متوقع. حاول مرة أخرى.',
    unauthorized: 'افتح التطبيق من داخل تيليجرام لتأكيد حسابك.',
    missing_initdata: 'افتح التطبيق من داخل تيليجرام لتأكيد حسابك.',
    invalid_initdata: 'انتهت صلاحية الجلسة. أغلق التطبيق وافتحه من جديد.',
    banned: 'هذا الحساب موقوف.',
    restricted: 'الحساب تحت المراجعة، ما فيك تنفّذ عمليات حاليًا.',
    db_error: 'تعذّر قراءة المعلومات. حاول بعد قليل.',
    server_error: 'صار خطأ غير متوقع. جرّب مرة أخرى.',
    not_configured: 'الخدمة غير متاحة حاليًا. حاول لاحقًا.',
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
    invalid_quantity: 'الكمية غير صحيحة. اختر إحدى الباقات المتاحة.',
    invoice_failed: 'تعذّر إنشاء فاتورة النجوم. حاول مرة أخرى.',
    invalid_currency: 'عملة الدفع غير مدعومة.',
    amount_mismatch: 'عدد النجوم المدفوع لا يطابق الطلب.',
    charge_conflict: 'عملية الدفع مستخدمة لطلب آخر.',
    deposit_not_found: 'طلب إيداع الماسات غير موجود.',
    deposit_not_pending: 'طلب إيداع الماسات لم يعد قابلًا للدفع.',
    payment_unavailable: 'الدفع بالنجوم متاح فقط من داخل تيليجرام.',
    payment_failed: 'فشلت عملية الدفع. لم تُضف أي ماسة.',
    payment_cancelled: 'أُلغيت عملية الدفع. لم تُضف أي ماسة.',
    star_deposit_unavailable: 'إيداع الماسات بالنجوم غير متاح حاليًا.',
    ton_unavailable: 'إيداع TON غير متاح حاليًا.',
    wheel_unavailable: 'عجلة الحظ غير متاحة حاليًا.',
    no_spins: 'جرّبت اليوم — رجّع غدًا.',
    vouchers_unavailable: 'القسائم غير متاحة حاليًا.',
    voucher_unavailable: 'هذه القسيمة غير متاحة حاليًا.',
    voucher_not_found: 'هذه القسيمة غير متاحة حاليًا.',
    sold_out: 'نفدت هذه القسيمة حاليًا.',
    out_of_stock: 'نفدت هذه القسيمة حاليًا.',
    invalid_code: 'الكود غير صحيح.',
    used_up: 'تم استخدام هذا الكود بالكامل.',
    expired: 'انتهت صلاحية هذا الكود.',
    already_used: 'استخدمت هذا الكود من قبل.',
    insufficient: 'رصيدك غير كافٍ.',
    not_found: 'المستخدم غير موجود.',
    self: 'ما فيك تحوّل لنفسك.',
    preview: 'هذا الخيار غير متاح حاليًا.'
  };

  // تنظيف أي نص قادم من الخادم قبل عرضه في الواجهة (بدون أسماء خدمات أو مصطلحات تقنية).
  function cleanServerText(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/الخادم/g, 'الخدمة')
      .replace(/خادم/g, 'خدمة')
      .replace(/قاعدة البيانات/g, 'الخدمة')
      .replace(/قواعد البيانات/g, 'الخدمة')
      .replace(/Cloudflare|Supabase|Worker|JSON/gi, '')
      .replace(/وضع المعاينة/g, '')
      .replace(/المعاينة/g, '')
      .replace(/معاينة/g, '')
      .replace(/تجريبية/g, '')
      .replace(/تجريبي/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([،.!؟])/g, '$1')
      .trim();
  }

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
      try {
        if (typeof tg.requestFullscreen === 'function') {
          var fs = tg.requestFullscreen();
          if (fs && typeof fs.catch === 'function') fs.catch(function () {});
        }
      } catch (e) { /* نسخة قديمة لا تدعم ملء الشاشة */ }
      if (typeof tg.disableClosingConfirmation === 'function') tg.disableClosingConfirmation();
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
    var msg = cleanServerText(err.message);
    return new BridgeError(code, msg || MESSAGES[code] || cleanServerText('صار خطأ غير متوقع.'), extra);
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
      imageUrl: str(pick(t, 'image_url', 'imageUrl', 'image')) || '',
      isDaily: Boolean(pick(t, 'is_daily', 'isDaily')) || String(pick(t, 'kind', 'type', 'category')) === 'daily',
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
    if (kind === 'voucher_buy') return 'شراء قسيمة';
    if (kind === 'voucher_redeem') return 'استرداد كود';
    if (kind === 'transfer_in') return 'تحويل وارد';
    if (kind === 'transfer_out') return 'تحويل صادر';
    if (kind === 'ton_deposit') return 'إيداع ماسات عبر TON';
    return '';
  }

  function normalizeTransaction(x) {
    x = x || {};
    var kind = str(pick(x, 'kind', 'type')) || 'other';
    var note = str(pick(x, 'note', 'title', 'description'));
    return {
      id: str(pick(x, 'id', 'transaction_id')) || '',
      kind: kind,
      title: note,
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
        firstName: 'ضيف',
        lastName: '',
        username: 'tamnha_guest',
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
        { id: 'demo-t1', title: 'مشاهدة إعلان قصير', description: 'شاهد إعلانًا مدته 15 ثانية حتى النهاية.', kind: 'video', url: '', imageUrl: '', isDaily: false, rewardSyp: null, rewardDiamonds: 25, rewardGems: null, active: true, icon: 'video', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(1) },
        { id: 'demo-t2', title: 'دعوة صديق', description: 'ادعُ صديقًا للانضمام إلى تمنّها واحصل على المكافأة عند أول نشاط له.', kind: 'invite', url: '', imageUrl: '', isDaily: false, rewardSyp: null, rewardDiamonds: 150, rewardGems: null, active: true, icon: 'user-plus', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(2) },
        { id: 'demo-t3', title: 'مشاركة التطبيق', description: 'شارك رابط التطبيق مع أصدقائك.', kind: 'share', url: 'https://t.me/tamnhaapp', imageUrl: '', isDaily: false, rewardSyp: null, rewardDiamonds: 20, rewardGems: null, active: true, icon: 'share', status: 'available', proofRequired: false, submissionId: null, note: '', createdAt: daysAgo(2) },
        { id: 'demo-t4', title: 'تسجيل الدخول اليومي', description: 'سجّل دخولك اليومي إلى التطبيق.', kind: 'daily', url: '', imageUrl: '', isDaily: true, rewardSyp: null, rewardDiamonds: 10, rewardGems: null, active: true, icon: 'calendar-check', status: 'approved', proofRequired: false, submissionId: 'demo-s4', note: '', createdAt: daysAgo(3) },
        { id: 'demo-t5', title: 'إكمال الملف الشخصي', description: 'أضف اسمك وصورتك الشخصية.', kind: 'profile', url: '', imageUrl: '', isDaily: false, rewardSyp: null, rewardDiamonds: 15, rewardGems: null, active: true, icon: 'user', status: 'pending', proofRequired: true, submissionId: 'demo-s5', note: '', createdAt: daysAgo(4) },
        { id: 'demo-t6', title: 'دعوة صديق سابقة', description: 'مهمة سابقة لم تُقبل بسبب عدم اكتمال الشرط.', kind: 'invite', url: '', imageUrl: '', isDaily: false, rewardSyp: null, rewardDiamonds: 30, rewardGems: null, active: true, icon: 'user-plus', status: 'rejected', proofRequired: false, submissionId: 'demo-s6', note: 'لم يكتمل شرط الدعوة.', createdAt: daysAgo(6) }
      ],
      rewards: [
        { id: 'demo-r1', title: 'بطاقة رصيد 5,000 ل.س', description: 'تُرسل إلى محفظتك بعد المراجعة.', cost: 120, icon: 'wallet', available: true },
        { id: 'demo-r2', title: 'شحن موبايل 5,000 ل.س', description: 'شحن لأي خط سوري.', cost: 150, icon: 'phone', available: true },
        { id: 'demo-r3', title: 'بطاقة رصيد 10,000 ل.س', description: 'قيمة أكبر بعدد ماسات أقل.', cost: 220, icon: 'gift', available: true },
        { id: 'demo-r4', title: 'بطاقة رصيد 25,000 ل.س', description: 'قيمة أكبر بعدد ماسات أقل.', cost: 500, icon: 'sparkles', available: true }
      ],
      withdrawMethods: [
        { id: 'demo-m1', name: 'شام كاش', minSyp: 5000, note: 'الحد الأدنى 5,000 ل.س', active: true },
        { id: 'demo-m2', name: 'بايننس', minSyp: 10000, note: 'الحد الأدنى 10,000 ل.س', active: true },
        { id: 'demo-m3', name: 'ليرتك', minSyp: 0, note: '', active: false }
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
      referral: {
        code: 'TAMNHA',
        link: 'https://t.me/tamnhaapp_bot?startapp=TAMNHA',
        invitedCount: 3,
        earnings: 30,
        earningsSyp: null,
        rewardReferrerDiamonds: 20,
        rewardReferredDiamonds: 10,
        available: true
      },
      vouchers: [
        { id: 'demo-v1', titleAr: 'بطاقة رصيد 10,000 ل.س', titleEn: '10,000 SYP balance card', imageUrl: '', amountSyp: 10000, priceSyp: 9000, availableCount: 12 },
        { id: 'demo-v2', titleAr: 'بطاقة رصيد 25,000 ل.س', titleEn: '25,000 SYP balance card', imageUrl: '', amountSyp: 25000, priceSyp: 22000, availableCount: 6 },
        { id: 'demo-v3', titleAr: 'شحن موبايل 5,000 ل.س', titleEn: '5,000 SYP mobile top-up', imageUrl: '', amountSyp: 5000, priceSyp: 4500, availableCount: 0 }
      ],
      myVouchers: [
        { id: 'demo-mv1', code: 'TAMNHA-DEMO-4821', titleAr: 'بطاقة رصيد 10,000 ل.س', titleEn: '10,000 SYP balance card', imageUrl: '', amountSyp: 10000, priceSyp: 9000, purchasedAt: daysAgo(1), status: 'active' }
      ],
      notifications: [
        { id: 'demo-n1', title: 'طلب سحب قيد المراجعة', body: 'طلب سحب 25,000 ل.س عن طريق شام كاش قيد المراجعة.', time: daysAgo(1), icon: 'clock', unread: true },
        { id: 'demo-n2', title: 'أضيفت ماسة جديدة', body: 'حصلت على 10 ماسات من مهمة تسجيل الدخول اليومي.', time: daysAgo(0), icon: 'gem', unread: true }
      ],
      wheel: {
        prizes: WHEEL_FALLBACK_PRIZES.map(function (p) { return { kind: p.kind, amount: p.amount, weight: 1 }; }),
        spinsLeft: 1,
        dailySpins: 1
      }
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
      return config.withdrawMethods.map(normalizeMethod);
    }
    if (!config.endpoints.withdrawMethods) return null;
    var data = await request(config.endpoints.withdrawMethods);
    var list = data.methods || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeMethod);
  }
  function normalizeReferral(data) {
    data = data || {};
    var code = str(pick(data, 'code', 'referral_code', 'ref_code'));
    var link = str(pick(data, 'link', 'referral_link', 'share_link'));
    if (!link && code) link = 'https://t.me/tamnhaapp_bot?startapp=' + encodeURIComponent(code);
    // الأرباح بالماسات: earnings_diamonds، وإن لم يوجد نعتبر earnings نفسها ماسات (عقد /api/referral).
    var earningsDiamonds = num(pick(data, 'earnings_diamonds', 'earningsDiamonds', 'earnings', 'total_earnings', 'earned'));
    var earningsSyp = num(pick(data, 'earnings_syp', 'earningsSyp'));
    var rewardReferrer = num(pick(data, 'reward_referrer_diamonds', 'rewardReferrerDiamonds', 'referrer_reward_diamonds', 'reward_amount', 'rewardAmount', 'reward'));
    var rewardReferred = num(pick(data, 'reward_referred_diamonds', 'rewardReferredDiamonds', 'referred_reward_diamonds'));
    return {
      code: code,
      link: link,
      invitedCount: num(pick(data, 'invited_count', 'invitedCount', 'invites')) || 0,
      earnings: earningsDiamonds || 0,
      earningsDiamonds: earningsDiamonds || 0,
      earningsSyp: earningsSyp,
      rewardReferrerDiamonds: rewardReferrer || 0,
      rewardReferredDiamonds: rewardReferred || 0,
      available: true
    };
  }
  function isReferralAvailable() {
    return Boolean(config.endpoints && config.endpoints.referral);
  }
  async function loadReferral() {
    if (!isReferralAvailable()) return null;
    var data = await request(config.endpoints.referral);
    return normalizeReferral(data.referral || data);
  }
  async function createReferral() {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!isReferralAvailable()) throw new BridgeError('not_configured', 'الإحالة غير متاحة حاليًا.');
    var data = await request(config.endpoints.referral, { method: 'POST', body: {} });
    return normalizeReferral(data.referral || data);
  }
  /* ---------------- القسائم والاسترداد والتحويل ---------------- */
  function normalizeVoucher(v) {
    v = v || {};
    return {
      id: str(pick(v, 'id', 'voucher_id')) || '',
      titleAr: str(pick(v, 'title_ar', 'titleAr', 'title')) || 'قسيمة',
      titleEn: str(pick(v, 'title_en', 'titleEn')) || '',
      imageUrl: str(pick(v, 'image_url', 'imageUrl', 'image')) || '',
      amountSyp: num(pick(v, 'amount_syp', 'amountSyp', 'amount')) || 0,
      priceSyp: num(pick(v, 'price_syp', 'priceSyp', 'price')) || 0,
      availableCount: num(pick(v, 'available_count', 'availableCount', 'stock')) || 0,
      active: v.active !== false
    };
  }
  function normalizeMyVoucher(v) {
    v = v || {};
    var inner = v.voucher || {};
    return {
      id: str(pick(v, 'id', 'voucher_id', 'purchase_id')) || '',
      code: str(pick(v, 'code', 'voucher_code')) || str(inner.code) || '',
      titleAr: str(pick(v, 'title_ar', 'titleAr')) || str(pick(inner, 'title_ar', 'title')) || 'قسيمة',
      titleEn: str(pick(v, 'title_en', 'titleEn')) || str(pick(inner, 'title_en')) || '',
      imageUrl: str(pick(v, 'image_url', 'imageUrl')) || str(pick(inner, 'image_url', 'image')) || '',
      amountSyp: num(pick(v, 'amount_syp', 'amountSyp')) || num(pick(inner, 'amount_syp', 'amount')) || 0,
      priceSyp: num(pick(v, 'price_syp', 'priceSyp')) || num(pick(inner, 'price_syp', 'price')) || 0,
      purchasedAt: str(pick(v, 'created_at', 'purchased_at', 'createdAt')) || null,
      status: str(pick(v, 'status', 'state')) || 'active'
    };
  }
  function isVouchersAvailable() {
    return Boolean(config.endpoints && config.endpoints.vouchers);
  }
  async function loadVouchers() {
    if (!isVouchersAvailable()) return null;
    var data = await request(config.endpoints.vouchers);
    var list = data.vouchers || data.items || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeVoucher);
  }
  async function loadMyVouchers() {
    if (!config.endpoints || !config.endpoints.myVouchers) return null;
    var data = await request(config.endpoints.myVouchers);
    var list = data.vouchers || data.items || data.my_vouchers || (Array.isArray(data) ? data : []);
    return (Array.isArray(list) ? list : []).map(normalizeMyVoucher);
  }
  async function buyVoucher(voucherId) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!config.endpoints || !config.endpoints.voucherBuy) throw new BridgeError('not_configured', MESSAGES.vouchers_unavailable);
    var data = await request(config.endpoints.voucherBuy, { method: 'POST', body: { voucher_id: voucherId } });
    return {
      code: str(pick(data, 'code', 'voucher_code')) || '',
      voucher: normalizeVoucher(data.voucher || {}),
      balance: num(pick(data, 'balance', 'balance_syp')) || 0,
      diamonds: num(pick(data, 'diamonds')) || 0
    };
  }
  async function redeemCode(code) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!config.endpoints || !config.endpoints.redeem) throw new BridgeError('not_configured', 'استرداد الكود غير متاح حاليًا.');
    var data = await request(config.endpoints.redeem, { method: 'POST', body: { code: String(code || '').trim() } });
    return {
      amountSyp: num(pick(data, 'amount_syp', 'amountSyp', 'amount')) || 0,
      balance: num(pick(data, 'balance', 'balance_syp')) || 0
    };
  }
  function normalizeTransferUser(u) {
    u = u || {};
    var name = str(pick(u, 'name', 'first_name', 'firstName')) || '';
    var username = str(pick(u, 'username')).replace(/^@/, '');
    return {
      telegramId: str(pick(u, 'telegram_id', 'telegramId', 'id')) || '',
      username: username,
      name: name || username || 'مستخدم',
      photoUrl: str(pick(u, 'photo_url', 'photoUrl', 'avatar_url')) || ''
    };
  }
  function isUsersSearchAvailable() {
    return Boolean(config.endpoints && config.endpoints.usersSearch);
  }
  async function searchUsers(queryText) {
    var q = String(queryText || '').trim();
    if (!q) return [];
    if (isPreview) return [];
    if (!isUsersSearchAvailable()) throw new BridgeError('not_configured', 'البحث عن المستخدمين غير متاح حاليًا.');
    var data = await request(config.endpoints.usersSearch + '?q=' + encodeURIComponent(q));
    var list = Array.isArray(data) ? data : (data.users || data.items || []);
    return (Array.isArray(list) ? list : []).map(normalizeTransferUser);
  }
  async function transferAmount(payload) {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!config.endpoints || !config.endpoints.transfer) throw new BridgeError('not_configured', 'التحويل غير متاح حاليًا.');
    var body = { amount_syp: payload.amountSyp };
    if (payload.telegramId) body.telegram_id = payload.telegramId;
    else body.username = String(payload.username || '').replace(/^@/, '');
    var data = await request(config.endpoints.transfer, { method: 'POST', body: body });
    var to = normalizeTransferUser(data.to || { name: pick(data, 'to_name', 'toName', 'name'), username: payload.username || '', photo_url: data.photo_url });
    return {
      ok: true,
      to: to,
      toName: to.name,
      amountSyp: num(pick(data, 'amount_syp', 'amountSyp')) || payload.amountSyp,
      balance: num(pick(data, 'balance', 'balance_syp')) || 0
    };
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
      referral: loadReferral(),
      vouchers: loadVouchers(),
      myVouchers: loadMyVouchers(),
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
    if (!isSettingsAvailable()) throw new BridgeError('settings_unavailable', 'إعدادات الحساب غير متاحة حاليًا.');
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

  /* ---------------- إيداع TON ---------------- */
  function isTonAvailable() {
    return Boolean(config.endpoints && config.endpoints.tonIntent && config.endpoints.tonCheck);
  }

  function tonMissingError(err) {
    var info = toErrorInfo(err);
    if (info.status === 404 || info.status === 405 || info.status === 501 ||
        info.code === 'not_found' || info.code === 'not_configured' ||
        info.code === 'ton_unavailable' || info.code === 'http_404' || info.code === 'http_405') {
      return new BridgeError('ton_unavailable', MESSAGES.ton_unavailable, { status: info.status || 404 });
    }
    return err;
  }

  async function createTonIntent() {
    if (isPreview || !isTonAvailable()) throw new BridgeError('ton_unavailable', MESSAGES.ton_unavailable);
    var data;
    try {
      data = await request(config.endpoints.tonIntent, { method: 'POST', body: {} });
    } catch (e) {
      throw tonMissingError(e);
    }
    var memo = str(pick(data, 'memo', 'memo_id', 'comment', 'memoId'));
    if (!memo) throw new BridgeError('ton_unavailable', MESSAGES.ton_unavailable);
    var address = str(pick(data, 'address', 'ton_address', 'wallet')) || TON_ADDRESS;
    var rate = num(pick(data, 'diamonds_per_ton', 'diamondsPerTon', 'rate'));
    var minTon = num(pick(data, 'min_ton', 'minTon', 'minimum'));
    return {
      address: address,
      memo: memo,
      diamondsPerTon: rate && rate > 0 ? rate : TON_DEFAULT_RATE,
      minTon: minTon && minTon > 0 ? minTon : TON_MIN
    };
  }

  async function checkTonDeposit() {
    if (isPreview || !isTonAvailable()) throw new BridgeError('ton_unavailable', MESSAGES.ton_unavailable);
    var data;
    try {
      data = await request(config.endpoints.tonCheck, { method: 'POST', body: {} });
    } catch (e) {
      throw tonMissingError(e);
    }
    var raw = Array.isArray(data.credited) ? data.credited : (data.credited ? [data.credited] : []);
    var items = [];
    var total = 0;
    raw.forEach(function (it) {
      var d = typeof it === 'number' ? it : num(pick(it, 'diamonds', 'amount_diamonds', 'amount'));
      if (d && d > 0) {
        total += d;
        items.push({ diamonds: d, reference: it && typeof it === 'object' ? (str(pick(it, 'reference', 'ref', 'tx_hash')) || null) : null });
      }
    });
    return {
      creditedDiamonds: total,
      credited: items,
      balance: num(pick(data, 'balance', 'diamonds', 'diamond_balance')),
      hasRecent: Boolean(data.has_recent || data.hasRecent)
    };
  }

  /* ---------------- عجلة الحظ ---------------- */
  // الترتيب الرسمي لعجلة العشرة قطاعات (يُستخدم فقط إن رجع /api/wheel بلا جوائز).
  var WHEEL_FALLBACK_PRIZES = Object.freeze([
    { kind: 'diamonds', amount: 25 }, { kind: 'diamonds', amount: 2000 }, { kind: 'syp', amount: 50 },
    { kind: 'none', amount: 0 }, { kind: 'diamonds', amount: 100 }, { kind: 'syp', amount: 200 },
    { kind: 'diamonds', amount: 250 }, { kind: 'syp', amount: 100 }, { kind: 'diamonds', amount: 500 },
    { kind: 'none', amount: 0 }
  ]);
  function isWheelAvailable() {
    return Boolean(config.endpoints && config.endpoints.wheel && config.endpoints.wheelSpin);
  }
  function normalizeWheelKind(v) {
    var k = str(v).toLowerCase();
    if (k === 'syp' || k === 'lira') return 'syp';
    if (k === 'none' || k === 'empty') return 'none';
    return 'diamonds';
  }
  function normalizeWheelPrize(p) {
    p = p || {};
    var kind = normalizeWheelKind(pick(p, 'kind', 'type'));
    var amount = num(pick(p, 'amount', 'value', 'prize')) || 0;
    if (kind !== 'none' && !(amount > 0)) kind = 'none';
    return {
      kind: kind,
      amount: kind === 'none' ? 0 : amount,
      weight: num(pick(p, 'weight')) || 1,
      sortOrder: num(pick(p, 'sort_order', 'sortOrder', 'position'))
    };
  }
  function wheelPrizesFrom(data) {
    var list = data && (data.prizes || data.items || (Array.isArray(data) ? data : []));
    var prizes = (Array.isArray(list) ? list : []).map(normalizeWheelPrize).filter(function (p) { return Boolean(p); });
    if (!prizes.length) {
      return WHEEL_FALLBACK_PRIZES.map(function (p) { return { kind: p.kind, amount: p.amount, weight: 1 }; });
    }
    if (prizes.some(function (p) { return p.sortOrder !== null; })) {
      prizes = prizes.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) {
        var ao = a.p.sortOrder === null ? a.i : a.p.sortOrder;
        var bo = b.p.sortOrder === null ? b.i : b.p.sortOrder;
        return ao === bo ? a.i - b.i : ao - bo;
      }).map(function (x) { return x.p; });
    }
    return prizes.map(function (p) { return { kind: p.kind, amount: p.amount, weight: p.weight }; });
  }
  async function loadWheel() {
    if (!isWheelAvailable()) return null;
    var data;
    try {
      data = await request(config.endpoints.wheel);
    } catch (e) {
      var info = toErrorInfo(e);
      if (info.status === 404 || info.status === 405 || info.status === 501 || info.code === 'not_found' || info.code === 'not_configured') return null;
      throw e;
    }
    return {
      prizes: wheelPrizesFrom(data),
      spinsLeft: num(pick(data, 'spins_left', 'spinsLeft')) || 0,
      dailySpins: num(pick(data, 'daily_spins', 'dailySpins')) || 0
    };
  }
  async function spinWheel() {
    if (isPreview) throw new BridgeError('preview', MESSAGES.preview);
    if (!isWheelAvailable()) throw new BridgeError('wheel_unavailable', MESSAGES.wheel_unavailable);
    var data;
    try {
      data = await request(config.endpoints.wheelSpin, { method: 'POST', body: {} });
    } catch (e) {
      var info = toErrorInfo(e);
      var code = str(info.code);
      if (info.status === 404 || info.status === 405 || info.status === 501 || code === 'not_found' || code === 'not_configured') {
        throw new BridgeError('wheel_unavailable', MESSAGES.wheel_unavailable, { status: info.status || 404 });
      }
      if (code === 'no_spins') throw new BridgeError('no_spins', MESSAGES.no_spins, { status: info.status || 400 });
      throw e;
    }
    var raw = data.prize || {};
    var kind = normalizeWheelKind(pick(raw, 'kind', 'type'));
    var amount = num(pick(raw, 'amount', 'value')) || 0;
    if (kind !== 'none' && !(amount > 0)) kind = 'none';
    return {
      prize: { kind: kind, amount: kind === 'none' ? 0 : amount },
      spinsLeft: num(pick(data, 'spins_left', 'spinsLeft')) || 0,
      dailySpins: num(pick(data, 'daily_spins', 'dailySpins')),
      balanceSyp: num(pick(data, 'balance_syp', 'balanceSyp')),
      diamonds: num(pick(data, 'diamonds'))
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
    isReferralAvailable: isReferralAvailable,
    loadReferral: loadReferral,
    createReferral: createReferral,
    isVouchersAvailable: isVouchersAvailable,
    loadVouchers: loadVouchers,
    loadMyVouchers: loadMyVouchers,
    buyVoucher: buyVoucher,
    redeemCode: redeemCode,
    searchUsers: searchUsers,
    isUsersSearchAvailable: isUsersSearchAvailable,
    transferAmount: transferAmount,
    refreshProfileOnly: refreshProfileOnly,
    isSettingsAvailable: isSettingsAvailable,
    setSettings: setSettings,
    submitTask: submitTask,
    diamondPacks: diamondPacks,
    isDiamondDepositAvailable: isDiamondDepositAvailable,
    createDiamondDeposit: createDiamondDeposit,
    isTonAvailable: isTonAvailable,
    createTonIntent: createTonIntent,
    checkTonDeposit: checkTonDeposit,
    isWheelAvailable: isWheelAvailable,
    loadWheel: loadWheel,
    spinWheel: spinWheel,
    createWithdraw: createWithdraw,
    BridgeError: BridgeError,
    toErrorInfo: toErrorInfo,
    previewSnapshot: previewSnapshot
  };
})();

/* =========================================================
   تمنّها — لوحة الإدارة (وحدة مستقلة)
   - تظهر فقط لمن يمرر is_admin=true من /api/me (المصدر الحقيقي: ADMIN_IDS في الـ Worker).
   - الـ Worker يرفض 403 أي حساب آخر على كل /api/admin/* حتى لو فُتحت اللوحة يدوياً.
   - أبيض/أسود فقط، بدون ظلال، خط Tajarib، كبسولة سفلية، شيت سفلي، بدون تأثير نقر.
   - الاستخدام:
       TamnhaAdmin.init({ apiBase: '', getInitData: function(){ return tg.initData; } });
       TamnhaAdmin.mountEntry(document.getElementById('view-account'));
       // زر «لوحة الإدارة» يُضاف فقط إذا profile.is_admin === true
   ========================================================= */
(function () {
  'use strict';

  var SECTIONS = [
    { id: 'overview', label: 'نظرة عامة' },
    { id: 'users', label: 'المستخدمون' },
    { id: 'tasks', label: 'المهام' },
    { id: 'vouchers', label: 'القسائم والأكواد' },
    { id: 'settings', label: 'الإعدادات' }
  ];
  var SUBS = {
    users: [
      { id: 'users', label: 'الحسابات' },
      { id: 'withdrawals', label: 'طلبات السحب', badge: 'withdrawals_pending' },
      { id: 'deposits', label: 'طلبات الإيداع', badge: 'deposits_pending' }
    ],
    tasks: [
      { id: 'tasks', label: 'المهام' },
      { id: 'submissions', label: 'المراجعات', badge: 'submissions_pending' }
    ],
    vouchers: [
      { id: 'vouchers', label: 'القسائم' },
      { id: 'redeem', label: 'أكواد الاسترداد' }
    ],
    settings: [
      { id: 'settings', label: 'إعدادات التطبيق' },
      { id: 'methods', label: 'طرق السحب' }
    ]
  };

  var ICONS = {
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.4-2.9 8.4-7 9.7C7.9 19.4 5 15.4 5 11V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.7-3 2.8-4.6 5.5-4.6s4.8 1.6 5.5 4.6"/><path d="M16 5.2a3 3 0 010 5.6M17.5 14.6c1.6.5 2.7 1.9 3 4.4"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.3 2.3 4.7-4.7"/></svg>',
    clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 4.5h6v3H9zM8.5 12h7M8.5 16h5"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="6" width="17" height="13" rx="4"/><path d="M3.5 10h17M16 14.5h1.5"/></svg>',
    deposit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M8 11l4 4 4-4M4.5 19.5h15"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.4M12 18.6V21M4.9 6.4l1.7 1.7M17.4 15.9l1.7 1.7M3 12h2.4M18.6 12H21M4.9 17.6l1.7-1.7M17.4 8.1l1.7-1.7"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l-6 6 6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="4" rx="1.2"/><path d="M5.5 12v6.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V12M12 8v12"/><path d="M12 8c-1.2-2.4-2.6-3.4-4-3-1.6.5-1.8 2.6 0 3zM12 8c1.2-2.4 2.6-3.4 4-3 1.6.5 1.8 2.6 0 3z"/></svg>',
    ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5v2a2 2 0 0 0 0 3.6v1.4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5v-1.4a2 2 0 0 0 0-3.6z"/><path d="M10 7v10" stroke-dasharray="2 2"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
    diamond: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M9.5 9L12 20M14.5 9L12 20"/></svg>',
    ban: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M6.4 6.4l11.2 11.2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="4"/><path d="M8 10h8M8 14h5"/></svg>'
  };
  // أيقونات زخرفية: تُخفى عن قارئات الشاشة (النصوص المجاورة تكفي)
  Object.keys(ICONS).forEach(function (k) {
    ICONS[k] = ICONS[k].replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  });

  var STATUS_LABELS = {
    pending: 'قيد الانتظار',
    approved: 'مقبول',
    rejected: 'مرفوض',
    paid: 'مدفوع',
    confirmed: 'مؤكد',
    active: 'نشط',
    banned: 'موقوف',
    restricted: 'قيد المراجعة'
  };

  var opts = {
    apiBase: '',
    getInitData: null,
    fetchImpl: null,
    isAdmin: false
  };

  var state = {
    open: false,
    tab: 'overview',
    sub: null,
    stats: null,
    loading: false,
    error: null,
    users: { q: '', items: [], total: 0 },
    tasks: [],
    submissions: { filter: 'pending', items: [], total: 0 },
    withdrawals: { filter: 'pending', items: [], total: 0 },
    deposits: { filter: 'pending', items: [], total: 0 },
    vouchers: { items: [] },
    redeemCodes: { items: [] },
    settings: [],
    methods: []
  };

  var els = {};
  var sheetSubmit = null;
  var sheetBusy = false;
  var sheetReturnFocus = null;
  var searchTimer = null;
  var toastTimer = null;
  var entryObserver = null;
  var entryEl = null;

  // ---------- Helpers ----------

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function num(v) {
    var n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtNum(v) {
    return num(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return '\u2066' + d.getFullYear() + '/' + mm + '/' + dd + ' ' + hh + ':' + mi + '\u2069';
  }

  function userName(item) {
    if (!item) return '—';
    var name = [item.first_name, item.last_name].filter(Boolean).join(' ').trim();
    if (name) return name;
    if (item.username) return '\u2066@' + item.username + '\u2069';
    if (item.telegram_id) return '\u2066TG ' + item.telegram_id + '\u2069';
    return 'مستخدم';
  }

  function userSub(item) {
    var parts = [];
    if (item.username) parts.push('\u2066@' + item.username + '\u2069');
    if (item.telegram_id) parts.push('\u2066ID ' + item.telegram_id + '\u2069');
    return parts.join(' · ');
  }

  function avatarHtml(item) {
    if (item && item.photo_url) {
      return '<span class="tadm-avatar"><img src="' + esc(item.photo_url) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    }
    var initial = ((item && (item.first_name || item.username)) || '؟').trim().charAt(0) || '؟';
    return '<span class="tadm-avatar">' + esc(initial) + '</span>';
  }

  function statusTag(status) {
    var cls = status === 'pending' ? 'outline' : (status === 'rejected' || status === 'banned' ? 'solid' : 'solid');
    if (status === 'pending') cls = 'outline';
    return '<span class="tadm-tag ' + cls + '">' + esc(STATUS_LABELS[status] || status || '—') + '</span>';
  }

  function api(path, options) {
    options = options || {};
    var method = options.method || 'GET';
    if (opts.fetchImpl) return opts.fetchImpl(path, options);
    var initData = '';
    try {
      initData = opts.getInitData ? String(opts.getInitData() || '') : '';
    } catch (e) {
      initData = '';
    }
    var headers = { Accept: 'application/json' };
    if (initData) headers.Authorization = 'tma ' + initData;
    var init = { method: method, headers: headers };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch((opts.apiBase || '') + path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok || !data || data.ok === false) {
          var err = new Error((data && data.error && data.error.message) || 'تعذّر تنفيذ الطلب.');
          err.code = data && data.error && data.error.code;
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  // ---------- Shell ----------

  function build() {
    if (els.overlay) return;
    var root = document.createElement('div');
    root.className = 'tadm-overlay';
    root.id = 'tadmOverlay';
    root.hidden = true;
    root.setAttribute('dir', 'rtl');
    root.innerHTML =
      '<div class="tadm-app" role="dialog" aria-modal="true" aria-label="لوحة الإدارة">' +
        '<header class="tadm-top">' +
          '<div class="tadm-top-txt"><h1>لوحة الإدارة</h1><p id="tadmSub"></p></div>' +
          '<button class="tadm-icon-btn" type="button" data-act="refresh" aria-label="تحديث">' + ICONS.refresh + '</button>' +
          '<button class="tadm-icon-btn tadm-close" type="button" data-act="close" aria-label="إغلاق">' + ICONS.close + '</button>' +
        '</header>' +
        '<div class="tadm-seg" id="tadmTabs" role="tablist" aria-label="أقسام الإدارة"></div>' +
        '<div class="tadm-subs" id="tadmSubs" hidden></div>' +
        '<div class="tadm-scroll" id="tadmScroll"></div>' +
        '<div class="tadm-sheet-layer" id="tadmSheetLayer">' +
          '<div class="tadm-scrim" data-act="sheet-close"></div>' +
          '<section class="tadm-sheet" role="dialog" aria-modal="true" aria-labelledby="tadmSheetTitle">' +
            '<div class="tadm-grip"></div>' +
            '<div class="tadm-sheet-head"><h2 id="tadmSheetTitle"></h2>' +
              '<button class="tadm-icon-btn" type="button" data-act="sheet-close" aria-label="إغلاق">' + ICONS.close + '</button></div>' +
            '<div class="tadm-sheet-body" id="tadmSheetBody"></div>' +
          '</section>' +
        '</div>' +
        '<div class="tadm-toast" id="tadmToast" role="status" aria-live="polite"></div>' +
      '</div>';
    document.body.appendChild(root);

    els.overlay = root;
    els.scroll = root.querySelector('#tadmScroll');
    els.tabs = root.querySelector('#tadmTabs');
    els.subs = root.querySelector('#tadmSubs');
    els.sub = root.querySelector('#tadmSub');
    els.sheetLayer = root.querySelector('#tadmSheetLayer');
    els.sheetTitle = root.querySelector('#tadmSheetTitle');
    els.sheetBody = root.querySelector('#tadmSheetBody');
    els.toast = root.querySelector('#tadmToast');

    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open) {
        if (els.sheetLayer.classList.contains('open')) closeSheet();
        else close();
      }
    });
  }

  function toast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('on'); }, 2400);
  }

  function open() {
    build();
    state.open = true;
    els.overlay.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    renderTabs();
    loadAll(true);
  }

  function close() {
    if (!els.overlay) return;
    closeSheet();
    state.open = false;
    els.overlay.hidden = true;
    document.documentElement.style.overflow = '';
  }

  // ---------- Tabs & content ----------

  function currentView() {
    if (state.tab === 'overview') return 'overview';
    var list = SUBS[state.tab] || [];
    var found = list.filter(function (x) { return x.id === state.sub; })[0];
    return found ? found.id : (list[0] ? list[0].id : state.tab);
  }

  function renderTabs() {
    els.tabs.innerHTML = SECTIONS.map(function (t) {
      return '<button class="tadm-seg-btn' + (state.tab === t.id ? ' on' : '') + '" type="button" role="tab" aria-selected="' +
        (state.tab === t.id ? 'true' : 'false') + '" data-act="tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');
    if (!els.subs) return;
    var list = SUBS[state.tab] || [];
    var stats = state.stats || {};
    var cur = currentView();
    els.subs.innerHTML = list.length < 2 ? '' : list.map(function (x) {
      var badge = x.badge ? num(stats[x.badge]) : 0;
      return '<button class="tadm-chip' + (cur === x.id ? ' on' : '') + '" type="button" data-act="sub" data-sub="' + x.id + '">' +
        esc(x.label) + (badge > 0 ? ' <b>' + fmtNum(badge) + '</b>' : '') + '</button>';
    }).join('');
    els.subs.hidden = list.length < 2;
  }

  function render() {
    if (!els.scroll) return;
    renderTabs();
    var view = currentView();
    var html = '';
    if (state.error) {
      html += '<div class="tadm-empty">' + ICONS.empty + '<div>' + esc(state.error) + '</div>' +
        '<div style="margin-top:12px"><button class="tadm-btn solid small" type="button" data-act="refresh">إعادة المحاولة</button></div></div>';
      els.scroll.innerHTML = html;
      return;
    }
    if (view === 'overview') html += renderOverview();
    else if (view === 'users') html += renderUsers();
    else if (view === 'tasks') html += renderTasks();
    else if (view === 'submissions') html += renderSubmissions();
    else if (view === 'withdrawals') html += renderWithdrawals();
    else if (view === 'deposits') html += renderDeposits();
    else if (view === 'vouchers') html += renderVouchers();
    else if (view === 'redeem') html += renderRedeemCodes();
    else if (view === 'settings') html += renderSettingsList();
    else if (view === 'methods') html += renderMethods();
    els.scroll.innerHTML = html;
  }

  function overviewCard(label, value, sub, cls) {
    return '<div class="tadm-stat-card ' + cls + '"><span class="lbl">' + esc(label) + '</span><span class="num">' + value +
      '</span><span class="sub">' + esc(sub) + '</span></div>';
  }

  function overviewRow(icon, label, sub, badge, tab, subView) {
    return '<button class="tadm-row" type="button" data-act="go" data-tab="' + esc(tab) + '" data-sub="' + esc(subView) + '">' +
      '<span class="tadm-row-ico">' + ICONS[icon] + '</span>' +
      '<span class="tadm-row-txt"><b>' + esc(label) + '</b>' + (sub ? '<span class="tadm-row-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      (num(badge) > 0 ? '<span class="tadm-row-badge">' + fmtNum(badge) + '</span>' : '') +
      '<span class="tadm-row-chev">' + ICONS.chev + '</span></button>';
  }

  function renderOverview() {
    if (state.loading && !state.stats) return loadingHtml();
    var s = state.stats || {};
    var vouchers = Array.isArray(state.vouchers.items) ? state.vouchers.items.length : 0;
    var html = '<div class="tadm-section-title"><h2>نظرة عامة</h2><span>ملخص سريع</span></div>';
    html += '<div class="tadm-stat-grid">' +
      overviewCard('المستخدمون', fmtNum(s.users), 'نشط ' + fmtNum(s.users_active) + ' · موقوف ' + fmtNum(s.users_banned), 'mint') +
      overviewCard('المهام', fmtNum(s.tasks), 'مفعّلة ' + fmtNum(s.tasks_active), 'sky') +
      overviewCard('القسائم', fmtNum(vouchers), 'قسائم المتجر', 'pink') +
      overviewCard('إجمالي الماسات', fmtNum(s.diamonds_total), 'عند كل المستخدمين', 'yellow') +
    '</div>';
    html += '<div class="tadm-section-title"><h2>يحتاج انتباهك</h2></div>';
    html += '<div class="tadm-rows">' +
      overviewRow('clipboard', 'مراجعات المهام', 'طلبات بانتظار الموافقة', s.submissions_pending, 'tasks', 'submissions') +
      overviewRow('wallet', 'طلبات السحب', 'معلّق ' + fmtNum(s.withdrawals_pending_syp) + ' ل.س', s.withdrawals_pending, 'users', 'withdrawals') +
      overviewRow('deposit', 'طلبات الإيداع', 'معلّق ' + fmtNum(s.deposits_pending_syp) + ' ل.س', s.deposits_pending, 'users', 'deposits') +
    '</div>';
    return html;
  }

  function loadingHtml(text) {
    return '<div class="tadm-loading"><span class="tadm-spin"></span><span>' + esc(text || 'جاري التحميل…') + '</span></div>';
  }

  function chips(list, current) {
    return '<div class="tadm-chips">' + list.map(function (c) {
      return '<button class="tadm-chip' + (current === c.id ? ' on' : '') + '" type="button" data-act="chip" data-group="' + esc(c.group) + '" data-value="' + esc(c.id) + '">' + esc(c.label) + '</button>';
    }).join('') + '</div>';
  }

  function emptyHtml(text) {
    return '<div class="tadm-empty">' + ICONS.empty + '<div>' + esc(text) + '</div></div>';
  }

  // ---------- Users ----------

  function renderUsers() {
    var d = state.users;
    var html = '';
    html += '<div class="tadm-section-title"><h2>المستخدمون</h2><span>' + fmtNum(d.total) + ' حساب</span></div>';
    html += '<div class="tadm-search">' + ICONS.search +
      '<input type="text" inputmode="search" autocomplete="off" placeholder="بحث بالاسم أو اليوزر أو ID" data-input="user-search" value="' + esc(d.q) + '"></div>';
    if (state.loading) return html + loadingHtml();
    if (!d.items.length) return html + emptyHtml(d.q ? 'لا نتائج لهذا البحث.' : 'ما في مستخدمين بعد.');
    html += d.items.map(function (u) {
      var banned = u.is_banned === true || u.status === 'banned';
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' + avatarHtml(u) +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + esc(userName(u)) + '</div>' +
            '<div class="tadm-card-sub">' + esc(userSub(u) || '—') + '</div>' +
          '</div>' +
          statusTag(u.status || (banned ? 'banned' : 'active')) +
        '</div>' +
        '<div class="tadm-card-meta">' +
          '<span class="tadm-tag solid">' + fmtNum(u.balance_syp) + ' ل.س</span>' +
          '<span class="tadm-tag">' + fmtNum(u.diamonds) + ' ماسة</span>' +
          (u.created_at ? '<span class="tadm-tag muted">' + esc(fmtDate(u.created_at)) + '</span>' : '') +
          (banned && u.status_reason ? '<span class="tadm-tag">سبب الإيقاف: ' + esc(u.status_reason) + '</span>' : '') +
        '</div>' +
        '<div class="tadm-rows">' +
          '<button class="tadm-row" type="button" data-act="user-balance" data-id="' + esc(u.id) + '">' +
            '<span class="tadm-row-ico">' + ICONS.wallet + '</span>' +
            '<span class="tadm-row-txt"><b>تعديل الرصيد والماسات</b><span class="tadm-row-sub">إضافة أو خصم</span></span>' +
            '<span class="tadm-row-chev">' + ICONS.chev + '</span></button>' +
          '<button class="tadm-row' + (banned ? ' danger' : '') + '" type="button" data-act="user-ban" data-id="' + esc(u.id) + '" data-banned="' + (banned ? '1' : '0') + '">' +
            '<span class="tadm-row-ico">' + (banned ? ICONS.check : ICONS.ban) + '</span>' +
            '<span class="tadm-row-txt"><b>' + (banned ? 'رفع الحظر' : 'حظر الحساب') + '</b></span>' +
            '<span class="tadm-row-chev">' + ICONS.chev + '</span></button>' +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }

  function findUser(id) {
    return state.users.items.filter(function (u) { return u.id === id; })[0] || null;
  }

  function openBalanceSheet(u) {
    openSheet('تعديل رصيد',
      '<p class="tadm-sheet-desc">' + esc(userName(u)) + ' — الرصيد الحالي: <b>' + fmtNum(u.balance_syp) + ' ل.س</b> · الماسات: <b>' + fmtNum(u.diamonds) + ' ماسة</b></p>' +
      '<div class="tadm-field"><label for="tadmDelta">مبلغ الليرة (موجب للإضافة، سالب للخصم)</label>' +
        '<input id="tadmDelta" type="text" inputmode="decimal" placeholder="مثال: 5000 أو -2500" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmDeltaDiamonds">الماسات (عدد صحيح موجب للإضافة، سالب للخصم)</label>' +
        '<input id="tadmDeltaDiamonds" type="text" inputmode="numeric" placeholder="مثال: 100 أو -50" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmNote">ملاحظة (تظهر في سجل الحركات)</label>' +
        '<input id="tadmNote" type="text" maxlength="200" placeholder="سبب التعديل" autocomplete="off"></div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">حفظ التعديل</button>' +
      '</div>',
      function () {
        var deltaRaw = String((document.getElementById('tadmDelta') || {}).value || '').trim().replace(/,/g, '');
        var diaRaw = String((document.getElementById('tadmDeltaDiamonds') || {}).value || '').trim().replace(/,/g, '');
        var note = (document.getElementById('tadmNote') || {}).value || '';
        if (deltaRaw && !/^[+-]?\d+(\.\d{1,2})?$/.test(deltaRaw)) {
          toast('أدخل مبلغاً صحيحاً (مثلاً 5000 أو -2500).');
          return Promise.resolve(false);
        }
        if (diaRaw && !/^[+-]?\d+$/.test(diaRaw)) {
          toast('أدخل عدد ماسات صحيحاً (مثلاً 100 أو -50).');
          return Promise.resolve(false);
        }
        var delta = deltaRaw ? Number(deltaRaw) : 0;
        var deltaDiamonds = diaRaw ? Number(diaRaw) : 0;
        if (!delta && !deltaDiamonds) {
          toast('أدخل مبلغاً أو عدد ماسات مختلفاً عن صفر.');
          return Promise.resolve(false);
        }
        function diamondsUnsupported(err) {
          if (!err) return false;
          if (err.status === 404 || err.status === 405 || err.status === 501) return true;
          var code = String(err.code || '').toLowerCase();
          if (code === 'not_found' || code === 'not_configured' || code === 'unsupported' || code === 'invalid_amount' || code === 'unknown_field') return true;
          var msg = String(err.message || '');
          return msg.indexOf('غير مدعوم') !== -1 || msg.indexOf('not supported') !== -1 || msg.indexOf('Unknown field') !== -1 || msg.indexOf('Could not find the function') !== -1;
        }
        function pickDiamonds(res) {
          if (!res) return null;
          if (res.diamonds !== undefined && res.diamonds !== null) return res.diamonds;
          if (res.balance_diamonds !== undefined && res.balance_diamonds !== null) return res.balance_diamonds;
          if (res.diamond_balance !== undefined && res.diamond_balance !== null) return res.diamond_balance;
          if (res.profile && res.profile.diamonds !== undefined && res.profile.diamonds !== null) return res.profile.diamonds;
          if (res.user && res.user.diamonds !== undefined && res.user.diamonds !== null) return res.user.diamonds;
          return null;
        }
        function addDiamonds() {
          return api('/api/admin/users/diamonds', { method: 'POST', body: { user_id: u.id, delta_diamonds: deltaDiamonds, p_delta_diamonds: deltaDiamonds, note: note } });
        }
        if (!delta) {
          return addDiamonds().then(function (res) {
            var d = pickDiamonds(res);
            toast('تم التعديل — الماسات: ' + (d !== null ? fmtNum(d) + ' ماسة' : 'تم التحديث'));
            return loadAll(false);
          }).catch(function (err) {
            if (diamondsUnsupported(err)) {
              toast('تعديل الماسات غير مدعوم حاليًا.');
              return false;
            }
            throw err;
          });
        }
        return api('/api/admin/users/balance', { method: 'POST', body: { user_id: u.id, delta: delta, note: note } }).then(function (res) {
          var msg = 'تم التعديل — الرصيد: ' + fmtNum(res && res.balance_syp) + ' ل.س';
          if (!deltaDiamonds) {
            toast(msg);
            return loadAll(false);
          }
          return addDiamonds().then(function (res2) {
            var d = pickDiamonds(res2);
            if (d !== null) msg += ' · الماسات: ' + fmtNum(d) + ' ماسة';
            toast(msg);
            return loadAll(false);
          }).catch(function (err2) {
            if (diamondsUnsupported(err2)) {
              toast('تم تعديل الرصيد، لكن تعديل الماسات غير مدعوم حاليًا.');
              return loadAll(false);
            }
            toast('تم تعديل الرصيد، لكن تعذّر تعديل الماسات: ' + ((err2 && err2.message) || 'خطأ غير معروف'));
            return loadAll(false);
          });
        });
      });
  }

  function openBanSheet(u, banned) {
    if (!banned) {
      openSheet('حظر الحساب',
        '<p class="tadm-sheet-desc">سيتم إيقاف <b>' + esc(userName(u)) + '</b> ومنعه من استخدام التطبيق. اكتب السبب (اختياري).</p>' +
        '<div class="tadm-field"><label for="tadmReason">سبب الحظر</label>' +
          '<input id="tadmReason" type="text" maxlength="200" placeholder="مثال: مخالفة الشروط" autocomplete="off"></div>' +
        '<div class="tadm-sheet-actions">' +
          '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
          '<button class="tadm-btn solid" type="button" data-act="sheet-submit">تأكيد الحظر</button>' +
        '</div>',
        function () {
          var reason = (document.getElementById('tadmReason') || {}).value || '';
          return api('/api/admin/users/ban', { method: 'POST', body: { user_id: u.id, banned: true, reason: reason } })
            .then(function () { toast('تم حظر الحساب.'); return loadAll(false); });
        });
    } else {
      openSheet('رفع الحظر',
        '<p class="tadm-sheet-desc">إعادة تفعيل حساب <b>' + esc(userName(u)) + '</b>؟</p>' +
        '<div class="tadm-sheet-actions">' +
          '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
          '<button class="tadm-btn solid" type="button" data-act="sheet-submit">رفع الحظر</button>' +
        '</div>',
        function () {
          return api('/api/admin/users/ban', { method: 'POST', body: { user_id: u.id, banned: false } })
            .then(function () { toast('تم رفع الحظر.'); return loadAll(false); });
        });
    }
  }

  // ---------- Tasks ----------
  var KIND_LABELS = {
    visit: 'زيارة', video: 'فيديو', social: 'تواصل', share: 'مشاركة',
    invite: 'دعوة', daily: 'مهمة يومية', profile: 'الملف الشخصي', other: 'أخرى'
  };
  function kindLabel(k) { return KIND_LABELS[k] || k || 'أخرى'; }
  function taskTitle(t) {
    if (!t) return '—';
    return t.title_ar || t.title || t.title_en || 'مهمة';
  }
  function renderTasks() {
    var html = '';
    html += '<div class="tadm-section-title"><h2>المهام</h2>' +
      '<button class="tadm-btn solid small" type="button" data-act="task-new">' + ICONS.plus + ' مهمة جديدة</button></div>';
    if (state.loading) return html + loadingHtml();
    if (!state.tasks.length) return html + emptyHtml('ما في مهام بعد. أضف أول مهمة.');
    html += state.tasks.map(function (t) {
      var reward = [];
      if (num(t.reward_syp) > 0) reward.push(fmtNum(t.reward_syp) + ' ل.س');
      if (num(t.reward_diamonds) > 0) reward.push(fmtNum(t.reward_diamonds) + ' ماسة');
      var img = safeImg(t.image_url);
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + esc(taskTitle(t)) + '</div>' +
            '<div class="tadm-card-sub">' + esc(t.is_daily ? 'مهمة يومية — تُحتسب فورًا بدون مراجعة' : (t.description || 'بدون وصف')) + '</div>' +
          '</div>' +
          '<span class="tadm-tag ' + (t.active ? 'solid' : 'muted') + '">' + (t.active ? 'مفعّلة' : 'موقوفة') + '</span>' +
        '</div>' +
        (img ? '<img class="tadm-task-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer">' : '') +
        '<div class="tadm-card-meta">' +
          '<span class="tadm-tag">' + esc(kindLabel(t.kind)) + '</span>' +
          (t.is_daily ? '<span class="tadm-tag solid">يومية</span>' : '') +
          (reward.length ? '<span class="tadm-tag solid">' + esc(reward.join(' + ')) + '</span>' : '') +
          '<span class="tadm-tag muted">تقديمات ' + fmtNum(t.submissions_count) + ' · معلّق ' + fmtNum(t.pending_count) + '</span>' +
        '</div>' +
        '<div class="tadm-card-actions">' +
          '<button class="tadm-btn small" type="button" data-act="task-edit" data-id="' + esc(t.id) + '">تعديل</button>' +
          '<button class="tadm-btn small' + (t.active ? '' : ' solid') + '" type="button" data-act="task-toggle" data-id="' + esc(t.id) + '" data-active="' + (t.active ? '0' : '1') + '">' + (t.active ? 'إيقاف' : 'تفعيل') + '</button>' +
          (t.url ? '<a class="tadm-btn small" href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none">فتح الرابط</a>' : '') +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }

  function taskById(id) {
    return state.tasks.filter(function (t) { return t.id === id; })[0] || null;
  }

  function safeImg(u) {
    var v = String(u || '').trim();
    if (/^https?:\/\//i.test(v) || /^data:image\//i.test(v)) return v;
    return '';
  }
  function openTaskSheet(task) {
    var t = task || { title: '', description: '', kind: 'visit', url: '', reward_syp: 0, reward_diamonds: 0, active: true, image_url: '', is_daily: false };
    var kinds = ['visit', 'video', 'social', 'share', 'invite', 'daily', 'profile', 'other'];
    if (kinds.indexOf(t.kind) < 0 && t.kind) kinds.push(t.kind);
    openSheet(task ? 'تعديل المهمة' : 'مهمة جديدة',
      '<div class="tadm-field"><label for="tadmTitle">العنوان</label>' +
        '<input id="tadmTitle" type="text" maxlength="200" value="' + esc(t.title) + '" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmDesc">الوصف</label>' +
        '<textarea id="tadmDesc" maxlength="2000" autocomplete="off">' + esc(t.description || '') + '</textarea></div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmKind">النوع</label><select id="tadmKind">' +
          kinds.map(function (k) { return '<option value="' + esc(k) + '"' + (k === t.kind ? ' selected' : '') + '>' + esc(kindLabel(k)) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="tadm-field"><label for="tadmActive">الحالة</label><select id="tadmActive">' +
          '<option value="1"' + (t.active ? ' selected' : '') + '>مفعّلة</option>' +
          '<option value="0"' + (!t.active ? ' selected' : '') + '>موقوفة</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="tadm-field"><label for="tadmUrl">الرابط (اختياري)</label>' +
        '<input id="tadmUrl" type="text" inputmode="url" maxlength="1000" placeholder="https://..." value="' + esc(t.url || '') + '" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmImageUrl">رابط صورة المهمة (اختياري)</label>' +
        '<input id="tadmImageUrl" type="text" inputmode="url" maxlength="2000" placeholder="https://..." value="' + esc(t.image_url || '') + '" autocomplete="off">' +
        (safeImg(t.image_url) ? '<img class="tadm-task-img" src="' + esc(safeImg(t.image_url)) + '" alt="" referrerpolicy="no-referrer">' : '') + '</div>' +
      '<div class="tadm-field"><label for="tadmDaily">مهمة يومية؟</label><select id="tadmDaily">' +
        '<option value="1"' + ((t.is_daily || t.kind === 'daily') ? ' selected' : '') + '>نعم — بدون وصف وبدون مراجعة</option>' +
        '<option value="0"' + (!(t.is_daily || t.kind === 'daily') ? ' selected' : '') + '>لا</option>' +
      '</select></div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmSyp">مكافأة ل.س</label>' +
          '<input id="tadmSyp" type="text" inputmode="decimal" value="' + esc(num(t.reward_syp)) + '" autocomplete="off"></div>' +
        '<div class="tadm-field"><label for="tadmGems">مكافأة ماسات</label>' +
          '<input id="tadmGems" type="number" min="0" step="1" value="' + esc(num(t.reward_diamonds)) + '" autocomplete="off"></div>' +
      '</div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">' + (task ? 'حفظ التعديلات' : 'إضافة المهمة') + '</button>' +
      '</div>',
      function () {
        var title = ((document.getElementById('tadmTitle') || {}).value || '').trim();
        if (!title) { toast('العنوان مطلوب.'); return Promise.resolve(false); }
        var body = {
          title: title,
          description: ((document.getElementById('tadmDesc') || {}).value || '').trim(),
          kind: (document.getElementById('tadmKind') || {}).value || 'visit',
          url: ((document.getElementById('tadmUrl') || {}).value || '').trim(),
          reward_syp: ((document.getElementById('tadmSyp') || {}).value || '0').trim(),
          reward_diamonds: Number((document.getElementById('tadmGems') || {}).value || 0),
          image_url: ((document.getElementById('tadmImageUrl') || {}).value || '').trim(),
          is_daily: (document.getElementById('tadmDaily') || {}).value === '1',
          active: (document.getElementById('tadmActive') || {}).value === '1'
        };
        if (task) body.id = task.id;
        return api('/api/admin/tasks', { method: 'POST', body: body }).then(function () {
          toast(task ? 'تم حفظ المهمة.' : 'تمت إضافة المهمة.');
          return loadAll(false);
        });
      });
  }

  // ---------- Submissions ----------

  function renderSubmissions() {
    var d = state.submissions;
    var html = '';
    html += '<div class="tadm-section-title"><h2>مراجعة طلبات المهام</h2><span>' + fmtNum(d.total) + ' طلب</span></div>';
    html += chips([
      { id: 'pending', label: 'قيد المراجعة', group: 'submissions' },
      { id: 'approved', label: 'مقبولة', group: 'submissions' },
      { id: 'rejected', label: 'مرفوضة', group: 'submissions' },
      { id: '', label: 'الكل', group: 'submissions' }
    ], d.filter);
    if (state.loading) return html + loadingHtml();
    if (!d.items.length) return html + emptyHtml('لا طلبات في هذا التصنيف.');
    html += d.items.map(function (s) {
      var reward = [];
      if (num(s.reward_syp) > 0) reward.push(fmtNum(s.reward_syp) + ' ل.س');
      if (num(s.reward_diamonds) > 0) reward.push(fmtNum(s.reward_diamonds) + ' ماسة');
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' + avatarHtml(s) +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + esc(s.task_title || taskTitle(taskById(s.task_id)) || 'مهمة محذوفة') + '</div>' +
            '<div class="tadm-card-sub">' + esc(userName(s)) + (userSub(s) ? ' · ' + esc(userSub(s)) : '') + '</div>' +
          '</div>' + statusTag(s.status) +
        '</div>' +
        (s.proof ? '<div class="tadm-card-sub" style="margin-top:10px">الإثبات: ' + esc(s.proof) + '</div>' : '') +
        '<div class="tadm-card-meta">' +
          (reward.length ? '<span class="tadm-tag solid">' + esc(reward.join(' + ')) + '</span>' : '') +
          (s.created_at ? '<span class="tadm-tag muted">' + esc(fmtDate(s.created_at)) + '</span>' : '') +
          (s.review_note ? '<span class="tadm-tag">ملاحظة: ' + esc(s.review_note) + '</span>' : '') +
        '</div>' +
        (s.status === 'pending'
          ? '<div class="tadm-card-actions">' +
              '<button class="tadm-btn small solid grow" type="button" data-act="sub-approve" data-id="' + esc(s.id) + '">موافقة ومنح المكافأة</button>' +
              '<button class="tadm-btn small grow" type="button" data-act="sub-reject" data-id="' + esc(s.id) + '">رفض</button>' +
            '</div>'
          : '') +
      '</article>';
    }).join('');
    return html;
  }

  // ---------- Withdrawals ----------

  function renderWithdrawals() {
    var d = state.withdrawals;
    var html = '';
    html += '<div class="tadm-section-title"><h2>طلبات السحب</h2><span>' + fmtNum(d.total) + ' طلب</span></div>';
    html += chips([
      { id: 'pending', label: 'قيد الانتظار', group: 'withdrawals' },
      { id: 'paid', label: 'مدفوعة', group: 'withdrawals' },
      { id: 'rejected', label: 'مرفوضة', group: 'withdrawals' },
      { id: '', label: 'الكل', group: 'withdrawals' }
    ], d.filter);
    if (state.loading) return html + loadingHtml();
    if (!d.items.length) return html + emptyHtml('لا طلبات سحب في هذا التصنيف.');
    html += d.items.map(function (w) {
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' + avatarHtml(w) +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + fmtNum(w.amount_syp) + ' ل.س</div>' +
            '<div class="tadm-card-sub">' + esc(userName(w)) + (userSub(w) ? ' · ' + esc(userSub(w)) : '') + '</div>' +
          '</div>' + statusTag(w.status) +
        '</div>' +
        '<div class="tadm-card-meta">' +
          '<span class="tadm-tag">' + esc(w.method_name || 'طريقة محذوفة') + '</span>' +
          (w.created_at ? '<span class="tadm-tag muted">' + esc(fmtDate(w.created_at)) + '</span>' : '') +
          (w.note ? '<span class="tadm-tag">ملاحظة: ' + esc(w.note) + '</span>' : '') +
        '</div>' +
        '<div class="tadm-card-sub" style="margin-top:10px">العنوان: ' + esc(w.address || '—') + '</div>' +
        (w.status === 'pending'
          ? '<div class="tadm-card-actions">' +
              '<button class="tadm-btn small solid grow" type="button" data-act="wd-paid" data-id="' + esc(w.id) + '">تعليم كمدفوع</button>' +
              '<button class="tadm-btn small grow" type="button" data-act="wd-reject" data-id="' + esc(w.id) + '">رفض وإرجاع الرصيد</button>' +
            '</div>'
          : '') +
      '</article>';
    }).join('');
    return html;
  }

  // ---------- Deposits ----------

  function renderDeposits() {
    var d = state.deposits;
    var html = '';
    html += '<div class="tadm-section-title"><h2>طلبات الإيداع</h2><span>' + fmtNum(d.total) + ' طلب</span></div>';
    html += chips([
      { id: 'pending', label: 'قيد الانتظار', group: 'deposits' },
      { id: 'confirmed', label: 'مؤكدة', group: 'deposits' },
      { id: 'rejected', label: 'مرفوضة', group: 'deposits' },
      { id: '', label: 'الكل', group: 'deposits' }
    ], d.filter);
    if (state.loading) return html + loadingHtml();
    if (!d.items.length) return html + emptyHtml('لا طلبات إيداع في هذا التصنيف.');
    html += d.items.map(function (x) {
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' + avatarHtml(x) +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + fmtNum(x.amount_syp) + ' ل.س</div>' +
            '<div class="tadm-card-sub">' + esc(userName(x)) + (userSub(x) ? ' · ' + esc(userSub(x)) : '') + '</div>' +
          '</div>' + statusTag(x.status) +
        '</div>' +
        '<div class="tadm-card-meta">' +
          '<span class="tadm-tag">' + esc(x.method || '—') + '</span>' +
          '<span class="tadm-tag muted">' + esc(x.ref || '') + '</span>' +
          (x.created_at ? '<span class="tadm-tag muted">' + esc(fmtDate(x.created_at)) + '</span>' : '') +
          (x.note ? '<span class="tadm-tag">ملاحظة: ' + esc(x.note) + '</span>' : '') +
        '</div>' +
        (x.status === 'pending'
          ? '<div class="tadm-card-actions">' +
              '<button class="tadm-btn small solid grow" type="button" data-act="dep-confirm" data-id="' + esc(x.id) + '">تأكيد الإيداع</button>' +
              '<button class="tadm-btn small grow" type="button" data-act="dep-reject" data-id="' + esc(x.id) + '">رفض</button>' +
            '</div>'
          : '') +
      '</article>';
    }).join('');
    return html;
  }

  // ---------- Settings & Methods ----------

  // ---------- Vouchers ----------
  function voucherById(id) {
    return state.vouchers.items.filter(function (v) { return v.id === id; })[0] || null;
  }
  function renderVouchers() {
    var html = '';
    html += '<div class="tadm-section-title"><h2>القسائم</h2>' +
      '<button class="tadm-btn solid small" type="button" data-act="voucher-new">' + ICONS.plus + ' قسيمة جديدة</button></div>';
    if (state.loading) return html + loadingHtml();
    if (!state.vouchers.items.length) return html + emptyHtml('ما في قسائم بعد. أضف أول قسيمة.');
    html += state.vouchers.items.map(function (v) {
      var img = safeImg(v.image_url);
      var available = num(v.available_count);
      var sold = num(v.sold_count);
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + esc(v.title_ar || v.title || 'قسيمة') + '</div>' +
            '<div class="tadm-card-sub">' + esc(v.title_en || 'بدون عنوان إنجليزي') + '</div>' +
          '</div>' +
          '<span class="tadm-tag ' + (v.active !== false ? 'solid' : 'muted') + '">' + (v.active !== false ? 'مفعّلة' : 'موقوفة') + '</span>' +
        '</div>' +
        (img ? '<img class="tadm-task-img" src="' + esc(img) + '" alt="" referrerpolicy="no-referrer">' : '') +
        '<div class="tadm-card-meta">' +
          '<span class="tadm-tag solid">المبلغ ' + fmtNum(v.amount_syp) + ' ل.س</span>' +
          '<span class="tadm-tag">السعر ' + fmtNum(v.price_syp) + ' ل.س</span>' +
          '<span class="tadm-tag">المتاح ' + fmtNum(available) + '</span>' +
          '<span class="tadm-tag muted">المباع ' + fmtNum(sold) + ' · الترتيب ' + fmtNum(v.sort_order) + '</span>' +
        '</div>' +
        '<div class="tadm-card-actions">' +
          '<button class="tadm-btn small" type="button" data-act="voucher-edit" data-id="' + esc(v.id) + '">تعديل</button>' +
          '<button class="tadm-btn small" type="button" data-act="voucher-codes" data-id="' + esc(v.id) + '">الرموز</button>' +
          '<button class="tadm-btn small' + (v.active !== false ? '' : ' solid') + '" type="button" data-act="voucher-toggle" data-id="' + esc(v.id) + '" data-active="' + (v.active !== false ? '0' : '1') + '">' + (v.active !== false ? 'إيقاف' : 'تفعيل') + '</button>' +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }
  function openVoucherSheet(v) {
    var t = v || { title_ar: '', title_en: '', image_url: '', amount_syp: 0, price_syp: 0, sort_order: 0, active: true };
    openSheet(v ? 'تعديل القسيمة' : 'قسيمة جديدة',
      '<div class="tadm-field"><label for="tadmVTitleAr">الاسم بالعربية</label>' +
        '<input id="tadmVTitleAr" type="text" maxlength="200" value="' + esc(t.title_ar || '') + '" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmVTitleEn">الاسم بالإنجليزية</label>' +
        '<input id="tadmVTitleEn" type="text" maxlength="200" dir="ltr" value="' + esc(t.title_en || '') + '" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmVImage">رابط الصورة (اختياري)</label>' +
        '<input id="tadmVImage" type="text" inputmode="url" maxlength="2000" dir="ltr" placeholder="https://..." value="' + esc(t.image_url || '') + '" autocomplete="off">' +
        (safeImg(t.image_url) ? '<img class="tadm-task-img" src="' + esc(safeImg(t.image_url)) + '" alt="" referrerpolicy="no-referrer">' : '') + '</div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmVAmount">المبلغ (ل.س)</label>' +
          '<input id="tadmVAmount" type="text" inputmode="decimal" value="' + esc(num(t.amount_syp)) + '" autocomplete="off"></div>' +
        '<div class="tadm-field"><label for="tadmVPrice">السعر (ل.س)</label>' +
          '<input id="tadmVPrice" type="text" inputmode="decimal" value="' + esc(num(t.price_syp)) + '" autocomplete="off"></div>' +
      '</div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmVSort">الترتيب</label>' +
          '<input id="tadmVSort" type="number" step="1" value="' + esc(num(t.sort_order)) + '" autocomplete="off"></div>' +
        '<div class="tadm-field"><label for="tadmVActive">الحالة</label><select id="tadmVActive">' +
          '<option value="1"' + (t.active !== false ? ' selected' : '') + '>مفعّلة</option>' +
          '<option value="0"' + (t.active === false ? ' selected' : '') + '>موقوفة</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">' + (v ? 'حفظ التعديلات' : 'إضافة القسيمة') + '</button>' +
      '</div>',
      function () {
        var titleAr = ((document.getElementById('tadmVTitleAr') || {}).value || '').trim();
        if (!titleAr) { toast('الاسم بالعربية مطلوب.'); return Promise.resolve(false); }
        var amountRaw = String((document.getElementById('tadmVAmount') || {}).value || '0').trim().replace(/,/g, '');
        var priceRaw = String((document.getElementById('tadmVPrice') || {}).value || '0').trim().replace(/,/g, '');
        if (!/^\d+(\.\d{1,2})?$/.test(amountRaw) || Number(amountRaw) <= 0) { toast('أدخل مبلغًا صحيحًا أكبر من صفر.'); return Promise.resolve(false); }
        if (!/^\d+(\.\d{1,2})?$/.test(priceRaw) || Number(priceRaw) <= 0) { toast('أدخل سعرًا صحيحًا أكبر من صفر.'); return Promise.resolve(false); }
        var body = {
          title_ar: titleAr,
          title_en: ((document.getElementById('tadmVTitleEn') || {}).value || '').trim(),
          image_url: ((document.getElementById('tadmVImage') || {}).value || '').trim(),
          amount_syp: Number(amountRaw),
          price_syp: Number(priceRaw),
          sort_order: Number((document.getElementById('tadmVSort') || {}).value || 0),
          active: (document.getElementById('tadmVActive') || {}).value === '1'
        };
        if (v) body.id = v.id;
        return api('/api/admin/vouchers', { method: 'POST', body: body }).then(function () {
          toast(v ? 'تم حفظ القسيمة.' : 'تمت إضافة القسيمة.');
          return loadAll(false);
        });
      });
  }
  function openVoucherCodesSheet(v) {
    var codes = Array.isArray(v.codes) ? v.codes : [];
    var listHtml = codes.length ? codes.map(function (c) {
      var codeTxt = typeof c === 'string' ? c : (c.code || '');
      var used = typeof c === 'object' && c ? (c.used === true || c.used_at || c.purchase_id) : false;
      var cid = typeof c === 'object' && c ? (c.id || '') : '';
      return '<div class="tadm-code-row">' +
        '<span class="tadm-code' + (used ? ' used' : '') + '" dir="ltr">' + esc(codeTxt) + '</span>' +
        '<span class="tadm-tag ' + (used ? 'muted' : 'solid') + '">' + (used ? 'مباع' : 'متاح') + '</span>' +
        '<button class="tadm-btn small" type="button" data-act="voucher-code-del" data-voucher="' + esc(v.id) + '" data-id="' + esc(cid) + '" data-code="' + esc(codeTxt) + '">حذف</button>' +
      '</div>';
    }).join('') : '<p class="tadm-sheet-desc">ما في رموز لهذه القسيمة بعد.</p>';
    openSheet('رموز القسيمة — ' + (v.title_ar || ''),
      '<p class="tadm-sheet-desc">المتاح: <b>' + fmtNum(v.available_count) + '</b> · المباع: <b>' + fmtNum(v.sold_count) + '</b></p>' +
      '<div class="tadm-code-list">' + listHtml + '</div>' +
      '<div class="tadm-field"><label for="tadmCodes">إضافة رموز دفعة واحدة (سطر لكل رمز)</label>' +
        '<textarea id="tadmCodes" rows="5" dir="ltr" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="CODE-0001&#10;CODE-0002"></textarea></div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إغلاق</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">إضافة الرموز</button>' +
      '</div>',
      function () {
        var raw = String((document.getElementById('tadmCodes') || {}).value || '');
        var codes = raw.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
        if (!codes.length) { toast('أدخل رمزًا واحدًا على الأقل.'); return Promise.resolve(false); }
        return api('/api/admin/vouchers/codes', { method: 'POST', body: { voucher_id: v.id, codes: codes } }).then(function () {
          toast('تمت إضافة ' + fmtNum(codes.length) + ' رمز.');
          return loadAll(false);
        });
      });
  }
  function renderRedeemCodes() {
    var html = '';
    html += '<div class="tadm-section-title"><h2>أكواد الاسترداد</h2>' +
      '<button class="tadm-btn solid small" type="button" data-act="redeem-new">' + ICONS.plus + ' كود جديد</button></div>';
    if (state.loading) return html + loadingHtml();
    if (!state.redeemCodes.items.length) return html + emptyHtml('ما في أكواد استرداد بعد. أضف أول كود.');
    html += state.redeemCodes.items.map(function (r) {
      var maxUses = num(r.max_uses);
      var used = num(r.used_count);
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title" dir="ltr" style="text-align:right">' + esc(r.code || '—') + '</div>' +
            '<div class="tadm-card-sub">المبلغ: ' + fmtNum(r.amount_syp) + ' ل.س · الاستخدامات: ' + fmtNum(used) + (maxUses > 0 ? ' / ' + fmtNum(maxUses) : ' / غير محدود') + (r.expires_at ? ' · ينتهي: ' + esc(fmtDate(r.expires_at)) : '') + '</div>' +
          '</div>' +
          '<span class="tadm-tag ' + (r.active !== false ? 'solid' : 'muted') + '">' + (r.active !== false ? 'مفعّل' : 'موقوف') + '</span>' +
        '</div>' +
        '<div class="tadm-card-actions">' +
          '<button class="tadm-btn small" type="button" data-act="redeem-edit" data-id="' + esc(r.id) + '">تعديل</button>' +
          '<button class="tadm-btn small' + (r.active !== false ? '' : ' solid') + '" type="button" data-act="redeem-toggle" data-id="' + esc(r.id) + '" data-active="' + (r.active !== false ? '0' : '1') + '">' + (r.active !== false ? 'إيقاف' : 'تفعيل') + '</button>' +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }
  function redeemById(id) {
    return state.redeemCodes.items.filter(function (r) { return r.id === id; })[0] || null;
  }
  function openRedeemSheet(r) {
    var t = r || { code: '', amount_syp: 0, max_uses: 1, expires_at: null, active: true };
    openSheet(r ? 'تعديل كود الاسترداد' : 'كود استرداد جديد',
      '<div class="tadm-field"><label for="tadmRCode">الكود</label>' +
        '<input id="tadmRCode" type="text" maxlength="64" dir="ltr" value="' + esc(t.code || '') + '" autocomplete="off"></div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmRAmount">المبلغ (ل.س)</label>' +
          '<input id="tadmRAmount" type="text" inputmode="decimal" value="' + esc(num(t.amount_syp)) + '" autocomplete="off"></div>' +
        '<div class="tadm-field"><label for="tadmRUses">عدد الاستخدامات (0 = غير محدود)</label>' +
          '<input id="tadmRUses" type="number" min="0" step="1" value="' + esc(num(t.max_uses)) + '" autocomplete="off"></div>' +
      '</div>' +
      '<div class="tadm-field"><label for="tadmRExpiry">تاريخ الانتهاء (اختياري)</label>' +
        '<input id="tadmRExpiry" type="text" dir="ltr" placeholder="2026-12-31T23:59" value="' + esc(t.expires_at || '') + '" autocomplete="off"></div>' +
      '<div class="tadm-field"><label for="tadmRActive">الحالة</label><select id="tadmRActive">' +
        '<option value="1"' + (t.active !== false ? ' selected' : '') + '>مفعّل</option>' +
        '<option value="0"' + (t.active === false ? ' selected' : '') + '>موقوف</option>' +
      '</select></div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">' + (r ? 'حفظ التعديلات' : 'إضافة الكود') + '</button>' +
      '</div>',
      function () {
        var code = ((document.getElementById('tadmRCode') || {}).value || '').trim();
        if (!code) { toast('الكود مطلوب.'); return Promise.resolve(false); }
        var amountRaw = String((document.getElementById('tadmRAmount') || {}).value || '0').trim().replace(/,/g, '');
        if (!/^\d+(\.\d{1,2})?$/.test(amountRaw) || Number(amountRaw) <= 0) { toast('أدخل مبلغًا صحيحًا أكبر من صفر.'); return Promise.resolve(false); }
        var body = {
          code: code,
          amount_syp: Number(amountRaw),
          max_uses: Number((document.getElementById('tadmRUses') || {}).value || 0),
          expires_at: ((document.getElementById('tadmRExpiry') || {}).value || '').trim() || null,
          active: (document.getElementById('tadmRActive') || {}).value === '1'
        };
        if (r) body.id = r.id;
        return api('/api/admin/redeem-codes', { method: 'POST', body: body }).then(function () {
          toast(r ? 'تم حفظ الكود.' : 'تمت إضافة الكود.');
          return loadAll(false);
        });
      });
  }
  function renderSettingsList() {
    var html = '<div class="tadm-section-title"><h2>إعدادات التطبيق</h2>' +
      '<button class="tadm-btn solid small" type="button" data-act="setting-new">' + ICONS.plus + ' إعداد</button></div>';
    if (state.loading) return html + loadingHtml();
    if (!state.settings.length) return html + emptyHtml('ما في إعدادات محفوظة.');
    html += state.settings.map(function (st) {
      var val = JSON.stringify(st.value);
      if (val && val.length > 120) val = val.slice(0, 120) + '…';
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title" dir="ltr" style="text-align:right">' + esc(st.key) + '</div>' +
            '<div class="tadm-card-sub" dir="ltr" style="text-align:right">' + esc(val) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="tadm-card-actions">' +
          '<button class="tadm-btn small" type="button" data-act="setting-edit" data-key="' + esc(st.key) + '">تعديل</button>' +
          '<button class="tadm-btn small" type="button" data-act="setting-del" data-key="' + esc(st.key) + '">حذف</button>' +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }

  function renderMethods() {
    var html = '<div class="tadm-section-title"><h2>طرق السحب</h2>' +
      '<button class="tadm-btn solid small" type="button" data-act="method-new">' + ICONS.plus + ' طريقة</button></div>';
    if (state.loading) return html + loadingHtml();
    if (!state.methods.length) return html + emptyHtml('ما في طرق سحب.');
    html += state.methods.map(function (m) {
      return '<article class="tadm-card">' +
        '<div class="tadm-card-head">' +
          '<div class="tadm-card-main">' +
            '<div class="tadm-card-title">' + esc(m.name) + '</div>' +
            '<div class="tadm-card-sub">الحد الأدنى: ' + fmtNum(m.min_syp) + ' ل.س' + (m.icon ? ' · أيقونة: ' + esc(m.icon) : '') + '</div>' +
          '</div>' +
          '<span class="tadm-tag ' + (m.active ? 'solid' : 'muted') + '">' + (m.active ? 'مفعّلة' : 'موقوفة') + '</span>' +
        '</div>' +
        '<div class="tadm-card-actions">' +
          '<button class="tadm-btn small" type="button" data-act="method-edit" data-id="' + esc(m.id) + '">تعديل</button>' +
          '<button class="tadm-btn small" type="button" data-act="method-del" data-id="' + esc(m.id) + '">حذف</button>' +
        '</div>' +
      '</article>';
    }).join('');
    return html;
  }

  function openSettingSheet(setting) {
    var isEdit = Boolean(setting);
    openSheet(isEdit ? 'تعديل إعداد' : 'إعداد جديد',
      '<div class="tadm-field"><label for="tadmKey">المفتاح (a-z و 0-9 و _ . -)</label>' +
        '<input id="tadmKey" type="text" maxlength="60" dir="ltr" placeholder="welcome_bonus" value="' + esc(setting ? setting.key : '') + '" autocomplete="off"' + (isEdit ? ' readonly' : '') + '></div>' +
      '<div class="tadm-field"><label for="tadmValue">القيمة (رقم، نص، أو كائن)</label>' +
        '<textarea id="tadmValue" dir="ltr" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder=\'{"amount": 100}\'>' + esc(setting ? JSON.stringify(setting.value, null, 2) : '') + '</textarea></div>' +
      '<p class="tadm-hint">أمثلة: <code>5000</code> أو <code>"نص"</code> أو <code>{"min": 1000}</code></p>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">حفظ</button>' +
      '</div>',
      function () {
        var key = ((document.getElementById('tadmKey') || {}).value || '').trim().toLowerCase();
        var raw = ((document.getElementById('tadmValue') || {}).value || '').trim();
        if (!/^[a-z0-9_.-]{1,60}$/.test(key)) { toast('المفتاح غير صحيح.'); return Promise.resolve(false); }
        if (!raw) { toast('أدخل قيمة.'); return Promise.resolve(false); }
        var value;
        try { value = JSON.parse(raw); } catch (e) { toast('القيمة غير صالحة — تأكد من الصيغة.'); return Promise.resolve(false); }
        if (value === null) { toast('القيمة لا تكون null.'); return Promise.resolve(false); }
        return api('/api/admin/settings', { method: 'POST', body: { key: key, value: value } }).then(function () {
          toast('تم حفظ الإعداد.');
          return loadAll(false);
        });
      });
  }

  function openMethodSheet(method) {
    var m = method || { name: '', icon: '', min_syp: 0, active: true };
    openSheet(method ? 'تعديل طريقة سحب' : 'طريقة سحب جديدة',
      '<div class="tadm-field"><label for="tadmMethodName">الاسم</label>' +
        '<input id="tadmMethodName" type="text" maxlength="100" value="' + esc(m.name) + '" autocomplete="off"></div>' +
      '<div class="tadm-field-row">' +
        '<div class="tadm-field"><label for="tadmMethodMin">الحد الأدنى (ل.س)</label>' +
          '<input id="tadmMethodMin" type="text" inputmode="decimal" value="' + esc(num(m.min_syp)) + '" autocomplete="off"></div>' +
        '<div class="tadm-field"><label for="tadmMethodIcon">الأيقونة (اختياري)</label>' +
          '<input id="tadmMethodIcon" type="text" maxlength="100" value="' + esc(m.icon || '') + '" autocomplete="off"></div>' +
      '</div>' +
      '<label class="tadm-check"><input id="tadmMethodActive" type="checkbox"' + (m.active ? ' checked' : '') + '><span>مفعّلة</span></label>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">حفظ</button>' +
      '</div>',
      function () {
        var name = ((document.getElementById('tadmMethodName') || {}).value || '').trim();
        if (!name) { toast('الاسم مطلوب.'); return Promise.resolve(false); }
        var body = {
          name: name,
          icon: ((document.getElementById('tadmMethodIcon') || {}).value || '').trim(),
          min_syp: ((document.getElementById('tadmMethodMin') || {}).value || '0').trim(),
          active: Boolean((document.getElementById('tadmMethodActive') || {}).checked)
        };
        if (method) body.id = method.id;
        return api('/api/admin/methods', { method: 'POST', body: body }).then(function () {
          toast('تم حفظ الطريقة.');
          return loadAll(false);
        });
      });
  }

  // ---------- Sheet ----------

  function openSheet(title, html, onSubmit) {
    build();
    sheetSubmit = onSubmit || null;
    if (!els.sheetLayer.classList.contains('open')) {
      var active = document.activeElement;
      sheetReturnFocus = active && active !== document.body ? active : null;
    }
    els.sheetTitle.textContent = title;
    els.sheetBody.innerHTML = html;
    els.sheetLayer.classList.add('open');
    setTimeout(function () {
      var first = els.sheetBody.querySelector('input, textarea, select');
      if (first && first.type !== 'hidden') {
        try { first.focus({ preventScroll: true }); } catch (e) {}
      }
    }, 220);
  }

  function closeSheet() {
    if (!els.sheetLayer) return;
    var wasOpen = els.sheetLayer.classList.contains('open');
    els.sheetLayer.classList.remove('open');
    sheetSubmit = null;
    sheetBusy = false;
    if (wasOpen && sheetReturnFocus && document.contains(sheetReturnFocus)) {
      try { sheetReturnFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    sheetReturnFocus = null;
  }

  function runSubmit() {
    if (!sheetSubmit || sheetBusy) return;
    sheetBusy = true;
    var btn = els.sheetBody.querySelector('[data-act="sheet-submit"]');
    if (btn) btn.disabled = true;
    Promise.resolve()
      .then(function () { return sheetSubmit(); })
      .then(function (result) {
        if (result === false) return;
        closeSheet();
      })
      .catch(function (err) {
        toast((err && err.message) || 'تعذّر تنفيذ العملية.');
      })
      .then(function () {
        sheetBusy = false;
        if (btn) btn.disabled = false;
      });
  }

  // ---------- Actions ----------

  function confirmAction(title, desc, label, onConfirm) {
    openSheet(title,
      '<p class="tadm-sheet-desc">' + desc + '</p>' +
      '<div class="tadm-field"><label for="tadmActionNote">ملاحظة (اختياري)</label>' +
        '<input id="tadmActionNote" type="text" maxlength="300" placeholder="ملاحظة للمستخدم أو للسجل" autocomplete="off"></div>' +
      '<div class="tadm-sheet-actions">' +
        '<button class="tadm-btn" type="button" data-act="sheet-close">إلغاء</button>' +
        '<button class="tadm-btn solid" type="button" data-act="sheet-submit">' + esc(label) + '</button>' +
      '</div>',
      function () {
        var note = ((document.getElementById('tadmActionNote') || {}).value || '').trim();
        return onConfirm(note);
      });
  }

  function onClick(e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');

    if (act === 'close') return close();
    if (act === 'refresh') return loadAll(true);
    if (act === 'sheet-close') return closeSheet();
    if (act === 'sheet-submit') return runSubmit();

    if (act === 'tab') {
      var tab = el.getAttribute('data-tab');
      if (tab && tab !== state.tab) {
        state.tab = tab;
        state.sub = null;
        state.error = null;
        render();
        if (els.scroll) els.scroll.scrollTop = 0;
        loadTab(currentView());
      }
      return;
    }

    if (act === 'sub') {
      var sub = el.getAttribute('data-sub');
      if (sub && sub !== currentView()) {
        state.sub = sub;
        state.error = null;
        render();
        if (els.scroll) els.scroll.scrollTop = 0;
        loadTab(currentView());
      }
      return;
    }

    if (act === 'go') {
      var gTab = el.getAttribute('data-tab');
      var gSub = el.getAttribute('data-sub');
      if (gTab) {
        state.tab = gTab;
        state.sub = gSub || null;
        state.error = null;
        render();
        if (els.scroll) els.scroll.scrollTop = 0;
        loadTab(currentView());
      }
      return;
    }

    if (act === 'chip') {
      var group = el.getAttribute('data-group');
      var value = el.getAttribute('data-value') || '';
      if (group && state[group]) {
        state[group].filter = value;
        loadTab(group);
      }
      return;
    }

    if (act === 'user-balance') {
      var u = findUser(id);
      if (u) openBalanceSheet(u);
      return;
    }
    if (act === 'user-ban') {
      var ub = findUser(id);
      if (ub) openBanSheet(ub, el.getAttribute('data-banned') === '1');
      return;
    }
    if (act === 'task-new') return openTaskSheet(null);
    if (act === 'task-edit') {
      var t = taskById(id);
      if (t) openTaskSheet(t);
      return;
    }
    if (act === 'task-toggle') {
      var active = el.getAttribute('data-active') === '1';
      api('/api/admin/tasks/toggle', { method: 'POST', body: { id: id, active: active } })
        .then(function () { toast(active ? 'تم تفعيل المهمة.' : 'تم إيقاف المهمة.'); return loadTab(currentView()); })
        .catch(function (err) { toast((err && err.message) || 'تعذّر التحديث.'); });
      return;
    }

    if (act === 'sub-approve' || act === 'sub-reject') {
      var approve = act === 'sub-approve';
      confirmAction(
        approve ? 'موافقة على الطلب' : 'رفض الطلب',
        approve ? 'سيتم اعتماد الطلب ومنح مكافأة المهمة لصاحب الحساب.' : 'سيتم رفض الطلب بدون منح أي مكافأة.',
        approve ? 'موافقة ومنح المكافأة' : 'رفض الطلب',
        function (note) {
          return api('/api/admin/submissions/review', { method: 'POST', body: { id: id, approve: approve, note: note } })
            .then(function (res) {
              toast(approve ? 'تمت الموافقة ومنح المكافأة.' : 'تم رفض الطلب.');
              return loadAll(false).then(function () { return res; });
            });
        });
      return;
    }

    if (act === 'wd-paid' || act === 'wd-reject') {
      var paid = act === 'wd-paid';
      confirmAction(
        paid ? 'تعليم السحب كمدفوع' : 'رفض السحب وإرجاع الرصيد',
        paid ? 'تأكيد أن المبلغ تم تحويله للمستخدم.' : 'سيتم رفض الطلب وإرجاع المبلغ المحجوز إلى رصيد المستخدم.',
        paid ? 'تعليم كمدفوع' : 'رفض وإرجاع الرصيد',
        function (note) {
          return api('/api/admin/withdrawals/action', { method: 'POST', body: { id: id, action: paid ? 'paid' : 'reject', note: note } })
            .then(function () {
              toast(paid ? 'تم تعليم الطلب كمدفوع.' : 'تم رفض الطلب وإرجاع الرصيد.');
              return loadAll(false);
            });
        });
      return;
    }

    if (act === 'dep-confirm' || act === 'dep-reject') {
      var confirm = act === 'dep-confirm';
      confirmAction(
        confirm ? 'تأكيد الإيداع' : 'رفض الإيداع',
        confirm ? 'سيتم إضافة مبلغ الإيداع إلى رصيد المستخدم.' : 'سيتم رفض طلب الإيداع بدون إضافة رصيد.',
        confirm ? 'تأكيد الإيداع' : 'رفض الإيداع',
        function (note) {
          return api('/api/admin/deposits/action', { method: 'POST', body: { id: id, action: confirm ? 'confirm' : 'reject', note: note } })
            .then(function () {
              toast(confirm ? 'تم تأكيد الإيداع وإضافة الرصيد.' : 'تم رفض الإيداع.');
              return loadAll(false);
            });
        });
      return;
    }

    if (act === 'voucher-new') return openVoucherSheet(null);
    if (act === 'voucher-edit') {
      var vv = voucherById(id);
      if (vv) openVoucherSheet(vv);
      return;
    }
    if (act === 'voucher-codes') {
      var vc = voucherById(id);
      if (vc) openVoucherCodesSheet(vc);
      return;
    }
    if (act === 'voucher-toggle') {
      var vActive = el.getAttribute('data-active') === '1';
      api('/api/admin/vouchers/toggle', { method: 'POST', body: { id: id, active: vActive } })
        .then(function () { toast(vActive ? 'تم تفعيل القسيمة.' : 'تم إيقاف القسيمة.'); return loadTab(currentView()); })
        .catch(function (err) { toast((err && err.message) || 'تعذّر التحديث.'); });
      return;
    }
    if (act === 'voucher-code-del') {
      var vId = el.getAttribute('data-voucher');
      var codeTxt = el.getAttribute('data-code');
      confirmAction('حذف الرمز', 'حذف الرمز <b dir="ltr">' + esc(codeTxt) + '</b>؟', 'حذف', function () {
        return api('/api/admin/vouchers/codes/delete', { method: 'POST', body: { voucher_id: vId, id: id || null, code: codeTxt } }).then(function () {
          toast('تم حذف الرمز.');
          return loadAll(false);
        });
      });
      return;
    }
    if (act === 'redeem-new') return openRedeemSheet(null);
    if (act === 'redeem-edit') {
      var rr = redeemById(id);
      if (rr) openRedeemSheet(rr);
      return;
    }
    if (act === 'redeem-toggle') {
      var rActive = el.getAttribute('data-active') === '1';
      api('/api/admin/redeem-codes/toggle', { method: 'POST', body: { id: id, active: rActive } })
        .then(function () { toast(rActive ? 'تم تفعيل الكود.' : 'تم إيقاف الكود.'); return loadTab(currentView()); })
        .catch(function (err) { toast((err && err.message) || 'تعذّر التحديث.'); });
      return;
    }
    if (act === 'setting-new') return openSettingSheet(null);
    if (act === 'setting-edit') {
      var key = el.getAttribute('data-key');
      var s = state.settings.filter(function (x) { return x.key === key; })[0];
      if (s) openSettingSheet(s);
      return;
    }
    if (act === 'setting-del') {
      var delKey = el.getAttribute('data-key');
      confirmAction('حذف إعداد', 'حذف الإعداد <b>' + esc(delKey) + '</b>؟', 'حذف', function () {
        return api('/api/admin/settings/delete', { method: 'POST', body: { key: delKey } }).then(function () {
          toast('تم حذف الإعداد.');
          return loadAll(false);
        });
      });
      return;
    }
    if (act === 'method-new') return openMethodSheet(null);
    if (act === 'method-edit') {
      var m = state.methods.filter(function (x) { return x.id === id; })[0];
      if (m) openMethodSheet(m);
      return;
    }
    if (act === 'method-del') {
      confirmAction('حذف طريقة السحب', 'إذا كانت الطريقة مستخدمة في طلبات سابقة سيتم تعطيلها بدل حذفها.', 'حذف', function () {
        return api('/api/admin/methods/delete', { method: 'POST', body: { id: id } }).then(function (res) {
          toast(res.deactivated ? 'الطريقة مستخدمة سابقاً — تم تعطيلها.' : 'تم حذف الطريقة.');
          return loadAll(false);
        });
      });
      return;
    }
  }

  function onInput(e) {
    var el = e.target;
    if (!el || el.getAttribute('data-input') !== 'user-search') return;
    var value = el.value || '';
    state.users.q = value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      loadUsers().then(function () { render(); });
    }, 280);
  }

  // ---------- Loading ----------

  function qs(params) {
    var parts = [];
    for (var k in params) {
      if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
      if (params[k] === undefined || params[k] === null || params[k] === '') continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function loadStats() {
    return api('/api/admin/stats').then(function (res) {
      state.stats = res.stats || {};
      els.sub.textContent = 'إجمالي الأرصدة: ' + fmtNum(state.stats.balance_total_syp) + ' ل.س';
    });
  }

  function loadUsers() {
    return api('/api/admin/users' + qs({ q: state.users.q, limit: 50 })).then(function (res) {
      state.users.items = res.items || [];
      state.users.total = res.total || state.users.items.length;
    });
  }

  function loadTab(view) {
    state.loading = true;
    state.error = null;
    render();
    var p;
    if (view === 'overview') {
      p = Promise.all([
        loadStats(),
        api('/api/admin/vouchers').then(function (res) { state.vouchers.items = res.items || res.vouchers || []; })
      ]);
    } else if (view === 'users') p = loadUsers();
    else if (view === 'tasks') {
      p = api('/api/admin/tasks').then(function (res) { state.tasks = res.items || []; });
    } else if (view === 'submissions') {
      p = api('/api/admin/submissions' + qs({ status: state.submissions.filter, limit: 50 })).then(function (res) {
        state.submissions.items = res.items || [];
        state.submissions.total = res.total || state.submissions.items.length;
      });
    } else if (view === 'withdrawals') {
      p = api('/api/admin/withdrawals' + qs({ status: state.withdrawals.filter, limit: 50 })).then(function (res) {
        state.withdrawals.items = res.items || [];
        state.withdrawals.total = res.total || state.withdrawals.items.length;
      });
    } else if (view === 'deposits') {
      p = api('/api/admin/deposits' + qs({ status: state.deposits.filter, limit: 50 })).then(function (res) {
        state.deposits.items = res.items || [];
        state.deposits.total = res.total || state.deposits.items.length;
      });
    } else if (view === 'vouchers') {
      p = api('/api/admin/vouchers').then(function (res) { state.vouchers.items = res.items || res.vouchers || []; });
    } else if (view === 'redeem') {
      p = api('/api/admin/redeem-codes').then(function (res) { state.redeemCodes.items = res.items || res.codes || []; });
    } else if (view === 'settings') {
      p = api('/api/admin/settings').then(function (res) { state.settings = res.items || []; });
    } else if (view === 'methods') {
      p = api('/api/admin/methods').then(function (res) { state.methods = res.items || []; });
    } else {
      p = Promise.resolve();
    }
    return p
      .then(function () {
        state.loading = false;
        render();
      })
      .catch(function (err) {
        state.loading = false;
        if (err && (err.status === 403 || err.code === 'forbidden')) {
          state.error = 'هذا الحساب ليس لديه صلاحية الإدارة.';
        } else {
          state.error = (err && err.message) || 'تعذّر تحميل البيانات.';
        }
        render();
      });
  }

  function loadAll(refreshCurrent) {
    state.error = null;
    if (!state.stats) {
      state.loading = true;
      render();
    }
    return loadStats()
      .catch(function (err) {
        state.loading = false;
        if (err && (err.status === 403 || err.code === 'forbidden')) {
          state.error = 'هذا الحساب ليس لديه صلاحية الإدارة.';
        } else {
          state.error = (err && err.message) || 'تعذّر تحميل البيانات.';
        }
        render();
        throw { handled: true };
      })
      .then(function () { return loadTab(currentView()); })
      .catch(function (err) {
        if (err && err.handled) return;
      });
  }

  // ---------- Entry button ----------

  function buildEntry() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tadm-entry';
    btn.setAttribute('data-tadm-entry', '1');
    btn.innerHTML =
      '<span class="tadm-entry-ico">' + ICONS.shield + '</span>' +
      '<span class="tadm-entry-txt"><span>لوحة الإدارة</span>' +
      '<span class="tadm-entry-sub">إدارة المستخدمين والمهام والطلبات</span></span>' +
      '<span class="tadm-entry-chev">' + ICONS.chev + '</span>';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      open();
    });
    return btn;
  }

  function mountEntry(container, options) {
    if (options) applyOptions(options);
    if (opts.isAdmin === false) return null;
    if (!container) return null;
    if (entryEl && entryEl.parentNode) entryEl.parentNode.removeChild(entryEl);
    entryEl = buildEntry();
    container.insertBefore(entryEl, container.firstChild);
    if (entryObserver) entryObserver.disconnect();
    if (typeof MutationObserver !== 'undefined') {
      entryObserver = new MutationObserver(function () {
        if (!entryEl) return;
        if (!document.body.contains(entryEl)) {
          container.insertBefore(entryEl, container.firstChild);
        } else if (entryEl.parentNode === container && container.firstChild !== entryEl) {
          container.insertBefore(entryEl, container.firstChild);
        }
      });
      entryObserver.observe(container, { childList: true });
    }
    return entryEl;
  }

  function applyOptions(options) {
    if (!options) return;
    if (options.apiBase !== undefined) opts.apiBase = options.apiBase;
    if (options.getInitData !== undefined) opts.getInitData = options.getInitData;
    if (options.fetchImpl !== undefined) opts.fetchImpl = options.fetchImpl;
    if (options.isAdmin !== undefined) opts.isAdmin = Boolean(options.isAdmin);
  }

  function init(options) {
    applyOptions(options);
    if (!opts.fetchImpl && typeof window.__TADM_MOCK_FETCH__ === 'function') {
      opts.fetchImpl = window.__TADM_MOCK_FETCH__;
    }
    return Admin;
  }

  // يسأل الخادم عن /api/me ويضبط isAdmin من الحقل is_admin الذي يحسبه الـ Worker.
  // يعيد Promise<boolean>؛ أي خطأ يعني false (لا نُظهر الزر عند الشك).
  function bootstrap(options) {
    init(options);
    return api('/api/me').then(function (data) {
      var p = (data && (data.profile || data.user)) || {};
      var flag = p.is_admin === true || p.isAdmin === true || (data && data.is_admin === true);
      opts.isAdmin = flag;
      return flag;
    }).catch(function () {
      opts.isAdmin = false;
      return false;
    });
  }

  var Admin = {
    init: init,
    bootstrap: bootstrap,
    open: open,
    close: close,
    mountEntry: mountEntry,
    setAdmin: function (flag) {
      opts.isAdmin = Boolean(flag);
      if (!opts.isAdmin) {
        if (entryEl && entryEl.parentNode) entryEl.parentNode.removeChild(entryEl);
        entryEl = null;
        if (state.open) close();
      }
    },
    refresh: function () { return state.open ? loadAll(true) : Promise.resolve(); },
    isOpen: function () { return state.open; }
  };

  window.TamnhaAdmin = Admin;
})();

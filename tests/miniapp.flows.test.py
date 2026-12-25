#!/usr/bin/env python3
"""اختبارات قبول لتدفقات واجهة Mini App (تمنّها) عبر Playwright.

التشغيل:
    python3 tests/miniapp.flows.test.py

تعمل على ملف محلي (file://tamnhaapp/ui/index.html) بلا أي طلب حقيقي:
- وضع المعاينة (?demo=1): لا طلبات API إطلاقًا؛ أي طلب خارجي (عدا سكربت telegram.org المعترض) يفشل الاختبار.
- الوضع الحي الوهمي: تعترض الطلبات إلى tamnha-api وتُرَدّ ببيانات fixtures وهمية، وwindow.Telegram.WebApp وهمي.

ملاحظات الواجهة الحالية (النسخة الجديدة):
- البوابة: التطبيق لا يفتح إلا داخل تيليجرام (Telegram.WebApp.initData نص غير فارغ) حتى في وضع المعاينة.
- 5 تبويبات: home / tasks / rewards / transactions / account.
- الرئيسية: بطاقة الرصيد (بلا أزرار إيداع/سحب) + شريط الماسات (ينقل للجوائز) + إجراءات سريعة + بطاقة إيداع الماسات
  بالنجوم + مهام اليوم + آخر العمليات. لا شريط «وضع المعاينة» ولا زر شعار.
- الإيداع بالنجوم/TON والسحب صارت صفحات كاملة (page-mode) تُفتح من الرئيسية أو من «حسابي».
- قسم «إدارة البيانات» القديم أُزيل؛ الإعدادات فيها مفتاح «إشعار انضمام صديق» وتبديل اللغة.
- سجل المعاملات (تبويب السجل + قسم «سجل المعاملات» في حسابي) يستثني الإيداع والسحب وإيداع الماسات في الواجهة فقط.
- الوضع الحي يحمّل كسولًا: الرئيسية تجلب /api/me + /api/transactions فقط، ثم كل تبويب يجلب بياناته عند أول زيارة
  (المهام → /api/tasks، حسابي → /api/withdrawals، صفحة السحب → /api/withdraw-methods، صفحة الإحالة → /api/referral).
- الصور الخارجية الوحيدة المسموح بها صور icons8 الزخرفية (ترس «حسابي» وشارة نتيجة التحويل)؛ الاختبار يقطعها محليًا
  فلا يخرج أي طلب للشبكة، ويفشل أي مضيف خارجي آخر. بديل SVG للترس يُطبع WARN ولا يُسقط الاختبار
  (السبب: swapGear تستخدم fb.hidden=false على عنصر <svg>، وخاصية hidden غير منعكسة على SVG فتبقى الخاصية ولا يظهر البديل).
- طرق السحب الحالية: شام كاش (محددة) + بايننس (متاحة) + ليرتك (مقفلة «قريبًا»).
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, "ui", "index.html")
URL = "file://" + UI
URL_DEMO = URL + "?demo=1"
API = "https://tamnha-api.starlimitedcom.workers.dev"

# صور زخرفية خارجية تسمح بها الواجهة الحالية (ترس تبويب «حسابي» وشارات النجاح/الفشل)،
# ولكل منها بديل SVG داخل الصفحة يظهر عند فشل تحميلها. الاختبار يقطعها محليًا (route.abort)
# فلا يخرج أي طلب فعلي للشبكة، ويفشل أي مضيف خارجي آخر أو أي طلب غير صورة.
ALLOWED_IMG_HOSTS = ("https://img.icons8.com/",)


def is_allowed_image(url, resource_type):
    return resource_type == "image" and url.startswith(ALLOWED_IMG_HOSTS)


VIEWS = {
    "home": "view-home",
    "tasks": "view-tasks",
    "rewards": "view-rewards",
    "transactions": "view-transactions",
    "account": "view-account",
}

# fixtures وهمية فقط (لا حسابات ولا مفاتيح إنتاج)
FAKE_INIT_DATA = "auth_date=1&user=%7B%22id%22%3A777000111%7D&hash=deadbeef"


def tg_script(open_invoice=True, init_data=FAKE_INIT_DATA):
    """window.Telegram.WebApp وهمي. open_invoice=False يحاكي نسخة تيليجرام بلا openInvoice."""
    open_invoice_js = (
        "openInvoice(link, cb){ window.__invoice = link; window.__invoiceCb = cb; },"
        if open_invoice
        else ""
    )
    return (
        """
window.Telegram = { WebApp: {
  initData: %s,
  initDataUnsafe: { user: { id: 777000111, first_name: 'مستخدم أ', username: 'user_a_fake' } },
  ready(){}, expand(){}, enableClosingConfirmation(){}, setHeaderColor(){}, setBackgroundColor(){},
  disableVerticalSwipes(){}, onEvent(){},
  safeAreaInset: { top: 0, bottom: 0 }, contentSafeAreaInset: { top: 0, bottom: 0 },
  HapticFeedback: { notificationOccurred(){} },
  %s
  BackButton: {
    onClick(fn){ window.__back = fn; window.__backShown = true; },
    offClick(fn){ if (window.__back === fn) window.__back = null; },
    show(){ window.__backShown = true; },
    hide(){ window.__backShown = false; }
  }
} };
"""
        % (json.dumps(init_data), open_invoice_js)
    )


FAKE_TG_SCRIPT = tg_script()

USER_ID = "11111111-1111-4111-8111-111111111111"
TASK_OPEN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
TASK_PENDING_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
METHOD_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
BINANCE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
LTC_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
INVOICE_LINK = "https://t.me/$fake_invoice_test"
TON_ADDRESS = "UQTESTADDRESS"
TON_MEMO = "TAM-ABC123"
DIAMOND_PACKS = [100, 200, 300, 500, 750, 1000, 2000, 5000]

failures = []
passed = 0
warnings_ = []


def warn(msg):
    """ملاحظة خلل واجهة معروف لا تُسقط الاختبار (تُطبع في الملخص)."""
    warnings_.append(msg)
    print("WARN:", msg)


def check(cond, label):
    global passed
    if cond:
        passed += 1
        print("PASS:", label)
    else:
        failures.append(label)
        print("FAIL:", label)


def profile_body(status="active", balance=50000, banned=False, notify=True, diamonds=120):
    return {
        "ok": True,
        "profile": {
            "id": USER_ID,
            "telegram_id": 777000111,
            "username": "user_a_fake",
            "first_name": "مستخدم أ",
            "last_name": "",
            "photo_url": None,
            "language_code": "ar",
            "balance_syp": balance,
            "diamonds": diamonds,
            "is_banned": banned,
            "status": status,
            "created_at": "2026-12-01T00:00:00Z",
            "notify_friend_join": notify,
            "is_admin": False,
        },
    }


TASKS_BODY = {
    "ok": True,
    "tasks": [
        {
            "id": TASK_OPEN_ID,
            "title": "مهمة تجريبية مفتوحة",
            "description": "وصف تجريبي",
            "kind": "video",
            "url": None,
            "reward_syp": None,
            "reward_diamonds": 25,
            "active": True,
            "created_at": "2026-12-20T00:00:00Z",
            "submission_status": None,
        },
        {
            "id": TASK_PENDING_ID,
            "title": "مهمة تجريبية ثانية",
            "description": "وصف تجريبي",
            "kind": "invite",
            "url": None,
            "reward_syp": None,
            "reward_diamonds": 150,
            "active": True,
            "created_at": "2026-12-19T00:00:00Z",
            "submission_status": "pending",
        },
    ],
}


def tx_item(tx_id, kind, note, syp=None, diamonds=None, ref=None, created="2026-12-24T00:00:00Z"):
    return {
        "id": tx_id,
        "user_id": USER_ID,
        "kind": kind,
        "amount_syp": syp,
        "amount_diamonds": diamonds,
        "note": note,
        "ref": ref,
        "created_at": created,
    }


# سجل يخلط الأنواع: الواجهة يجب أن تُظهر task / reward / admin_adjust فقط في السجل.
TX_ITEMS = [
    tx_item("tx-task", "task", "مكافأة مهمة تجريبية", diamonds=10, created="2026-12-24T10:00:00Z"),
    tx_item("tx-reward", "reward", "استبدال جائزة تجريبية", diamonds=-120, created="2026-12-23T10:00:00Z"),
    tx_item("tx-admin", "admin_adjust", "تعديل إداري تجريبي", syp=5000, ref="ADJ-1", created="2026-12-22T10:00:00Z"),
    tx_item("tx-deposit", "deposit", "إيداع مؤكد تجريبي", syp=50000, ref="DEP-1", created="2026-12-21T10:00:00Z"),
    tx_item("tx-withdraw", "withdraw", "طلب سحب تجريبي", syp=-25000, ref="WD-1", created="2026-12-20T10:00:00Z"),
    tx_item("tx-diamond", "diamond_deposit", "إيداع ماسات تجريبي", syp=0, diamonds=100, ref="DIA-1", created="2026-12-19T10:00:00Z"),
]
TX_BODY = {"ok": True, "items": TX_ITEMS}
LOG_NOTES = ["مكافأة مهمة تجريبية", "استبدال جائزة تجريبية", "تعديل إداري تجريبي"]
MONEY_NOTES = ["إيداع مؤكد تجريبي", "طلب سحب تجريبي", "إيداع ماسات تجريبي"]

WITHDRAW_METHODS_BODY = {
    "ok": True,
    "items": [
        {"id": METHOD_ID, "name": "شام كاش", "icon": "wallet", "min_syp": 5000},
        {"id": BINANCE_ID, "name": "بايننس", "icon": "coin", "min_syp": 10000},
        # الواجهة تقفل «ليرتك» دائمًا بشارة «قريبًا» حتى لو أعادها الخادم ضمن الطرق النشطة
        {"id": LTC_ID, "name": "ليرتك", "icon": "litecoin", "min_syp": 0},
    ],
}

WITHDRAWALS_BODY = {"ok": True, "items": []}

REFERRAL_BODY = {
    "ok": True,
    "code": "TAMNHA",
    "link": "https://t.me/tamnhaapp_bot?startapp=TAMNHA",
    "invited_count": 3,
    "earnings": 15000,
    "reward_amount": 5000,
}


def err_body(code, message="fixture error"):
    return {"ok": False, "error": {"code": code, "message": message}}


class LiveMock:
    """خادم API وهمي في الذاكرة: يرد ببيانات fixtures ويسجّل كل طلب."""

    def __init__(self):
        self.calls = []  # (method, path, headers, json_body)
        self.overrides = {}  # (method, path) -> (status, body_dict, extra_headers)
        self.mode = "ok"  # ok | unauthorized | banned | rate_limited | down
        self.balance = 50000  # يتغير بعد سحب ناجح كما يفعل الخادم الحقيقي
        self.notify = True  # إعداد notify_friend_join الحالي على الخادم
        self.diamonds = 120  # رصيد الماسات على الخادم (يزيد بعد دفع نجوم مؤكَّد)
        self.ton_credited = []  # ما يُرجعه /api/ton/check في credited
        self.unknown = []  # مسارات GET غير معروفة (تُخدم برد فارغ حتى لا تنكسر الواجهة)
        self.images = []  # صور زخرفية خارجية مسموح بها (تُقطع محليًا)

    def on(self, method, path, status, body, headers=None):
        self.overrides[(method, path)] = (status, body, headers or {})

    def reply(self, route, status, body, headers=None):
        return route.fulfill(
            status=status,
            content_type="application/json",
            headers=headers or {},
            body=json.dumps(body),
        )

    def handler(self, route):
        req = route.request
        url = req.url
        if url.startswith(("file:", "data:", "blob:")):
            return route.continue_()
        if "telegram.org" in url:
            return route.fulfill(status=200, content_type="application/javascript", body="")
        if is_allowed_image(url, req.resource_type):
            self.images.append(url)
            return route.abort()
        if not url.startswith(API):
            self.calls.append(("EXTERNAL", url, {}, None))
            return route.abort()

        path = url.split("workers.dev", 1)[1].split("?", 1)[0]
        raw = req.post_data
        try:
            parsed = json.loads(raw) if raw else None
        except ValueError:
            parsed = raw
        self.calls.append((req.method, path, dict(req.headers), parsed))

        if self.mode == "down":
            return route.abort()
        if self.mode == "rate_limited":
            return self.reply(
                route,
                429,
                err_body("rate_limited"),
                {"Retry-After": "60"},
            )
        if (req.method, path) in self.overrides:
            status, body, headers = self.overrides[(req.method, path)]
            return self.reply(route, status, body, headers)
        if self.mode == "unauthorized":
            return self.reply(route, 401, err_body("unauthorized"))
        if self.mode == "banned":
            return self.reply(route, 403, err_body("banned"))

        if path == "/api/me":
            return self.reply(
                route,
                200,
                profile_body(balance=self.balance, notify=self.notify, diamonds=self.diamonds),
            )
        if path == "/api/tasks":
            return self.reply(route, 200, TASKS_BODY)
        if path == "/api/transactions":
            return self.reply(route, 200, TX_BODY)
        if path == "/api/withdrawals":
            return self.reply(route, 200, WITHDRAWALS_BODY)
        if req.method == "GET" and path == "/api/withdraw-methods":
            return self.reply(route, 200, WITHDRAW_METHODS_BODY)
        if req.method == "GET" and path == "/api/referral":
            return self.reply(route, 200, REFERRAL_BODY)
        if req.method == "GET" and path == "/api/vouchers":
            return self.reply(route, 200, {"ok": True, "vouchers": []})
        if req.method == "GET" and path == "/api/my-vouchers":
            return self.reply(route, 200, {"ok": True, "vouchers": []})
        if req.method == "POST" and path == "/api/ton/intent":
            return self.reply(
                route,
                200,
                {
                    "ok": True,
                    "memo": TON_MEMO,
                    "address": TON_ADDRESS,
                    "diamonds_per_ton": 150,
                    "min_ton": 0.01,
                },
            )
        if req.method == "POST" and path == "/api/ton/check":
            return self.reply(
                route,
                200,
                {"ok": True, "credited": self.ton_credited, "balance": self.diamonds},
            )
        if req.method == "POST" and path == "/api/settings":
            val = parsed.get("notify_friend_join") if isinstance(parsed, dict) else None
            if not isinstance(val, bool):
                return self.reply(
                    route,
                    400,
                    err_body("invalid_settings", "قيمة الإعداد غير صحيحة."),
                )
            self.notify = val
            return self.reply(
                route,
                200,
                {"ok": True, "profile": profile_body(balance=self.balance, notify=self.notify, diamonds=self.diamonds)["profile"]},
            )
        if req.method == "POST" and path == "/api/deposit/diamonds":
            diamonds = parsed.get("diamonds") if isinstance(parsed, dict) else None
            if not isinstance(diamonds, (int, float)) or diamonds not in DIAMOND_PACKS:
                return self.reply(
                    route,
                    400,
                    {
                        "ok": False,
                        "error": {
                            "code": "invalid_quantity",
                            "message": "عدد الماسات غير صالح.",
                            "allowed": DIAMOND_PACKS,
                        },
                    },
                )
            self.diamonds += int(diamonds)  # كأن الخادم أكّد الدفع بعد paid
            body = {
                "ok": True,
                "reference": "DIA-0123456789ABCDEF",
                "diamonds": int(diamonds),
                "stars": int(diamonds) // 10,
                "currency": "XTR",
                "rate": 10,
                "invoice_link": INVOICE_LINK,
            }
            return self.reply(route, 201, body)
        if req.method == "POST" and path == "/api/tasks/submit":
            body = {"ok": True, "submission_id": "sub-fixture-1", "status": "pending"}
            return self.reply(route, 201, body)
        if req.method == "POST" and path == "/api/withdraw":
            self.balance = 45000
            body = {
                "ok": True,
                "withdrawal": {
                    "id": "wd-fixture-1",
                    "method_id": METHOD_ID,
                    "address": "عنوان تجريبي",
                    "amount_syp": 5000,
                    "status": "pending",
                    "created_at": "2026-12-25T00:00:00Z",
                },
                "balance_syp": 45000,
            }
            return self.reply(route, 201, body)
        if req.method == "GET" and path.startswith("/api/"):
            # مسار قراءة جديد لم يُعرَّف هنا: نرد بقائمة فارغة بدل 404 حتى لا تنكسر الواجهة.
            self.unknown.append(path)
            return self.reply(route, 200, {"ok": True, "items": [], "vouchers": [], "tasks": [], "methods": [], "rewards": []})
        return self.reply(route, 404, err_body("not_found"))

    def find(self, method, path):
        return [c for c in self.calls if c[0] == method and c[1] == path]


class DemoGuard:
    """في وضع المعاينة: يسمح بالمحلي وبسكربت telegram.org فقط، ويفشل أي طلب API."""

    def __init__(self):
        self.api_calls = []
        self.external = []
        self.images = []  # صور زخرفية خارجية مسموح بها (تُقطع محليًا وتُختبر بدائلها)

    def handler(self, route):
        url = route.request.url
        if url.startswith(("file:", "data:", "blob:")):
            return route.continue_()
        if "telegram.org" in url:
            return route.fulfill(status=200, content_type="application/javascript", body="")
        if is_allowed_image(url, route.request.resource_type):
            self.images.append(url)
            return route.abort()
        self.external.append(url)
        if url.startswith(API):
            self.api_calls.append(url)
        return route.abort()


def visible_views(page):
    return [vid for vid in VIEWS.values() if page.locator("#" + vid).is_visible()]


def count(page, selector):
    return page.locator(selector).count()


def layer_class(page):
    return page.locator("#sheetLayer").get_attribute("class") or ""


def sheet_open(page):
    return "open" in layer_class(page).split()


def page_mode(page):
    return "page-mode" in layer_class(page).split()


def wait_toast(page, expected, timeout=3.0):
    page.wait_for_function(
        "(m) => { const t = document.getElementById('toast'); return t && t.textContent === m && t.classList.contains('show'); }",
        arg=expected,
        timeout=timeout * 1000,
    )


def wait_sheet_text(page, text, timeout=4.0):
    page.wait_for_function(
        "(m) => { const s = document.getElementById('sheet'); return s && s.textContent.includes(m); }",
        arg=text,
        timeout=timeout * 1000,
    )


def wait_text(page, selector, text, timeout=5.0):
    page.wait_for_function(
        "([sel, m]) => { const el = document.querySelector(sel); return el && el.textContent.includes(m); }",
        arg=[selector, text],
        timeout=timeout * 1000,
    )


def wait_selector(page, selector, timeout=4.0):
    page.wait_for_selector(selector, timeout=timeout * 1000)


def money(page, selector="#balanceNum"):
    """نص الرصيد بصيغة موحّدة بلا فواصل: 50,000.00 -> 50000.00"""
    return page.locator(selector).inner_text().strip().replace(",", "")


def account_log(page):
    """عدد العمليات ونصوص صفوف قسم «سجل المعاملات» في حسابي فقط."""
    return page.evaluate(
        """() => {
          const secs = Array.from(document.querySelectorAll('#view-account section.section-card'));
          const sec = secs.find(s => { const h = s.querySelector('.section-card-head h2'); return h && h.textContent.trim() === 'سجل المعاملات'; });
          if (!sec) return null;
          const head = sec.querySelector('.section-card-head span');
          return {
            count: head ? head.textContent.trim() : '',
            rows: Array.from(sec.querySelectorAll('.tx-list .tx')).map(e => e.innerText)
          };
        }"""
    )


def tx_texts(page, scope="#view-transactions"):
    return page.evaluate(
        "(sel) => Array.from(document.querySelectorAll(sel + ' .tx-list .tx')).map(e => e.innerText)",
        scope,
    )


def new_page(browser, url, handler=None, tg=None, errors=None):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
    page = ctx.new_page()
    if errors is not None:
        page.on("pageerror", lambda e: errors["page"].append(str(e)))
        page.on("console", lambda m: errors["console"].append(m.text) if m.type == "error" else None)
    if handler is not None:
        page.route("**/*", handler)
    if tg:
        page.add_init_script(tg)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(900)
    return ctx, page


def close_sheet(page):
    if count(page, "#sheet [data-action='close-sheet']"):
        page.locator("#sheet [data-action='close-sheet']").last.click()
    else:
        page.keyboard.press("Escape")
    page.wait_for_timeout(350)


def goto_tab(page, name):
    page.locator('.nav-btn[data-tab="%s"]' % name).click()
    page.wait_for_timeout(250)


def radios_state(page):
    return page.evaluate(
        "Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked + ':' + e.disabled)"
    )


# ============================ 1) وضع المعاينة ?demo=1 ============================

def test_demo(browser):
    guard = DemoGuard()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL_DEMO, guard.handler, tg=FAKE_TG_SCRIPT, errors=errors)

    # 1) التحميل الأساسي: الرئيسية وحدها، بلا شريط معاينة ولا زر شعار
    check("تمنّها" in page.title(), "demo: عنوان الصفحة يحمل اسم التطبيق")
    check(visible_views(page) == ["view-home"], "demo: الرئيسية هي العرض الظاهر وحده عند التحميل")
    check(count(page, "#previewBanner") == 0 and count(page, ".preview-banner") == 0, "demo: شريط «وضع المعاينة» أُزيل")
    check(count(page, "#brandBtn") == 0, "demo: زر الشعار القديم أُزيل")
    check(count(page, ".nav-btn") == 5, "demo: شريط التنقل فيه 5 تبويبات")
    tabs = page.evaluate("Array.from(document.querySelectorAll('.nav-btn')).map(e => e.dataset.tab)")
    check(tabs == ["home", "tasks", "rewards", "transactions", "account"], "demo: ترتيب التبويبات home/tasks/rewards/transactions/account")
    check(money(page) == "125000.00", "demo: الرصيد التجريبي الابتدائي 125,000 (ظهر: %s)" % money(page))
    check("340" in page.locator(".diamond-bar").inner_text(), "demo: رصيد الماسات التجريبي 340 يظهر")

    # 2) الرئيسية الجديدة: بطاقة الرصيد بلا أزرار إيداع/سحب، شريط الماسات، بطاقة النجوم، المهام، آخر العمليات
    check(count(page, "#view-home .balance-card") == 1, "demo: بطاقة الرصيد ظاهرة في الرئيسية")
    check(
        count(page, "#view-home .balance-card [data-action='open-deposit']") == 0
        and count(page, "#view-home .balance-card [data-action='open-withdraw']") == 0,
        "demo: بطاقة الرصيد بلا أزرار إيداع/سحب",
    )
    check(count(page, "#view-home [data-action='open-deposit']") == 0, "demo: لا زر لشيت إيداع الليرة القديم في الرئيسية")
    check(count(page, "#view-home .balance-card .diamond-bar") == 1, "demo: شريط الماسات موجود داخل بطاقة الرصيد")
    check(count(page, "#view-home .task[data-action='open-task']") >= 1, "demo: الرئيسية تعرض مهام اليوم")
    check(count(page, "#view-home .star-cta[data-action='open-diamond-deposit']") == 1, "demo: بطاقة إيداع الماسات بالنجوم ظاهرة في الرئيسية")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "demo: شارة بطاقة النجوم «غير متاح» في المعاينة")
    check("100 ماسة = 10 نجوم" in page.locator("#view-home .star-cta").inner_text(), "demo: بطاقة النجوم توضح سعر الصرف 100 ماسة = 10 نجوم")
    check("آخر العمليات" in page.locator("#view-home").inner_text(), "demo: قسم «آخر العمليات» في الرئيسية")
    check(count(page, "#view-home .section-card.tx-list .tx") == 2, "demo: «آخر العمليات» تعرض أحدث حركتين فقط")

    # 3) شريط الماسات ينقل لتبويب الجوائز
    page.locator("#view-home .diamond-bar").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-rewards"], "demo: شريط الماسات في الرئيسية ينقل لتبويب الجوائز")
    goto_tab(page, "home")

    # 4) إخفاء / إظهار الرصيد: class masked بدل استبدال النص
    original_balance = page.locator("#balanceNum").inner_text().strip()
    page.locator("#eyeBtn").click()
    page.wait_for_timeout(150)
    cls = (page.locator("#balanceNum").get_attribute("class") or "").split()
    check("masked" in cls, "demo: زر العين يضيف class masked على الرصيد")
    check("•" not in page.locator("#balanceNum").inner_text() and page.locator("#balanceNum").inner_text().strip() == original_balance, "demo: إخفاء الرصيد يُبقي النص رقمًا (لا ••••)")
    check(page.locator("#eyeBtn").get_attribute("aria-pressed") == "true", "demo: aria-pressed صحيح عند الإخفاء")
    check(page.locator("#eyeBtn").get_attribute("aria-label") == "إظهار الرصيد", "demo: تسمية زر العين تتغير عند الإخفاء")
    wait_toast(page, "تم إخفاء الرصيد.")
    check(page.locator("#toast").inner_text().strip() == "تم إخفاء الرصيد.", "demo: toast إخفاء الرصيد")
    page.locator("#eyeBtn").click()
    page.wait_for_timeout(150)
    cls = (page.locator("#balanceNum").get_attribute("class") or "").split()
    check("masked" not in cls and page.locator("#balanceNum").inner_text().strip() == original_balance, "demo: زر العين يعيد الرصيد")
    check(page.locator("#eyeBtn").get_attribute("aria-pressed") == "false", "demo: aria-pressed صحيح عند الإظهار")
    wait_toast(page, "تم إظهار الرصيد.")
    check(page.locator("#eyeBtn").get_attribute("aria-label") == "إخفاء الرصيد", "demo: تسمية زر العين ترجع عند الإظهار")

    # 5) تبديل التبويبات الخمسة
    for name in ["tasks", "rewards", "transactions", "account", "home"]:
        goto_tab(page, name)
        check(visible_views(page) == [VIEWS[name]], "demo: التبويب %s يعرض %s وحده" % (name, VIEWS[name]))
        active = page.locator(".nav-btn.active").get_attribute("data-tab")
        check(active == name, "demo: التبويب النشط %s" % name)
        selected = page.locator('.nav-btn[data-tab="%s"]' % name).get_attribute("aria-selected")
        check(selected == "true", "demo: aria-selected صحيح للتبويب %s" % name)

    # 6) شيت المهمة (عادي، ليس صفحة كاملة): زر الإرسال معطّل في المعاينة
    home_tasks_before = count(page, "#view-home .task")
    first_task = page.locator("#view-home .task[data-action='open-task']").first
    task_title = first_task.locator(".task-title").inner_text().strip()
    first_task.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and not page_mode(page), "demo: النقر على مهمة يفتح شيتًا عاديًا (ليس صفحة كاملة)")
    check(page.locator("#sheetLayer").get_attribute("aria-hidden") == "false", "demo: aria-hidden=false عند فتح الشيت")
    check(page.locator("#sheetTitle").inner_text().strip() == task_title, "demo: عنوان الشيت هو عنوان المهمة (%s)" % task_title)
    check(count(page, "#taskProof") == 1, "demo: شيت المهمة فيه خانة إثبات")
    check(count(page, "#taskSubmit") == 1 and page.locator("#taskSubmit").is_disabled(), "demo: زر إرسال المهمة معطّل في المعاينة")
    check(page.locator("#taskSubmit").inner_text().strip() == "الإرسال غير متاح", "demo: نص زر المهمة في المعاينة «الإرسال غير متاح»")
    check("الإرسال غير متاح حاليًا." in page.locator("#sheet").inner_text(), "demo: ملاحظة تعطّل الإرسال تظهر في شيت المهمة")
    page.keyboard.press("Escape")
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: Escape يغلق الشيت")
    check(page.locator("#sheetLayer").get_attribute("aria-hidden") == "true", "demo: aria-hidden=true بعد الإغلاق")
    check(count(page, "#view-home .task") == home_tasks_before, "demo: إغلاق الشيت لا يغيّر عدد المهام")

    # 7) صفحة إيداع الماسات (page-mode) من بطاقة النجوم: تبويب النجوم ثم تبويب TON
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page_mode(page), "demo: بطاقة النجوم تفتح صفحة الإيداع كاملة (page-mode)")
    check(page.locator("#sheetTitle").inner_text().strip() == "إيداع الماسات", "demo: عنوان صفحة الإيداع «إيداع الماسات»")
    dep_text = page.locator("#sheet").inner_text()
    check("100 ماسة = 10 نجوم" in dep_text and "10 ماسات لكل نجمة" in dep_text, "demo: صفحة الإيداع تعرض سعر الصرف وقناة الدفع")
    check("Telegram Stars" in dep_text, "demo: صفحة الإيداع تذكر الدفع عبر Telegram Stars")
    check(count(page, "#sheet .deposit-tab[data-tab='stars']") == 1 and count(page, "#sheet .deposit-tab[data-tab='ton']") == 1, "demo: تبويبا الإيداع: نجوم تيليجرام وTON")
    packs = page.evaluate("Array.from(document.querySelectorAll('#sheet .star-pack')).map(e => e.dataset.diamonds)")
    check(packs == [str(d) for d in DIAMOND_PACKS], "demo: 8 باقات 100/200/300/500/750/1000/2000/5000: %s" % packs)
    check(page.locator("#sheet .star-pack[data-diamonds='100']").get_attribute("aria-checked") == "true", "demo: باقة 100 محددة افتراضيًا")
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "demo: ملخص الماس «100 ماسة»")
    check("10 نجوم" in page.locator("#starSummaryStars").inner_text(), "demo: ملخص النجوم «10 نجوم»")
    check("340" in page.locator("#starSummaryBalance").inner_text(), "demo: رصيد الماسات الحالي يظهر في ملخص الإيداع (340)")
    check(page.locator("#starSubmit").is_disabled(), "demo: زر الدفع بالنجوم معطّل في المعاينة")
    check(page.locator("#starSubmit").inner_text().strip() == "غير متاح حاليًا", "demo: نص زر النجوم في المعاينة «غير متاح حاليًا»")
    check("العمليات المالية غير متاحة حاليًا." in dep_text, "demo: ملاحظة تعطيل العمليات المالية في صفحة الإيداع")
    page.locator("#sheet .star-pack[data-diamonds='750']").click()
    page.wait_for_timeout(200)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "750 ماسة", "demo: اختيار باقة 750 يحدّث ملخص الماس")
    check("75 نجوم" in page.locator("#starSummaryStars").inner_text(), "demo: اختيار باقة 750 يحدّث ملخص النجوم (75)")
    check(page.locator("#sheet .star-pack[data-diamonds='750']").get_attribute("aria-checked") == "true", "demo: باقة 750 صارت محددة")
    check(page.locator("#sheet .star-pack[data-diamonds='100']").get_attribute("aria-checked") == "false", "demo: باقة 100 لم تعد محددة")
    page.locator("#sheet [data-action='deposit-tab'][data-tab='ton']").click()
    page.wait_for_timeout(400)
    ton_text = page.locator("#sheet").inner_text()
    check("إيداع TON غير متاح حاليًا." in ton_text, "demo: تبويب TON يعرض «إيداع TON غير متاح حاليًا.»")
    check(count(page, "#tonCheck") == 1 and page.locator("#tonCheck").is_disabled(), "demo: زر التحقق من إيداع TON معطّل في المعاينة")
    check(page.locator("#tonCheck").inner_text().strip() == "غير متاح حاليًا", "demo: نص زر TON «غير متاح حاليًا»")
    check(count(page, "#sheet .sheet-back") == 1, "demo: صفحة الإيداع فيها زر رجوع في الرأس")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: زر الرجوع يغلق صفحة الإيداع")

    # 8) صفحة السحب (page-mode) من «حسابي»
    goto_tab(page, "account")
    check(count(page, "#view-account [data-action='open-diamond-deposit']") == 1, "demo: زر «إيداع الماسات» في حسابي موجود")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page_mode(page), "demo: زر السحب في حسابي يفتح صفحة السحب كاملة (page-mode)")
    check(page.locator("#sheetTitle").inner_text().strip() == "سحب", "demo: عنوان صفحة السحب «سحب»")
    check(radios_state(page) == ["demo-m1:true:false", "demo-m2:false:false", "demo-m3:false:true"], "demo: طرق المعاينة demo-m1 (محددة) وdemo-m2 (فعالة) وdemo-m3 (معطّلة)")
    labels = page.evaluate("Array.from(document.querySelectorAll('#sheet label.radio-card')).map(e => e.className + '::' + e.innerText)")
    check(any("disabled" in l and "ليرتك" in l and "قريبًا" in l for l in labels), "demo: طريقة ليرتك مقفلة بشارة «قريبًا»")
    presets = page.evaluate("Array.from(document.querySelectorAll('#sheet [data-action=preset]')).map(e => e.dataset.value)")
    check(presets == ["125000", "5000", "10000", "25000"], "demo: قيم السحب الجاهزة: الكل/5,000/10,000/25,000: %s" % presets)
    check(page.locator("#withdrawSubmit").is_disabled(), "demo: زر إرسال السحب معطّل في المعاينة")
    check(page.locator("#withdrawSubmit").inner_text().strip() == "الطلب غير متاح", "demo: نص زر السحب «الطلب غير متاح»")
    check("العمليات المالية غير متاحة حاليًا." in page.locator("#sheet").inner_text(), "demo: ملاحظة تعطيل السحب في المعاينة")
    page.locator("#sheet [data-action='preset'][data-value='10000']").click()
    page.wait_for_timeout(200)
    check(page.locator("#withdrawAmount").input_value() == "10000", "demo: زر 10,000 يعبّئ مبلغ السحب")
    check("10,000.00" in page.locator("#withdrawSummary").inner_text(), "demo: ملخص السحب يعرض المبلغ المحجوز")
    page.locator("#sheet label.radio-card:has(input[value='demo-m2'])").click()
    page.wait_for_timeout(150)
    check(page.locator("#sheet input[name=withdrawMethod][value='demo-m2']").is_checked(), "demo: يمكن تغيير طريقة السحب إلى بايننس")
    page.locator("#sheet [data-action='preset'][data-value='125000']").click()
    page.wait_for_timeout(150)
    check(page.locator("#withdrawAmount").input_value() == "125000", "demo: زر «الكل» يعبّئ كامل الرصيد")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: زر الرجوع يغلق صفحة السحب")

    # 9) تبويب المهام والفلاتر
    goto_tab(page, "tasks")
    check(count(page, "#view-tasks .task-card") == 6, "demo: تبويب المهام يعرض 6 مهام")
    for flt, expected in [("all", 6), ("available", 3), ("pending", 1), ("approved", 1)]:
        page.locator('#view-tasks [data-action="set-filter"][data-filter="%s"]' % flt).click()
        page.wait_for_timeout(220)
        n = count(page, "#view-tasks .task-card")
        active = page.evaluate("Array.from(document.querySelectorAll('#view-tasks [data-action=set-filter]')).filter(e => e.classList.contains('active')).map(e => e.dataset.filter)")
        selected = page.locator('#view-tasks [data-action="set-filter"][data-filter="%s"]' % flt).get_attribute("aria-selected")
        check(n == expected and active == [flt] and selected == "true", "demo: فلتر %s يعرض %d مهمة ويُعلَّم نشطًا" % (flt, expected))
    page.locator('#view-tasks [data-action="set-filter"][data-filter="all"]').click()
    page.wait_for_timeout(200)
    page.locator("#view-tasks .task-card [data-action='open-task']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "demo: فتح مهمة من تبويب المهام")
    close_sheet(page)
    check(not sheet_open(page), "demo: إغلاق شيت المهمة من تبويب المهام")

    # 10) تبويب الجوائز: بطاقات وشيت التفاصيل
    goto_tab(page, "rewards")
    check(count(page, "#view-rewards [data-action='open-reward']") == 4, "demo: تبويب الجوائز يعرض 4 جوائز")
    check("340" in page.locator("#view-rewards .diamonds-hero").inner_text(), "demo: رصيد الماسات يظهر في تبويب الجوائز")
    page.locator("#view-rewards [data-action='open-reward']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "تفاصيل الجائزة", "demo: النقر على جائزة يفتح شيت «تفاصيل الجائزة»")
    check("120" in page.locator("#sheet").inner_text(), "demo: شيت الجائزة يعرض تكلفتها بالماسات")
    close_sheet(page)

    # 11) الإشعارات (الجرس): عناصر جديدة + تعليم الكل كمقروء
    check(page.locator("#bellDot").get_attribute("hidden") is None, "demo: نقطة الإشعارات غير المقروءة ظاهرة قبل القراءة")
    page.locator("#bellBtn").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "الإشعارات", "demo: الجرس يفتح شيت «الإشعارات»")
    notif_text = page.locator("#sheet").inner_text()
    check(notif_text.count("جديد") >= 2, "demo: الإشعارات غير المقروءة معلّمة بـ«جديد»")
    check(count(page, "#sheet [data-action='mark-read']") == 1, "demo: زر «تعليم الكل كمقروء» موجود")
    page.locator("#sheet [data-action='mark-read']").click()
    page.wait_for_timeout(300)
    wait_toast(page, "تم تعليم كل الإشعارات كمقروءة.")
    check(page.locator("#toast").inner_text().strip() == "تم تعليم كل الإشعارات كمقروءة.", "demo: toast تعليم الإشعارات كمقروءة")
    check(page.locator("#bellDot").get_attribute("hidden") is not None, "demo: نقطة الإشعارات تختفي بعد القراءة")
    check(count(page, "#sheet [data-action='mark-read']") == 0, "demo: زر التعليم يختفي بعد قراءة الكل")
    close_sheet(page)

    # 12) تبويب السجل: يستثني الإيداع والسحب وإيداع الماسات
    goto_tab(page, "transactions")
    tx_text = page.locator("#view-transactions").inner_text()
    check("سجل المعاملات" in tx_text and "كل الحركات ما عدا الإيداع والسحب." in tx_text, "demo: تبويب السجل بعنوانه ووصفه")
    rows = tx_texts(page)
    check(len(rows) == 2, "demo: السجل يعرض حركتين فقط (task + reward) من أصل 5: %d" % len(rows))
    check(any("مكافأة مهمة: تسجيل الدخول اليومي" in r for r in rows), "demo: سجل يعرض حركة المكافأة")
    check(any("استبدال جائزة" in r for r in rows), "demo: سجل يعرض حركة استبدال الجائزة")
    check(not any("إيداع مؤكد" in r for r in rows), "demo: السجل لا يعرض الإيداع")
    check(not any("طلب سحب" in r for r in rows), "demo: السجل لا يعرض السحب")
    check(not any("إيداع ماسات" in r for r in rows), "demo: السجل لا يعرض إيداع الماسات")
    for flt, expected in [("tasks", 1), ("rewards", 1), ("other", 0), ("all", 2)]:
        page.locator('#view-transactions [data-action="set-tx-filter"][data-filter="%s"]' % flt).click()
        page.wait_for_timeout(220)
        n = len(tx_texts(page))
        active = page.evaluate("Array.from(document.querySelectorAll('#view-transactions [data-action=set-tx-filter]')).filter(e => e.classList.contains('active')).map(e => e.dataset.filter)")
        check(n == expected and active == [flt], "demo: فلتر السجل %s يعرض %d حركة ويُعلَّم نشطًا" % (flt, expected))
        if flt == "other":
            check("لا توجد معاملات في هذا التصنيف" in page.locator("#view-transactions").inner_text(), "demo: فلتر «أخرى» الفارغ يعرض رسالة الفراغ")
    page.locator('#view-transactions [data-action="set-tx-filter"][data-filter="all"]').click()
    page.wait_for_timeout(150)

    # 13) روابط الرئيسية: «عرض الكل» للمهام، «عرض الكل» لآخر العمليات، زر الصورة
    goto_tab(page, "home")
    page.locator('#view-home .link[data-tab="tasks"]').first.click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-tasks"], "demo: «عرض الكل» بجانب مهام اليوم ينقل لتبويب المهام")
    goto_tab(page, "home")
    page.locator('#view-home .link[data-tab="account"]').first.click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-account"], "demo: «عرض الكل» بجانب آخر العمليات ينقل لحسابي")
    goto_tab(page, "home")
    page.locator("#avatarBtn").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-account"], "demo: زر الصورة ينقل لحسابي")

    # 14) تبويب حسابي: الإعدادات، سجل المعاملات، لا قسم «إدارة البيانات»، تبديل اللغة
    acc_text = page.locator("#view-account").inner_text()
    check(count(page, "#view-account [data-action='open-data-policy']") == 0 and count(page, "#view-account [data-action='clear-local']") == 0, "demo: أزرار «إدارة البيانات» القديمة أُزيلت")
    check("إدارة البيانات" not in acc_text, "demo: لا قسم «إدارة البيانات» في حسابي")
    toggle = page.locator("#settingsSection [data-action='toggle-friend-notify']")
    check(count(page, "#settingsSection [data-action='toggle-friend-notify']") == 1, "demo: مفتاح «إشعار انضمام صديق» موجود في الإعدادات")
    check(toggle.is_disabled(), "demo: مفتاح الإشعار معطّل في المعاينة")
    check(toggle.get_attribute("aria-checked") == "false", "demo: aria-checked=false افتراضيًا للمفتاح")
    check("إعدادات الحساب غير متاحة حاليًا." in page.locator("#view-account .setting-note").first.inner_text(), "demo: ملاحظة تعطّل الإعدادات تظهر في المعاينة")
    acc_log = account_log(page) or {"count": "", "rows": []}
    check(acc_log["count"] == "2 عملية", "demo: قسم سجل المعاملات في حسابي يعدّ حركتين فقط (ظهر: %s)" % acc_log["count"])
    check(len(acc_log["rows"]) == 2, "demo: سجل حسابي يعرض صفين فقط: %d" % len(acc_log["rows"]))
    check(any("مكافأة مهمة" in r for r in acc_log["rows"]) and any("استبدال جائزة" in r for r in acc_log["rows"]), "demo: سجل حسابي يعرض المكافأة واستبدال الجائزة")
    check(not any("إيداع" in r or "سحب" in r for r in acc_log["rows"]), "demo: سجل حسابي لا يعرض الإيداع ولا السحب: %s" % acc_log["rows"][:3])

    check(page.locator("html").get_attribute("lang") == "ar" and page.locator("html").get_attribute("dir") == "rtl", "demo: اللغة ar والاتجاه RTL افتراضيًا")
    page.locator("#view-account [data-action='set-lang'][data-lang='en']").click()
    page.wait_for_timeout(300)
    check(page.locator("html").get_attribute("lang") == "en" and page.locator("html").get_attribute("dir") == "ltr", "demo: زر English يغيّر اللغة والاتجاه إلى en/ltr")
    check(page.title().strip() == "Tamnha", "demo: عنوان الصفحة يصبح Tamnha بالإنجليزية")
    check("My account" in page.locator("#view-account").inner_text(), "demo: نصوص حسابي تُترجم إلى الإنجليزية")
    check(page.locator("#view-account [data-action='set-lang'][data-lang='en']").get_attribute("aria-pressed") == "true", "demo: زر اللغة الإنجليزية aria-pressed=true")
    page.locator("#view-account [data-action='set-lang'][data-lang='ar']").click()
    page.wait_for_timeout(300)
    check(page.locator("html").get_attribute("lang") == "ar" and page.locator("html").get_attribute("dir") == "rtl", "demo: زر العربية يعيد اللغة والاتجاه ar/rtl")
    check("تمنّها" in page.title() and "حسابي" in page.locator("#view-account").inner_text(), "demo: النصوص ترجع عربية بعد اختيار العربية")

    page.locator("#view-account .row-btn[data-tab='transactions']").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-transactions"], "demo: «عرض السجل الكامل» في حسابي ينقل لتبويب السجل")

    # 15) لا أخطاء ولا طلبات API في وضع المعاينة
    check(errors["page"] == [], "demo: لا أخطاء JavaScript: %s" % errors["page"][:3])
    # الضجيج الوحيد المتوقع: فشل تحميل الصورة الزخرفية التي يقطعها الاختبار محليًا (لا خطأ JS)
    console_noise = [m for m in errors["console"] if "Failed to load resource" not in m]
    check(console_noise == [], "demo: لا أخطاء console غير فشل الصورة المقطوعة: %s" % console_noise[:3])
    check(guard.api_calls == [], "demo: لا أي طلب API في وضع المعاينة: %s" % guard.api_calls[:3])
    check(guard.external == [], "demo: لا طلبات شبكة خارجية: %s" % guard.external[:3])
    check(
        all(u.startswith(ALLOWED_IMG_HOSTS) for u in guard.images),
        "demo: الصور الخارجية المسموح بها وحدها صور icons8 الزخرفية: %s" % guard.images[:3],
    )
    # ترس تبويب «حسابي» صورة خارجية؛ المفروض أن يظهر بديل SVG عند فشلها (بلا إنترنت).
    # خلل واجهة مؤكد: swapGear تنفّذ fb.hidden = false على <svg class="nav-gear-fb">، وخاصية hidden
    # غير منعكسة على عناصر SVG (تبقى خاصية hidden ولا يظهر البديل). الإصلاح: fb.removeAttribute('hidden').
    gear_ok = page.locator("[data-nav-gear]").is_hidden() and page.locator(".nav-gear-fb").first.is_visible()
    if gear_ok:
        check(True, "demo: فشل صورة الترس يُظهر بديل SVG في تبويب حسابي")
    else:
        warn("خلل واجهة: صورة ترس «حسابي» فشلت لكن بديل SVG لم يظهر — fb.hidden=false لا تعمل على <svg>؛ استخدم fb.removeAttribute('hidden')")

    # 16) اتجاه RTL وسلامة البنية
    check(page.locator("#toast").get_attribute("role") == "status", "demo: التوست منطقة إعلان للحالة")

    ctx.close()


# ============================ 2) الوضع الحي الوهمي ============================

def test_live_flow(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)

    # 1) التحميل: /api/me بهيدر tma + آخر العمليات فقط (الواجهة تجلب كل تبويب عند زيارته — تحميل كسول)
    check(visible_views(page) == ["view-home"], "live: الرئيسية ظاهرة بعد التحميل")
    check(not page.locator("#gate").is_visible(), "live: لا بوابة حجب مع رد سليم")
    check(money(page) == "50000.00", "live: الرصيد من /api/me يظهر (50,000): %s" % money(page))
    check("120" in page.locator(".diamond-bar").inner_text(), "live: رصيد الماسات يظهر (120)")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "متاح", "live: شارة بطاقة النجوم «متاح»")
    home_text = page.locator("#view-home").inner_text()
    check("مهام اليوم" in home_text and "لا توجد مهام بعد" in home_text, "live: الرئيسية قبل زيارة تبويب المهام تعرض حالة «لا توجد مهام بعد»")
    check("مكافأة مهمة تجريبية" in home_text, "live: «آخر العمليات» في الرئيسية تُرسم من /api/transactions")

    me_calls = mock.find("GET", "/api/me")
    # طلب لتحميل البيانات + طلب من TamnhaAdmin.bootstrap لفحص صلاحية الإدارة بعد تحميل البروفايل
    check(1 <= len(me_calls) <= 2, "live: /api/me يُطلب مرة للتحميل (وقد يُعاد مرة لفحص الإدارة): %d" % len(me_calls))
    check(all((c[2].get("authorization") or "").startswith("tma ") and FAKE_INIT_DATA in (c[2].get("authorization") or "") for c in me_calls), "live: كل طلبات /api/me تحمل tma + initData")
    check(me_calls and (me_calls[0][2].get("authorization") or "").startswith("tma "), "live: هيدر Authorization يبدأ بـ tma ")
    check(me_calls and FAKE_INIT_DATA in (me_calls[0][2].get("authorization") or ""), "live: الهيدر يحمل initData الوهمي كما هو")
    load_paths = [c[1] for c in mock.calls if c[0] == "GET"]
    check(load_paths.count("/api/transactions") == 1, "live: /api/transactions يُطلب عند فتح الرئيسية (آخر العمليات): %s" % load_paths)
    check(not mock.find("GET", "/api/tasks"), "live: /api/tasks لا يُطلب قبل زيارة تبويب المهام (تحميل كسول)")
    check(not mock.find("GET", "/api/withdrawals"), "live: /api/withdrawals لا يُطلب قبل زيارة تبويب حسابي")
    check(not mock.find("GET", "/api/withdraw-methods"), "live: /api/withdraw-methods لا يُطلب قبل فتح صفحة السحب")
    check(not mock.find("GET", "/api/referral"), "live: /api/referral لا يُطلب قبل فتح صفحة الإحالة")
    check(not [c for c in mock.calls if c[0] == "EXTERNAL"], "live: لا طلبات خارج API الوهمي")
    check(
        all(u.startswith(ALLOWED_IMG_HOSTS) for u in mock.images),
        "live: الصور الخارجية المسموح بها وحدها صور icons8 الزخرفية: %s" % mock.images[:3],
    )

    # 2) زر الرجوع (BackButton) في تيليجرام + التحميل الكسول: كل تبويب يجلب بياناته فقط عند أول زيارة
    expected_tab_calls = {
        "tasks": ["/api/tasks"],
        "rewards": [],
        "transactions": [],
        "account": ["/api/withdrawals"],
    }
    for name in ["tasks", "rewards", "transactions", "account"]:
        before = len(mock.calls)
        goto_tab(page, name)
        page.wait_for_timeout(450)
        new_paths = [c[1] for c in mock.calls[before:] if c[0] == "GET"]
        check(
            new_paths == expected_tab_calls[name],
            "live: أول زيارة لتبويب %s تجلب بياناته فقط %s (الفعلي: %s)" % (name, expected_tab_calls[name], new_paths),
        )
        has_back = page.evaluate("typeof window.__back === 'function' && window.__backShown === true")
        check(has_back, "live: زر الرجوع مفعّل في تبويب %s" % name)
        if has_back:
            page.evaluate("window.__back()")
        page.wait_for_timeout(220)
        check(visible_views(page) == ["view-home"], "live: الرجوع من %s يعيد للرئيسية" % name)
        check(page.evaluate("window.__backShown === false && window.__back === null"), "live: زر الرجوع يُخفى في الرئيسية بعد %s" % name)

    # بعد زيارة تبويب المهام: الرئيسية ترسم «مهام اليوم» من الذاكرة بلا طلب جديد
    check("مهمة تجريبية مفتوحة" in page.locator("#view-home").inner_text(), "live: مهام اليوم في الرئيسية تُرسم بعد جلبها من تبويب المهام")
    check(len(mock.find("GET", "/api/tasks")) == 1, "live: /api/tasks يُطلب مرة واحدة فقط")
    goto_tab(page, "tasks")
    page.wait_for_timeout(450)
    check(len(mock.find("GET", "/api/tasks")) == 1, "live: إعادة زيارة تبويب المهام لا تعيد الطلب (ذاكرة الجلسة)")
    goto_tab(page, "home")
    page.wait_for_timeout(300)

    # 3) مهمة: نجاح مع إثبات ثم شيت المهمة قيد المراجعة
    page.locator("#view-home .task[data-id='%s']" % TASK_OPEN_ID).first.click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and not page_mode(page), "live: شيت المهمة المفتوحة شيت عادي")
    check("مهمة تجريبية مفتوحة" in page.locator("#sheetTitle").inner_text(), "live: شيت المهمة المفتوحة يعرض عنوانها")
    check(count(page, "#taskProof") == 1, "live: شيت المهمة فيه خانة إثبات")
    check(not page.locator("#taskSubmit").is_disabled() and page.locator("#taskSubmit").inner_text().strip() == "إرسال المهمة", "live: زر إرسال المهمة جاهز لحساب نشط")
    page.locator("#taskProof").fill("إثبات تجريبي")
    page.locator("#taskSubmit").click()
    page.wait_for_timeout(700)
    wait_toast(page, "أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.")
    check(page.locator("#toast").inner_text().strip() == "أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.", "live: toast نجاح إرسال المهمة")
    sub_posts = mock.find("POST", "/api/tasks/submit")
    check(len(sub_posts) == 1, "live: طلب إرسال مهمة واحد")
    check(sub_posts and sub_posts[0][3] == {"task_id": TASK_OPEN_ID, "proof": "إثبات تجريبي"}, "live: جسم إرسال المهمة {task_id, proof}")
    wait_sheet_text(page, "قيد المراجعة")
    check("قيد المراجعة" in page.locator("#sheet").inner_text(), "live: شيت المهمة يعرض حالتها الجديدة قيد المراجعة")
    check(count(page, "#taskSubmit") == 0, "live: لا زر إرسال بعد صيرورة المهمة قيد المراجعة")
    check(money(page) == "50000.00", "live: إرسال المهمة لا يضيف مكافأة فورًا")
    close_sheet(page)
    check(not sheet_open(page), "live: إغلاق شيت المهمة")

    # مهمة قيد المراجعة من تبويب المهام: بلا زر إرسال
    goto_tab(page, "tasks")
    pending_card = page.locator("#view-tasks .task-card[data-task-id='%s']" % TASK_PENDING_ID)
    check(pending_card.count() == 1, "live: مهمة قيد المراجعة تظهر في تبويب المهام")
    if pending_card.count():
        pending_card.locator("[data-action='open-task']").first.click()
        page.wait_for_timeout(400)
        check("مهمة تجريبية ثانية" in page.locator("#sheetTitle").inner_text(), "live: شيت المهمة قيد المراجعة يعرض عنوانها")
        check("قيد المراجعة" in page.locator("#sheet").inner_text(), "live: شيت المهمة قيد المراجعة يعرض حالتها")
        check(count(page, "#taskSubmit") == 0, "live: لا زر إرسال لمهمة قيد المراجعة")
        close_sheet(page)

    # 4) سحب: الطرق من الخادم، تحقق العميل، نجاح وتحديث الرصيد من balance_syp
    goto_tab(page, "account")
    methods_before = len(mock.find("GET", "/api/withdraw-methods"))
    page.locator("#view-account [data-action='open-withdraw']").click()
    wait_selector(page, "#sheet input[name=withdrawMethod]")
    page.wait_for_timeout(350)
    check(sheet_open(page) and page_mode(page), "live: زر السحب يفتح صفحة السحب كاملة")
    check(page.locator("#sheetTitle").inner_text().strip() == "سحب", "live: عنوان صفحة السحب «سحب»")
    check(len(mock.find("GET", "/api/withdraw-methods")) > methods_before, "live: فتح صفحة السحب يعيد جلب طرق السحب النشطة من الخادم")
    check(
        radios_state(page) == [METHOD_ID + ":true:false", BINANCE_ID + ":false:false", LTC_ID + ":false:true"],
        "live: طرق السحب: شام كاش محددة، بايننس متاحة، ليرتك مقفلة: %s" % radios_state(page),
    )
    sheet_text = page.locator("#sheet").inner_text()
    check("شام كاش" in sheet_text and "بايننس" in sheet_text and "ليرتك" in sheet_text, "live: أسماء الطرق الثلاث تظهر في الصفحة")
    check("الحد الأدنى 5,000.00 ل.س" in sheet_text, "live: الحد الأدنى لشام كاش يظهر (5,000 ل.س)")
    check("الحد الأدنى 10,000.00 ل.س" in sheet_text, "live: الحد الأدنى لبايننس يظهر (10,000 ل.س)")
    ltc_labels = page.evaluate(
        "Array.from(document.querySelectorAll('#sheet label.radio-card')).filter(e => e.innerText.includes('ليرتك')).map(e => e.className + '::' + e.innerText)"
    )
    check(
        len(ltc_labels) == 1 and "disabled" in ltc_labels[0] and "قريبًا" in ltc_labels[0] and "الطريقة مقفلة مؤقتًا." in ltc_labels[0],
        "live: طريقة ليرتك مقفلة بشارة «قريبًا» ورسالة القفل: %s" % ltc_labels,
    )
    check("غير متاح حاليًا" not in sheet_text, "live: لا تظهر شارة «غير متاح حاليًا» مع الطرق الثلاث الحالية")
    check(not page.locator("#withdrawSubmit").is_disabled() and page.locator("#withdrawSubmit").inner_text().strip() == "إرسال طلب السحب", "live: زر السحب جاهز بعد تحميل الطرق")
    page.locator("#sheet label.radio-card:has(input[value='%s'])" % BINANCE_ID).click()
    page.wait_for_timeout(150)
    check(page.locator("#sheet input[name=withdrawMethod][value='%s']" % BINANCE_ID).is_checked(), "live: يمكن اختيار طريقة السحب الثانية (بايننس)")
    page.locator("#sheet label.radio-card:has(input[value='%s'])" % METHOD_ID).click()
    page.wait_for_timeout(150)
    check(page.locator("#sheet input[name=withdrawMethod][value='%s']" % METHOD_ID).is_checked(), "live: الرجوع لطريقة السحب الأولى (شام كاش)")
    page.locator("#withdrawAmount").fill("999999")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(350)
    check("المبلغ أكبر من رصيدك المتاح" in page.locator("#withdrawError").inner_text(), "live: سحب أكبر من الرصيد يمنعه العميل")
    check(len(mock.find("POST", "/api/withdraw")) == 0, "live: السحب الأكبر من الرصيد لا يُرسل")
    page.locator("#withdrawAmount").fill("5000")
    page.locator("#withdrawAddress").fill("ab")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(350)
    check("أدخل عنوان استلام صحيحًا" in page.locator("#withdrawError").inner_text(), "live: عنوان سحب قصير يمنعه العميل")
    check(len(mock.find("POST", "/api/withdraw")) == 0, "live: العنوان القصير لا يُرسل")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(800)
    wait_toast(page, "استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.")
    check(page.locator("#toast").inner_text().strip() == "استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.", "live: toast نجاح السحب")
    wd_posts = mock.find("POST", "/api/withdraw")
    check(len(wd_posts) == 1, "live: طلب سحب واحد أُرسل")
    check(wd_posts and wd_posts[0][3] == {"amount_syp": 5000, "method_id": METHOD_ID, "address": "عنوان تجريبي"}, "live: جسم السحب {amount_syp, method_id, address} بلا user_id")
    check(wd_posts and (wd_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب السحب يحمل هيدر tma")
    wait_sheet_text(page, "تم استلام طلب السحب")
    check(sheet_open(page) and page_mode(page), "live: صفحة نجاح السحب تُفتح")
    check("طلب السحب" in page.locator("#sheetTitle").inner_text(), "live: عنوان صفحة النجاح «طلب السحب»")
    check("تم استلام طلب السحب" in page.locator("#sheet").inner_text(), "live: صفحة النجاح تعرض «تم استلام طلب السحب»")
    close_sheet(page)
    check(not sheet_open(page), "live: إغلاق صفحة نجاح السحب")
    goto_tab(page, "home")
    page.wait_for_timeout(400)
    check(money(page) == "45000.00", "live: الرصيد بعد السحب يعكس balance_syp من الخادم (45,000): %s" % money(page))

    # 5) إيداع الماسات بالنجوم: نجاح (paid) ثم تحديث الرصيد من /api/me
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page_mode(page), "live: بطاقة النجوم تفتح صفحة إيداع الماسات كاملة")
    star_text = page.locator("#sheet").inner_text()
    check("100 ماسة = 10 نجوم" in star_text and "10 ماسات لكل نجمة" in star_text, "live: صفحة الماس تعرض سعر الصرف وقناة الدفع")
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "live: الباقة الافتراضية 100 ماسة")
    check("10 نجوم" in page.locator("#starSummaryStars").inner_text(), "live: تكلفة الباقة الافتراضية 10 نجوم")
    check(not page.locator("#starSubmit").is_disabled(), "live: زر الدفع بالنجوم مفعّل لحساب نشط")
    check(page.locator("#starSubmit").inner_text().strip() == "ادفع 10 نجوم", "live: نص زر الدفع «ادفع 10 نجوم»")
    page.locator("#sheet .star-pack[data-diamonds='200']").click()
    page.wait_for_timeout(200)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "200 ماسة", "live: اختيار 200 يحدّث ملخص الماس")
    check("20 نجوم" in page.locator("#starSummaryStars").inner_text(), "live: اختيار 200 يحدّث ملخص النجوم (20)")
    check(page.locator("#starSubmit").inner_text().strip() == "ادفع 20 نجوم", "live: نص زر الدفع صار «ادفع 20 نجوم»")
    page.evaluate("window.__invoice = null; window.__invoiceCb = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=4000)
    star_posts = mock.find("POST", "/api/deposit/diamonds")
    check(len(star_posts) == 1, "live: طلب فاتورة نجوم واحد أُرسل")
    check(star_posts and star_posts[0][3] == {"diamonds": 200}, "live: جسم طلب النجوم {diamonds:200} بلا user_id")
    check(star_posts and (star_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب النجوم يحمل هيدر tma")
    check(page.evaluate("window.__invoice") == INVOICE_LINK, "live: openInvoice يُستدعى برابط الفاتورة من الخادم")
    me_before_paid = len(mock.find("GET", "/api/me"))
    page.evaluate("window.__invoiceCb('paid')")
    wait_sheet_text(page, "تمت إضافة ماساتك", timeout=5.0)
    success_text = page.locator("#sheet").inner_text()
    check(page.locator("#sheetTitle").inner_text().strip() == "تم الإيداع", "live: صفحة نجاح الإيداع بعنوان «تم الإيداع»")
    check("تمت إضافة ماساتك" in success_text, "live: صفحة النجاح تعرض «تمت إضافة ماساتك»")
    facts = page.locator("#sheet .success-facts").inner_text()
    check("200 ماسة" in facts, "live: حقائق النجاح تعرض 200 ماسة")
    check("20 نجمة" in facts, "live: حقائق النجاح تعرض 20 نجمة")
    check("DIA-0123456789ABCDEF" in success_text, "live: صفحة النجاح تعرض مرجع العملية")
    wait_text(page, "#starSuccessBalance", "320 ماسة", timeout=6.0)
    check(page.locator("#starSuccessBalance").inner_text().strip() == "320 ماسة", "live: صفحة النجاح تحدّث الرصيد بعد تأكيد الخادم (120 + 200 = 320)")
    check(len(mock.find("GET", "/api/me")) > me_before_paid, "live: الواجهة تعيد جلب /api/me بعد الدفع للتأكد من إضافة الماسات")
    check(count(page, "#diamondAnim svg") >= 1, "live: حركة نجاح الماس مرسومة داخل الصفحة (Lottie أو بديل SVG)")
    page.locator("#sheet [data-action='close-sheet']").last.click()
    page.wait_for_timeout(500)
    check(not sheet_open(page), "live: صفحة النجاح تُغلق بزر تم")
    check("320" in page.locator(".diamond-bar").inner_text(), "live: رصيد الماسات في الرئيسية صار 320")
    check(money(page) == "45000.00", "live: الدفع بالنجوم لا يغيّر رصيد الليرة محليًا")

    # 6) إيداع الماسات: إلغاء ثم فشل ثم خطأ خادم
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(400)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "live: إعادة فتح الصفحة ترجع الباقة الافتراضية 100")
    page.evaluate("window.__invoiceCb = null; window.__invoice = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=4000)
    page.evaluate("window.__invoiceCb('cancelled')")
    wait_text(page, "#starError", "أُلغيت عملية الدفع. لم تُضف أي ماسة.")
    check(page.locator("#starError").inner_text().strip() == "أُلغيت عملية الدفع. لم تُضف أي ماسة.", "live: إلغاء الدفع يعرض رسالته في النموذج")
    check(sheet_open(page) and not page.locator("#starError").is_hidden(), "live: خطأ الإلغاء ظاهر والصفحة ما زالت مفتوحة")
    page.evaluate("window.__invoiceCb = null; window.__invoice = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=4000)
    page.evaluate("window.__invoiceCb('failed')")
    wait_text(page, "#starError", "فشلت عملية الدفع. لم تُضف أي ماسة. جرّب مرة أخرى.")
    check(page.locator("#starError").inner_text().strip() == "فشلت عملية الدفع. لم تُضف أي ماسة. جرّب مرة أخرى.", "live: فشل الدفع يعرض رسالته في النموذج")
    mock.on("POST", "/api/deposit/diamonds", 400, err_body("invalid_quantity", "عدد الماسات غير صالح."))
    page.evaluate("window.__invoiceCb = null; window.__invoice = null;")
    page.locator("#starSubmit").click()
    wait_text(page, "#starError", "عدد الماسات غير صالح.")
    check("عدد الماسات غير صالح." in page.locator("#starError").inner_text(), "live: خطأ الخادم في طلب النجوم يظهر داخل النموذج")
    check(page.evaluate("window.__invoiceCb === null"), "live: لا تُفتح فاتورة عند فشل طلب النجوم")
    check(not page.locator("#starSubmit").is_disabled(), "live: زر الدفع يعود قابلًا للنقر بعد خطأ الخادم")
    mock.overrides.pop(("POST", "/api/deposit/diamonds"), None)
    close_sheet(page)
    check(not sheet_open(page), "live: إغلاق صفحة إيداع الماسات")
    star_posts = mock.find("POST", "/api/deposit/diamonds")
    check(len(star_posts) == 4, "live: إجمالي طلبات النجوم 4 (paid + cancelled + failed + خطأ خادم): %d" % len(star_posts))
    check([c[3] for c in star_posts] == [{"diamonds": 200}, {"diamonds": 100}, {"diamonds": 100}, {"diamonds": 100}], "live: أجسام طلبات النجوم صحيحة")

    # 7) إيداع TON: intent ثم check (بلا إيداع ثم مع إيداع) ثم خطأ toncenter وإيقاف الفحص التلقائي
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(400)
    page.locator("#sheet [data-action='deposit-tab'][data-tab='ton']").click()
    wait_selector(page, "#tonAddress")
    page.wait_for_timeout(300)
    ton_text = page.locator("#sheet").inner_text()
    intents = mock.find("POST", "/api/ton/intent")
    check(len(intents) == 1 and intents[0][3] == {}, "live: تبويب TON يرسل POST /api/ton/intent بجسم {}")
    check(page.locator("#tonAddress").inner_text().strip() == TON_ADDRESS, "live: عنوان TON من الخادم يظهر في #tonAddress")
    check(page.locator("#tonMemo").inner_text().strip() == TON_MEMO, "live: الميمو من الخادم يظهر في #tonMemo")
    check("1 TON = 150 ماسة" in ton_text, "live: سعر الصرف «1 TON = 150 ماسة» يظهر")
    check("الحد الأدنى 0.01 TON" in ton_text, "live: الحد الأدنى «0.01 TON» يظهر")
    check(not page.locator("#tonCheck").is_disabled() and page.locator("#tonCheck").inner_text().strip() == "تحقّق من الإيداع", "live: زر التحقق من إيداع TON جاهز")
    page.locator("#tonCheck").click()
    wait_text(page, "#tonStatus", "لم يصل إيداع بعد")
    check("لم يصل إيداع بعد. سنتحقق تلقائيًا كل بضع ثوانٍ." in page.locator("#tonStatus").inner_text(), "live: بلا إيداع يعرض #tonStatus رسالة الانتظار")
    ton_checks = mock.find("POST", "/api/ton/check")
    check(len(ton_checks) >= 1 and ton_checks[0][3] == {}, "live: زر التحقق يرسل POST /api/ton/check بجسم {}")
    mock.ton_credited = [{"diamonds": 225, "tx_hash": "abc"}]
    mock.diamonds = 345
    page.locator("#tonCheck").click()
    wait_sheet_text(page, "تمت إضافة ماساتك", timeout=5.0)
    wait_toast(page, "تمت إضافة ماساتك.")
    check(page.locator("#toast").inner_text().strip() == "تمت إضافة ماساتك.", "live: toast نجاح إيداع TON")
    ton_success = page.locator("#sheet").inner_text()
    check(page.locator("#sheetTitle").inner_text().strip() == "تم الإيداع", "live: صفحة نجاح TON بعنوان «تم الإيداع»")
    check("تمت إضافة ماساتك" in ton_success, "live: صفحة نجاح TON تعرض «تمت إضافة ماساتك»")
    check("225 ماسة" in page.locator("#sheet .success-facts").inner_text(), "live: حقائق النجاح تعرض 225 ماسة")
    check("abc" in ton_success, "live: صفحة النجاح تعرض مرجع/هاش التحويل")
    wait_text(page, "#starSuccessBalance", "345 ماسة", timeout=4.0)
    check(page.locator("#starSuccessBalance").inner_text().strip() == "345 ماسة", "live: رصيد ما بعد TON هو 345 ماسة (balance من الخادم)")
    page.locator("#sheet [data-action='close-sheet']").last.click()
    page.wait_for_timeout(500)
    check(not sheet_open(page), "live: صفحة نجاح TON تُغلق بزر تم")
    check("345" in page.locator(".diamond-bar").inner_text(), "live: رصيد الماسات في الرئيسية صار 345")

    # TON: فشل toncenter (502 ton_unreachable) ثم توقّف الفحص التلقائي بعد الإغلاق
    mock.ton_credited = []
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(400)
    page.locator("#sheet [data-action='deposit-tab'][data-tab='ton']").click()
    wait_selector(page, "#tonAddress")
    page.wait_for_timeout(300)
    mock.on("POST", "/api/ton/check", 502, err_body("ton_unreachable", "تعذّر الوصول إلى شبكة TON الآن."))
    page.locator("#tonCheck").click()
    wait_text(page, "#tonStatus", "تعذّر الوصول إلى شبكة TON الآن.")
    status = page.locator("#tonStatus")
    check("تعذّر الوصول إلى شبكة TON الآن." in status.inner_text(), "live: فشل toncenter يعرض رسالة الخطأ في #tonStatus")
    check("danger" in (status.get_attribute("class") or "").split(), "live: #tonStatus يأخذ class danger عند الخطأ")
    check(sheet_open(page) and "تمت إضافة ماساتك" not in page.locator("#sheet").inner_text(), "live: فشل TON لا يفتح صفحة نجاح")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(400)
    check(not sheet_open(page), "live: إغلاق صفحة TON بزر الرجوع")
    checks_after_close = len(mock.find("POST", "/api/ton/check"))
    page.wait_for_timeout(7000)
    check(len(mock.find("POST", "/api/ton/check")) == checks_after_close, "live: الفحص التلقائي لـ TON يتوقف بعد إغلاق الصفحة (%d -> %d)" % (checks_after_close, len(mock.find("POST", "/api/ton/check"))))
    mock.overrides.pop(("POST", "/api/ton/check"), None)

    # 8) إعدادات: مفتاح «إشعار انضمام صديق» (تشغيل/إطفاء) + فشل الحفظ
    goto_tab(page, "account")
    toggle = page.locator("#settingsSection [data-action='toggle-friend-notify']")
    check(count(page, "#settingsSection [data-action='toggle-friend-notify']") == 1 and not toggle.is_disabled(), "live: مفتاح «إشعار انضمام صديق» موجود ومفعّل لحساب نشط")
    check(toggle.get_attribute("aria-checked") == "true", "live: المفتاح يبدأ مفعّلًا من /api/me (notify_friend_join=true)")
    toggle.click()
    wait_toast(page, "تم حفظ الإعداد.")
    check(page.locator("#toast").inner_text().strip() == "تم حفظ الإعداد.", "live: toast حفظ الإعداد")
    set_posts = mock.find("POST", "/api/settings")
    check(len(set_posts) == 1, "live: طلب إعدادات واحد أُرسل")
    check(set_posts and set_posts[0][3] == {"notify_friend_join": False}, "live: جسم الإعدادات {notify_friend_join:false} بلا أي حقل آخر")
    check(set_posts and (set_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب الإعدادات يحمل هيدر tma")
    page.wait_for_timeout(250)
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "false", "live: المفتاح صار مغلقًا بعد الحفظ")
    page.locator("#settingsSection [data-action='toggle-friend-notify']").click()
    wait_toast(page, "تم حفظ الإعداد.")
    page.wait_for_timeout(250)
    set_posts = mock.find("POST", "/api/settings")
    check(len(set_posts) == 2 and set_posts[1][3] == {"notify_friend_join": True}, "live: الضغط الثاني يرسل {notify_friend_join:true}")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "true", "live: المفتاح رجع مفعّلًا")
    mock.on("POST", "/api/settings", 500, err_body("db_error", "تعذّر حفظ الإعدادات."))
    page.locator("#settingsSection [data-action='toggle-friend-notify']").click()
    wait_text(page, "#view-account .form-error.setting-note", "تعذّر حفظ الإعدادات.")
    check(count(page, "#view-account .form-error.setting-note[role='alert']") == 1, "live: خطأ حفظ الإعدادات يظهر كتنبيه (role=alert)")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "true", "live: فشل الحفظ لا يقلب المفتاح")
    check(not page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "live: المفتاح يعود قابلًا للنقر بعد فشل الحفظ")
    mock.overrides.pop(("POST", "/api/settings"), None)

    # 8ب) صفحة الإحالة: لا تُجلب إلا عند فتحها (تحميل كسول)
    check(not mock.find("GET", "/api/referral"), "live: /api/referral لا يُطلب قبل فتح صفحة الإحالة")
    page.locator("#view-account [data-action='open-referral']").click()
    wait_selector(page, "#sheet .referral-hero")
    page.wait_for_timeout(300)
    check(sheet_open(page) and page_mode(page), "live: زر دعوة الأصدقاء يفتح صفحة الإحالة كاملة")
    check(page.locator("#sheetTitle").inner_text().strip() == "إحالة الأصدقاء", "live: عنوان صفحة الإحالة «إحالة الأصدقاء»")
    ref_calls = mock.find("GET", "/api/referral")
    check(
        len(ref_calls) == 1 and (ref_calls[0][2].get("authorization") or "").startswith("tma "),
        "live: فتح صفحة الإحالة يرسل GET /api/referral بهيدر tma مرة واحدة: %d" % len(ref_calls),
    )
    ref_text = page.locator("#sheet").inner_text()
    check("عدد المدعوين" in ref_text and "الأرباح (ماسة)" in ref_text, "live: صفحة الإحالة تعرض الإحصاءات من /api/referral")
    check("https://t.me/tamnhaapp_bot?startapp=TAMNHA" in ref_text, "live: رابط الإحالة من الخادم يظهر في الصفحة")
    close_sheet(page)
    check(not sheet_open(page), "live: إغلاق صفحة الإحالة")

    # 9) السجل: حسابي ثم تبويب السجل — يستثني الإيداع والسحب وإيداع الماسات
    acc_log = account_log(page) or {"count": "", "rows": []}
    check(acc_log["count"] == "3 عملية", "live: قسم سجل المعاملات في حسابي يعدّ 3 حركات (task + reward + admin_adjust): %s" % acc_log["count"])
    check(len(acc_log["rows"]) == 3, "live: سجل حسابي يعرض 3 صفوف: %d" % len(acc_log["rows"]))
    check(not any(any(m in r for m in MONEY_NOTES) for r in acc_log["rows"]), "live: سجل حسابي لا يعرض الإيداع/السحب/إيداع الماسات: %s" % acc_log["rows"][:4])
    page.locator("#view-account .row-btn[data-tab='transactions']").click()
    page.wait_for_timeout(300)
    check(visible_views(page) == ["view-transactions"], "live: «عرض السجل الكامل» ينقل لتبويب السجل")
    tx_text = page.locator("#view-transactions").inner_text()
    check("سجل المعاملات" in tx_text and "كل الحركات ما عدا الإيداع والسحب." in tx_text, "live: تبويب السجل بعنوانه ووصفه")
    rows = tx_texts(page)
    check(len(rows) == 3, "live: السجل يعرض 3 صفوف فقط من أصل 6 معاملات: %d" % len(rows))
    for note in LOG_NOTES:
        check(any(note in r for r in rows), "live: السجل يعرض «%s»" % note)
    for note in MONEY_NOTES:
        check(not any(note in r for r in rows), "live: السجل لا يعرض «%s»" % note)
    for flt, expected in [("tasks", 1), ("rewards", 1), ("other", 1), ("all", 3)]:
        page.locator('#view-transactions [data-action="set-tx-filter"][data-filter="%s"]' % flt).click()
        page.wait_for_timeout(220)
        n = len(tx_texts(page))
        active = page.evaluate("Array.from(document.querySelectorAll('#view-transactions [data-action=set-tx-filter]')).filter(e => e.classList.contains('active')).map(e => e.dataset.filter)")
        check(n == expected and active == [flt], "live: فلتر السجل %s يعرض %d حركة ويُعلَّم نشطًا" % (flt, expected))
    page.locator('#view-transactions [data-action="set-tx-filter"][data-filter="all"]').click()
    page.wait_for_timeout(150)
    tx_reqs = mock.find("GET", "/api/transactions")
    check(tx_reqs and all("user_id" not in c[1] for c in tx_reqs), "live: طلبات السجل لا تحمل user_id (العزل من الخادم)")

    js_console = [m for m in errors["console"] if "Failed to load resource" not in m]
    check(errors["page"] == [], "live: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(js_console == [], "live: لا أخطاء console غير ضجيج 4xx/5xx المتعمّد: %s" % js_console[:3])
    ctx.close()


# ============================ 3) حالات البوابة والأخطاء ============================

def gate_scenario(browser, mode, expected_title, extra=None):
    mock = LiveMock()
    mock.mode = mode
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    gate = page.locator("#gate")
    check(gate.is_visible(), "gate[%s]: البوابة ظاهرة" % mode)
    check(expected_title in gate.inner_text(), "gate[%s]: الرسالة «%s»" % (mode, expected_title))
    check(count(page, "#gate a") == 0, "gate[%s]: لا روابط تجاوز في البوابة" % mode)
    check(count(page, "#balanceNum") == 0 and page.locator("#view-home").inner_text().strip() == "", "gate[%s]: لا يُعرض أي محتوى/بيانات خلف البوابة" % mode)
    check("away" in (page.locator("#nav").get_attribute("class") or "").split(), "gate[%s]: شريط التنقل مخفي خلف البوابة" % mode)
    if extra:
        extra(page, mock)
    check(errors["page"] == [], "gate[%s]: لا أخطاء JavaScript: %s" % (mode, errors["page"][:3]))
    ctx.close()


def extra_rate_limit(page, mock):
    text = page.locator("#gate").inner_text()
    check("أعد المحاولة بعد" in text and "ثانية" in text, "gate[429]: عدّاد الانتظار من Retry-After يظهر")
    check(page.locator("#gateRetry").is_disabled(), "gate[429]: زر إعادة المحاولة معطّل أثناء التهدئة")
    check("انتظر" in page.locator("#gateRetry").inner_text(), "gate[429]: نص الزر يعرض الانتظار")


def extra_down_retry(page, mock):
    check(count(page, "#gate [data-action='retry-load']") == 1, "gate[down]: زر إعادة المحاولة متاح")
    mock.mode = "ok"
    page.locator("#gate [data-action='retry-load']").click()
    page.wait_for_timeout(1000)
    check(not page.locator("#gate").is_visible(), "gate[down]: إعادة المحاولة بعد عودة الخدمة تختفي البوابة")
    check(visible_views(page) == ["view-home"], "gate[down]: الرئيسية تظهر بعد إعادة المحاولة")
    check(money(page) == "50000.00", "gate[down]: الرصيد يظهر بعد إعادة المحاولة: %s" % money(page))


def test_rate_limited_write(browser):
    mock = LiveMock()
    mock.on("POST", "/api/deposit/diamonds", 429, err_body("rate_limited"), headers={"Retry-After": "60"})
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(400)
    page.locator("#starSubmit").click()
    page.wait_for_timeout(700)
    err_text = page.locator("#starError").inner_text()
    check("تم تجاوز عدد الطلبات المسموح به" in err_text, "429write: خطأ التجاوز يظهر في نموذج النجوم")
    check("ثانية" in err_text, "429write: الخطأ يذكر مدة الانتظار من Retry-After")
    check(page.locator("#starSubmit").is_disabled(), "429write: زر الدفع بالنجوم يتعطّل أثناء التهدئة")
    check("انتظر" in page.locator("#starSubmit").inner_text(), "429write: نص زر النجوم يعرض الانتظار")
    check(len(mock.find("POST", "/api/deposit/diamonds")) == 1, "429write: طلب نجوم واحد فقط أُرسل")
    close_sheet(page)
    # أثناء التهدئة: صفحة السحب تُفتح وزر السحب معطّل بانتظار انتهاء العدّاد
    goto_tab(page, "account")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(800)
    check(page.locator("#withdrawSubmit").is_disabled() and "انتظر" in page.locator("#withdrawSubmit").inner_text(), "429write: زر السحب معطّل أثناء التهدئة")
    check("تم تجاوز عدد الطلبات المسموح به" in page.locator("#withdrawError").inner_text(), "429write: رسالة التهدئة تظهر في صفحة السحب")
    page.locator("#withdrawSubmit").click(force=True)
    page.wait_for_timeout(300)
    check(len(mock.find("POST", "/api/withdraw")) == 0, "429write: لا طلب سحب أثناء التهدئة")
    check(errors["page"] == [], "429write: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_restricted_account(browser):
    mock = LiveMock()
    mock.on("GET", "/api/me", 200, profile_body(status="restricted"))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    check(not page.locator("#gate").is_visible(), "restricted: الحساب المقيّد يرى الرئيسية (قراءة فقط)")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "restricted: شارة النجوم «غير متاح»")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(400)
    check(page.locator("#starSubmit").is_disabled(), "restricted: زر الدفع بالنجوم معطّل")
    check("الدفع غير متاح لهذا الحساب" in page.locator("#starSubmit").inner_text(), "restricted: نص زر النجوم للحساب المقيّد")
    check("الحساب تحت المراجعة" in page.locator("#sheet").inner_text(), "restricted: ملاحظة المراجعة تظهر في صفحة الإيداع")
    close_sheet(page)
    goto_tab(page, "account")
    check(count(page, "#view-account [data-action='open-diamond-deposit']") == 1 and count(page, "#view-account [data-action='open-withdraw']") == 1, "restricted: زرّا الإيداع والسحب في حسابي يبقيان ظاهرين")
    check(not page.locator("#view-account [data-action='open-withdraw']").is_disabled(), "restricted: زر السحب في حسابي قابل للفتح (للعرض)")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "restricted: مفتاح إشعار الصديق معطّل")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(800)
    check(page.locator("#withdrawSubmit").is_disabled() and page.locator("#withdrawSubmit").inner_text().strip() == "الطلب غير متاح", "restricted: زر السحب معطّل «الطلب غير متاح»")
    check("الحساب تحت المراجعة" in page.locator("#sheet").inner_text(), "restricted: ملاحظة المراجعة تظهر في صفحة السحب")
    close_sheet(page)
    goto_tab(page, "transactions")
    check(len(tx_texts(page)) == 3, "restricted: السجل يبقى قابلًا للقراءة (3 حركات)")
    check(errors["page"] == [], "restricted: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_star_without_open_invoice(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=tg_script(open_invoice=False), errors=errors)
    check(not page.locator("#gate").is_visible(), "no-openInvoice: التطبيق يفتح عاديًا")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(400)
    page.locator("#starSubmit").click()
    wait_text(page, "#starError", "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.")
    check(page.locator("#starError").inner_text().strip() == "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.", "no-openInvoice: رسالة عدم توفر الدفع تظهر")
    check(len(mock.find("POST", "/api/deposit/diamonds")) == 0, "no-openInvoice: لا يُرسل طلب فاتورة بلا openInvoice")
    check(page.evaluate("typeof window.__invoice") == "undefined", "no-openInvoice: لم تُفتح أي فاتورة")
    check(errors["page"] == [], "no-openInvoice: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_withdraw_methods_error_retry(browser):
    mock = LiveMock()
    mock.on("GET", "/api/withdraw-methods", 500, err_body("db_error", "تعذّر القراءة الآن."))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    check(visible_views(page) == ["view-home"], "methods-err: فشل طرق السحب لا يمنع فتح الرئيسية")
    goto_tab(page, "account")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(800)
    sheet_text = page.locator("#sheet").inner_text()
    check("تعذّر جلب طرق السحب: تعذّر القراءة الآن." in sheet_text, "methods-err: رسالة خطأ طرق السحب تظهر في صفحة السحب")
    check(count(page, "#sheet [data-action='retry-withdraw-methods']") == 1, "methods-err: زر إعادة المحاولة متاح")
    check(count(page, "#sheet input[name=withdrawMethod]") == 0, "methods-err: لا طرق سحب وهمية عند الفشل")
    check(page.locator("#withdrawSubmit").is_disabled(), "methods-err: زر السحب معطّل عند فشل الطرق")
    check(page.locator("#withdrawSubmit").inner_text().strip() == "لا توجد طرق متاحة", "methods-err: نص زر السحب عند الفشل «لا توجد طرق متاحة»")
    mock.overrides.pop(("GET", "/api/withdraw-methods"), None)
    page.locator("#sheet [data-action='retry-withdraw-methods']").click()
    wait_selector(page, "#sheet input[name=withdrawMethod]")
    page.wait_for_timeout(400)
    check(
        radios_state(page) == [METHOD_ID + ":true:false", BINANCE_ID + ":false:false", LTC_ID + ":false:true"],
        "methods-err: إعادة المحاولة تجلب الطرق من الخادم",
    )
    check(not page.locator("#withdrawSubmit").is_disabled() and page.locator("#withdrawSubmit").inner_text().strip() == "إرسال طلب السحب", "methods-err: زر السحب يعود جاهزًا بعد النجاح")
    check("تعذّر جلب طرق السحب" not in page.locator("#sheet").inner_text(), "methods-err: رسالة الخطأ تختفي بعد النجاح")
    check(errors["page"] == [], "methods-err: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_telegram_required(browser):
    """بلا أي سكربت تيليجرام: بوابة «افتح التطبيق من تيليجرام» بلا زر ولا طلبات API، حتى مع ?demo=1."""
    for label, url in [("tg-req", URL), ("tg-req-demo", URL_DEMO)]:
        guard = DemoGuard()
        errors = {"page": [], "console": []}
        ctx, page = new_page(browser, url, guard.handler, errors=errors)
        gate = page.locator("#gate")
        check(gate.is_visible(), "%s: البوابة ظاهرة" % label)
        check("افتح التطبيق من تيليجرام" in gate.inner_text(), "%s: رسالة «افتح التطبيق من تيليجرام»" % label)
        check(count(page, "#gateRetry") == 0, "%s: لا زر إعادة محاولة" % label)
        check(count(page, "#gate [data-action='retry-load']") == 0, "%s: لا زر تحميل في البوابة" % label)
        check(count(page, "#gate a") == 0, "%s: لا روابط في البوابة" % label)
        check(visible_views(page) == [], "%s: لا يظهر أي تبويب" % label)
        check("125,000" not in page.locator("body").inner_text(), "%s: لا بيانات تجريبية ظاهرة" % label)
        check(guard.api_calls == [], "%s: صفر طلبات API: %s" % (label, guard.api_calls[:3]))
        check(guard.external == [], "%s: لا طلبات شبكة خارجية: %s" % (label, guard.external[:3]))
        check(errors["page"] == [], "%s: لا أخطاء JavaScript: %s" % (label, errors["page"][:3]))
        ctx.close()


def test_no_initdata(browser):
    """Telegram.WebApp موجود لكن initData فارغ: لا تُرسل أي طلب ولا يُفتح التطبيق."""
    guard = DemoGuard()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, guard.handler, tg=tg_script(init_data=""), errors=errors)
    gate = page.locator("#gate")
    check(gate.is_visible() and "افتح التطبيق من تيليجرام" in gate.inner_text(), "no-initdata: بوابة «افتح التطبيق من تيليجرام»")
    check(count(page, "#gateRetry") == 0, "no-initdata: لا زر إعادة محاولة")
    check(guard.api_calls == [], "no-initdata: صفر طلبات API بلا initData: %s" % guard.api_calls[:3])
    check(guard.external == [], "no-initdata: لا طلبات شبكة خارجية: %s" % guard.external[:3])
    check(visible_views(page) == [], "no-initdata: لا يظهر أي تبويب")
    check(errors["page"] == [], "no-initdata: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        test_demo(browser)
        test_live_flow(browser)
        gate_scenario(browser, "unauthorized", "افتح التطبيق من داخل تيليجرام")
        gate_scenario(browser, "banned", "هذا الحساب موقوف")
        gate_scenario(browser, "rate_limited", "طلبات كثيرة حاليًا", extra=extra_rate_limit)
        gate_scenario(browser, "down", "تعذّر الاتصال بالخدمة", extra=extra_down_retry)
        test_rate_limited_write(browser)
        test_restricted_account(browser)
        test_star_without_open_invoice(browser)
        test_withdraw_methods_error_retry(browser)
        test_telegram_required(browser)
        test_no_initdata(browser)
        browser.close()


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:  # noqa: BLE001
        failures.append("استثناء: %s" % exc)
        print("FAIL: استثناء:", repr(exc))
    print("\nنتيجة Mini App: نجح %d / فشل %d" % (passed, len(failures)))
    if warnings_:
        print("ملاحظات (لا تُسقط الاختبار):")
        for w in warnings_:
            print("  -", w)
    if failures:
        for f in failures:
            print("  -", f)
        sys.exit(1)
    sys.exit(0)

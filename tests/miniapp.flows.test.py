#!/usr/bin/env python3
"""اختبارات قبول لتدفقات واجهة Mini App (تمنّها) عبر Playwright.

التشغيل:
    python3 tests/miniapp.flows.test.py

تعمل على ملف محلي (file://tamnhaapp/ui/index.html) بلا أي طلب حقيقي:
- وضع المعاينة (?demo=1): لا طلبات API إطلاقًا؛ أي طلب خارجي (عدا سكربت telegram.org المعترض) يفشل الاختبار.
- الوضع الحي الوهمي: تعترض الطلبات إلى tamnha-api وتُرَدّ ببيانات fixtures وهمية، وwindow.Telegram.WebApp وهمي.

ملاحظات الواجهة الحالية:
- البوابة: التطبيق لا يفتح إلا داخل تيليجرام (Telegram.WebApp.initData نص غير فارغ) حتى في وضع المعاينة.
- 5 تبويبات: home / tasks / rewards / transactions / account.
- سجل المعاملات (تبويب السجل + قسم «سجل المعاملات» في حسابي) يستثني الإيداع والسحب وإيداع الماسات في الواجهة فقط.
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
METHOD2_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
INVOICE_LINK = "https://t.me/$fake_invoice_test"

failures = []
passed = 0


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
        {"id": METHOD2_ID, "name": "تحويل بنكي", "icon": "bank", "min_syp": 10000},
    ],
}

WITHDRAWALS_BODY = {"ok": True, "items": []}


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
        self.diamonds = 120  # رصيد الماسات على الخادم
        self.diamonds_pending = 0  # ماسات دُفعت نجومها وتنتظر الظهور في /api/me التالي

    def on(self, method, path, status, body, headers=None):
        self.overrides[(method, path)] = (status, body, headers or {})

    def handler(self, route):
        req = route.request
        url = req.url
        if url.startswith(("file:", "data:", "blob:")):
            return route.continue_()
        if "telegram.org" in url:
            return route.fulfill(status=200, content_type="application/javascript", body="")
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
            return route.fulfill(
                status=429,
                content_type="application/json",
                headers={"Retry-After": "60"},
                body=json.dumps(err_body("rate_limited")),
            )
        if (req.method, path) in self.overrides:
            status, body, headers = self.overrides[(req.method, path)]
            return route.fulfill(status=status, content_type="application/json", headers=headers, body=json.dumps(body))
        if self.mode == "unauthorized":
            return route.fulfill(status=401, content_type="application/json", body=json.dumps(err_body("unauthorized")))
        if self.mode == "banned":
            return route.fulfill(status=403, content_type="application/json", body=json.dumps(err_body("banned")))

        if path == "/api/me":
            if self.diamonds_pending:
                self.diamonds += self.diamonds_pending
                self.diamonds_pending = 0
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(profile_body(balance=self.balance, notify=self.notify, diamonds=self.diamonds)))
        if path == "/api/tasks":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(TASKS_BODY))
        if path == "/api/transactions":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(TX_BODY))
        if path == "/api/withdrawals":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(WITHDRAWALS_BODY))
        if req.method == "GET" and path == "/api/withdraw-methods":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(WITHDRAW_METHODS_BODY))
        if req.method == "POST" and path == "/api/settings":
            val = parsed.get("notify_friend_join") if isinstance(parsed, dict) else None
            if not isinstance(val, bool):
                return route.fulfill(status=400, content_type="application/json", body=json.dumps(err_body("invalid_settings", "قيمة الإعداد غير صحيحة.")))
            self.notify = val
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "profile": profile_body(balance=self.balance, notify=self.notify, diamonds=self.diamonds)["profile"]}))
        if req.method == "POST" and path == "/api/deposit/diamonds":
            diamonds = parsed.get("diamonds") if isinstance(parsed, dict) else None
            if not isinstance(diamonds, (int, float)) or diamonds not in (100, 200, 500, 1000):
                return route.fulfill(
                    status=400,
                    content_type="application/json",
                    body=json.dumps({"ok": False, "error": {"code": "invalid_quantity", "message": "عدد الماسات غير صالح.", "allowed": [100, 200, 500, 1000]}}),
                )
            self.diamonds_pending += int(diamonds)  # كأن الخادم أكّد الدفع بعد successful_payment
            body = {
                "ok": True,
                "reference": "DIA-0123456789ABCDEF",
                "diamonds": int(diamonds),
                "stars": int(diamonds) // 10,
                "currency": "XTR",
                "rate": 10,
                "invoice_link": INVOICE_LINK,
            }
            return route.fulfill(status=201, content_type="application/json", body=json.dumps(body))
        if req.method == "POST" and path == "/api/deposit":
            body = {
                "ok": True,
                "deposit": {
                    "id": "dep-fixture-1",
                    "user_id": USER_ID,
                    "amount_syp": 1000,
                    "method": "sham_cash",
                    "ref": "DEP-ABCDEF0123456789",
                    "status": "pending",
                },
                "reference": "DEP-ABCDEF0123456789",
            }
            return route.fulfill(status=201, content_type="application/json", body=json.dumps(body))
        if req.method == "POST" and path == "/api/tasks/submit":
            body = {"ok": True, "submission_id": "sub-fixture-1", "status": "pending"}
            return route.fulfill(status=201, content_type="application/json", body=json.dumps(body))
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
            return route.fulfill(status=201, content_type="application/json", body=json.dumps(body))
        return route.fulfill(status=404, content_type="application/json", body=json.dumps(err_body("not_found")))

    def find(self, method, path):
        return [c for c in self.calls if c[0] == method and c[1] == path]


class DemoGuard:
    """في وضع المعاينة: يسمح بالمحلي وبسكربت telegram.org فقط، ويفشل أي طلب API."""

    def __init__(self):
        self.api_calls = []
        self.external = []

    def handler(self, route):
        url = route.request.url
        if url.startswith(("file:", "data:", "blob:")):
            return route.continue_()
        if "telegram.org" in url:
            return route.fulfill(status=200, content_type="application/javascript", body="")
        self.external.append(url)
        if url.startswith(API):
            self.api_calls.append(url)
        return route.abort()


def visible_views(page):
    return [vid for vid in VIEWS.values() if page.locator("#" + vid).is_visible()]


def sheet_open(page):
    cls = page.locator("#sheetLayer").get_attribute("class") or ""
    return "open" in cls.split()


def wait_toast(page, expected, timeout=3.0):
    page.wait_for_function(
        "(m) => { const t = document.getElementById('toast'); return t && t.textContent === m && t.classList.contains('show'); }",
        arg=expected,
        timeout=timeout * 1000,
    )


def wait_sheet_text(page, text, timeout=3.0):
    page.wait_for_function(
        "(m) => { const s = document.getElementById('sheet'); return s && s.textContent.includes(m); }",
        arg=text,
        timeout=timeout * 1000,
    )


def wait_text(page, selector, text, timeout=3.0):
    page.wait_for_function(
        "([sel, m]) => { const el = document.querySelector(sel); return el && el.textContent.includes(m); }",
        arg=[selector, text],
        timeout=timeout * 1000,
    )


def wait_selector(page, selector, timeout=3.0):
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
    if page.locator("#sheet [data-action='close-sheet']").count():
        page.locator("#sheet [data-action='close-sheet']").last.click()
    else:
        page.keyboard.press("Escape")
    page.wait_for_timeout(300)


# ============================ 1) وضع المعاينة ?demo=1 ============================

def test_demo(browser):
    guard = DemoGuard()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL_DEMO, guard.handler, tg=FAKE_TG_SCRIPT, errors=errors)

    # 1) التحميل الأساسي
    check("تمنّها" in page.title(), "demo: عنوان الصفحة يحمل اسم التطبيق")
    check(visible_views(page) == ["view-home"], "demo: الرئيسية هي العرض الظاهر وحده عند التحميل")
    check(page.locator(".nav-btn").count() == 5, "demo: شريط التنقل فيه 5 تبويبات")
    tabs = page.evaluate("Array.from(document.querySelectorAll('.nav-btn')).map(e => e.dataset.tab)")
    check(tabs == ["home", "tasks", "rewards", "transactions", "account"], "demo: ترتيب التبويبات home/tasks/rewards/transactions/account")
    check(money(page) in ("125000", "125000.00"), "demo: الرصيد التجريبي الابتدائي 125,000 (ظهر: %s)" % money(page))
    check("340" in page.locator(".diamond-bar").inner_text(), "demo: رصيد الماسات التجريبي 340 يظهر")
    check("وضع المعاينة" in page.locator("#previewBanner").inner_text(), "demo: شريط «وضع المعاينة» ظاهر")
    check(page.locator("#view-home .task[data-action='open-task']").count() >= 1, "demo: الرئيسية تعرض مهام اليوم")
    check(page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").count() == 1, "demo: بطاقة إيداع الماسات بالنجوم ظاهرة في الرئيسية")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "demo: شارة بطاقة النجوم «غير متاح» في المعاينة")
    check("آخر العمليات" in page.locator("#view-home").inner_text(), "demo: قسم «آخر العمليات» في الرئيسية")

    # 2) تبديل التبويبات الخمسة
    for name in ["tasks", "rewards", "transactions", "account", "home"]:
        page.locator('.nav-btn[data-tab="%s"]' % name).click()
        page.wait_for_timeout(120)
        check(visible_views(page) == [VIEWS[name]], "demo: التبويب %s يعرض %s وحده" % (name, VIEWS[name]))
        active = page.locator(".nav-btn.active").get_attribute("data-tab")
        check(active == name, "demo: التبويب النشط %s" % name)
        selected = page.locator('.nav-btn[data-tab="%s"]' % name).get_attribute("aria-selected")
        check(selected == "true", "demo: aria-selected صحيح للتبويب %s" % name)

    # 3) زر الشعار يعيد للرئيسية
    page.locator('.nav-btn[data-tab="tasks"]').click()
    page.wait_for_timeout(120)
    page.locator("#brandBtn").click()
    page.wait_for_timeout(150)
    check(visible_views(page) == ["view-home"], "demo: زر الشعار يعيد للرئيسية")

    # 4) إخفاء / إظهار الرصيد
    original_balance = page.locator("#balanceNum").inner_text().strip()
    page.locator("#eyeBtn").click()
    page.wait_for_timeout(150)
    check(page.locator("#balanceNum").inner_text().strip() == "••••••", "demo: زر العين يخفي الرصيد")
    check(page.locator("#eyeBtn").get_attribute("aria-pressed") == "true", "demo: aria-pressed صحيح عند الإخفاء")
    check(page.locator("#eyeBtn").get_attribute("aria-label") == "إظهار الرصيد", "demo: تسمية زر العين تتغير عند الإخفاء")
    wait_toast(page, "تم إخفاء الرصيد.")
    check(page.locator("#toast").inner_text().strip() == "تم إخفاء الرصيد.", "demo: toast إخفاء الرصيد")
    page.locator("#eyeBtn").click()
    page.wait_for_timeout(150)
    check(page.locator("#balanceNum").inner_text().strip() == original_balance, "demo: زر العين يعيد الرصيد")
    check(page.locator("#eyeBtn").get_attribute("aria-pressed") == "false", "demo: aria-pressed صحيح عند الإظهار")
    wait_toast(page, "تم إظهار الرصيد.")
    check(page.locator("#eyeBtn").get_attribute("aria-label") == "إخفاء الرصيد", "demo: تسمية زر العين ترجع عند الإظهار")

    # 5) شيت المهمة: النقر يفتح الشيت ولا يعلّمها منجزة
    home_tasks_before = page.locator("#view-home .task").count()
    first_task = page.locator("#view-home .task[data-action='open-task']").first
    task_title = first_task.locator(".task-title").inner_text().strip()
    first_task.click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "demo: النقر على مهمة يفتح الشيت السفلي")
    check(page.locator("#sheetLayer").get_attribute("aria-hidden") == "false", "demo: aria-hidden=false عند فتح الشيت")
    check(task_title and task_title in page.locator("#sheet").inner_text(), "demo: الشيت يعرض عنوان المهمة (%s)" % task_title)
    check(page.locator("#taskProof").count() == 1, "demo: شيت المهمة فيه خانة إثبات")
    check(page.locator("#taskSubmit").count() == 1, "demo: شيت المهمة فيه زر إرسال")
    check(page.locator("#taskSubmit").is_disabled(), "demo: زر إرسال المهمة معطّل في المعاينة")
    check("غير متاح في المعاينة" in page.locator("#taskSubmit").inner_text(), "demo: نص زر المهمة في المعاينة")
    page.keyboard.press("Escape")
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: Escape يغلق الشيت")
    check(page.locator("#sheetLayer").get_attribute("aria-hidden") == "true", "demo: aria-hidden=true بعد الإغلاق")
    check(page.locator("#view-home .task").count() == home_tasks_before, "demo: إغلاق الشيت لا يغيّر عدد المهام")

    # 6) شيت الإيداع ثم شيت الماس من داخله
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "demo: زر الإيداع يفتح شيت الإيداع")
    sheet_text = page.locator("#sheet").inner_text()
    check("إيداع" in sheet_text and "لا يُضاف الرصيد إلا بعد التأكيد" in sheet_text, "demo: شيت الإيداع يوضّح أن الرصيد لا يُضاف قبل التأكيد")
    check(page.locator("#depositSubmit").is_disabled(), "demo: زر إرسال الإيداع معطّل في المعاينة")
    check("غير متاح في المعاينة" in page.locator("#depositSubmit").inner_text(), "demo: نص زر الإيداع في المعاينة")
    presets = page.evaluate("Array.from(document.querySelectorAll('#sheet [data-action=preset]')).map(e => e.dataset.value)")
    check(presets == ["1000", "5000", "10000", "25000"], "demo: قيم الإيداع الجاهزة 1000/5000/10000/25000")
    page.locator("#sheet [data-action='preset'][data-value='5000']").click()
    page.wait_for_timeout(150)
    check(page.locator("#depositAmount").input_value() == "5000", "demo: زر 5,000 يعبّئ المبلغ")
    check("5,000" in page.locator("#depositSummary").inner_text(), "demo: ملخص الإيداع يعرض 5,000 ل.س")
    page.locator("#depositAmount").fill("100")
    page.wait_for_timeout(100)
    check("100" in page.locator("#depositSummary").inner_text(), "demo: ملخص الإيداع يتحدث مع الكتابة")
    page.locator("#sheet .diamond-alt[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(350)
    star_text = page.locator("#sheet").inner_text()
    check("إيداع الماسات" in star_text and "100 ماسة = 10 نجوم" in star_text, "demo: شيت الماس يعرض العنوان وسعر 100 ماسة = 10 نجوم")
    check("10 ماسات لكل نجمة" in star_text and "Telegram Stars" in star_text, "demo: شيت الماس يعرض معدل الصرف وقناة الدفع")
    check(page.locator("#sheet .star-pack[data-action='select-star-pack']").count() == 4, "demo: شيت الماس فيه 4 باقات")
    packs = page.evaluate("Array.from(document.querySelectorAll('#sheet .star-pack')).map(e => e.dataset.diamonds)")
    check(packs == ["100", "200", "500", "1000"], "demo: الباقات 100/200/500/1000")
    check(page.locator("#sheet .star-pack[data-diamonds='100']").get_attribute("aria-checked") == "true", "demo: باقة 100 محددة افتراضيًا")
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "demo: ملخص الماس «100 ماسة»")
    check("10 نجوم" in page.locator("#starSummaryStars").inner_text(), "demo: ملخص النجوم «10 نجوم»")
    check(page.locator("#starSubmit").is_disabled(), "demo: زر الدفع بالنجوم معطّل في المعاينة")
    check("غير متاح في المعاينة" in page.locator("#starSubmit").inner_text(), "demo: نص زر النجوم في المعاينة")
    page.locator("#sheet .star-pack[data-diamonds='500']").click()
    page.wait_for_timeout(150)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "500 ماسة", "demo: اختيار باقة 500 يحدّث ملخص الماس")
    check("50 نجوم" in page.locator("#starSummaryStars").inner_text(), "demo: اختيار باقة 500 يحدّث ملخص النجوم (50)")
    check(page.locator("#sheet .star-pack[data-diamonds='500']").get_attribute("aria-checked") == "true", "demo: باقة 500 صارت محددة")
    check(page.locator("#sheet .star-pack[data-diamonds='100']").get_attribute("aria-checked") == "false", "demo: باقة 100 لم تعد محددة")
    close_sheet(page)
    check(not sheet_open(page), "demo: زر الإغلاق يغلق شيت الماس")

    # 7) شيت السحب
    page.locator("#view-home [data-action='open-withdraw']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "demo: زر السحب يفتح شيت السحب")
    radios = page.evaluate("Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked)")
    check(radios == ["demo-m1:true", "demo-m2:false"], "demo: طرق السحب التجريبية demo-m1 (محددة) وdemo-m2")
    check(page.locator("#withdrawSubmit").is_disabled(), "demo: زر إرسال السحب معطّل في المعاينة")
    check("غير متاح في المعاينة" in page.locator("#withdrawSubmit").inner_text(), "demo: نص زر السحب في المعاينة")
    page.locator("#sheet [data-action='preset'][data-value='10000']").click()
    page.wait_for_timeout(150)
    check(page.locator("#withdrawAmount").input_value() == "10000", "demo: زر 10,000 يعبّئ مبلغ السحب")
    check("10,000" in page.locator("#withdrawSummary").inner_text(), "demo: ملخص السحب يعرض المبلغ")
    page.locator("#sheet label.radio-card").nth(1).click()
    page.wait_for_timeout(100)
    check(page.locator("#sheet input[name=withdrawMethod][value='demo-m2']").is_checked(), "demo: يمكن تغيير طريقة السحب")
    close_sheet(page)
    check(not sheet_open(page), "demo: زر الإغلاق يغلق شيت السحب")

    # 8) تبويب المهام والفلاتر
    page.locator('.nav-btn[data-tab="tasks"]').click()
    page.wait_for_timeout(250)
    check(page.locator("#view-tasks [data-action='open-task']").count() == 6, "demo: تبويب المهام يعرض 6 مهام")
    for flt, expected in [("available", 3), ("pending", 1), ("approved", 1), ("all", 6)]:
        page.locator('#view-tasks [data-action="set-filter"][data-filter="%s"]' % flt).click()
        page.wait_for_timeout(200)
        count = page.locator("#view-tasks [data-action='open-task']").count()
        active = page.evaluate("Array.from(document.querySelectorAll('#view-tasks [data-action=set-filter]')).filter(e => e.className.includes('active')).map(e => e.dataset.filter)")
        check(count == expected and active == [flt], "demo: فلتر %s يعرض %d مهمة ويُعلَّم نشطًا" % (flt, expected))
    page.locator('#view-tasks [data-action="set-filter"][data-filter="all"]').click()
    page.wait_for_timeout(150)
    page.locator("#view-tasks [data-action='open-task']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "demo: فتح مهمة من تبويب المهام")
    close_sheet(page)

    # 9) تبويب الجوائز: بطاقات وشيت التفاصيل
    page.locator('.nav-btn[data-tab="rewards"]').click()
    page.wait_for_timeout(250)
    check(page.locator("#view-rewards [data-action='open-reward']").count() == 4, "demo: تبويب الجوائز يعرض 4 جوائز")
    page.locator("#view-rewards [data-action='open-reward']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and "تفاصيل الجائزة" in page.locator("#sheet").inner_text(), "demo: النقر على جائزة يفتح شيت التفاصيل")
    close_sheet(page)

    # 10) الإشعارات (الجرس)
    page.locator("#bellBtn").click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and "الإشعارات" in page.locator("#sheet").inner_text(), "demo: الجرس يفتح شيت الإشعارات")
    close_sheet(page)

    # 11) تبويب السجل: يستثني الإيداع والسحب وإيداع الماسات
    page.locator('.nav-btn[data-tab="transactions"]').click()
    page.wait_for_timeout(250)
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
        page.wait_for_timeout(200)
        cnt = len(tx_texts(page))
        active = page.evaluate("Array.from(document.querySelectorAll('#view-transactions [data-action=set-tx-filter]')).filter(e => e.classList.contains('active')).map(e => e.dataset.filter)")
        check(cnt == expected and active == [flt], "demo: فلتر السجل %s يعرض %d حركة ويُعلَّم نشطًا" % (flt, expected))
        if flt == "other":
            check("لا توجد معاملات في هذا التصنيف" in page.locator("#view-transactions").inner_text(), "demo: فلتر «أخرى» الفارغ يعرض رسالة الفراغ")
    page.locator('#view-transactions [data-action="set-tx-filter"][data-filter="all"]').click()
    page.wait_for_timeout(150)

    # 12) «عرض الكل» في الرئيسية ينقل للمهام، وزر الحساب في الرئيسية ينقل لحسابي
    page.locator('.nav-btn[data-tab="home"]').click()
    page.wait_for_timeout(200)
    page.locator('#view-home .link[data-tab="tasks"]').first.click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-tasks"], "demo: «عرض الكل» في الرئيسية ينقل لتبويب المهام")
    page.locator('.nav-btn[data-tab="home"]').click()
    page.wait_for_timeout(200)
    page.locator('#view-home .link[data-tab="account"]').first.click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-account"], "demo: رابط «عرض الكل» بجانب آخر العمليات ينقل لحسابي")
    page.locator('.nav-btn[data-tab="home"]').click()
    page.wait_for_timeout(150)
    page.locator("#avatarBtn").click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-account"], "demo: زر الصورة ينقل لحسابي")

    # 13) تبويب حسابي: الإعدادات، سجل المعاملات، سياسة البيانات، مسح البيانات
    acc_text = page.locator("#view-account").inner_text()
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").count() == 1, "demo: مفتاح «إشعار انضمام صديق» موجود في الإعدادات")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "demo: مفتاح الإشعار معطّل في المعاينة")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "false", "demo: aria-checked=false افتراضيًا للمفتاح")
    check("إعدادات الحساب غير متاحة حاليًا: مسار الإعدادات غير مهيأ على الخادم." in page.locator("#view-account .setting-note").inner_text(), "demo: ملاحظة تعذّر الإعدادات تظهر في المعاينة")
    acc_log = account_log(page) or {"count": "", "rows": []}
    check(acc_log["count"] == "2 عملية", "demo: قسم سجل المعاملات في حسابي يعدّ حركتين فقط (ظهر: %s)" % acc_log["count"])
    check(len(acc_log["rows"]) == 2, "demo: سجل حسابي يعرض صفين فقط: %d" % len(acc_log["rows"]))
    check(any("مكافأة مهمة" in r for r in acc_log["rows"]) and any("استبدال جائزة" in r for r in acc_log["rows"]), "demo: سجل حسابي يعرض المكافأة واستبدال الجائزة")
    check(not any("إيداع" in r or "سحب" in r for r in acc_log["rows"]), "demo: سجل حسابي لا يعرض الإيداع ولا السحب: %s" % acc_log["rows"][:3])
    page.locator("#view-account [data-action='open-data-policy']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and "سياسة البيانات" in page.locator("#sheet").inner_text(), "demo: شيت سياسة البيانات يفتح")
    close_sheet(page)
    page.locator("#view-account [data-action='clear-local']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and page.locator("[data-action='confirm-clear-local']").count() == 1, "demo: شيت مسح البيانات المحلية يفتح")
    close_sheet(page)
    page.locator("#view-account .row-btn[data-tab='transactions']").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-transactions"], "demo: «عرض السجل الكامل» في حسابي ينقل لتبويب السجل")

    # 14) لا أخطاء ولا طلبات API في وضع المعاينة
    check(errors["page"] == [], "demo: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(errors["console"] == [], "demo: لا أخطاء console: %s" % errors["console"][:3])
    check(guard.api_calls == [], "demo: لا أي طلب API في وضع المعاينة: %s" % guard.api_calls[:3])
    check(guard.external == [], "demo: لا طلبات شبكة خارجية: %s" % guard.external[:3])

    # 15) اتجاه RTL وسلامة البنية
    check(page.locator("html").get_attribute("dir") == "rtl", "demo: اتجاه الصفحة RTL")
    check(page.locator("html").get_attribute("lang") == "ar", "demo: لغة الصفحة ar")
    check(page.locator("#toast").get_attribute("role") == "status", "demo: التوست منطقة إعلان للحالة")

    ctx.close()


# ============================ 2) الوضع الحي الوهمي ============================

def test_live_flow(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)

    check(visible_views(page) == ["view-home"], "live: الرئيسية ظاهرة بعد التحميل")
    check(not page.locator("#gate").is_visible(), "live: لا بوابة حجب مع رد سليم")
    check(money(page) in ("50000", "50000.00"), "live: الرصيد من /api/me يظهر (50,000): %s" % money(page))
    check("120" in page.locator(".diamond-bar").inner_text(), "live: رصيد الماسات يظهر (120)")
    check("مهمة تجريبية مفتوحة" in page.locator("#view-home").inner_text(), "live: مهام اليوم تُرسم من /api/tasks")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "متاح", "live: شارة بطاقة النجوم «متاح»")

    me_calls = mock.find("GET", "/api/me")
    # طلب لتحميل البيانات + طلب من TamnhaAdmin.bootstrap لفحص صلاحية الإدارة بعد تحميل البروفايل
    check(1 <= len(me_calls) <= 2, "live: /api/me يُطلب مرة للتحميل (وقد يُعاد مرة لفحص الإدارة): %d" % len(me_calls))
    check(all((c[2].get("authorization") or "").startswith("tma ") and FAKE_INIT_DATA in (c[2].get("authorization") or "") for c in me_calls), "live: كل طلبات /api/me تحمل tma + initData")
    check(me_calls and (me_calls[0][2].get("authorization") or "").startswith("tma "), "live: هيدر Authorization يبدأ بـ tma ")
    check(me_calls and FAKE_INIT_DATA in (me_calls[0][2].get("authorization") or ""), "live: الهيدر يحمل initData الوهمي كما هو")
    check(len(mock.find("GET", "/api/tasks")) >= 1, "live: /api/tasks يُطلب")
    check(len(mock.find("GET", "/api/transactions")) >= 1, "live: /api/transactions يُطلب")
    check(len(mock.find("GET", "/api/withdrawals")) >= 1, "live: /api/withdrawals يُطلب")
    check(len(mock.find("GET", "/api/withdraw-methods")) >= 1, "live: /api/withdraw-methods يُطلب عند التحميل")
    check(not [c for c in mock.calls if c[0] == "EXTERNAL"], "live: لا طلبات خارج API الوهمي")

    # زر الرجوع (BackButton) في تيليجرام: يُفعّل في التبويبات غير الرئيسية ويعيد للرئيسية
    for name in ["tasks", "rewards", "transactions", "account"]:
        page.locator('.nav-btn[data-tab="%s"]' % name).click()
        page.wait_for_timeout(150)
        has_back = page.evaluate("typeof window.__back === 'function' && window.__backShown === true")
        check(has_back, "live: زر الرجوع مفعّل في تبويب %s" % name)
        if has_back:
            page.evaluate("window.__back()")
        page.wait_for_timeout(200)
        check(visible_views(page) == ["view-home"], "live: الرجوع من %s يعيد للرئيسية" % name)
        check(page.evaluate("window.__backShown === false && window.__back === null"), "live: زر الرجوع يُخفى في الرئيسية بعد %s" % name)

    # إيداع: نجاح
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    page.locator("#depositAmount").fill("1000")
    page.wait_for_timeout(100)
    page.locator("#depositSubmit").click()
    page.wait_for_timeout(600)
    wait_toast(page, "أُنشئ طلب الإيداع. الرصيد لا يُضاف إلا بعد التأكيد.")
    check(page.locator("#toast").inner_text().strip() == "أُنشئ طلب الإيداع. الرصيد لا يُضاف إلا بعد التأكيد.", "live: toast نجاح الإيداع")
    wait_sheet_text(page, "تم إنشاء طلب الإيداع")
    sheet_text = page.locator("#sheet").inner_text()
    check("تم إنشاء طلب الإيداع" in sheet_text, "live: شيت نجاح الإيداع يفتح")
    check("DEP-ABCDEF0123456789" in sheet_text, "live: مرجع الإيداع يظهر في شيت النجاح")
    check("قيد المراجعة" in sheet_text, "live: حالة الطلب قيد المراجعة")
    check(money(page) in ("50000", "50000.00"), "live: الإيداع المعلّق لا يضيف للرصيد")
    dep_posts = mock.find("POST", "/api/deposit")
    check(len(dep_posts) == 1, "live: طلب إيداع واحد أُرسل")
    check(dep_posts and dep_posts[0][3] == {"amount_syp": 1000, "method": "sham_cash"}, "live: جسم الإيداع {amount_syp:1000, method:sham_cash}")
    check(dep_posts and (dep_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب الإيداع يحمل هيدر tma")
    close_sheet(page)
    check(not sheet_open(page), "live: إغلاق شيت نجاح الإيداع")

    # إيداع: تحقق العميل من مبلغ غير صالح (بلا طلب)
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    page.locator("#depositAmount").fill("abc")
    page.locator("#depositSubmit").click()
    page.wait_for_timeout(250)
    check("أدخل مبلغًا صحيحًا أكبر من صفر" in page.locator("#depositError").inner_text(), "live: مبلغ إيداع غير صالح يظهر خطأ في النموذج")
    check(len(mock.find("POST", "/api/deposit")) == 1, "live: المبلغ غير الصالح لا يُرسل للخادم")
    close_sheet(page)

    # إيداع: خطأ من الخادم يظهر في النموذج
    mock.on("POST", "/api/deposit", 400, err_body("invalid_amount", "المبلغ غير صالح"))
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    page.locator("#depositAmount").fill("1000")
    page.locator("#depositSubmit").click()
    page.wait_for_timeout(500)
    check("المبلغ غير صالح" in page.locator("#depositError").inner_text(), "live: خطأ الخادم في الإيداع يظهر داخل النموذج")
    check(not page.locator("#depositSubmit").is_disabled(), "live: زر الإيداع يعود قابلًا للنقر بعد الخطأ")
    mock.overrides.pop(("POST", "/api/deposit"), None)
    close_sheet(page)

    # مهمة: نجاح مع إثبات
    page.locator("#view-home .task[data-id='%s']" % TASK_OPEN_ID).first.click()
    page.wait_for_timeout(350)
    check("مهمة تجريبية مفتوحة" in page.locator("#sheet").inner_text(), "live: شيت المهمة المفتوحة يعرض عنوانها")
    page.locator("#taskProof").fill("إثبات تجريبي")
    page.locator("#taskSubmit").click()
    page.wait_for_timeout(600)
    wait_toast(page, "أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.")
    check(page.locator("#toast").inner_text().strip() == "أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.", "live: toast نجاح إرسال المهمة")
    sub_posts = mock.find("POST", "/api/tasks/submit")
    check(len(sub_posts) == 1, "live: طلب إرسال مهمة واحد")
    check(sub_posts and sub_posts[0][3] == {"task_id": TASK_OPEN_ID, "proof": "إثبات تجريبي"}, "live: جسم إرسال المهمة {task_id, proof}")
    wait_sheet_text(page, "قيد المراجعة")
    check("قيد المراجعة" in page.locator("#sheet").inner_text(), "live: شيت المهمة يعرض حالتها الجديدة قيد المراجعة")
    check(money(page) in ("50000", "50000.00"), "live: إرسال المهمة لا يضيف مكافأة فورًا")
    close_sheet(page)

    # مهمة: شيت مهمة ثانية قيد المراجعة لا يعرض زر إرسال
    pending_card = page.locator("#view-home .task[data-id='%s']" % TASK_PENDING_ID)
    check(pending_card.count() >= 1, "live: مهمة قيد المراجعة تظهر في الرئيسية")
    if pending_card.count():
        pending_card.first.click()
        page.wait_for_timeout(350)
        check("مهمة تجريبية ثانية" in page.locator("#sheet").inner_text(), "live: شيت المهمة قيد المراجعة يعرض عنوانها")
        check(page.locator("#taskSubmit").count() == 0, "live: لا زر إرسال لمهمة قيد المراجعة")
        close_sheet(page)

    # سحب: الطرق من /api/withdraw-methods ثم تحقق العميل (أكبر من الرصيد، عنوان قصير) بلا طلب
    methods_before = len(mock.find("GET", "/api/withdraw-methods"))
    page.locator("#view-home [data-action='open-withdraw']").first.click()
    wait_selector(page, "#sheet input[name=withdrawMethod]")
    check(len(mock.find("GET", "/api/withdraw-methods")) > methods_before, "live: فتح شيت السحب يعيد جلب طرق السحب النشطة من الخادم")
    radios = page.evaluate("Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked)")
    check(radios == [METHOD_ID + ":true", METHOD2_ID + ":false"], "live: طرق السحب من /api/withdraw-methods تظهر (شام كاش محددة، تحويل بنكي ثانية)")
    sheet_text = page.locator("#sheet").inner_text()
    check("شام كاش" in sheet_text and "تحويل بنكي" in sheet_text, "live: أسماء الطرق تظهر في الشيت")
    check("الحد الأدنى 5,000.00 ل.س" in sheet_text, "live: الحد الأدنى للطريقة يظهر (5,000 ل.س)")
    check(not page.locator("#withdrawSubmit").is_disabled() and "إرسال طلب السحب" in page.locator("#withdrawSubmit").inner_text(), "live: زر السحب جاهز بعد تحميل الطرق")
    page.locator("#sheet label.radio-card").nth(1).click()
    page.wait_for_timeout(100)
    check(page.locator("#sheet input[name=withdrawMethod][value='%s']" % METHOD2_ID).is_checked(), "live: يمكن اختيار طريقة السحب الثانية")
    page.locator("#sheet label.radio-card").nth(0).click()
    page.wait_for_timeout(100)
    check(page.locator("#sheet input[name=withdrawMethod][value='%s']" % METHOD_ID).is_checked(), "live: الرجوع لطريقة السحب الأولى")
    page.locator("#withdrawAmount").fill("999999")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(300)
    check("المبلغ أكبر من رصيدك المتاح" in page.locator("#withdrawError").inner_text(), "live: سحب أكبر من الرصيد يمنعه العميل")
    check(len(mock.find("POST", "/api/withdraw")) == 0, "live: السحب الأكبر من الرصيد لا يُرسل")
    page.locator("#withdrawAmount").fill("5000")
    page.locator("#withdrawAddress").fill("ab")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(300)
    check("أدخل عنوان استلام صحيحًا" in page.locator("#withdrawError").inner_text(), "live: عنوان سحب قصير يمنعه العميل")
    check(len(mock.find("POST", "/api/withdraw")) == 0, "live: العنوان القصير لا يُرسل")

    # سحب: نجاح
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(700)
    wait_toast(page, "استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.")
    check(page.locator("#toast").inner_text().strip() == "استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.", "live: toast نجاح السحب")
    wd_posts = mock.find("POST", "/api/withdraw")
    check(len(wd_posts) == 1, "live: طلب سحب واحد أُرسل")
    check(wd_posts and wd_posts[0][3] == {"amount_syp": 5000, "method_id": METHOD_ID, "address": "عنوان تجريبي"}, "live: جسم السحب {amount_syp, method_id, address} بلا user_id")
    wait_sheet_text(page, "تم استلام طلب السحب")
    check("تم استلام طلب السحب" in page.locator("#sheet").inner_text(), "live: شيت نجاح السحب يفتح")
    close_sheet(page)
    page.wait_for_timeout(500)
    check(money(page) in ("45000", "45000.00"), "live: الرصيد بعد السحب يعكس balance_syp من الخادم (45,000): %s" % money(page))

    # إيداع الماسات بالنجوم: نجاح (paid)
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(350)
    check(sheet_open(page), "live: بطاقة النجوم تفتح شيت إيداع الماسات")
    star_text = page.locator("#sheet").inner_text()
    check("إيداع الماسات" in star_text and "100 ماسة = 10 نجوم" in star_text, "live: شيت الماس يعرض العنوان وسعر الصرف")
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "live: الباقة الافتراضية 100 ماسة")
    check("10 نجوم" in page.locator("#starSummaryStars").inner_text(), "live: تكلفة الباقة الافتراضية 10 نجوم")
    check(not page.locator("#starSubmit").is_disabled(), "live: زر الدفع بالنجوم مفعّل لحساب نشط")
    check("ادفع 10 نجوم" in page.locator("#starSubmit").inner_text(), "live: نص زر الدفع «ادفع 10 نجوم»")
    page.locator("#sheet .star-pack[data-diamonds='200']").click()
    page.wait_for_timeout(150)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "200 ماسة", "live: اختيار 200 يحدّث ملخص الماس")
    check("20 نجوم" in page.locator("#starSummaryStars").inner_text(), "live: اختيار 200 يحدّث ملخص النجوم (20)")
    check("ادفع 20 نجوم" in page.locator("#starSubmit").inner_text(), "live: نص زر الدفع صار «ادفع 20 نجوم»")
    page.evaluate("window.__invoice = null; window.__invoiceCb = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=3000)
    star_posts = mock.find("POST", "/api/deposit/diamonds")
    check(len(star_posts) == 1, "live: طلب فاتورة نجوم واحد أُرسل")
    check(star_posts and star_posts[0][3] == {"diamonds": 200}, "live: جسم طلب النجوم {diamonds:200} بلا user_id")
    check(star_posts and (star_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب النجوم يحمل هيدر tma")
    check(page.evaluate("window.__invoice") == INVOICE_LINK, "live: openInvoice يُستدعى برابط الفاتورة من الخادم")
    me_before_paid = len(mock.find("GET", "/api/me"))
    page.evaluate("window.__invoiceCb('paid')")
    wait_sheet_text(page, "تمت إضافة ماساتك")
    success_text = page.locator("#sheet").inner_text()
    check(sheet_open(page) and "تم الإيداع" in success_text, "live: شاشة نجاح إيداع الماسات تُفتح بعد الدفع")
    check("تمت إضافة ماساتك" in success_text, "live: شاشة النجاح تعرض «تمت إضافة ماساتك»")
    check("200 ماسة" in page.locator("#sheet .success-facts").inner_text(), "live: حقائق النجاح تعرض 200 ماسة")
    check("20 نجمة" in page.locator("#sheet .success-facts").inner_text(), "live: حقائق النجاح تعرض 20 نجمة")
    check("DIA-0123456789ABCDEF" in success_text, "live: شاشة النجاح تعرض مرجع العملية")
    wait_text(page, "#starSuccessBalance", "320 ماسة")
    check(page.locator("#starSuccessBalance").inner_text().strip() == "320 ماسة", "live: شاشة النجاح تحدّث الرصيد بعد تأكيد الخادم (120 + 200 = 320)")
    check(len(mock.find("GET", "/api/me")) > me_before_paid, "live: الواجهة تعيد جلب /api/me بعد الدفع للتأكد من إضافة الماسات")
    check(page.locator("#diamondAnim svg").count() >= 1, "live: حركة نجاح الماس مرسومة داخل الشاشة (Lottie أو بديل SVG)")
    page.locator("#sheet [data-action='close-sheet']").last.click()
    page.wait_for_timeout(500)
    check(not sheet_open(page), "live: شاشة النجاح تُغلق بزر تم")
    check("320" in page.locator(".diamond-bar").inner_text(), "live: رصيد الماسات في الرئيسية صار 320")
    check(money(page) in ("45000", "45000.00"), "live: الدفع بالنجوم لا يغيّر رصيد الليرة محليًا")

    # إيداع الماسات: إلغاء ثم فشل ثم خطأ خادم
    page.locator("#view-home .star-cta[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(350)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "100 ماسة", "live: إعادة فتح الشيت ترجع الباقة الافتراضية 100")
    page.evaluate("window.__invoiceCb = null; window.__invoice = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=3000)
    page.evaluate("window.__invoiceCb('cancelled')")
    wait_text(page, "#starError", "أُلغيت عملية الدفع. لم تُضف أي ماسة.")
    check(page.locator("#starError").inner_text().strip() == "أُلغيت عملية الدفع. لم تُضف أي ماسة.", "live: إلغاء الدفع يعرض رسالته في النموذج")
    check(sheet_open(page) and not page.locator("#starError").is_hidden(), "live: خطأ الإلغاء ظاهر والشيت ما زال مفتوحًا")
    page.evaluate("window.__invoiceCb = null; window.__invoice = null;")
    page.locator("#starSubmit").click()
    page.wait_for_function("() => typeof window.__invoiceCb === 'function'", timeout=3000)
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
    check(not sheet_open(page), "live: إغلاق شيت الماس")
    star_posts = mock.find("POST", "/api/deposit/diamonds")
    check(len(star_posts) == 4, "live: إجمالي طلبات النجوم 4 (paid + cancelled + failed + خطأ خادم): %d" % len(star_posts))
    check([c[3] for c in star_posts] == [{"diamonds": 200}, {"diamonds": 100}, {"diamonds": 100}, {"diamonds": 100}], "live: أجسام طلبات النجوم صحيحة")

    # إعدادات: مفتاح «إشعار انضمام صديق» (تشغيل/إطفاء) + فشل الحفظ
    page.locator('.nav-btn[data-tab="account"]').click()
    page.wait_for_timeout(250)
    toggle = page.locator("#settingsSection [data-action='toggle-friend-notify']")
    check(toggle.count() == 1 and not toggle.is_disabled(), "live: مفتاح «إشعار انضمام صديق» موجود ومفعّل لحساب نشط")
    check(toggle.get_attribute("aria-checked") == "true", "live: المفتاح يبدأ مفعّلًا من /api/me (notify_friend_join=true)")
    toggle.click()
    wait_toast(page, "تم حفظ الإعداد.")
    check(page.locator("#toast").inner_text().strip() == "تم حفظ الإعداد.", "live: toast حفظ الإعداد")
    set_posts = mock.find("POST", "/api/settings")
    check(len(set_posts) == 1, "live: طلب إعدادات واحد أُرسل")
    check(set_posts and set_posts[0][3] == {"notify_friend_join": False}, "live: جسم الإعدادات {notify_friend_join:false} بلا أي حقل آخر")
    check(set_posts and (set_posts[0][2].get("authorization") or "").startswith("tma "), "live: طلب الإعدادات يحمل هيدر tma")
    page.wait_for_timeout(200)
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
    check(page.locator("#view-account .form-error.setting-note[role='alert']").count() == 1, "live: خطأ حفظ الإعدادات يظهر كتنبيه (role=alert)")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "true", "live: فشل الحفظ لا يقلب المفتاح")
    check(not page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "live: المفتاح يعود قابلًا للنقر بعد فشل الحفظ")
    mock.overrides.pop(("POST", "/api/settings"), None)

    # السجل: حسابي ثم تبويب السجل — يستثني الإيداع والسحب وإيداع الماسات
    acc_log = account_log(page) or {"count": "", "rows": []}
    check(acc_log["count"] == "3 عملية", "live: قسم سجل المعاملات في حسابي يعدّ 3 حركات (task + reward + admin_adjust): %s" % acc_log["count"])
    check(len(acc_log["rows"]) == 3, "live: سجل حسابي يعرض 3 صفوف: %d" % len(acc_log["rows"]))
    check(not any(any(m in r for m in MONEY_NOTES) for r in acc_log["rows"]), "live: سجل حسابي لا يعرض الإيداع/السحب/إيداع الماسات: %s" % acc_log["rows"][:4])
    page.locator("#view-account .row-btn[data-tab='transactions']").click()
    page.wait_for_timeout(250)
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
        page.wait_for_timeout(200)
        cnt = len(tx_texts(page))
        active = page.evaluate("Array.from(document.querySelectorAll('#view-transactions [data-action=set-tx-filter]')).filter(e => e.classList.contains('active')).map(e => e.dataset.filter)")
        check(cnt == expected and active == [flt], "live: فلتر السجل %s يعرض %d حركة ويُعلَّم نشطًا" % (flt, expected))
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
    check(page.locator("#gate a").count() == 0, "gate[%s]: لا روابط تجاوز في البوابة" % mode)
    check(page.locator("#balanceNum").count() == 0 and page.locator("#view-home").inner_text().strip() == "", "gate[%s]: لا يُعرض أي محتوى/بيانات خلف البوابة" % mode)
    check("away" in (page.locator("#nav").get_attribute("class") or "").split(), "gate[%s]: شريط التنقل مخفي خلف البوابة" % mode)
    if extra:
        extra(page, mock)
    check(errors["page"] == [], "gate[%s]: لا أخطاء JavaScript: %s" % (mode, errors["page"][:3]))
    ctx.close()


def extra_rate_limit(page, mock):
    text = page.locator("#gate").inner_text()
    check("ثانية" in text and "أعد المحاولة بعد" in text, "gate[429]: عدّاد الانتظار من Retry-After يظهر")
    check(page.locator("#gateRetry").is_disabled(), "gate[429]: زر إعادة المحاولة معطّل أثناء التهدئة")
    check("انتظر" in page.locator("#gateRetry").inner_text(), "gate[429]: نص الزر يعرض الانتظار")


def extra_down_retry(page, mock):
    check(page.locator("#gate [data-action='retry-load']").count() == 1, "gate[down]: زر إعادة المحاولة متاح")
    mock.mode = "ok"
    page.locator("#gate [data-action='retry-load']").click()
    page.wait_for_timeout(900)
    check(not page.locator("#gate").is_visible(), "gate[down]: إعادة المحاولة بعد عودة الخدمة تختفي البوابة")
    check(visible_views(page) == ["view-home"], "gate[down]: الرئيسية تظهر بعد إعادة المحاولة")
    check(money(page) in ("50000", "50000.00"), "gate[down]: الرصيد يظهر بعد إعادة المحاولة: %s" % money(page))


def test_rate_limited_write(browser):
    mock = LiveMock()
    mock.on("POST", "/api/deposit", 429, err_body("rate_limited"), headers={"Retry-After": "60"})
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    page.locator("#depositAmount").fill("1000")
    page.locator("#depositSubmit").click()
    page.wait_for_timeout(600)
    err_text = page.locator("#depositError").inner_text()
    check("تم تجاوز عدد الطلبات المسموح به" in err_text, "429write: خطأ التجاوز يظهر في نموذج الإيداع")
    check("ثانية" in err_text, "429write: الخطأ يذكر مدة الانتظار من Retry-After")
    check(page.locator("#depositSubmit").is_disabled(), "429write: زر الإيداع يتعطّل أثناء التهدئة")
    check("انتظر" in page.locator("#depositSubmit").inner_text(), "429write: نص الزر يعرض الانتظار")
    check(len(mock.find("POST", "/api/deposit")) == 1, "429write: طلب إيداع واحد فقط أُرسل")
    close_sheet(page)
    # أثناء التهدئة: شيت الماس يفتح وزر الدفع معطّل بانتظار انتهاء العدّاد
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(350)
    check(page.locator("#starSubmit").is_disabled() and "انتظر" in page.locator("#starSubmit").inner_text(), "429write: زر الدفع بالنجوم معطّل أثناء التهدئة")
    check("تم تجاوز عدد الطلبات المسموح به" in page.locator("#starError").inner_text(), "429write: رسالة التهدئة تظهر في شيت الماس")
    page.locator("#starSubmit").click(force=True)
    page.wait_for_timeout(250)
    check(len(mock.find("POST", "/api/deposit/diamonds")) == 0, "429write: لا طلب نجوم أثناء التهدئة")
    close_sheet(page)
    check(errors["page"] == [], "429write: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_restricted_account(browser):
    mock = LiveMock()
    mock.on("GET", "/api/me", 200, profile_body(status="restricted"))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    check(not page.locator("#gate").is_visible(), "restricted: الحساب المقيّد يرى الرئيسية (قراءة فقط)")
    check(page.locator("#view-home [data-action='open-deposit']").first.is_disabled(), "restricted: زر الإيداع معطّل")
    check(page.locator("#view-home [data-action='open-withdraw']").first.is_disabled(), "restricted: زر السحب معطّل")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "restricted: شارة النجوم «غير متاح»")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(350)
    check(page.locator("#starSubmit").is_disabled(), "restricted: زر الدفع بالنجوم معطّل")
    check("الدفع غير متاح لهذا الحساب" in page.locator("#starSubmit").inner_text(), "restricted: نص زر النجوم للحساب المقيّد")
    close_sheet(page)
    page.locator('.nav-btn[data-tab="account"]').click()
    page.wait_for_timeout(250)
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "restricted: مفتاح إشعار الصديق معطّل")
    page.locator('.nav-btn[data-tab="transactions"]').click()
    page.wait_for_timeout(250)
    check(len(tx_texts(page)) == 3, "restricted: السجل يبقى قابلًا للقراءة (3 حركات)")
    check(errors["page"] == [], "restricted: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_star_without_open_invoice(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=tg_script(open_invoice=False), errors=errors)
    check(not page.locator("#gate").is_visible(), "no-openInvoice: التطبيق يفتح عاديًا")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(350)
    page.locator("#starSubmit").click()
    wait_text(page, "#starError", "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.")
    check(page.locator("#starError").inner_text().strip() == "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.", "no-openInvoice: رسالة عدم توفر الدفع تظهر")
    check(len(mock.find("POST", "/api/deposit/diamonds")) == 0, "no-openInvoice: لا يُرسل طلب فاتورة بلا openInvoice")
    check(page.evaluate("typeof window.__invoice") == "undefined", "no-openInvoice: لم تُفتح أي فاتورة")
    check(errors["page"] == [], "no-openInvoice: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_withdraw_methods_error_retry(browser):
    mock = LiveMock()
    mock.on("GET", "/api/withdraw-methods", 500, err_body("db_error", "خطأ في الخادم."))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors)
    check(visible_views(page) == ["view-home"], "methods-err: فشل طرق السحب لا يمنع فتح الرئيسية")
    page.locator("#view-home [data-action='open-withdraw']").first.click()
    wait_text(page, "#sheet .form-note.danger", "تعذّر جلب طرق السحب")
    sheet_text = page.locator("#sheet").inner_text()
    check("تعذّر جلب طرق السحب: خطأ في الخادم." in sheet_text, "methods-err: رسالة خطأ طرق السحب تظهر في الشيت")
    check(page.locator("#sheet [data-action='retry-withdraw-methods']").count() == 1, "methods-err: زر إعادة المحاولة متاح")
    check(page.locator("#withdrawSubmit").is_disabled(), "methods-err: زر السحب معطّل عند فشل الطرق")
    check("تعذّر تحميل الطرق" in page.locator("#withdrawSubmit").inner_text(), "methods-err: نص زر السحب عند الفشل")
    check(page.locator("#sheet input[name=withdrawMethod]").count() == 0, "methods-err: لا طرق سحب وهمية عند الفشل")
    mock.overrides.pop(("GET", "/api/withdraw-methods"), None)
    page.locator("#sheet [data-action='retry-withdraw-methods']").click()
    wait_selector(page, "#sheet input[name=withdrawMethod]")
    radios = page.evaluate("Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked)")
    check(radios == [METHOD_ID + ":true", METHOD2_ID + ":false"], "methods-err: إعادة المحاولة تجلب الطرق من الخادم")
    check(not page.locator("#withdrawSubmit").is_disabled() and "إرسال طلب السحب" in page.locator("#withdrawSubmit").inner_text(), "methods-err: زر السحب يعود جاهزًا بعد النجاح")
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
        check(page.locator("#gateRetry").count() == 0, "%s: لا زر إعادة محاولة" % label)
        check(page.locator("#gate [data-action='retry-load']").count() == 0, "%s: لا زر تحميل في البوابة" % label)
        check(page.locator("#gate a").count() == 0, "%s: لا روابط في البوابة" % label)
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
    check(page.locator("#gateRetry").count() == 0, "no-initdata: لا زر إعادة محاولة")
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
    if failures:
        for f in failures:
            print("  -", f)
        sys.exit(1)
    sys.exit(0)

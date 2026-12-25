#!/usr/bin/env python3
"""اختبارات قبول لتدفقات واجهة Mini App (تمنّها) عبر Playwright.

التشغيل:
    python3 tests/miniapp.flows.test.py

تعمل على ملف محلي (file://tamnhaapp/ui/index.html) بلا أي طلب حقيقي:
- وضع المعاينة (?demo=1): لا طلبات API إطلاقًا؛ أي طلب خارجي (عدا سكربت telegram.org المعترض) يفشل الاختبار.
- الوضع الحي الوهمي: تعترض الطلبات إلى tamnha-api وتُرَدّ ببيانات fixtures وهمية، وwindow.Telegram.WebApp وهمي.

الواجهة الجديدة (app.js + bridge.js) تبني المشاهد ديناميكيًا وتفتح شيتات سفلية (#sheetLayer/#sheet) بدل toast.
"""
import json
import os
import sys
from urllib.parse import parse_qs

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
    "account": "view-account",
}

# fixtures وهمية فقط (لا حسابات ولا مفاتيح إنتاج)
FAKE_INIT_DATA = "auth_date=1&user=%7B%22id%22%3A777000111%7D&hash=deadbeef"
FAKE_TG_SCRIPT = """
window.TAMNHA_CONFIG = { withdrawMethods: [
  { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'شام كاش', min_syp: 5000 },
  { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'تحويل بنكي', min_syp: 10000 }
] };
window.Telegram = { WebApp: {
  initData: 'auth_date=1&user=%7B%22id%22%3A777000111%7D&hash=deadbeef',
  initDataUnsafe: { user: { id: 777000111, first_name: 'مستخدم أ', username: 'user_a_fake' } },
  ready(){}, expand(){}, setHeaderColor(){}, setBackgroundColor(){}, disableVerticalSwipes(){}, onEvent(){},
  BackButton: { onClick(fn){ window.__back = fn; }, offClick(){}, show(){}, hide(){} }
} };
"""
USER_ID = "11111111-1111-4111-8111-111111111111"
TASK_OPEN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
TASK_PENDING_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
METHOD_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
METHOD2_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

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


def profile_body(status="active", balance=50000, banned=False):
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
            "diamonds": 120,
            "is_banned": banned,
            "status": status,
            "created_at": "2026-12-01T00:00:00Z",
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

TX_BODY = {
    "ok": True,
    "items": [
        {
            "id": "t1",
            "user_id": USER_ID,
            "kind": "deposit",
            "amount_syp": 1500,
            "amount_diamonds": None,
            "note": "إيداع تجريبي",
            "ref": "A-1",
            "created_at": "2026-12-24T00:00:00Z",
        }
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
        self.mode = "ok"  # ok | unauthorized | banned | rate_limited | down | restricted
        self.balance = 50000  # يتغير بعد سحب ناجح كما يفعل الخادم الحقيقي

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
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(profile_body(balance=self.balance)))
        if path == "/api/tasks":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(TASKS_BODY))
        if path == "/api/transactions":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(TX_BODY))
        if path == "/api/withdrawals":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(WITHDRAWALS_BODY))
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


def wait_toast(page, expected, timeout=2.5):
    page.wait_for_function(
        "(m) => { const t = document.getElementById('toast'); return t && t.textContent === m && t.classList.contains('show'); }",
        arg=expected,
        timeout=timeout * 1000,
    )


def wait_sheet_text(page, text, timeout=2.5):
    page.wait_for_function(
        "(m) => { const s = document.getElementById('sheet'); return s && s.textContent.includes(m); }",
        arg=text,
        timeout=timeout * 1000,
    )


def new_page(browser, url, handler=None, tg_script=None, errors=None):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
    page = ctx.new_page()
    if errors is not None:
        page.on("pageerror", lambda e: errors["page"].append(str(e)))
        page.on("console", lambda m: errors["console"].append(m.text) if m.type == "error" else None)
    if handler is not None:
        page.route("**/*", handler)
    if tg_script:
        page.add_init_script(tg_script)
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
    ctx, page = new_page(browser, URL_DEMO, guard.handler, errors=errors)

    # 1) التحميل الأساسي
    check("تمنّها" in page.title(), "demo: عنوان الصفحة يحمل اسم التطبيق")
    check(visible_views(page) == ["view-home"], "demo: الرئيسية هي العرض الظاهر وحده عند التحميل")
    check(page.locator(".nav-btn").count() == 4, "demo: شريط التنقل فيه 4 تبويبات")
    check(page.locator("#balanceNum").inner_text().strip() == "125,000", "demo: الرصيد التجريبي الابتدائي 125,000")
    check(page.locator("#view-home .task[data-action='open-task']").count() >= 1, "demo: الرئيسية تعرض مهام اليوم")

    # 2) تبديل التبويبات الأربعة
    for name in ["tasks", "rewards", "account", "home"]:
        page.locator('.nav-btn[data-tab="%s"]' % name).click()
        page.wait_for_timeout(120)
        check(visible_views(page) == [VIEWS[name]], "demo: التبويب %s يعرض %s وحده" % (name, VIEWS[name]))
        active = page.locator(".nav-btn.active").get_attribute("data-tab")
        check(active == name, "demo: التبويب النشط %s" % name)
        selected = page.locator('.nav-btn[data-tab="%s"]' % name).get_attribute("aria-selected")
        check(selected == "true", "demo: aria-selected صحيح للتبويب %s" % name)

    # 3) زر الشعار يعيد للرئيسية (زر الرجوع الخاص بتيليجرام يُختبر في الوضع الحي)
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
    task_title = first_task.inner_text().strip().splitlines()[0] if first_task.inner_text().strip() else ""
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

    # 6) شيت الإيداع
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
    close_sheet(page)
    check(not sheet_open(page), "demo: زر الإغلاق يغلق شيت الإيداع")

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

    # 11) «عرض الكل» في الرئيسية ينقل للمهام، وزر الحساب في الرئيسية ينقل لحسابي
    page.locator('.nav-btn[data-tab="home"]').click()
    page.wait_for_timeout(200)
    page.locator('#view-home .link[data-tab="tasks"]').first.click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-tasks"], "demo: «عرض الكل» في الرئيسية ينقل لتبويب المهام")
    page.locator('.nav-btn[data-tab="home"]').click()
    page.wait_for_timeout(200)
    page.locator('#view-home .link[data-tab="account"]').first.click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-account"], "demo: رابط العمليات في الرئيسية ينقل لحسابي")
    page.locator("#avatarBtn").click()
    page.wait_for_timeout(200)
    check(visible_views(page) == ["view-account"], "demo: زر الصورة ينقل لحسابي")

    # 12) تبويب حسابي: سياسة البيانات وشيت مسح البيانات المحلية
    page.locator("#view-account [data-action='open-data-policy']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and "سياسة البيانات" in page.locator("#sheet").inner_text(), "demo: شيت سياسة البيانات يفتح")
    close_sheet(page)
    page.locator("#view-account [data-action='clear-local']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and page.locator("[data-action='confirm-clear-local']").count() == 1, "demo: شيت مسح البيانات المحلية يفتح")
    close_sheet(page)

    # 13) لا أخطاء ولا طلبات API في وضع المعاينة
    check(errors["page"] == [], "demo: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(errors["console"] == [], "demo: لا أخطاء console: %s" % errors["console"][:3])
    check(guard.api_calls == [], "demo: لا أي طلب API في وضع المعاينة: %s" % guard.api_calls[:3])
    check(guard.external == [], "demo: لا طلبات شبكة خارجية: %s" % guard.external[:3])

    # 14) اتجاه RTL وسلامة البنية
    check(page.locator("html").get_attribute("dir") == "rtl", "demo: اتجاه الصفحة RTL")
    check(page.locator("html").get_attribute("lang") == "ar", "demo: لغة الصفحة ar")
    check(page.locator("#toast").get_attribute("role") == "status", "demo: التوست منطقة إعلان للحالة")

    ctx.close()


# ============================ 2) الوضع الحي الوهمي ============================

def test_live_flow(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg_script=FAKE_TG_SCRIPT, errors=errors)

    check(visible_views(page) == ["view-home"], "live: الرئيسية ظاهرة بعد التحميل")
    check(not page.locator("#gate").is_visible(), "live: لا بوابة حجب مع رد سليم")
    check(page.locator("#balanceNum").inner_text().strip() == "50,000", "live: الرصيد من /api/me يظهر (50,000)")
    check("120" in page.locator(".diamond-bar").inner_text() or "120" in page.locator("#view-home").inner_text(), "live: رصيد الماسات يظهر (120)")
    check("مهمة تجريبية مفتوحة" in page.locator("#view-home").inner_text(), "live: مهام اليوم تُرسم من /api/tasks")

    me_calls = mock.find("GET", "/api/me")
    check(len(me_calls) == 1, "live: /api/me يُطلب مرة واحدة")
    check(me_calls and (me_calls[0][2].get("authorization") or "").startswith("tma "), "live: هيدر Authorization يبدأ بـ tma ")
    check(me_calls and FAKE_INIT_DATA in (me_calls[0][2].get("authorization") or ""), "live: الهيدر يحمل initData الوهمي كما هو")
    check(len(mock.find("GET", "/api/tasks")) >= 1, "live: /api/tasks يُطلب")
    check(len(mock.find("GET", "/api/transactions")) >= 1, "live: /api/transactions يُطلب")
    check(len(mock.find("GET", "/api/withdrawals")) >= 1, "live: /api/withdrawals يُطلب")
    check(not [c for c in mock.calls if c[0] == "EXTERNAL"], "live: لا طلبات خارج API الوهمي")

    # زر الرجوع (BackButton) في تيليجرام: يُفعّل في التبويبات غير الرئيسية ويعيد للرئيسية
    for name in ["tasks", "rewards", "account"]:
        page.locator('.nav-btn[data-tab="%s"]' % name).click()
        page.wait_for_timeout(120)
        has_back = page.evaluate("typeof window.__back === 'function'")
        check(has_back, "live: زر الرجوع مفعّل في تبويب %s" % name)
        if has_back:
            page.evaluate("window.__back()")
        page.wait_for_timeout(150)
        check(visible_views(page) == ["view-home"], "live: الرجوع من %s يعيد للرئيسية" % name)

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
    check(page.locator("#balanceNum").inner_text().strip() == "50,000", "live: الإيداع المعلّق لا يضيف للرصيد")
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
    page.locator("#view-home .task[data-action='open-task']").first.click()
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
    check(page.locator("#balanceNum").inner_text().strip() == "50,000", "live: إرسال المهمة لا يضيف مكافأة فورًا")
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

    # سحب: تحقق العميل (أكبر من الرصيد، عنوان قصير) بلا طلب
    page.locator("#view-home [data-action='open-withdraw']").first.click()
    page.wait_for_timeout(350)
    radios = page.evaluate("Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked)")
    check(radios == [METHOD_ID + ":true", METHOD2_ID + ":false"], "live: طرق السحب من TAMNHA_CONFIG تظهر (شام كاش محددة، تحويل بنكي ثانية)")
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
    check(page.locator("#balanceNum").inner_text().strip() == "45,000", "live: الرصيد بعد السحب يعكس balance_syp من الخادم (45,000)")

    js_console = [m for m in errors["console"] if "Failed to load resource" not in m]
    check(errors["page"] == [], "live: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(js_console == [], "live: لا أخطاء console غير ضجيج 400 المتعمّد: %s" % js_console[:3])
    ctx.close()


# ============================ 3) حالات البوابة والأخطاء ============================

def gate_scenario(browser, mode, expected_title, extra=None):
    mock = LiveMock()
    mock.mode = mode
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg_script=FAKE_TG_SCRIPT, errors=errors)
    gate = page.locator("#gate")
    check(gate.is_visible(), "gate[%s]: البوابة ظاهرة" % mode)
    check(expected_title in gate.inner_text(), "gate[%s]: الرسالة «%s»" % (mode, expected_title))
    check(page.locator("#gate a[href*='demo=1']").count() == 1, "gate[%s]: رابط تجربة الواجهة ببيانات عرض متاح" % mode)
    if extra:
        extra(page, mock)
    check(errors["page"] == [], "gate[%s]: لا أخطاء JavaScript: %s" % (mode, errors["page"][:3]))
    ctx.close()


def extra_rate_limit(page, mock):
    check("59" in page.locator("#gate").inner_text() or "60" in page.locator("#gate").inner_text(), "gate[429]: عدّاد الانتظار من Retry-After يظهر")


def extra_down_retry(page, mock):
    check(page.locator("#gate [data-action='retry-load']").count() == 1, "gate[down]: زر إعادة المحاولة متاح")
    mock.mode = "ok"
    page.locator("#gate [data-action='retry-load']").click()
    page.wait_for_timeout(900)
    check(not page.locator("#gate").is_visible(), "gate[down]: إعادة المحاولة بعد عودة الخدمة تختفي البوابة")
    check(visible_views(page) == ["view-home"], "gate[down]: الرئيسية تظهر بعد إعادة المحاولة")
    check(page.locator("#balanceNum").inner_text().strip() == "50,000", "gate[down]: الرصيد يظهر بعد إعادة المحاولة")


def test_rate_limited_write(browser):
    mock = LiveMock()
    mock.on("POST", "/api/deposit", 429, err_body("rate_limited"), headers={"Retry-After": "60"})
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg_script=FAKE_TG_SCRIPT, errors=errors)
    page.locator("#view-home [data-action='open-deposit']").first.click()
    page.wait_for_timeout(350)
    page.locator("#depositAmount").fill("1000")
    page.locator("#depositSubmit").click()
    page.wait_for_timeout(600)
    err_text = page.locator("#depositError").inner_text()
    check("تم تجاوز عدد الطلبات المسموح به" in err_text, "429write: خطأ التجاوز يظهر في نموذج الإيداع")
    check("60" in err_text, "429write: الخطأ يذكر مدة الانتظار من Retry-After")
    check(page.locator("#depositSubmit").is_disabled(), "429write: زر الإيداع يتعطّل أثناء التهدئة")
    check("60" in page.locator("#depositSubmit").inner_text() or "انتظر" in page.locator("#depositSubmit").inner_text(), "429write: نص الزر يعرض الانتظار")
    check(len(mock.find("POST", "/api/deposit")) == 1, "429write: طلب إيداع واحد فقط أُرسل")
    check(errors["page"] == [], "429write: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_restricted_account(browser):
    mock = LiveMock()
    mock.on("GET", "/api/me", 200, profile_body(status="restricted"))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg_script=FAKE_TG_SCRIPT, errors=errors)
    check(not page.locator("#gate").is_visible(), "restricted: الحساب المقيّد يرى الرئيسية (قراءة فقط)")
    check(page.locator("#view-home [data-action='open-deposit']").first.is_disabled(), "restricted: زر الإيداع معطّل")
    check(page.locator("#view-home [data-action='open-withdraw']").first.is_disabled(), "restricted: زر السحب معطّل")
    ctx.close()


def test_live_banned(browser):
    mock = LiveMock()
    mock.mode = "banned"
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg_script=FAKE_TG_SCRIPT, errors=errors)
    check(page.locator("#gate").is_visible() and "هذا الحساب موقوف" in page.locator("#gate").inner_text(), "banned: حساب محظور يرى بوابة «هذا الحساب موقوف»")
    ctx.close()


def test_health_no_auth(browser):
    """بدون initData: الواجهة لا ترسل Authorization، والـ API يرد 401 فتُظهر بوابة تيليجرام."""
    mock = LiveMock()
    mock.mode = "unauthorized"
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, errors=errors)
    me_calls = mock.find("GET", "/api/me")
    check(len(me_calls) == 1, "no-initdata: /api/me يُطلب مرة واحدة")
    check(me_calls and "authorization" not in {k.lower() for k in me_calls[0][2].keys()}, "no-initdata: لا هيدر Authorization بلا initData")
    check(page.locator("#gate").is_visible() and "افتح التطبيق من داخل تيليجرام" in page.locator("#gate").inner_text(), "no-initdata: بوابة «افتح التطبيق من داخل تيليجرام»")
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
        test_live_banned(browser)
        test_health_no_auth(browser)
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

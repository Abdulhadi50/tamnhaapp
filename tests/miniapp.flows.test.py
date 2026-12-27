#!/usr/bin/env python3
"""اختبارات قبول لتدفقات واجهة Mini App (تمنّها) عبر Playwright — واجهة «الرجوع» الأبيض/الأسود (54d0860).

التشغيل:
    python3 tests/miniapp.flows.test.py

تعمل على ملف محلي (file://tamnhaapp/ui/index.html) بلا أي طلب حقيقي:
- وضع المعاينة (?demo=1): لا طلبات API إطلاقًا؛ أي طلب خارجي (عدا سكربت telegram.org المعترض) يفشل الاختبار.
- الوضع الحي الوهمي: تعترض الطلبات إلى tamnha-api وتُرَدّ ببيانات fixtures وهمية، وwindow.Telegram.WebApp وهمي.

ملاحظات واجهة «الرجوع» (54d0860 / بناء 322732b):
- البوابة: التطبيق لا يفتح إلا داخل تيليجرام (Telegram.WebApp.initData نص غير فارغ) حتى في وضع المعاينة.
- 5 تبويبات أيقونات فقط بلا عناوين نصية: home / tasks / rewards / transactions / account؛ الترويسة العلوية فيها الجرس
  وصورة الحساب فقط (بلا تحية ولا اسم ولا قائمة) وضبابية علوية 5% (.top-frost)، والترس صورة icons8 لتبويب «حسابي»
  مع بديل SVG محلي عند فشلها.
- الرئيسية: تحية وسطر ترحيب (.hello)، بطاقة رصيد داكنة (رقم الليرة fmtSypHtml + الماسات بأيقونة #i-gem الأصلية بلا Lottie
  + زر العين + ثلاثة أزرار: إضافة أموال/العمليات/الحساب)، شبكة خدمات سريعة من 4 أزرار (تحويل/بطاقاتي/استرداد كود/القسائم)،
  بطاقة «عجلة الحظ» للعرض (رسمة SVG بعشرة قطاعات + زر «جرّب حظك» يفتح الصفحة)، بطاقة «إيداع الماسات بالنجوم»،
  «مهام اليوم» (أول 3 مهام + شريحة «N متاحة»)، «آخر العمليات» (أحدث حركتين غير ماليتين).
- عجلة الحظ صفحة منفصلة (page-mode) بعنوان «عجلة الحظ» ووصف «جرّب حظك مرة كل يوم»: بطاقة العجلة بلا رأس مكرر،
  زر «جرّب حظك» أو «جارٍ الدوران...» أو رسالة «جرّبت اليوم — رجّع غدًا».
- الجوائز: «الجوائز» + بطاقة رصيد الماسات (.gems-card) + مدخل عجلة الحظ (.wheel-entry) + بطاقة النجوم + متجر الجوائز + خطوات الجمع.
- حسابي: بطاقة بروفايل + ثلاث إحصاءات + زرّا «إيداع الماسات» و«سحب» + صف «سجل المعاملات» (يفتح تبويب السجل، بلا صفوف داخله)
  + طلبات السحب + الإحالة + الإعدادات (إشعار الصديق + تبديل اللغة) + سطر الإصدار. لا زر «تحديث المعلومات».
- الإيداع بالنجوم/TON والسحب والإحالة والقسائم وبطاقاتي والاسترداد والتحويل صفحات كاملة (page-mode).
- السجل يستثني الإيداع والسحب وإيداع الماسات في الواجهة فقط.
- التحميل الكسول: الرئيسية تجلب /api/me + /api/transactions + /api/wheel، ثم المهام → /api/tasks،
  الجوائز → لا جديد (rewards غير مثبت في الجسر)، السجل → لا جديد، حسابي → /api/withdrawals، صفحة السحب → /api/withdraw-methods،
  صفحة الإحالة → /api/referral، القسائم → /api/vouchers، بطاقاتي → /api/my-vouchers.
- عجلة الحظ: GET /api/wheel (10 جوائز: ماسات حتى 2000 وليرات حتى 200 وقطاعا «حظ أوفر»)،
  POST /api/wheel/spin → { prize:{kind,amount}, spins_left, balance_syp, diamonds }؛ بعد نفاد المحاولة تظهر
  «جرّبت اليوم — رجّع غدًا»، وعند no_spins من الخادم يظهر توست بنفس النص.
- الصور الخارجية الوحيدة المسموح بها صور icons8 الزخرفية (ترس «حسابي» وشارة نتيجة التحويل)؛ الاختبار يقطعها محليًا
  فلا يخرج أي طلب للشبكة، ويفشل أي مضيف خارجي آخر. عند قطع صورة الترس يجب أن يظهر بديل SVG المحلي.
- طرق السحب: شام كاش (محددة) + بايننس (متاحة) + ليرتك (مقفلة «قريبًا»).
"""
import copy
import json
import os
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, "ui", "index.html")
URL = "file://" + UI
URL_DEMO = URL + "?demo=1"
API = "https://tamnha-api.starlimitedcom.workers.dev"

# صور زخرفية خارجية تسمح بها الواجهة الحالية (ترس تبويب «حسابي» وشارة نتيجة التحويل)،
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
VOUCHER_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff"
INVOICE_LINK = "https://t.me/$fake_invoice_test"
TON_ADDRESS = "UQTESTADDRESS"
TON_MEMO = "TAM-ABC123"
DIAMOND_PACKS = [100, 200, 300, 500, 750, 1000, 2000, 5000]
OTHER_TG_ID = 777000222

# توزيع عجلة الحظ النهائي (012/013): 10 بطاقات، 20% كبرى (2000 ماسة + 200 ل.س)، 20% فارغة.
WHEEL_PRIZES = [
    {"id": "p1", "kind": "diamonds", "amount": 25, "weight": 10, "sort_order": 1},
    {"id": "p2", "kind": "diamonds", "amount": 2000, "weight": 10, "sort_order": 2},
    {"id": "p3", "kind": "syp", "amount": 50, "weight": 10, "sort_order": 3},
    {"id": "p4", "kind": "none", "amount": 0, "weight": 10, "sort_order": 4},
    {"id": "p5", "kind": "diamonds", "amount": 100, "weight": 10, "sort_order": 5},
    {"id": "p6", "kind": "syp", "amount": 200, "weight": 10, "sort_order": 6},
    {"id": "p7", "kind": "diamonds", "amount": 250, "weight": 10, "sort_order": 7},
    {"id": "p8", "kind": "syp", "amount": 100, "weight": 10, "sort_order": 8},
    {"id": "p9", "kind": "diamonds", "amount": 500, "weight": 10, "sort_order": 9},
    {"id": "p10", "kind": "none", "amount": 0, "weight": 10, "sort_order": 10},
]
WHEEL_SEG_TEXT = ["25", "2,000", "50", "حظ", "100", "200", "250", "100", "500", "أوفر"]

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


def profile_body(status="active", balance=50000, banned=False, notify=True, diamonds=120, admin=False):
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
            "is_admin": admin,
        },
    }


TASKS_FIXTURE = [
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
]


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
    "earnings_diamonds": 30,
    "reward_referrer_diamonds": 20,
    "reward_referred_diamonds": 10,
}

VOUCHERS_FIXTURE = [
    {
        "id": VOUCHER_ID,
        "title_ar": "بطاقة رصيد 10,000 ل.س",
        "title_en": "10,000 SYP balance card",
        "amount_syp": 10000,
        "price_syp": 9000,
        "available_count": 2,
        "active": True,
    },
    {
        "id": "voucher-sold-out",
        "title_ar": "شحن موبايل 5,000 ل.س",
        "amount_syp": 5000,
        "price_syp": 4500,
        "available_count": 0,
        "active": True,
    },
]

OTHER_USER = {
    "telegram_id": OTHER_TG_ID,
    "username": "user_b_fake",
    "first_name": "مستخدم ب",
    "photo_url": None,
}


def err_body(code, message="fixture error"):
    return {"ok": False, "error": {"code": code, "message": message}}


class LiveMock:
    """خادم API وهمي في الذاكرة: يرد ببيانات fixtures ويسجّل كل طلب."""

    def __init__(self):
        self.calls = []  # (method, path, headers, json_body)
        self.overrides = {}  # (method, path) -> (status, body_dict, extra_headers)
        self.mode = "ok"  # ok | unauthorized | banned | rate_limited | down
        self.balance = 50000  # يتغير بعد سحب/تحويل/استرداد كما يفعل الخادم الحقيقي
        self.notify = True  # إعداد notify_friend_join الحالي على الخادم
        self.diamonds = 120  # رصيد الماسات على الخادم (يزيد بعد دفع نجوم مؤكَّد أو عجلة)
        self.admin = False  # is_admin في /api/me
        self.ton_credited = []  # ما يُرجعه /api/ton/check في credited
        self.unknown = []  # مسارات GET غير معروفة (تُخدم برد فارغ حتى لا تنكسر الواجهة)
        self.images = []  # صور زخرفية خارجية مسموح بها (تُقطع محليًا)
        # عجلة الحظ
        self.wheel_prizes = copy.deepcopy(WHEEL_PRIZES)
        self.spins_left = 1
        self.spin_prize = {"kind": "diamonds", "amount": 250}
        self.spin_error = None  # (status, body) لاختبار أخطاء التدوير
        # المهام: نسخة قابلة للتعديل حتى يعكس /api/tasks حالة «قيد المراجعة» بعد الإرسال
        self.tasks = copy.deepcopy(TASKS_FIXTURE)
        # القسائم
        self.vouchers = copy.deepcopy(VOUCHERS_FIXTURE)
        self.my_vouchers = []
        self.redeem_amount = 5000

    def on(self, method, path, status, body, headers=None):
        self.overrides[(method, path)] = (status, body, headers or {})

    def reply(self, route, status, body, headers=None):
        return route.fulfill(
            status=status,
            content_type="application/json",
            headers=headers or {},
            body=json.dumps(body),
        )

    def profile(self, status="active"):
        return profile_body(
            status=status,
            balance=self.balance,
            notify=self.notify,
            diamonds=self.diamonds,
            admin=self.admin,
        )

    def wheel_body(self):
        return {
            "ok": True,
            "prizes": self.wheel_prizes,
            "spins_left": self.spins_left,
            "daily_spins": 1,
            "balance_syp": self.balance,
            "diamonds": self.diamonds,
        }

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
            return self.reply(route, 200, self.profile())
        if path == "/api/tasks":
            return self.reply(route, 200, {"ok": True, "tasks": self.tasks})
        if path == "/api/transactions":
            return self.reply(route, 200, TX_BODY)
        if path == "/api/withdrawals":
            return self.reply(route, 200, WITHDRAWALS_BODY)
        if req.method == "GET" and path == "/api/wheel":
            return self.reply(route, 200, self.wheel_body())
        if req.method == "POST" and path == "/api/wheel/spin":
            if self.spin_error:
                status, body = self.spin_error
                return self.reply(route, status, body)
            prize = dict(self.spin_prize or {"kind": "none", "amount": 0})
            kind = prize.get("kind") or "diamonds"
            amount = float(prize.get("amount") or 0)
            if kind == "diamonds":
                self.diamonds += int(amount)
            elif kind == "syp":
                self.balance += amount
            self.spins_left = max(0, self.spins_left - 1)
            return self.reply(
                route,
                200,
                {
                    "ok": True,
                    "prize": {"kind": kind, "amount": int(amount) if kind != "syp" else amount},
                    "spins_left": self.spins_left,
                    "daily_spins": 1,
                    "balance_syp": self.balance,
                    "diamonds": self.diamonds,
                },
            )
        if req.method == "GET" and path == "/api/withdraw-methods":
            return self.reply(route, 200, WITHDRAW_METHODS_BODY)
        if req.method == "GET" and path == "/api/referral":
            return self.reply(route, 200, REFERRAL_BODY)
        if req.method == "GET" and path == "/api/vouchers":
            return self.reply(route, 200, {"ok": True, "vouchers": self.vouchers})
        if req.method == "GET" and path == "/api/my-vouchers":
            return self.reply(route, 200, {"ok": True, "vouchers": self.my_vouchers})
        if req.method == "POST" and path == "/api/vouchers/buy":
            vid = parsed.get("voucher_id") if isinstance(parsed, dict) else None
            target = None
            for v in self.vouchers:
                if v["id"] == vid:
                    target = v
                    break
            if not target or target.get("available_count", 0) <= 0:
                return self.reply(route, 400, err_body("sold_out", "نفدت هذه القسيمة حاليًا."))
            target["available_count"] -= 1
            self.balance -= target["price_syp"]
            code = "VCH-FAKE-0001"
            self.my_vouchers.insert(
                0,
                {
                    "id": "mv-fixture-1",
                    "code": code,
                    "title_ar": target["title_ar"],
                    "title_en": target.get("title_en", ""),
                    "amount_syp": target["amount_syp"],
                    "price_syp": target["price_syp"],
                    "created_at": "2026-12-27T00:00:00Z",
                    "status": "active",
                },
            )
            return self.reply(
                route,
                201,
                {
                    "ok": True,
                    "code": code,
                    "voucher": {
                        "id": target["id"],
                        "title_ar": target["title_ar"],
                        "title_en": target.get("title_en", ""),
                        "amount_syp": target["amount_syp"],
                        "price_syp": target["price_syp"],
                    },
                    "balance": self.balance,
                },
            )
        if req.method == "POST" and path == "/api/redeem":
            code = parsed.get("code") if isinstance(parsed, dict) else None
            if code != "CODE-FAKE-123":
                return self.reply(route, 400, err_body("invalid_code", "الكود غير صحيح."))
            self.balance += self.redeem_amount
            return self.reply(
                route,
                200,
                {"ok": True, "amount_syp": self.redeem_amount, "balance": self.balance},
            )
        if req.method == "GET" and path == "/api/users/search":
            query = ""
            if "?" in url:
                qs = url.split("?", 1)[1]
                for pair in qs.split("&"):
                    if pair.startswith("q="):
                        from urllib.parse import unquote_plus

                        query = unquote_plus(pair[2:])
            match = ("user_b" in query) or (str(OTHER_TG_ID) in query)
            return self.reply(route, 200, {"ok": True, "users": [OTHER_USER] if match else []})
        if req.method == "POST" and path == "/api/transfer":
            amount = float(parsed.get("amount_syp") or 0) if isinstance(parsed, dict) else 0
            self.balance -= amount
            return self.reply(
                route,
                200,
                {
                    "ok": True,
                    "to": {
                        "name": OTHER_USER["first_name"],
                        "username": OTHER_USER["username"],
                        "telegram_id": OTHER_TG_ID,
                        "photo_url": None,
                    },
                    "amount_syp": amount,
                    "balance": self.balance,
                },
            )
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
            for item in self.ton_credited:
                self.diamonds += int(item.get("diamonds") or 0)
            credited = list(self.ton_credited)
            return self.reply(
                route,
                200,
                {"ok": True, "credited": credited, "balance": self.diamonds, "has_recent": bool(credited)},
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
            return self.reply(route, 200, self.profile())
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
            tid = parsed.get("task_id") if isinstance(parsed, dict) else None
            for t in self.tasks:
                if t["id"] == tid:
                    t["submission_status"] = "pending"
            body = {"ok": True, "submission_id": "sub-fixture-1", "status": "pending"}
            return self.reply(route, 201, body)
        if req.method == "POST" and path == "/api/withdraw":
            amount = float(parsed.get("amount_syp") or 0) if isinstance(parsed, dict) else 0
            self.balance -= amount
            body = {
                "ok": True,
                "withdrawal": {
                    "id": "wd-fixture-1",
                    "method_id": METHOD_ID,
                    "address": "عنوان تجريبي",
                    "amount_syp": amount,
                    "status": "pending",
                    "created_at": "2026-12-27T00:00:00Z",
                },
                "balance_syp": self.balance,
            }
            return self.reply(route, 201, body)
        if req.method == "GET" and path == "/api/admin/stats":
            return self.reply(
                route,
                200,
                {
                    "ok": True,
                    "stats": {
                        "balance_total_syp": 1250000,
                        "users_total": 12,
                        "withdrawals_pending": 2,
                        "deposits_pending": 1,
                        "tasks_active": 3,
                        "vouchers_active": 2,
                    },
                },
            )
        if req.method == "GET" and path == "/api/admin/vouchers":
            return self.reply(route, 200, {"ok": True, "items": []})
        if req.method == "GET" and path == "/api/admin/users":
            return self.reply(
                route,
                200,
                {
                    "ok": True,
                    "items": [
                        {
                            "id": USER_ID,
                            "telegram_id": 777000111,
                            "first_name": "مستخدم أ",
                            "username": "user_a_fake",
                            "balance_syp": self.balance,
                            "diamonds": self.diamonds,
                            "status": "active",
                            "is_banned": False,
                        }
                    ],
                    "total": 1,
                },
            )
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


def sheet_text(page):
    return page.locator("#sheet").inner_text()


def account_log(page):
    """صف «سجل المعاملات» في حسابي: العنوان والنص الفرعي (عدد العمليات) وأي صفوف tx داخل القسم إن وُجدت."""
    return page.evaluate(
        """() => {
          const btn = document.querySelector('#view-account .row-btn[data-action="tab"][data-tab="transactions"]');
          if (!btn) return null;
          const t = btn.querySelector('.row-title');
          const s = btn.querySelector('.row-sub');
          const sec = btn.closest('.section-card');
          return {
            title: t ? t.textContent.trim() : '',
            sub: s ? s.textContent.trim() : '',
            rows: sec ? Array.from(sec.querySelectorAll('.tx-list .tx')).map(e => e.innerText) : []
          };
        }"""
    )


def tx_texts(page, scope="#view-transactions"):
    return page.evaluate(
        "(sel) => Array.from(document.querySelectorAll(sel + ' .tx-list .tx')).map(e => e.innerText)",
        scope,
    )


def new_page(browser, url, handler=None, tg=None, errors=None, wait_ms=900):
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
    page.wait_for_timeout(wait_ms)
    return ctx, page


def close_sheet(page):
    if count(page, "#sheet [data-action='close-sheet']"):
        page.locator("#sheet [data-action='close-sheet']").last.click()
    else:
        page.keyboard.press("Escape")
    page.wait_for_timeout(350)


def goto_tab(page, name):
    page.locator('.nav-btn[data-tab="%s"]' % name).click()
    page.wait_for_timeout(280)


def radios_state(page):
    return page.evaluate(
        "Array.from(document.querySelectorAll('#sheet input[name=withdrawMethod]')).map(e => e.value + ':' + e.checked + ':' + e.disabled)"
    )


def no_noise(errors):
    """ضجيج console المتوقع فقط: فشل تحميل الصور المقطوعة/الردود 4xx-5xx المتعمّدة."""
    return [m for m in errors["console"] if "Failed to load resource" not in m]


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
    nav_texts = page.evaluate("Array.from(document.querySelectorAll('.nav-btn')).map(e => e.innerText.trim())")
    check(all(t == "" for t in nav_texts), "demo: أزرار الشريط السفلي أيقونات فقط بلا عناوين نصية: %s" % nav_texts)
    check(all(page.locator(".nav-btn").nth(i).get_attribute("aria-label") for i in range(5)), "demo: لكل زر تنقل aria-label للقارئ الصوتي")

    # 1ب) الترويسة العلوية: الجرس وصورة الحساب فقط (بلا تحية ولا اسم ولا قائمة)
    top_btns = page.evaluate("Array.from(document.querySelectorAll('header.topbar button')).map(e => e.id + ':' + e.dataset.action)")
    check(top_btns == ["bellBtn:open-notifications", "avatarBtn:go-account"], "demo: الترويسة العلوية فيها الجرس وصورة الحساب فقط: %s" % top_btns)
    check(count(page, "#topHi") == 0 and count(page, "#topName") == 0, "demo: لا تحية ولا اسم داخل الترويسة العلوية")
    check(count(page, "#phone .top-frost") == 1, "demo: طبقة الضبابية العلوية (.top-frost) موجودة")
    hello_h1 = page.locator("#view-home .hello h1").inner_text().strip()
    check(hello_h1 in ("صباح الخير", "نهارك سعيد", "مساء الخير"), "demo: تحية الرئيسية داخل .hello h1 حسب الوقت: %s" % hello_h1)
    hello_p = page.locator("#view-home .hello p").inner_text().strip()
    check("جاهز تجمع ماسات اليوم؟ لديك 3 مهام متاحة" in hello_p, "demo: سطر الترحيب يذكر 3 مهام متاحة: %s" % hello_p)
    check("ضيف" not in page.locator("#view-home").inner_text(), "demo: الرئيسية لا تعرض اسم الحساب (الترويسة صورة + إشعارات فقط)")

    # 2) بطاقة الرصيد الداكنة: الرقم الكبير + الكسور الصغيرة + الماسة الأصلية + ثلاثة أزرار
    check(count(page, "#view-home .balance-card") == 1, "demo: بطاقة الرصيد ظاهرة في الرئيسية")
    check(money(page) == "125000.00", "demo: الرصيد التجريبي الابتدائي 125,000 (ظهر: %s)" % money(page))
    check(page.locator("#balanceNum .syp-int").inner_text().strip() == "125,000", "demo: الجزء الصحيح من الرصيد في .syp-int (125,000)")
    check(page.locator("#balanceNum .syp-frac").inner_text().strip() == ".00", "demo: الكسور الصغيرة في .syp-frac (.00)")
    check("340" in page.locator("#view-home .bc-gems").inner_text(), "demo: رصيد الماسات التجريبي 340 يظهر في بطاقة الرصيد")
    acts = page.evaluate("Array.from(document.querySelectorAll('#view-home .bc-act')).map(e => e.dataset.action + ':' + e.innerText.trim())")
    check(acts == ["open-diamond-deposit:إضافة أموال", "tab:العمليات", "go-account:الحساب"], "demo: أزرار بطاقة الرصيد الثلاثة (إضافة أموال/العمليات/الحساب): %s" % acts)
    check(count(page, "#view-home .balance-card .bc-gems .gem-tile[data-gem='home']") == 1, "demo: أيقونة الماسة داخل بطاقة الرصيد (.gem-tile)")
    check(
        count(page, "#view-home .balance-card .bc-gems [data-gem-lottie]") == 0
        and count(page, "#view-home .balance-card .bc-gems .gem-static svg use[href='#i-gem']") == 1,
        "demo: أيقونة الماسة الأصلية (#i-gem) بلا Lottie",
    )

    # 3) شبكة الخدمات السريعة (4 أزرار فقط)
    quicks = page.evaluate("Array.from(document.querySelectorAll('#view-home .quick-btn')).map(e => e.dataset.action + ':' + e.querySelector('.quick-label').textContent.trim())")
    check(
        quicks == ["open-transfer:تحويل", "open-my-vouchers:بطاقاتي", "open-redeem:استرداد كود", "open-vouchers:القسائم"],
        "demo: شبكة الخدمات السريعة في الرئيسية (4 أزرار): %s" % quicks,
    )
    check(count(page, "#view-home .quick-ico") == 4, "demo: لكل زر خدمة أيقونة داخل .quick-ico")
    check(count(page, "#view-home [data-action='open-referral']") == 0 and count(page, "#view-home [data-action='open-withdraw']") == 0, "demo: لا زر إحالة ولا سحب في الرئيسية (الإحالة في حسابي والسحب في حسابي)")

    # 4) بطاقة عجلة الحظ في الرئيسية: للعرض (10 قطاعات) + زر يفتح صفحة العجلة
    check(count(page, "#view-home .wheel-promo") == 1, "demo: بطاقة عجلة الحظ ظاهرة في الرئيسية")
    promo_text = page.locator("#view-home .wheel-promo").inner_text()
    check("عجلة الحظ" in promo_text and "دوّر العجلة واربح ماسات أو رصيدًا." in promo_text, "demo: بطاقة العجلة فيها العنوان والوصف")
    check(page.locator("#view-home .wheel-promo-tag").inner_text().strip() == "متاحة اليوم", "demo: وسم بطاقة العجلة «متاحة اليوم» في المعاينة")
    check(count(page, "#view-home .wheel-promo-art svg > path") == 10, "demo: رسمة العجلة في الرئيسية فيها 10 قطاعات")
    seg_text = page.evaluate("Array.from(document.querySelectorAll('#view-home .wheel-promo-art svg text')).map(e => e.textContent).join(' ')")
    for token in ["25", "2,000", "50", "100", "200", "250", "500", "حظ", "أوفر"]:
        check(token in seg_text, "demo: قطاع العجلة يحمل «%s»" % token)
    check(seg_text.count("حظ") == 2 and seg_text.count("أوفر") == 2, "demo: قطاعان «حظ أوفر» (فارغان) من أصل 10")
    check(count(page, "#view-home .wheel-card") == 0 and count(page, "#view-home .wheel-btn") == 0, "demo: بطاقة الرئيسية للعرض فقط (بلا زر تدوير)")
    check(count(page, "#view-home .wheel-promo-btn[data-action='open-wheel']") == 1 and page.locator("#view-home .wheel-promo-btn").inner_text().strip() == "جرّب حظك", "demo: زر بطاقة العجلة «جرّب حظك» يفتح صفحة العجلة")

    # 4ب) صفحة عجلة الحظ المنفصلة (page-mode): العنوان، 10 قطاعات، مؤشر، زر معطّل في المعاينة
    page.locator("#view-home .wheel-promo-btn").click()
    page.wait_for_timeout(450)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "عجلة الحظ", "demo: «جرّب حظك» يفتح صفحة «عجلة الحظ» كاملة (page-mode)")
    wheel_text = sheet_text(page)
    check("جرّب حظك مرة كل يوم" in wheel_text, "demo: صفحة العجلة تعرض «جرّب حظك مرة كل يوم»")
    check(count(page, "#sheet .wheel-card") == 1 and count(page, "#sheet .wheel-head") == 0, "demo: صفحة العجلة فيها بطاقة العجلة بلا رأس مكرر")
    check(count(page, "#sheet .wheel-disc svg > path") == 10, "demo: صفحة العجلة ترسم 10 قطاعات")
    sheet_seg = page.evaluate("Array.from(document.querySelectorAll('#sheet .wheel-disc svg text')).map(e => e.textContent).join(' ')")
    check(sheet_seg.count("حظ") == 2 and sheet_seg.count("أوفر") == 2 and "2,000" in sheet_seg, "demo: قطاعات صفحة العجلة تطابق توزيع الرئيسية")
    check(count(page, "#sheet .wheel-pointer") == 1 and count(page, "#sheet .wheel-hub") == 1, "demo: مؤشر العجلة ومركزها ظاهران في الصفحة")
    check(count(page, "#sheet .wheel-btn") == 1 and page.locator("#sheet .wheel-btn").is_disabled(), "demo: زر «جرّب حظك» معطّل في المعاينة")
    check(page.locator("#sheet .wheel-btn").inner_text().strip() == "جرّب حظك", "demo: نص زر العجلة «جرّب حظك»")
    check(count(page, "#sheet .wheel-done") == 0 and count(page, "#sheet .wheel-win") == 0 and count(page, "#sheet .wheel-err") == 0, "demo: لا نتيجة ولا رسالة «جرّبت اليوم» قبل الدوران")
    check(count(page, "#sheet .sheet-back") == 1, "demo: صفحة العجلة فيها زر رجوع في الرأس")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: زر الرجوع يغلق صفحة العجلة")

    # 5) بطاقة إيداع الماسات بالنجوم + مهام اليوم (3 مهام) + آخر العمليات (حركتان)
    check(count(page, "#view-home .star-cta[data-action='open-diamond-deposit']") == 1, "demo: بطاقة إيداع الماسات بالنجوم ظاهرة في الرئيسية")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "demo: شارة بطاقة النجوم «غير متاح» في المعاينة")
    check("10 ماسات لكل نجمة" in page.locator("#view-home .star-cta").inner_text(), "demo: بطاقة النجوم توضح سعر الصرف 10 ماسات لكل نجمة")
    home_text = page.locator("#view-home").inner_text()
    check("مهام اليوم" in home_text and "3 متاحة" in home_text, "demo: «مهام اليوم» مع شريحة «3 متاحة»")
    check(count(page, "#view-home .sec-head .chip") == 1 and page.locator("#view-home .sec-head .chip").inner_text().strip() == "3 متاحة", "demo: شريحة عدد المهام المتاحة في رأس «مهام اليوم»")
    home_tasks = page.evaluate("Array.from(document.querySelectorAll('#view-home .task[data-action=\"open-task\"] .task-title')).map(e => e.textContent.trim())")
    check(home_tasks == ["مشاهدة إعلان قصير", "دعوة صديق", "مشاركة التطبيق"], "demo: «مهام اليوم» في الرئيسية تعرض 3 مهام: %s" % home_tasks)
    check(count(page, "#view-home .task[data-action='open-task']") == 3, "demo: «مهام اليوم» في الرئيسية تعرض 3 مهام فقط")
    check("آخر العمليات" in home_text, "demo: قسم «آخر العمليات» في الرئيسية")
    check(count(page, "#view-home .section-card.tx-list .tx") == 2, "demo: «آخر العمليات» تعرض الحركتين غير الماليتين فقط")
    home_links = page.evaluate("Array.from(document.querySelectorAll('#view-home .link')).map(e => e.dataset.tab + ':' + e.innerText.trim())")
    check(home_links == ["tasks:عرض الكل", "account:عرض الكل"], "demo: رابطا «عرض الكل» في الرئيسية (المهام، آخر العمليات ← حسابي): %s" % home_links)

    # 6) إخفاء / إظهار الرصيد: class masked بدل استبدال النص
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
    check("masked" in (page.locator("#view-home .gem-value b").get_attribute("class") or "").split(), "demo: إخفاء الرصيد يخفي الماسات أيضًا (masked)")
    page.locator("#eyeBtn").click()
    page.wait_for_timeout(150)
    cls = (page.locator("#balanceNum").get_attribute("class") or "").split()
    check("masked" not in cls and page.locator("#balanceNum").inner_text().strip() == original_balance, "demo: زر العين يعيد الرصيد")
    check(page.locator("#eyeBtn").get_attribute("aria-pressed") == "false", "demo: aria-pressed صحيح عند الإظهار")
    wait_toast(page, "تم إظهار الرصيد.")
    check(page.locator("#eyeBtn").get_attribute("aria-label") == "إخفاء الرصيد", "demo: تسمية زر العين ترجع عند الإظهار")

    # 7) تبديل التبويبات الخمسة + زر الرجوع في تيليجرام
    for name in ["tasks", "rewards", "transactions", "account", "home"]:
        goto_tab(page, name)
        check(visible_views(page) == [VIEWS[name]], "demo: التبويب %s يعرض %s وحده" % (name, VIEWS[name]))
        active = page.locator(".nav-btn.active").get_attribute("data-tab")
        check(active == name, "demo: التبويب النشط %s" % name)
        selected = page.locator('.nav-btn[data-tab="%s"]' % name).get_attribute("aria-selected")
        check(selected == "true", "demo: aria-selected صحيح للتبويب %s" % name)
    goto_tab(page, "tasks")
    check(page.evaluate("typeof window.__back === 'function' && window.__backShown === true"), "demo: زر الرجوع مفعّل في تبويب غير الرئيسية")
    page.evaluate("window.__back()")
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-home"], "demo: زر الرجوع يعيد للرئيسية")
    check(page.evaluate("window.__backShown === false && window.__back === null"), "demo: زر الرجوع يُخفى في الرئيسية")

    # 8) شيت المهمة (عادي، ليس صفحة كاملة): زر الإرسال معطّل في المعاينة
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
    check("الإرسال غير متاح حاليًا." in sheet_text(page), "demo: ملاحظة تعطّل الإرسال تظهر في شيت المهمة")
    page.keyboard.press("Escape")
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: Escape يغلق الشيت")
    check(page.locator("#sheetLayer").get_attribute("aria-hidden") == "true", "demo: aria-hidden=true بعد الإغلاق")
    check(count(page, "#view-home .task") == home_tasks_before, "demo: إغلاق الشيت لا يغيّر عدد المهام")

    # 9) صفحة إيداع الماسات (page-mode) من زر «إضافة أموال» في بطاقة الرصيد
    page.locator("#view-home .bc-act[data-action='open-diamond-deposit']").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page_mode(page), "demo: زر «إضافة أموال» يفتح صفحة الإيداع كاملة (page-mode)")
    check(page.locator("#sheetTitle").inner_text().strip() == "إيداع الماسات", "demo: عنوان صفحة الإيداع «إيداع الماسات»")
    dep_text = sheet_text(page)
    check("بنجوم تيليجرام" in dep_text, "demo: صفحة الإيداع بعنوان فرعي «بنجوم تيليجرام»")
    check("رصيد الماسات" in dep_text and "340 ماسة" in dep_text, "demo: رصيد الماسات الحالي (340) في رأس صفحة الإيداع")
    check("100 ماسة = 10 نجوم" in dep_text and "10 ماسات لكل نجمة" in dep_text, "demo: صفحة الإيداع تعرض سعر الصرف وقناة الدفع")
    check(count(page, "#sheet .deposit-tab[data-tab='stars']") == 1 and count(page, "#sheet .deposit-tab[data-tab='ton']") == 1, "demo: تبويبا الإيداع: نجوم تيليجرام وTON")
    check("active" in (page.locator("#sheet .deposit-tab[data-tab='stars']").get_attribute("class") or "").split(), "demo: تبويب النجوم محدد افتراضيًا")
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
    ton_text = sheet_text(page)
    check("إيداع TON غير متاح حاليًا." in ton_text, "demo: تبويب TON يعرض «إيداع TON غير متاح حاليًا.»")
    check(count(page, "#tonCheck") == 1 and page.locator("#tonCheck").is_disabled(), "demo: زر التحقق من إيداع TON معطّل في المعاينة")
    check(page.locator("#tonCheck").inner_text().strip() == "غير متاح حاليًا", "demo: نص زر TON «غير متاح حاليًا»")
    check(count(page, "#sheet .sheet-back") == 1, "demo: صفحة الإيداع فيها زر رجوع في الرأس")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(350)
    check(not sheet_open(page), "demo: زر الرجوع يغلق صفحة الإيداع")

    # 10) صفحة السحب (page-mode) من «حسابي»
    goto_tab(page, "account")
    check(count(page, "#view-account [data-action='open-diamond-deposit']") == 1, "demo: زر «إيداع الماسات» في حسابي موجود")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page_mode(page), "demo: زر السحب في حسابي يفتح صفحة السحب كاملة (page-mode)")
    check(page.locator("#sheetTitle").inner_text().strip() == "سحب", "demo: عنوان صفحة السحب «سحب»")
    check("اختر المبلغ وطريقة الاستلام وأدخل العنوان." in sheet_text(page), "demo: العنوان الفرعي «اختر المبلغ وطريقة الاستلام وأدخل العنوان.» في صفحة السحب")
    check(radios_state(page) == ["demo-m1:true:false", "demo-m2:false:false", "demo-m3:false:true"], "demo: طرق المعاينة demo-m1 (محددة) وdemo-m2 (فعالة) وdemo-m3 (معطّلة)")
    labels = page.evaluate("Array.from(document.querySelectorAll('#sheet label.radio-card')).map(e => e.className + '::' + e.innerText)")
    check(any("disabled" in l and "ليرتك" in l and "قريبًا" in l for l in labels), "demo: طريقة ليرتك مقفلة بشارة «قريبًا»")
    presets = page.evaluate("Array.from(document.querySelectorAll('#sheet [data-action=preset]')).map(e => e.dataset.value)")
    check(presets == ["125000", "5000", "10000", "25000"], "demo: قيم السحب الجاهزة: الكل/5,000/10,000/25,000: %s" % presets)
    check(page.locator("#withdrawSubmit").is_disabled(), "demo: زر إرسال السحب معطّل في المعاينة")
    check(page.locator("#withdrawSubmit").inner_text().strip() == "الطلب غير متاح", "demo: نص زر السحب «الطلب غير متاح»")
    check("العمليات المالية غير متاحة حاليًا." in sheet_text(page), "demo: ملاحظة تعطيل السحب في المعاينة")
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

    # 11) تبويب المهام والفلاتر
    goto_tab(page, "tasks")
    check(count(page, "#view-tasks .task-card") == 6, "demo: تبويب المهام يعرض 6 مهام")
    stats = page.evaluate("Array.from(document.querySelectorAll('#view-tasks .stats-row .stat')).map(e => e.innerText.replace(/\\s+/g,' ').trim())")
    check(stats == ["3 متاحة", "1 قيد المراجعة", "1 مكتملة"], "demo: بطاقات إحصاء المهام (3 متاحة/1 قيد المراجعة/1 مكتملة): %s" % stats)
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
    check(sheet_open(page) and not page_mode(page), "demo: فتح مهمة من تبويب المهام يفتح شيتًا عاديًا")
    close_sheet(page)
    check(not sheet_open(page), "demo: إغلاق شيت المهمة من تبويب المهام")

    # 12) تبويب الجوائز: رصيد الماسات + مدخل عجلة الحظ + النجوم + متجر الجوائز + خطوات الجمع
    goto_tab(page, "rewards")
    rw_text = page.locator("#view-rewards").inner_text()
    check("الجوائز" in page.locator("#view-rewards .page-head h1").inner_text() and "اجمع الماسات واستبدلها بجوائز. الاستبدال لا يكتمل إلا بعد التأكيد." in rw_text, "demo: تبويب الجوائز بعنوانه ووصفه")
    check("رصيدك من الماسات" in page.locator("#view-rewards .gems-card").inner_text() and page.locator("#view-rewards .gems-card-value").inner_text().strip() == "340", "demo: بطاقة رصيد الماسات تعرض «رصيدك من الماسات» و340")
    check(count(page, "#view-rewards .rw-mint") == 0 and count(page, "#view-rewards .rw-pink") == 0, "demo: بطاقات برق (النعناعية/الوردية) أُزيلت من الجوائز")
    check(count(page, "#view-rewards .wheel-card") == 0 and count(page, "#view-rewards .wheel-btn") == 0, "demo: لا بطاقة عجلة داخل الجوائز (العجلة صفحة منفصلة)")
    check(count(page, "#view-rewards .wheel-entry[data-action='open-wheel']") == 1, "demo: مدخل عجلة الحظ موجود في الجوائز")
    entry_text = page.locator("#view-rewards .wheel-entry").inner_text()
    check("عجلة الحظ" in entry_text and "دوّر العجلة مرة كل يوم" in entry_text and "جرّب حظك" in entry_text, "demo: مدخل العجلة يعرض العنوان والوصف و«جرّب حظك»")
    check(count(page, "#view-rewards .wheel-entry .wheel-entry-art svg > path") == 10, "demo: رسمة العجلة داخل المدخل فيها 10 قطاعات")
    check(count(page, "#view-rewards .star-cta[data-action='open-diamond-deposit']") == 1 and page.locator("#view-rewards .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "demo: بطاقة النجوم موجودة في الجوائز وشارتها «غير متاح»")
    check(count(page, "#view-rewards [data-action='open-reward']") == 4, "demo: متجر الجوائز يعرض 4 جوائز")
    check("متجر الجوائز" in rw_text and "4 جوائز" in rw_text, "demo: قسم «متجر الجوائز» مع شريحة «4 جوائز»")
    check("كيف تجمع الماسات؟" in rw_text and count(page, "#view-rewards .steps .step") == 3, "demo: قسم «كيف تجمع الماسات؟» بثلاث خطوات")
    page.locator("#view-rewards .wheel-entry").click()
    page.wait_for_timeout(450)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "عجلة الحظ" and count(page, "#sheet .wheel-disc svg > path") == 10, "demo: مدخل العجلة في الجوائز يفتح صفحة «عجلة الحظ» نفسها")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(350)
    page.locator("#view-rewards [data-action='open-reward']").first.click()
    page.wait_for_timeout(350)
    check(sheet_open(page) and not page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "تفاصيل الجائزة", "demo: النقر على جائزة يفتح شيت «تفاصيل الجائزة»")
    rw_sheet = sheet_text(page)
    check("120" in rw_sheet and "التكلفة" in rw_sheet, "demo: شيت الجائزة يعرض تكلفتها بالماسات (120)")
    check("رصيدك الحالي" in rw_sheet and "340 ماسة" in rw_sheet, "demo: شيت الجائزة يعرض الرصيد الحالي 340 ماسة")
    check("استبدال الجوائز غير مفعّل حاليًا؛ لا يمكن إتمام الاستبدال من الواجهة الآن." in rw_sheet, "demo: شيت الجائزة يوضح أن الاستبدال غير مفعّل حاليًا")
    close_sheet(page)

    # 13) الإشعارات (الجرس): عناصر جديدة + تعليم الكل كمقروء
    check(page.locator("#bellDot").get_attribute("hidden") is None, "demo: نقطة الإشعارات غير المقروءة ظاهرة قبل القراءة")
    page.locator("#bellBtn").click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and not page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "الإشعارات", "demo: الجرس يفتح شيت «الإشعارات»")
    notif_text = sheet_text(page)
    check(notif_text.count("جديد") >= 2, "demo: الإشعارات غير المقروءة معلّمة بـ«جديد»")
    check(count(page, "#sheet [data-action='mark-read']") == 1, "demo: زر «تعليم الكل كمقروء» موجود")
    page.locator("#sheet [data-action='mark-read']").click()
    page.wait_for_timeout(300)
    wait_toast(page, "تم تعليم كل الإشعارات كمقروءة.")
    check(page.locator("#toast").inner_text().strip() == "تم تعليم كل الإشعارات كمقروءة.", "demo: toast تعليم الإشعارات كمقروءة")
    check(page.locator("#bellDot").get_attribute("hidden") is not None, "demo: نقطة الإشعارات تختفي بعد القراءة")
    check(count(page, "#sheet [data-action='mark-read']") == 0, "demo: زر التعليم يختفي بعد قراءة الكل")
    close_sheet(page)

    # 14) تبويب السجل: يستثني الإيداع والسحب وإيداع الماسات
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

    # 15) روابط الرئيسية: «عرض الكل» للمهام، «عرض الكل» لآخر العمليات (← حسابي)، صورة الحساب، أزرار بطاقة الرصيد
    goto_tab(page, "home")
    page.locator('#view-home .link[data-tab="tasks"]').first.click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-tasks"], "demo: «عرض الكل» بجانب مهام اليوم ينقل لتبويب المهام")
    goto_tab(page, "home")
    page.locator('#view-home .link[data-tab="account"]').first.click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-account"], "demo: «عرض الكل» بجانب آخر العمليات ينقل لتبويب حسابي (حيث صف السجل)")
    goto_tab(page, "home")
    page.locator("#avatarBtn").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-account"], "demo: زر الصورة في الترويسة ينقل لحسابي")
    goto_tab(page, "home")
    page.locator("#view-home .bc-act[data-action='tab'][data-tab='transactions']").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-transactions"], "demo: زر «العمليات» في بطاقة الرصيد ينقل لتبويب السجل")
    goto_tab(page, "home")
    page.locator("#view-home .bc-act[data-action='go-account']").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-account"], "demo: زر «الحساب» في بطاقة الرصيد ينقل لحسابي")

    # 16) تبويب حسابي: البروفايل، الإحصاءات، الأزرار، صف السجل، الإعدادات، اللغة
    acc_text = page.locator("#view-account").inner_text()
    check("حسابي" in acc_text and "ضيف" in acc_text and "@tamnha_guest" in acc_text, "demo: بطاقة البروفايل تعرض الاسم والمعرّف")
    check("نشط" in page.locator("#view-account .profile-card").inner_text(), "demo: شارة «نشط» في بطاقة البروفايل")
    check("عضو منذ" in page.locator("#view-account .profile-card").inner_text(), "demo: «عضو منذ …» في بطاقة البروفايل")
    acc_stats = page.evaluate("Array.from(document.querySelectorAll('#view-account .stats-row .stat')).map(e => e.innerText.replace(/\\s+/g,' ').trim())")
    check(len(acc_stats) == 3 and "125,000.00" in acc_stats[0] and "رصيد ل.س" in acc_stats[0], "demo: بطاقة إحصاء الرصيد (125,000.00 رصيد ل.س): %s" % acc_stats[:1])
    check("340" in acc_stats[1] and "ماسة" in acc_stats[1], "demo: بطاقة إحصاء الماسات (340 ماسة)")
    check("1" in acc_stats[2] and "سحب قيد المراجعة" in acc_stats[2], "demo: بطاقة إحصاء السحب (1 سحب قيد المراجعة)")
    check(count(page, "#view-account .money-actions [data-action='open-diamond-deposit']") == 1 and count(page, "#view-account .money-actions [data-action='open-withdraw']") == 1, "demo: زرّا «إيداع الماسات» و«سحب» في حسابي")
    check(count(page, "#view-account [data-action='refresh-all']") == 0 and "تحديث المعلومات" not in acc_text, "demo: زر «تحديث المعلومات» أُزيل من حسابي")
    check(count(page, "#view-account [data-action='open-data-policy']") == 0 and count(page, "#view-account [data-action='clear-local']") == 0, "demo: أزرار «إدارة البيانات» القديمة أُزيلت")
    check("إدارة البيانات" not in acc_text, "demo: لا قسم «إدارة البيانات» في حسابي")
    toggle = page.locator("#settingsSection [data-action='toggle-friend-notify']")
    check(count(page, "#settingsSection [data-action='toggle-friend-notify']") == 1, "demo: مفتاح «إشعار انضمام صديق» موجود في الإعدادات")
    check(toggle.is_disabled(), "demo: مفتاح الإشعار معطّل في المعاينة")
    check(toggle.get_attribute("aria-checked") == "false", "demo: aria-checked=false افتراضيًا للمفتاح")
    check("إعدادات الحساب غير متاحة حاليًا." in page.locator("#view-account .setting-note").first.inner_text(), "demo: ملاحظة تعطّل الإعدادات تظهر في المعاينة")
    acc_log = account_log(page) or {"title": "", "sub": ""}
    check(acc_log["title"] == "سجل المعاملات", "demo: صف «سجل المعاملات» موجود في حسابي")
    check(acc_log["sub"] == "2 عملية · كل الحركات ما عدا الإيداع والسحب.", "demo: صف السجل يعدّ حركتين فقط ويوضح الاستثناء (ظهر: %s)" % acc_log["sub"])
    check(len(acc_log["rows"]) == 0 and count(page, "#view-account .row-btn[data-action='tab'][data-tab='transactions']") == 1, "demo: حسابي لا يعرض صفوف السجل مباشرة (السجل صفحة مستقلة)")
    wd_text = page.locator("#view-account").inner_text()
    check("طلبات السحب" in wd_text and "1 طلب" in wd_text and "شام كاش · 25,000.00 ل.س" in wd_text and "قيد المراجعة" in wd_text, "demo: قسم طلبات السحب في حسابي يعرض الطلب التجريبي")
    check(count(page, "#view-account #referralSection [data-action='open-referral']") == 1, "demo: قسم إحالة الأصدقاء في حسابي موجود")
    check("الإصدار" in acc_text and "1.0 · تمنّها" in acc_text, "demo: سطر الإصدار «1.0 · تمنّها» في حسابي")

    check(page.locator("html").get_attribute("lang") == "ar" and page.locator("html").get_attribute("dir") == "rtl", "demo: اللغة ar والاتجاه RTL افتراضيًا")
    page.locator("#view-account [data-action='set-lang'][data-lang='en']").click()
    page.wait_for_timeout(300)
    check(page.locator("html").get_attribute("lang") == "en" and page.locator("html").get_attribute("dir") == "ltr", "demo: زر English يغيّر اللغة والاتجاه إلى en/ltr")
    check(page.title().strip() == "Tamnha", "demo: عنوان الصفحة يصبح Tamnha بالإنجليزية")
    en_acc = page.locator("#view-account").inner_text()
    check("My account" in en_acc and "Transaction history" in en_acc and "All activity except deposits and withdrawals." in en_acc, "demo: نصوص حسابي (بما فيها صف السجل) تُترجم إلى الإنجليزية")
    goto_tab(page, "home")
    en_home = page.locator("#view-home").inner_text()
    check("Lucky wheel" in en_home and "Try your luck" in page.locator("#view-home .wheel-promo-btn").inner_text() and "Available today" in en_home, "demo: بطاقة العجلة تُترجم إلى الإنجليزية (Lucky wheel / Try your luck / Available today)")
    goto_tab(page, "rewards")
    check("Rewards" in page.locator("#view-rewards .page-head h1").inner_text(), "demo: عنوان تبويب الجوائز بالإنجليزية Rewards")
    goto_tab(page, "account")
    page.locator("#view-account [data-action='set-lang'][data-lang='ar']").click()
    page.wait_for_timeout(300)
    check(page.locator("html").get_attribute("lang") == "ar" and page.locator("html").get_attribute("dir") == "rtl", "demo: زر العربية يعيد اللغة والاتجاه ar/rtl")
    check("تمنّها" in page.title() and "حسابي" in page.locator("#view-account").inner_text(), "demo: النصوص ترجع عربية بعد اختيار العربية")

    page.locator("#view-account .row-btn[data-action='tab'][data-tab='transactions']").click()
    page.wait_for_timeout(250)
    check(visible_views(page) == ["view-transactions"], "demo: صف «سجل المعاملات» في حسابي ينقل لتبويب السجل")
    check(len(tx_texts(page)) == 2, "demo: تبويب السجل المفتوح من صف حسابي يعرض الحركتين")

    # 17) صفحات الخدمات: الإحالة من حسابي، والقسائم/بطاقاتي/الاسترداد/التحويل من الرئيسية
    goto_tab(page, "account")
    page.locator("#view-account [data-action='open-referral']").first.click()
    page.wait_for_timeout(500)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "إحالة الأصدقاء", "demo: زر الإحالة في حسابي يفتح صفحة «إحالة الأصدقاء»")
    ref_text = sheet_text(page)
    check("لك 20 ماسة ولكل صديق 10 ماسات" in ref_text, "demo: صفحة الإحالة تعرض المكافأتين 20/10")
    check("https://t.me/tamnhaapp_bot?startapp=TAMNHA" in ref_text, "demo: رابط الإحالة يظهر في الصفحة")
    close_sheet(page)

    goto_tab(page, "home")
    page.locator("#view-home [data-action='open-vouchers']").first.click()
    page.wait_for_timeout(500)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "القسائم", "demo: زر القسائم يفتح صفحة «القسائم»")
    check("اشترِ قسيمة واستلم الرمز فورًا." in sheet_text(page), "demo: صفحة القسائم بوصفها الجديد «اشترِ قسيمة واستلم الرمز فورًا.»")
    check(count(page, "#sheet .voucher-card") == 3, "demo: صفحة القسائم تعرض 3 قسائم تجريبية")
    check("غير متوفرة حاليًا" in page.locator("#sheet .voucher-card").nth(2).inner_text() and page.locator("#sheet .voucher-card").nth(2).locator("[data-action='buy-voucher']").is_disabled(), "demo: القسيمة المنتهية تظهر «غير متوفرة حاليًا» وزر شرائها معطّل")
    close_sheet(page)

    page.locator("#view-home [data-action='open-my-vouchers']").first.click()
    page.wait_for_timeout(500)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "بطاقاتي", "demo: زر بطاقاتي يفتح صفحة «بطاقاتي»")
    check("بطاقات القسائم التي اشتريتها مع رموزها." in sheet_text(page), "demo: صفحة بطاقاتي بوصفها الجديد")
    check("TAMNHA-DEMO-4821" in sheet_text(page), "demo: بطاقة القسيمة تعرض رمزها")
    close_sheet(page)

    page.locator("#view-home [data-action='open-redeem']").first.click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "استرداد كود", "demo: زر استرداد الكود يفتح صفحته")
    check("أدخل كود القسيمة لإضافة قيمته إلى رصيدك." in sheet_text(page), "demo: صفحة الاسترداد بوصفها الجديد")
    check(count(page, "#redeemCode") == 1 and page.locator("#redeemSubmit").is_disabled(), "demo: زر الاسترداد معطّل في المعاينة")
    check("العمليات المالية غير متاحة حاليًا." in sheet_text(page), "demo: ملاحظة التعطيل تظهر في صفحة الاسترداد")
    close_sheet(page)

    page.locator("#view-home [data-action='open-transfer']").first.click()
    page.wait_for_timeout(400)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "تحويل", "demo: زر التحويل يفتح صفحة «تحويل»")
    check("حوّل مبلغًا من رصيدك إلى مستخدم آخر." in sheet_text(page) and "ابحث بالمعرّف (ID) أو اسم المستخدم (@username)." in sheet_text(page), "demo: صفحة التحويل بوصفها الجديد")
    check(count(page, "#transferSearch") == 1, "demo: صفحة التحويل فيها خانة البحث عن المستخدم")
    close_sheet(page)

    # 18) لا أخطاء ولا طلبات API في وضع المعاينة
    check(errors["page"] == [], "demo: لا أخطاء JavaScript: %s" % errors["page"][:3])
    # الضجيج الوحيد المتوقع: فشل تحميل الصورة الزخرفية التي يقطعها الاختبار محليًا (لا خطأ JS)
    check(no_noise(errors) == [], "demo: لا أخطاء console غير فشل الصورة المقطوعة: %s" % no_noise(errors)[:3])
    check(guard.api_calls == [], "demo: لا أي طلب API في وضع المعاينة: %s" % guard.api_calls[:3])
    check(guard.external == [], "demo: لا طلبات شبكة خارجية: %s" % guard.external[:3])
    check(
        all(u.startswith(ALLOWED_IMG_HOSTS) for u in guard.images),
        "demo: الصور الخارجية المسموح بها وحدها صور icons8 الزخرفية: %s" % guard.images[:3],
    )
    # ترس تبويب «حسابي» صورة خارجية؛ عند قطعها محليًا (بلا إنترنت) يجب أن يظهر بديل SVG المحلي.
    gear_ok = page.locator("[data-nav-gear]").is_hidden() and page.locator(".nav-gear-fb").first.is_visible()
    check(gear_ok, "demo: فشل صورة الترس يُظهر بديل SVG في تبويب حسابي")
    check(page.locator("#toast").get_attribute("role") == "status", "demo: التوست منطقة إعلان للحالة")

    ctx.close()


# ============================ 2) الوضع الحي الوهمي ============================

def fmt_syp(n):
    return "{:,.2f}".format(float(n))


def tma_calls(mock, method, path):
    return [c for c in mock.calls if c[0] == method and c[1] == path]


def last_post(mock, path):
    items = tma_calls(mock, "POST", path)
    return items[-1][3] if items else None


def all_tma_have_auth(mock):
    return all((c[2].get("authorization") or "").startswith("tma " + FAKE_INIT_DATA) for c in mock.calls if c[0] != "EXTERNAL")


def test_live_flow(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1300)

    # 1) التحميل الأول: الرئيسية + /api/me + /api/transactions + /api/wheel فقط
    check("تمنّها" in page.title(), "live: عنوان الصفحة يحمل اسم التطبيق")
    check(not page.locator("#gate").is_visible(), "live: لا بوابة عند تحميل ناجح")
    check(visible_views(page) == ["view-home"], "live: الرئيسية وحدها ظاهرة بعد التحميل")
    check(money(page) == "50000.00", "live: الرصيد من /api/me هو 50,000.00 (ظهر: %s)" % money(page))
    check("120" in page.locator("#view-home .bc-gems").inner_text(), "live: رصيد الماسات من /api/me هو 120")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "متاح", "live: شارة بطاقة النجوم «متاح» للحساب النشط")
    home_text = page.locator("#view-home").inner_text()
    check("لا توجد مهام بعد" in home_text and "مهام اليوم" in home_text, "live: «مهام اليوم» تعرض الفراغ قبل زيارة تبويب المهام")
    check("ما في مهام متاحة حاليًا. عُد لاحقًا أو حدّث الصفحة." in home_text, "live: سطر الترحيب يوضح عدم وجود مهام متاحة")
    home_rows = tx_texts(page, "#view-home")
    check(len(home_rows) == 2 and all(any(n in r for n in LOG_NOTES) for r in home_rows), "live: «آخر العمليات» في الرئيسية تعرض أحدث حركتين غير ماليتين فقط: %d" % len(home_rows))
    check(not any(any(n in r for n in MONEY_NOTES) for r in home_rows), "live: «آخر العمليات» لا تعرض الإيداع/السحب/إيداع الماسات")
    check(all(not any(n in r for r in home_rows) for n in MONEY_NOTES), "live: لا نص مالي في الرئيسية")
    check(len(tma_calls(mock, "GET", "/api/me")) in (1, 2), "live: /api/me يُطلب مرة (أو مرتين مع فحص الأدمن): %d" % len(tma_calls(mock, "GET", "/api/me")))
    check(len(tma_calls(mock, "GET", "/api/transactions")) == 1, "live: /api/transactions يُطلب مرة واحدة عند التحميل")
    check(len(tma_calls(mock, "GET", "/api/wheel")) == 1, "live: /api/wheel يُطلب مرة واحدة عند التحميل")
    check(len(tma_calls(mock, "GET", "/api/tasks")) == 0, "live: /api/tasks لا يُطلب قبل زيارة تبويب المهام (تحميل كسول)")
    check(len(tma_calls(mock, "GET", "/api/withdrawals")) == 0, "live: /api/withdrawals لا يُطلب قبل زيارة حسابي")
    check(len(tma_calls(mock, "GET", "/api/withdraw-methods")) == 0, "live: /api/withdraw-methods لا يُطلب قبل فتح صفحة السحب")
    check(len(tma_calls(mock, "GET", "/api/referral")) == 0, "live: /api/referral لا يُطلب قبل فتح صفحة الإحالة")
    check(len(tma_calls(mock, "GET", "/api/vouchers")) == 0, "live: /api/vouchers لا يُطلب قبل فتح صفحة القسائم")
    check(all(c[0] != "EXTERNAL" for c in mock.calls), "live: لا طلبات خارجية غير API: %s" % [c[1] for c in mock.calls if c[0] == "EXTERNAL"][:3])
    check(all(c[2].get("authorization", "").startswith("tma " + FAKE_INIT_DATA) for c in mock.calls), "live: كل طلبات API تحمل ترويسة Authorization: tma <initData>")
    check(all(u.startswith(ALLOWED_IMG_HOSTS) for u in mock.images), "live: الصور الخارجية المسموح بها وحدها صور icons8: %s" % mock.images[:3])
    check(count(page, "#view-home .wheel-promo") == 1 and count(page, "#view-home .wheel-card") == 0, "live: الرئيسية تعرض بطاقة عجلة الحظ (عرض فقط) بلا بطاقة تدوير")
    check(page.locator("#view-home .wheel-promo-tag").inner_text().strip() == "متاحة اليوم", "live: وسم بطاقة العجلة «متاحة اليوم» مع محاولة متبقية")
    check(page.locator("#view-home .wheel-promo-btn").is_enabled() and page.locator("#view-home .wheel-promo-btn").inner_text().strip() == "جرّب حظك", "live: زر العجلة «جرّب حظك» مفعّل للحساب النشط")
    check(count(page, "#view-home .wheel-promo-art svg > path") == 10, "live: رسمة العجلة في الرئيسية ترسم 10 قطاعات من /api/wheel")
    promo_seg = page.evaluate("Array.from(document.querySelectorAll('#view-home .wheel-promo-art svg text')).map(e => e.textContent).join(' ')")
    check("2,000" in promo_seg and promo_seg.count("حظ") == 2, "live: قطاعات العجلة من الخادم تحمل 2,000 ماسة وقطاعَي حظ أوفر")

    # 2) التحميل الكسول لكل تبويب + زر الرجوع في تيليجرام
    goto_tab(page, "tasks")
    check(len(tma_calls(mock, "GET", "/api/tasks")) == 1, "live: تبويب المهام يجلب /api/tasks مرة واحدة")
    check(page.evaluate("typeof window.__back === 'function' && window.__backShown === true"), "live: زر رجوع تيليجرام مفعّل في تبويب غير الرئيسية")
    page.evaluate("window.__back()")
    page.wait_for_timeout(300)
    check(visible_views(page) == ["view-home"], "live: زر رجوع تيليجرام يعيد للرئيسية")
    check(page.evaluate("window.__back === null && window.__backShown === false"), "live: زر الرجوع يُلغى في الرئيسية")
    goto_tab(page, "tasks")
    check(len(tma_calls(mock, "GET", "/api/tasks")) == 1, "live: إعادة زيارة المهام لا تعيد جلب /api/tasks")
    goto_tab(page, "rewards")
    check(len(tma_calls(mock, "GET", "/api/wheel")) == 1 and len(tma_calls(mock, "GET", "/api/tasks")) == 1, "live: تبويب الجوائز لا يعيد جلب العجلة أو المهام (محفوظة بالذاكرة)")
    check(count(page, "#view-rewards .wheel-entry") == 1 and count(page, "#view-rewards .wheel-card") == 0, "live: الجوائز فيها مدخل عجلة الحظ فقط (بلا بطاقة عجلة)")
    goto_tab(page, "transactions")
    check(len(tma_calls(mock, "GET", "/api/transactions")) == 1, "live: تبويب السجل لا يعيد جلب المعاملات")
    check(len(tx_texts(page)) == 3, "live: تبويب السجل يعرض الحركات الثلاث غير المالية")
    goto_tab(page, "account")
    check(len(tma_calls(mock, "GET", "/api/withdrawals")) == 1, "live: تبويب حسابي يجلب /api/withdrawals مرة واحدة")

    # 3) حسابي: البروفايل والإحصاءات وصف السجل وطلبات السحب
    acc_text = page.locator("#view-account").inner_text()
    check("مستخدم أ" in acc_text and "@user_a_fake" in acc_text, "live: بطاقة البروفايل تعرض الاسم والمعرّف من /api/me")
    check("نشط" in page.locator("#view-account .profile-card").inner_text(), "live: شارة «نشط» للحساب النشط")
    acc_stats = page.evaluate("Array.from(document.querySelectorAll('#view-account .stats-row .stat')).map(e => e.innerText.replace(/\\s+/g,' ').trim())")
    check(len(acc_stats) == 3 and "50,000.00" in acc_stats[0] and "120" in acc_stats[1] and "0" in acc_stats[2], "live: بطاقات حسابي الثلاث (50,000.00 | 120 ماسة | 0 سحب قيد المراجعة): %s" % acc_stats)
    acc_log = account_log(page) or {"title": "", "sub": "", "rows": []}
    check(acc_log["title"] == "سجل المعاملات" and acc_log["sub"] == "3 عملية · كل الحركات ما عدا الإيداع والسحب.", "live: صف السجل في حسابي يعدّ 3 عمليات فقط: %s" % acc_log["sub"])
    check(len(acc_log["rows"]) == 0, "live: حسابي لا يعرض صفوف السجل مباشرة (السجل صفحة مستقلة)")
    check(count(page, "#view-account [data-action='refresh-all']") == 0, "live: لا زر «تحديث المعلومات» في حسابي")
    check("لا توجد طلبات سحب" in acc_text and "0 طلب" in acc_text, "live: قسم طلبات السحب يعرض الفراغ عند عدم وجود طلبات")
    check(len(tma_calls(mock, "GET", "/api/withdrawals")) == 1, "live: طلبات المعاملات في حسابي بلا user_id (لا يُرسل معرّف مستخدم من العميل)")
    check(all("user_id" not in (c[2] or {}) for c in mock.calls), "live: لا ترويسة/معامل user_id في أي طلب")
    page.locator("#view-account .row-btn[data-action='tab'][data-tab='transactions']").click()
    page.wait_for_timeout(300)
    check(visible_views(page) == ["view-transactions"], "live: صف «سجل المعاملات» في حسابي ينقل لتبويب السجل")
    live_rows = tx_texts(page)
    check(len(live_rows) == 3 and all(any(n in r for n in LOG_NOTES) for r in live_rows), "live: تبويب السجل يعرض المكافأة والاستبدال والتعديل الإداري (3)")
    check(not any(any(n in r for n in MONEY_NOTES) for r in live_rows), "live: السجل يستثني الإيداع والسحب وإيداع الماسات")
    check(len(tma_calls(mock, "GET", "/api/transactions")) == 1, "live: فتح السجل من حسابي لا يعيد جلب المعاملات")
    goto_tab(page, "account")

    # 4) السحب: صفحة كاملة، تحقق العميل، نجاح يخصم الرصيد
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(900)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "سحب", "live: زر السحب في حسابي يفتح صفحة «سحب» كاملة")
    check(len(tma_calls(mock, "GET", "/api/withdraw-methods")) == 1, "live: صفحة السحب تجلب /api/withdraw-methods مرة واحدة")
    check(radios_state(page) == [METHOD_ID + ":true:false", BINANCE_ID + ":false:false", LTC_ID + ":false:true"], "live: شام كاش محددة، بايننس متاحة، ليرتك مقفلة: %s" % radios_state(page))
    wd_text = sheet_text(page)
    check("الرصيد المتاح" in wd_text and "50,000.00" in wd_text, "live: صفحة السحب تعرض الرصيد المتاح 50,000.00")
    check("شام كاش" in wd_text and "الحد الأدنى 5,000.00 ل.س" in wd_text, "live: طريقة شام كاش تعرض حدها الأدنى 5,000.00")
    check("بايننس" in wd_text and "الحد الأدنى 10,000.00 ل.س" in wd_text, "live: طريقة بايننس تعرض حدها الأدنى 10,000.00")
    check("ليرتك" in wd_text and "قريبًا" in wd_text and "الطريقة مقفلة مؤقتًا." in wd_text, "live: طريقة ليرتك تظهر بشارة «قريبًا» ومقفلة")
    presets = page.evaluate("Array.from(document.querySelectorAll('#sheet [data-action=preset]')).map(e => e.dataset.value)")
    check(presets == ["50000", "5000", "10000", "25000"], "live: قيم السحب الجاهزة: الكل/5,000/10,000/25,000: %s" % presets)
    check(page.locator("#withdrawSubmit").is_enabled() and page.locator("#withdrawSubmit").inner_text().strip() == "إرسال طلب السحب", "live: زر السحب جاهز «إرسال طلب السحب»")
    page.locator("#withdrawAmount").fill("60000")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(300)
    check(page.locator("#withdrawError").inner_text().strip() == "المبلغ أكبر من رصيدك المتاح (50,000.00 ل.س).", "live: المبلغ أكبر من الرصيد يُرفض محليًا برسالة واضحة")
    page.locator("#withdrawAmount").fill("5000")
    page.locator("#withdrawAddress").fill("ab")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(300)
    check(page.locator("#withdrawError").inner_text().strip() == "أدخل عنوان استلام صحيحًا (من 3 إلى 500 حرف).", "live: عنوان أقصر من 3 أحرف يُرفض محليًا")
    check(len(tma_calls(mock, "POST", "/api/withdraw")) == 0, "live: لا طلب سحب يُرسل قبل صحة المدخلات")
    page.locator("#sheet [data-action='preset'][data-value='10000']").click()
    page.wait_for_timeout(200)
    check(page.locator("#withdrawAmount").input_value() == "10000" and "10,000.00" in page.locator("#withdrawSummary").inner_text(), "live: زر 10,000 يعبّئ المبلغ ويعرض الملخص")
    page.locator("#withdrawAmount").fill("5000")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click()
    page.wait_for_timeout(900)
    check(last_post(mock, "/api/withdraw") == {"amount_syp": 5000, "method_id": METHOD_ID, "address": "عنوان تجريبي"}, "live: جسم طلب السحب amount_syp/method_id/address صحيح: %s" % last_post(mock, "/api/withdraw"))
    check(page.locator("#toast").inner_text().strip() == "استلمنا طلب السحب. المبلغ محجوز قيد المراجعة.", "live: toast استلام طلب السحب")
    check(page.locator("#sheetTitle").inner_text().strip() == "طلب السحب" and "تم استلام طلب السحب" in sheet_text(page), "live: صفحة نجاح السحب «طلب السحب» / «تم استلام طلب السحب»")
    check("5,000.00" in sheet_text(page) and "قيد المراجعة" in sheet_text(page), "live: صفحة النجاح تعرض المبلغ والحالة قيد المراجعة")
    close_sheet(page)
    check(not sheet_open(page), "live: زر «تم» يغلق صفحة نجاح السحب")
    check(money(page) == "45000.00", "live: الرصيد بعد السحب 45,000.00 (ظهر: %s)" % money(page))

    # 5) الإعدادات: تبديل إشعار انضمام الصديق + فشل الحفظ
    toggle = page.locator("#settingsSection [data-action='toggle-friend-notify']")
    check(toggle.get_attribute("role") == "switch" and toggle.get_attribute("aria-checked") == "true" and not toggle.is_disabled(), "live: مفتاح إشعار انضمام صديق مفعّل (aria-checked=true)")
    toggle.click()
    page.wait_for_timeout(600)
    check(last_post(mock, "/api/settings") == {"notify_friend_join": False}, "live: تبديل الإعداد يرسل notify_friend_join=false")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "false", "live: المفتاح يعكس الحالة الجديدة false")
    check(page.locator("#toast").inner_text().strip() == "تم حفظ الإعداد.", "live: toast «تم حفظ الإعداد.»")
    page.locator("#settingsSection [data-action='toggle-friend-notify']").click()
    page.wait_for_timeout(600)
    check(last_post(mock, "/api/settings") == {"notify_friend_join": True}, "live: التبديل الثاني يرسل notify_friend_join=true")
    mock.on("POST", "/api/settings", 500, err_body("db_error", "تعذّر حفظ الإعدادات."))
    page.locator("#settingsSection [data-action='toggle-friend-notify']").click()
    page.wait_for_timeout(600)
    alert = page.locator("#settingsSection [role=alert]")
    check(count(page, "#settingsSection [role=alert]") == 1 and "تعذّر حفظ الإعدادات." in alert.inner_text(), "live: فشل الحفظ يعرض «تعذّر حفظ الإعدادات.» أمام الإعداد")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").get_attribute("aria-checked") == "true", "live: المفتاح لا يقلب عند فشل الحفظ")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").is_enabled(), "live: المفتاح يبقى قابلًا للنقر بعد الفشل")
    mock.overrides.pop(("POST", "/api/settings"), None)

    # 6) الإحالة: /api/referral مرة واحدة + الأرقام من الخادم
    page.locator("#view-account [data-action='open-referral']").click()
    page.wait_for_timeout(900)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "إحالة الأصدقاء", "live: زر الإحالة يفتح صفحة «إحالة الأصدقاء»")
    ref_text = sheet_text(page)
    check(len(tma_calls(mock, "GET", "/api/referral")) == 1, "live: صفحة الإحالة تجلب /api/referral مرة واحدة")
    check("لك 20 ماسة ولكل صديق 10 ماسات" in ref_text, "live: صفحة الإحالة تعرض المكافأتين 20/10")
    check("3" in ref_text and "عدد المدعوين" in ref_text, "live: عدد المدعوين من الخادم (3)")
    check("الأرباح (ماسة)" in ref_text and "30" in ref_text, "live: أرباح الإحالة من الخادم (30 ماسة)")
    check("https://t.me/tamnhaapp_bot?startapp=TAMNHA" in ref_text, "live: رابط الإحالة يظهر في الصفحة")
    close_sheet(page)

    # 7) المهام: تبويب المهام، فتح مهمة قيد المراجعة بلا إرسال، إرسال مهمة مفتوحة
    goto_tab(page, "tasks")
    t_text = page.locator("#view-tasks").inner_text()
    check(count(page, "#view-tasks .task-card") == 2, "live: تبويب المهام يعرض مهمتين من fixtures")
    check("1" in t_text and "متاحة" in t_text and "قيد المراجعة" in t_text, "live: إحصاء المهام (1 متاحة | 1 قيد المراجعة | 0 مكتملة)")
    check("إنجاز المهمة" in page.locator("#view-tasks .task-card").first.inner_text(), "live: زر المهمة المتاحة «إنجاز المهمة»")
    check("التفاصيل" in page.locator("#view-tasks .task-card").nth(1).inner_text(), "live: زر المهمة قيد المراجعة «التفاصيل»")
    page.locator("#view-tasks .task-card").nth(1).locator("[data-action='open-task']").click()
    page.wait_for_timeout(400)
    pend_text = sheet_text(page)
    check(count(page, "#taskSubmit") == 0 and "المهمة قيد المراجعة. لا تُضاف المكافأة حتى يتم اعتمادها." in pend_text, "live: المهمة قيد المراجعة تُفتح للعرض بلا زر إرسال")
    close_sheet(page)
    page.locator("#view-tasks .task-card").first.locator("[data-action='open-task']").click()
    page.wait_for_timeout(400)
    check(count(page, "#taskSubmit") == 1 and page.locator("#taskSubmit").is_enabled() and page.locator("#taskSubmit").inner_text().strip() == "إرسال المهمة", "live: زر إرسال المهمة مفعّل «إرسال المهمة»")
    check(count(page, "#taskProof") == 1, "live: شيت المهمة يعرض خانة الإثبات")
    page.locator("#taskProof").fill("إثبات تجريبي")
    page.locator("#taskSubmit").click()
    page.wait_for_timeout(900)
    check(last_post(mock, "/api/tasks/submit") == {"task_id": TASK_OPEN_ID, "proof": "إثبات تجريبي"}, "live: جسم إرسال المهمة task_id/proof صحيح: %s" % last_post(mock, "/api/tasks/submit"))
    check(page.locator("#toast").inner_text().strip() == "أُرسلت المهمة للمراجعة. المكافأة تُضاف بعد الاعتماد.", "live: toast إرسال المهمة للمراجعة")
    after_text = sheet_text(page)
    check("قيد المراجعة" in after_text and "المهمة قيد المراجعة. لا تُضاف المكافأة حتى يتم اعتمادها." in after_text, "live: الشيت يتحدث إلى «قيد المراجعة» بعد الإرسال")
    check(count(page, "#taskSubmit") == 0, "live: زر الإرسال يختفي بعد إرسال المهمة")
    check(money(page) == "45000.00", "live: إرسال المهمة لا يضيف مكافأة للرصيد")
    close_sheet(page)
    check("قيد المراجعة" in page.locator("#view-tasks .task-card").first.inner_text(), "live: بطاقة المهمة في التبويب تصبح «قيد المراجعة» بعد الإرسال")

    # 8) القسائم: شراء قسيمة ثم بطاقاتي ثم الاسترداد
    goto_tab(page, "home")
    page.locator("#view-home [data-action='open-vouchers']").click()
    page.wait_for_timeout(800)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "القسائم", "live: صفحة «القسائم» تُفتح كصفحة كاملة")
    check("اشترِ قسيمة واستلم الرمز فورًا." in sheet_text(page), "live: صفحة القسائم بوصفها الجديد «اشترِ قسيمة واستلم الرمز فورًا.»")
    check(len(tma_calls(mock, "GET", "/api/vouchers")) == 1, "live: صفحة القسائم تجلب /api/vouchers مرة واحدة")
    check(count(page, "#sheet .voucher-card") == 2, "live: صفحة القسائم تعرض قسيمتي fixtures")
    v_text = sheet_text(page)
    check("بطاقة رصيد 10,000 ل.س" in v_text and "المتاح: 2" in v_text, "live: القسيمة الأولى تعرض الاسم والمخزون 2")
    check("غير متوفرة حاليًا" in page.locator("#sheet .voucher-card").nth(1).inner_text() and page.locator("#sheet .voucher-card").nth(1).locator("[data-action='buy-voucher']").is_disabled(), "live: القسيمة المنتهية تظهر «غير متوفرة حاليًا» وزر شرائها معطّل")
    page.locator("#sheet .voucher-card [data-action='buy-voucher']").first.click()
    page.wait_for_timeout(900)
    check(last_post(mock, "/api/vouchers/buy") == {"voucher_id": VOUCHER_ID}, "live: جسم شراء القسيمة voucher_id صحيح: %s" % last_post(mock, "/api/vouchers/buy"))
    check(page.locator("#toast").inner_text().strip() == "تم شراء القسيمة.", "live: toast «تم شراء القسيمة.»")
    check(count(page, "#purchasedBox") == 1 and page.locator("#purchasedCode").inner_text().strip() == "VCH-FAKE-0001", "live: صندوق الشراء يعرض رمز القسيمة VCH-FAKE-0001")
    check("المتاح: 1" in page.locator("#sheet .voucher-card").first.inner_text(), "live: مخزون القسيمة ينقص إلى 1 بعد الشراء")
    check(mock.balance == 36000, "live: سعر القسيمة (9,000) يُخصم من الرصيد على الخادم (45,000 → 36,000)")
    close_sheet(page)

    page.locator("#view-home [data-action='open-my-vouchers']").click()
    page.wait_for_timeout(800)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "بطاقاتي", "live: صفحة «بطاقاتي» تُفتح")
    check("بطاقات القسائم التي اشتريتها مع رموزها." in sheet_text(page), "live: صفحة بطاقاتي بوصفها الجديد")
    check(len(tma_calls(mock, "GET", "/api/my-vouchers")) == 1, "live: بطاقاتي تجلب /api/my-vouchers مرة واحدة")
    check("VCH-FAKE-0001" in sheet_text(page), "live: بطاقاتي تعرض القسيمة المشتراة ورمزها")
    close_sheet(page)

    page.locator("#view-home [data-action='open-redeem']").click()
    page.wait_for_timeout(600)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "استرداد كود", "live: صفحة «استرداد كود» تُفتح")
    check("أدخل كود القسيمة لإضافة قيمته إلى رصيدك." in sheet_text(page), "live: صفحة الاسترداد بوصفها الجديد")
    check(count(page, "#redeemCode") == 1 and page.locator("#redeemSubmit").is_enabled() and page.locator("#redeemSubmit").inner_text().strip() == "استرداد", "live: زر الاسترداد مفعّل «استرداد»")
    page.locator("#redeemSubmit").click()
    page.wait_for_timeout(300)
    check(page.locator("#redeemError").inner_text().strip() == "أدخل الكود أولًا.", "live: استرداد بلا كود يعرض «أدخل الكود أولًا.»")
    check(len(tma_calls(mock, "POST", "/api/redeem")) == 0, "live: لا طلب استرداد بلا كود")
    page.locator("#redeemCode").fill("WRONG-CODE")
    page.locator("#redeemSubmit").click()
    page.wait_for_timeout(800)
    check(page.locator("#redeemError").inner_text().strip() == "الكود غير صحيح.", "live: كود خاطئ يعرض «الكود غير صحيح.» من الخادم")
    check(last_post(mock, "/api/redeem") == {"code": "WRONG-CODE"}, "live: جسم الاسترداد code صحيح")
    page.locator("#redeemCode").fill("CODE-FAKE-123")
    page.locator("#redeemSubmit").click()
    page.wait_for_timeout(900)
    check(last_post(mock, "/api/redeem") == {"code": "CODE-FAKE-123"}, "live: طلب الاسترداد الصحيح code=CODE-FAKE-123")
    check(page.locator("#toast").inner_text().strip() == "تم استرداد الكود.", "live: toast «تم استرداد الكود.»")
    check("تم استرداد الكود وإضافة 5,000.00 ل.س إلى رصيدك." in sheet_text(page), "live: رسالة نجاح الاسترداد تعرض المبلغ المضاف 5,000.00")
    check(mock.balance == 41000, "live: مبلغ الكود (5,000) يُضاف للرصيد على الخادم (36,000 → 41,000)")
    close_sheet(page)

    # 9) التحويل: بحث، اختيار، تحقق، تأكيد، نجاح مع بديل SVG للشارة
    page.locator("#view-home [data-action='open-transfer']").click()
    page.wait_for_timeout(600)
    check(sheet_open(page) and page.locator("#sheetTitle").inner_text().strip() == "تحويل", "live: صفحة «تحويل» تُفتح")
    check("حوّل مبلغًا من رصيدك إلى مستخدم آخر." in sheet_text(page) and "ابحث بالمعرّف (ID) أو اسم المستخدم (@username)." in sheet_text(page), "live: صفحة التحويل بوصفها الجديد")
    check(count(page, "#transferSearch") == 1, "live: صفحة التحويل فيها خانة البحث")
    page.locator("#transferSearch").fill("user_b")
    page.wait_for_selector("#transferResults .user-row", timeout=4000)
    page.wait_for_timeout(200)
    res_text = page.locator("#transferResults").inner_text()
    check("مستخدم ب" in res_text and "@user_b_fake · ID 777000222" in res_text, "live: نتيجة البحث تعرض اسم المستخدم ومعرّفه")
    check(any("q=user_b" in c[1] for c in tma_calls(mock, "GET", "/api/users/search")) or len(tma_calls(mock, "GET", "/api/users/search")) >= 1, "live: البحث يرسل GET /api/users/search")
    page.locator("#transferResults .user-row").first.click()
    page.wait_for_timeout(400)
    pick_text = sheet_text(page)
    check("المستخدم المختار" in pick_text and "مستخدم ب" in pick_text and count(page, "#transferAmount") == 1, "live: اختيار المستخدم يعرض شاشة المبلغ")
    page.locator("#transferAmount").fill("0")
    page.locator("#transferSubmit").click()
    page.wait_for_timeout(300)
    check(page.locator("#transferError").inner_text().strip() == "أدخل مبلغًا صحيحًا أكبر من صفر.", "live: مبلغ صفر يُرفض محليًا برسالة واضحة")
    check(len(tma_calls(mock, "POST", "/api/transfer")) == 0, "live: لا طلب تحويل بمبلغ غير صالح")
    page.locator("#transferAmount").fill("1000")
    page.locator("#transferSubmit").click()
    page.wait_for_timeout(400)
    conf_text = sheet_text(page)
    check("تأكيد التحويل إلى:" in conf_text and "1,000.00 ل.س" in conf_text and count(page, "#transferConfirmBtn") == 1, "live: شاشة تأكيد التحويل تعرض المستلم والمبلغ")
    check(len(tma_calls(mock, "POST", "/api/transfer")) == 0, "live: لا يُرسل التحويل قبل الضغط على «تأكيد التحويل»")
    page.locator("#transferConfirmBtn").click()
    page.wait_for_timeout(1000)
    check(last_post(mock, "/api/transfer") == {"amount_syp": 1000, "telegram_id": str(OTHER_TG_ID)}, "live: جسم التحويل amount_syp/telegram_id صحيح: %s" % last_post(mock, "/api/transfer"))
    check(page.locator("#toast").inner_text().strip() == "تم التحويل بنجاح.", "live: toast «تم التحويل بنجاح.»")
    ok_text = sheet_text(page)
    check("تم التحويل بنجاح" in ok_text and "تم تحويل 1,000.00 ل.س إلى مستخدم ب." in ok_text, "live: نتيجة التحويل تعرض النجاح والمستلم والمبلغ")
    check(("الرصيد بعد التحويل: %s ل.س" % fmt_syp(mock.balance)) in ok_text, "live: نتيجة التحويل تعرض الرصيد بعد التحويل %s" % fmt_syp(mock.balance))
    check(page.locator("#sheet .result-badge img").count() >= 1 and not page.locator("#sheet .result-badge img").first.is_visible() and page.locator("#sheet .result-badge-fb").first.is_visible(), "live: فشل صورة شارة النجاح (تُقطع محليًا) يُظهر بديل SVG داخل الشارة")
    check(page.locator("#sheet .result-badge-fb svg").count() >= 1, "live: بديل الشارة SVG محلي")
    close_sheet(page)
    page.locator("#view-home [data-action='open-transfer']").click()
    page.wait_for_timeout(600)
    page.locator("#transferSearch").fill("nobody_here")
    page.wait_for_timeout(1300)
    check("ما في مستخدم بهذا الاسم أو المعرّف." in page.locator("#transferResults").inner_text(), "live: بحث بلا نتيجة يعرض «ما في مستخدم بهذا الاسم أو المعرّف.»")
    close_sheet(page)

    # 10) النجوم: نجاح paid (200) ثم إلغاء ثم فشل ثم invalid_quantity من الخادم
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(600)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "إيداع الماسات", "live: بطاقة النجوم تفتح صفحة «إيداع الماسات»")
    check(page.locator("#starSubmit").inner_text().strip() == "ادفع 10 نجوم" and page.locator("#starSubmit").is_enabled(), "live: زر النجوم الافتراضي «ادفع 10 نجوم» (باقة 100)")
    page.locator("#sheet .star-pack[data-diamonds='200']").click()
    page.wait_for_timeout(200)
    check(page.locator("#starSummaryDiamonds").inner_text().strip() == "200 ماسة" and "20 نجوم" in page.locator("#starSummaryStars").inner_text(), "live: اختيار باقة 200 يحدّث الملخص (200 ماسة / 20 نجمة)")
    check(page.locator("#starSubmit").inner_text().strip() == "ادفع 20 نجوم", "live: نص الزر يتبع الباقة «ادفع 20 نجوم»")
    page.locator("#starSubmit").click()
    page.wait_for_timeout(800)
    check(last_post(mock, "/api/deposit/diamonds") == {"diamonds": 200}, "live: جسم طلب النجوم diamonds=200")
    check(page.evaluate("window.__invoice") == INVOICE_LINK and page.evaluate("typeof window.__invoiceCb === 'function'"), "live: يُفتح openInvoice برابط الفاتورة من الخادم")
    page.evaluate("window.__invoiceCb('paid')")
    page.wait_for_timeout(700)
    ok_star = sheet_text(page)
    check(page.locator("#sheetTitle").inner_text().strip() == "تم الإيداع" and "تمت إضافة ماساتك" in ok_star, "live: نجاح الدفع يفتح صفحة «تم الإيداع» / «تمت إضافة ماساتك»")
    check("الماسات المضافة" in ok_star and "200 ماسة" in ok_star and "20 نجمة" in ok_star, "live: صفحة النجاح تعرض 200 ماسة و20 نجمة")
    check("DIA-0123456789ABCDEF" in ok_star, "live: صفحة النجاح تعرض رقم المرجع")
    check(count(page, "#diamondAnim svg") >= 1, "live: حركة الماسة (SVG بديل/Lottie) موجودة")
    page.wait_for_timeout(1700)
    check(page.locator("#starSuccessBalance").inner_text().strip() == "320 ماسة", "live: رصيد الماسات في صفحة النجاح يُحدَّث تلقائيًا إلى 320 (ظهر: %s)" % page.locator("#starSuccessBalance").inner_text().strip())
    close_sheet(page)
    check("320" in page.locator("#view-home .bc-gems").inner_text(), "live: الرئيسية تعرض 320 ماسة بعد الإيداع")
    check(money(page) == fmt_syp(mock.balance).replace(",", ""), "live: إيداع الماسات بالنجوم لا يغيّر رصيد الليرة (%s)" % fmt_syp(mock.balance))

    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(500)
    page.locator("#starSubmit").click()
    page.wait_for_timeout(700)
    page.evaluate("window.__invoiceCb('cancelled')")
    page.wait_for_timeout(400)
    check(page.locator("#starError").inner_text().strip() == "أُلغيت عملية الدفع. لم تُضف أي ماسة.", "live: إلغاء الفاتورة يعرض رسالة الإلغاء بلا إضافة ماسات")
    page.locator("#starSubmit").click()
    page.wait_for_timeout(700)
    page.evaluate("window.__invoiceCb('failed')")
    page.wait_for_timeout(400)
    check(page.locator("#starError").inner_text().strip() == "فشلت عملية الدفع. لم تُضف أي ماسة. جرّب مرة أخرى.", "live: فشل الفاتورة يعرض رسالة الفشل")
    mock.on("POST", "/api/deposit/diamonds", 400, err_body("invalid_quantity", "عدد الماسات غير صالح."))
    page.locator("#starSubmit").click()
    page.wait_for_timeout(700)
    check(page.locator("#starError").inner_text().strip() == "عدد الماسات غير صالح.", "live: خطأ الخادم invalid_quantity يظهر في نموذج النجوم")
    check(page.locator("#starSubmit").is_enabled() and page.locator("#starSubmit").inner_text().strip() == "ادفع 10 نجوم", "live: زر النجوم يعود جاهزًا بعد خطأ الخادم")
    mock.overrides.pop(("POST", "/api/deposit/diamonds"), None)
    check([c[3] for c in tma_calls(mock, "POST", "/api/deposit/diamonds")] == [{"diamonds": 200}, {"diamonds": 100}, {"diamonds": 100}, {"diamonds": 100}], "live: أجسام طلبات النجوم [200,100,100,100]")

    # 11) TON: intent ثم تحقق بلا إيداع ثم نجاح 225 ماسة ثم خطأ ton_unreachable وتوقف الاستطلاع
    page.locator("#sheet [data-action='deposit-tab'][data-tab='ton']").click()
    page.wait_for_timeout(1000)
    check(len(tma_calls(mock, "POST", "/api/ton/intent")) == 1, "live: تبويب TON يطلب POST /api/ton/intent مرة واحدة")
    ton_text = sheet_text(page)
    check(page.locator("#tonAddress").inner_text().strip() == TON_ADDRESS and page.locator("#tonMemo").inner_text().strip() == TON_MEMO, "live: صفحة TON تعرض عنوان الاستلام والميمو من الخادم")
    check("1 TON = 150 ماسة" in ton_text and "الحد الأدنى 0.01 TON" in ton_text, "live: صفحة TON تعرض سعر الصرف 150 والحد الأدنى 0.01")
    check(page.locator("#tonCheck").is_enabled() and page.locator("#tonCheck").inner_text().strip() == "تحقّق من الإيداع", "live: زر TON جاهز «تحقّق من الإيداع»")
    page.locator("#tonCheck").click()
    page.wait_for_timeout(700)
    check(page.locator("#tonStatus").inner_text().strip() == "لم يصل إيداع بعد. سنتحقق تلقائيًا كل بضع ثوانٍ.", "live: تحقق TON بلا إيداع يعرض رسالة الانتظار")
    check(last_post(mock, "/api/ton/check") == {}, "live: جسم /api/ton/check فارغ")
    mock.ton_credited = [{"diamonds": 225, "tx_hash": "abc"}]
    d_before_ton = mock.diamonds
    page.locator("#tonCheck").click()
    page.wait_for_timeout(1100)
    mock.ton_credited = []
    check(page.locator("#toast").inner_text().strip() == "تمت إضافة ماساتك.", "live: toast «تمت إضافة ماساتك.» بعد إيداع TON")
    ton_ok = sheet_text(page)
    check(page.locator("#sheetTitle").inner_text().strip() == "تم الإيداع" and "تمت إضافة ماساتك" in ton_ok, "live: نجاح TON يفتح صفحة «تم الإيداع»")
    check("225 ماسة" in ton_ok and "abc" in ton_ok, "live: صفحة نجاح TON تعرض 225 ماسة ومرجع المعاملة")
    ton_total = d_before_ton + 225
    check(page.locator("#starSuccessBalance").inner_text().strip() == "%d ماسة" % ton_total, "live: رصيد الماسات بعد TON = %d (ظهر: %s)" % (ton_total, page.locator("#starSuccessBalance").inner_text().strip()))
    close_sheet(page)
    check(str(ton_total) in page.locator("#view-home .bc-gems").inner_text(), "live: الرئيسية تعرض %d ماسة بعد إيداع TON" % ton_total)

    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(500)
    page.locator("#sheet [data-action='deposit-tab'][data-tab='ton']").click()
    page.wait_for_timeout(1000)
    mock.on("POST", "/api/ton/check", 502, err_body("ton_unreachable", "تعذّر الاتصال بشبكة TON الآن."))
    page.locator("#tonCheck").click()
    page.wait_for_timeout(700)
    check(page.locator("#tonStatus").inner_text().strip() == "تعذّر الاتصال بشبكة TON الآن.", "live: فشل toncenter (502 ton_unreachable) يعرض رسالته في حالة TON")
    check("danger" in (page.locator("#tonStatus").get_attribute("class") or "").split(), "live: حالة خطأ TON تحمل class danger")
    mock.overrides.pop(("POST", "/api/ton/check"), None)
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(400)
    check(not sheet_open(page), "live: زر الرجوع يغلق صفحة الإيداع")
    before_poll = len(tma_calls(mock, "POST", "/api/ton/check"))
    page.wait_for_timeout(6800)
    check(len(tma_calls(mock, "POST", "/api/ton/check")) == before_poll, "live: استطلاع TON التلقائي يتوقف بعد إغلاق الصفحة")

    # 12) عجلة الحظ: صفحة منفصلة تُفتح من الرئيسية، تدوير ناجح 250 ماسة، ثم لا إعادة جلب في الجوائز
    check(page.locator("#view-home .wheel-promo-btn").is_enabled() and count(page, "#view-home .wheel-btn") == 0, "live: زر «جرّب حظك» في بطاقة الرئيسية جاهز قبل التدوير")
    tx_before_spin = len(tma_calls(mock, "GET", "/api/transactions"))
    gems_before_spin = mock.diamonds
    page.locator("#view-home .wheel-promo-btn").click()
    page.wait_for_timeout(500)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "عجلة الحظ", "live: زر «جرّب حظك» في الرئيسية يفتح صفحة «عجلة الحظ» كاملة")
    check(count(page, "#sheet .wheel-disc svg > path") == 10 and count(page, "#sheet .wheel-card") == 1, "live: صفحة العجلة ترسم بطاقة العجلة بعشرة قطاعات من /api/wheel")
    check(page.locator("#sheet .wheel-btn").is_enabled() and page.locator("#sheet .wheel-btn").inner_text().strip() == "جرّب حظك", "live: زر التدوير «جرّب حظك» مفعّل داخل صفحة العجلة")
    check(count(page, "#sheet .wheel-done") == 0, "live: لا رسالة «جرّبت اليوم» قبل الدوران")
    page.locator("#sheet .wheel-btn").click()
    page.wait_for_timeout(500)
    spin_btn = page.locator("#sheet .wheel-btn")
    check(count(page, "#sheet .wheel-btn") == 1 and spin_btn.is_disabled() and spin_btn.inner_text().strip() == "جارٍ الدوران...", "live: أثناء الدوران الزر «جارٍ الدوران...» معطّل")
    page.wait_for_timeout(3400)
    check(count(page, "#sheet .wheel-win") == 1 and "ربحت 250 ماسة" in page.locator("#sheet .wheel-win").inner_text().replace("\n", " "), "live: نتيجة الدوران «ربحت 250 ماسة»: %s" % (page.locator("#sheet .wheel-win").inner_text().replace("\n", " ") if count(page, "#sheet .wheel-win") else "لا نتيجة"))
    check(count(page, "#sheet .wheel-btn") == 0 and count(page, "#sheet .wheel-done") == 1 and "جرّبت اليوم — رجّع غدًا" in page.locator("#sheet .wheel-done").inner_text(), "live: بعد استهلاك المحاولة يظهر «جرّبت اليوم — رجّع غدًا» بدل الزر")
    check(last_post(mock, "/api/wheel/spin") == {}, "live: جسم /api/wheel/spin فارغ {}")
    check(len(tma_calls(mock, "GET", "/api/transactions")) == tx_before_spin + 1, "live: بعد الدوران تُحدَّث المعاملات (GET /api/transactions مرة إضافية)")
    check(str(gems_before_spin + 250) in page.locator("#view-home .bc-gems").inner_text(), "live: رصيد الماسات في الرئيسية %d بعد ربح 250" % (gems_before_spin + 250))
    check(page.locator("#view-home .wheel-promo-tag").inner_text().strip() == "رجّع غدًا", "live: وسم بطاقة العجلة في الرئيسية يصبح «رجّع غدًا» بعد استهلاك المحاولة")
    page.locator("#sheet .sheet-back").click()
    page.wait_for_timeout(400)
    check(not sheet_open(page), "live: زر الرجوع يغلق صفحة العجلة")
    wheel_gets = len(tma_calls(mock, "GET", "/api/wheel"))
    goto_tab(page, "rewards")
    check(len(tma_calls(mock, "GET", "/api/wheel")) == wheel_gets, "live: تبويب الجوائز لا يعيد جلب /api/wheel")
    check(page.locator("#view-rewards .gems-card-value").inner_text().strip() == str(gems_before_spin + 250), "live: بطاقة الماسات في الجوائز تعرض الرصيد المحدَّث %d" % (gems_before_spin + 250))
    check(count(page, "#view-rewards .wheel-win") == 0 and count(page, "#view-rewards .wheel-done") == 0 and count(page, "#view-rewards .wheel-card") == 0, "live: الجوائز لا تعرض بطاقة نتيجة العجلة (العجلة صفحة منفصلة)")
    page.locator("#view-rewards .wheel-entry").click()
    page.wait_for_timeout(500)
    check(sheet_open(page) and page_mode(page) and page.locator("#sheetTitle").inner_text().strip() == "عجلة الحظ", "live: مدخل العجلة في الجوائز يفتح صفحة «عجلة الحظ»")
    check(count(page, "#sheet .wheel-btn") == 0 and count(page, "#sheet .wheel-done") == 1 and "جرّبت اليوم — رجّع غدًا" in page.locator("#sheet .wheel-done").inner_text(), "live: صفحة العجلة بعد الدوران تعرض «جرّبت اليوم — رجّع غدًا» بلا زر تدوير")
    check(count(page, "#sheet .wheel-win") == 1 and "ربحت 250 ماسة" in page.locator("#sheet .wheel-win").inner_text().replace("\n", " "), "live: صفحة العجلة تعيد عرض نتيجة آخر تدوير (250 ماسة)")
    check(len(tma_calls(mock, "GET", "/api/wheel")) == wheel_gets + 1 and len(tma_calls(mock, "POST", "/api/wheel/spin")) == 1, "live: إعادة فتح صفحة العجلة تجلب /api/wheel مرة واحدة لتحديث الحالة ولا تدوّر مرة أخرى: GET=%d" % len(tma_calls(mock, "GET", "/api/wheel")))
    close_sheet(page)

    # 13) الختام: لا أخطاء ولا مسارات مجهولة ولا طلبات خارجية
    check(errors["page"] == [], "live: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(no_noise(errors) == [], "live: لا أخطاء console غير فشل الموارد المقطوعة/المتعمّدة: %s" % no_noise(errors)[:3])
    check(mock.unknown == [], "live: لم تُطلب مسارات API غير معروفة: %s" % mock.unknown[:3])
    check(all(c[0] != "EXTERNAL" for c in mock.calls), "live: لا طلبات خارجية غير API: %s" % [c[1] for c in mock.calls if c[0] == "EXTERNAL"][:3])
    check(all_tma_have_auth(mock), "live: كل الطلبات (بما فيها اللاحقة) تحمل ترويسة tma بالـ initData الوهمي")
    ctx.close()


# ============================ 3) عجلة الحظ — الحالات الخاصة ============================

def new_page_reduced(browser, handler, tg=FAKE_TG_SCRIPT, errors=None, wait_ms=900):
    """سياق بتقليل الحركة: دوران العجلة يُنجز فورًا (بلا انتظار 3000ms)."""
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ar", reduced_motion="reduce")
    page = ctx.new_page()
    if errors is not None:
        page.on("pageerror", lambda e: errors["page"].append(str(e)))
        page.on("console", lambda m: errors["console"].append(m.text) if m.type == "error" else None)
    page.route("**/*", handler)
    if tg:
        page.add_init_script(tg)
    page.goto(URL, wait_until="load")
    page.wait_for_timeout(wait_ms)
    return ctx, page


def wheel_variant(browser, setup, label, verify):
    mock = LiveMock()
    setup(mock)
    errors = {"page": [], "console": []}
    ctx, page = new_page_reduced(browser, mock.handler, errors=errors)
    try:
        verify(mock, errors, page)
    finally:
        check(errors["page"] == [], "wheel[%s]: لا أخطاء JavaScript: %s" % (label, errors["page"][:3]))
        ctx.close()


def open_wheel_page(page):
    """يفتح صفحة عجلة الحظ المنفصلة من بطاقة الرئيسية."""
    page.locator("#view-home .wheel-promo-btn").click()
    page.wait_for_selector("#sheet .wheel-card", timeout=4000)
    page.wait_for_timeout(200)


def test_wheel_variants(browser):
    # 1) جائزة ليرة: تُعرض بالصيغة المالية وتُضاف للرصيد
    def syp(mock, errors, page):
        check(count(page, "#view-home .wheel-promo-art svg > path") == 10, "wheel[syp]: رسمة العجلة في الرئيسية بعشرة قطاعات")
        open_wheel_page(page)
        check(count(page, "#sheet .wheel-btn") == 1 and count(page, "#sheet .wheel-disc svg > path") == 10, "wheel[syp]: صفحة العجلة فيها الزر والعجلة بعشرة قطاعات جاهزان")
        page.locator("#sheet .wheel-btn").click()
        page.wait_for_selector("#sheet .wheel-win", timeout=4000)
        win = page.locator("#sheet .wheel-win").inner_text().replace("\n", " ")
        check("ربحت 50.00 ل.س" in win, "wheel[syp]: نتيجة جائزة الليرة «ربحت 50.00 ل.س» (ظهر: %s)" % win)
        check(page.locator("#sheet .wheel-win.is-none").count() == 0, "wheel[syp]: جائزة الليرة ليست «حظ أوفر»")
        check(money(page) == "50050.00", "wheel[syp]: الرصيد يزيد 50 إلى 50,050.00 (ظهر: %s)" % money(page))
        check(mock.balance == 50050 and mock.diamonds == 120, "wheel[syp]: الليرة تُضاف والماسات لا تتغير على الخادم")
        check(count(page, "#sheet .wheel-done") == 1 and count(page, "#sheet .wheel-btn") == 0, "wheel[syp]: بعد التدوير تظهر «جرّبت اليوم — رجّع غدًا» داخل الصفحة")
        page.locator("#sheet .sheet-back").click()
        page.wait_for_timeout(350)
        check(page.locator("#view-home .wheel-promo-tag").inner_text().strip() == "رجّع غدًا", "wheel[syp]: وسم بطاقة الرئيسية يصبح «رجّع غدًا» بعد استهلاك المحاولة")

    wheel_variant(browser, lambda m: setattr(m, "spin_prize", {"kind": "syp", "amount": 50}), "syp", syp)

    # 2) قطاع فارغ: «حظ أوفر المرة الجاية» بلا تغيير في الأرصدة
    def none(mock, errors, page):
        open_wheel_page(page)
        page.locator("#sheet .wheel-btn").click()
        page.wait_for_selector("#sheet .wheel-win.is-none", timeout=4000)
        win = page.locator("#sheet .wheel-win.is-none").inner_text().replace("\n", " ")
        check("حظ أوفر المرة الجاية" in win, "wheel[none]: نتيجة القطاع الفارغ «حظ أوفر المرة الجاية» (ظهر: %s)" % win)
        check(money(page) == "50000.00" and "120" in page.locator("#view-home .bc-gems").inner_text(), "wheel[none]: الرصيد والماسات لا يتغيران عند الحظ الأوفر")
        check(mock.balance == 50000 and mock.diamonds == 120, "wheel[none]: لا تغيير على الخادم")
        check(count(page, "#sheet .wheel-done") == 1 and count(page, "#sheet .wheel-btn") == 0, "wheel[none]: المحاولة تُستهلك وتظهر «جرّبت اليوم — رجّع غدًا»")

    wheel_variant(browser, lambda m: setattr(m, "spin_prize", {"kind": "none", "amount": 0}), "none", none)

    # 3) الخادم يرفض بـ no_spins: توست + حالة «جرّبت اليوم» بلا رسالة خطأ
    def no_spins(mock, errors, page):
        open_wheel_page(page)
        page.locator("#sheet .wheel-btn").click()
        wait_toast(page, "جرّبت اليوم — رجّع غدًا")
        page.wait_for_timeout(300)
        check(page.locator("#toast").inner_text().strip() == "جرّبت اليوم — رجّع غدًا", "wheel[no_spins]: توست «جرّبت اليوم — رجّع غدًا» عند رفض الخادم")
        check(count(page, "#sheet .wheel-done") == 1 and count(page, "#sheet .wheel-btn") == 0, "wheel[no_spins]: يظهر «جرّبت اليوم — رجّع غدًا» بدل الزر")
        check(count(page, "#sheet .wheel-err") == 0, "wheel[no_spins]: لا رسالة خطأ حمراء لحالة no_spins")
        check(count(page, "#sheet .wheel-win") == 0, "wheel[no_spins]: لا نتيجة جائزة")
        check(mock.diamonds == 120 and mock.balance == 50000, "wheel[no_spins]: لا تغيير في الأرصدة")
        check(len(tma_calls(mock, "POST", "/api/wheel/spin")) == 1, "wheel[no_spins]: طلب تدوير واحد فقط")

    wheel_variant(
        browser,
        lambda m: setattr(m, "spin_error", (400, err_body("no_spins", "جرّبت حظك اليوم — رجّع غدًا."))),
        "no_spins",
        no_spins,
    )

    # 4) خطأ خادم آخر: رسالة في الصفحة (role=alert) + توست + الزر يعود
    def db_error(mock, errors, page):
        open_wheel_page(page)
        page.locator("#sheet .wheel-btn").click()
        page.wait_for_selector("#sheet .wheel-err", timeout=4000)
        err = page.locator("#sheet .wheel-err")
        check(err.get_attribute("role") == "alert" and err.inner_text().strip() == "تعذّر تدوير العجلة الآن.", "wheel[err]: رسالة الخطأ تظهر داخل صفحة العجلة (role=alert): %s" % err.inner_text().strip())
        page.wait_for_timeout(200)
        check(page.locator("#toast").inner_text().strip() == "تعذّر تدوير العجلة الآن.", "wheel[err]: نفس الرسالة تظهر في التوست")
        check(count(page, "#sheet .wheel-btn") == 1 and page.locator("#sheet .wheel-btn").is_enabled() and page.locator("#sheet .wheel-btn").inner_text().strip() == "جرّب حظك", "wheel[err]: الزر يعود جاهزًا «جرّب حظك» بعد الخطأ")
        check(count(page, "#sheet .wheel-win") == 0 and count(page, "#sheet .wheel-done") == 0, "wheel[err]: لا نتيجة ولا استهلاك للمحاولة")
        check(mock.diamonds == 120 and mock.balance == 50000, "wheel[err]: لا تغيير في الأرصدة")
        check(len(tma_calls(mock, "POST", "/api/wheel/spin")) == 1, "wheel[err]: طلب تدوير واحد فقط")

    wheel_variant(
        browser,
        lambda m: setattr(m, "spin_error", (502, err_body("db_error", "تعذّر تدوير العجلة الآن."))),
        "err",
        db_error,
    )

    # 5) spins_left=0 من البداية: بطاقة الرئيسية تقول «رجّع غدًا»، وصفحة العجلة بلا زر بل «جرّبت اليوم — رجّع غدًا»
    def exhausted(mock, errors, page):
        check(page.locator("#view-home .wheel-promo-tag").inner_text().strip() == "رجّع غدًا", "wheel[0]: وسم بطاقة الرئيسية «رجّع غدًا» عند نفاد المحاولات")
        check(count(page, "#view-home .wheel-btn") == 0 and count(page, "#view-home .wheel-done") == 0, "wheel[0]: الرئيسية لا تعرض زر تدوير ولا حالة «جرّبت اليوم» (بطاقة عرض فقط)")
        open_wheel_page(page)
        check(count(page, "#sheet .wheel-btn") == 0 and count(page, "#sheet .wheel-done") == 1, "wheel[0]: صفحة العجلة بلا زر تدوير بل رسالة «جرّبت اليوم»")
        check("جرّبت اليوم — رجّع غدًا" in page.locator("#sheet .wheel-done").inner_text(), "wheel[0]: نص الرسالة «جرّبت اليوم — رجّع غدًا»")
        check(count(page, "#sheet .wheel-disc svg > path") == 10, "wheel[0]: العجلة تبقى مرسومة بعشرة قطاعات")
        page.locator("#sheet .sheet-back").click()
        page.wait_for_timeout(350)
        goto_tab(page, "rewards")
        check(count(page, "#view-rewards .wheel-entry") == 1 and count(page, "#view-rewards .wheel-done") == 0 and count(page, "#view-rewards .wheel-btn") == 0, "wheel[0]: الجوائز تعرض مدخل العجلة فقط (بلا بطاقة حالة)")
        page.locator("#view-rewards .wheel-entry").click()
        page.wait_for_selector("#sheet .wheel-card", timeout=4000)
        page.wait_for_timeout(200)
        check(count(page, "#sheet .wheel-btn") == 0 and count(page, "#sheet .wheel-done") == 1 and "جرّبت اليوم — رجّع غدًا" in page.locator("#sheet .wheel-done").inner_text(), "wheel[0]: صفحة العجلة من الجوائز تعرض نفس حالة «جرّبت اليوم»")

    wheel_variant(browser, lambda m: setattr(m, "spins_left", 0), "0", exhausted)

    # 6) prizes فارغة من الخادم: الواجهة تستخدم التوزيع الاحتياطي (10 قطاعات) في الرئيسية والصفحة
    def fallback(mock, errors, page):
        check(count(page, "#view-home .wheel-promo-art svg > path") == 10, "wheel[fallback]: prizes فارغة → رسمة الرئيسية تستخدم 10 قطاعات من التوزيع الاحتياطي")
        seg = page.evaluate("Array.from(document.querySelectorAll('#view-home .wheel-promo-art svg text')).map(e => e.textContent).join(' ')")
        check("2,000" in seg and seg.count("حظ") == 2, "wheel[fallback]: التوزيع الاحتياطي في الرئيسية يحمل 2,000 ماسة وقطاعَي حظ أوفر")
        open_wheel_page(page)
        check(count(page, "#sheet .wheel-disc svg > path") == 10, "wheel[fallback]: صفحة العجلة ترسم 10 قطاعات من التوزيع الاحتياطي")
        sheet_seg = page.evaluate("Array.from(document.querySelectorAll('#sheet .wheel-disc svg text')).map(e => e.textContent).join(' ')")
        check("2,000" in sheet_seg and sheet_seg.count("حظ") == 2, "wheel[fallback]: توزيع صفحة العجلة الاحتياطي يحمل 2,000 ماسة وقطاعَي حظ أوفر")
        check(count(page, "#sheet .wheel-btn") == 1 and page.locator("#sheet .wheel-btn").is_enabled(), "wheel[fallback]: زر التدوير في الصفحة يبقى متاحًا")

    wheel_variant(browser, lambda m: setattr(m, "wheel_prizes", []), "fallback", fallback)


# ============================ 4) لوحة الإدارة ============================

def test_admin_panel(browser):
    mock = LiveMock()
    mock.admin = True
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1400)

    check(not page.locator("#gate").is_visible() and visible_views(page) == ["view-home"], "admin: التطبيق يفتح عاديًا للحساب الإداري")
    check(len(tma_calls(mock, "GET", "/api/me")) == 2, "admin: /api/me يُطلب مرتين (تحميل + فحص صلاحية الأدمن)")
    check(count(page, ".tadm-entry") == 1, "admin: مدخل «لوحة الإدارة» يُركَّب لحساب is_admin=true")
    goto_tab(page, "account")
    entry = page.locator(".tadm-entry")
    check(entry.is_visible() and "لوحة الإدارة" in entry.inner_text() and "إدارة المستخدمين والمهام والطلبات" in entry.inner_text(), "admin: مدخل اللوحة يظهر في أعلى حسابي بنصه")
    check(len(tma_calls(mock, "GET", "/api/admin/stats")) == 0, "admin: لا تُطلب بيانات اللوحة قبل فتحها")
    entry.click()
    page.wait_for_selector("#tadmOverlay:not([hidden])", timeout=4000)
    page.wait_for_timeout(900)
    overlay = page.locator("#tadmOverlay")
    check(overlay.is_visible(), "admin: النقر على المدخل يفتح لوحة الإدارة (#tadmOverlay ظاهر)")
    adm_text = overlay.inner_text()
    check("لوحة الإدارة" in adm_text, "admin: عنوان «لوحة الإدارة» داخل اللوحة")
    check("إجمالي الأرصدة: 1,250,000 ل.س" in adm_text, "admin: إجمالي الأرصدة من /api/admin/stats يظهر (1,250,000 ل.س)")
    tabs = page.evaluate("Array.from(document.querySelectorAll('#tadmTabs [data-tab]')).map(e => e.dataset.tab + ':' + e.innerText.trim() + ':' + e.getAttribute('aria-selected'))")
    check(
        tabs == ["overview:نظرة عامة:true", "users:المستخدمون:false", "tasks:المهام:false", "vouchers:القسائم والأكواد:false", "settings:الإعدادات:false"],
        "admin: تبويبات اللوحة الخمسة بترتيبها ونصها: %s" % tabs,
    )
    check("نظرة عامة" in adm_text and "ملخص سريع" in adm_text, "admin: تبويب «نظرة عامة» يعرض «ملخص سريع»")
    check("يحتاج انتباهك" in adm_text and "طلبات السحب" in adm_text and "طلبات الإيداع" in adm_text, "admin: قسم «يحتاج انتباهك» يعرض طلبات السحب والإيداع")
    check(len(tma_calls(mock, "GET", "/api/admin/stats")) >= 1 and len(tma_calls(mock, "GET", "/api/admin/vouchers")) >= 1, "admin: اللوحة تجلب /api/admin/stats و/api/admin/vouchers")
    check(all(c[2].get("authorization", "").startswith("tma " + FAKE_INIT_DATA) for c in mock.calls if c[1].startswith("/api/admin/")), "admin: طلبات اللوحة تحمل ترويسة tma بالـ initData")

    page.locator("#tadmTabs [data-tab='users']").click()
    page.wait_for_timeout(900)
    users_text = overlay.inner_text()
    check(len(tma_calls(mock, "GET", "/api/admin/users")) == 1, "admin: تبويب «المستخدمون» يجلب /api/admin/users")
    check("مستخدم أ" in users_text and "1 حساب" in users_text, "admin: قائمة المستخدمين تعرض المستخدم التجريبي وعدد الحسابات (1)")
    check("@user_a_fake" in users_text and "ID 777000111" in users_text, "admin: صف المستخدم يعرض المعرّف ورقم تيليجرام")
    check(page.locator("#tadmTabs [data-tab='users']").get_attribute("aria-selected") == "true", "admin: تبويب «المستخدمون» صار محددًا")

    page.locator(".tadm-close").click()
    page.wait_for_timeout(500)
    check(not overlay.is_visible(), "admin: زر الإغلاق يخفي لوحة الإدارة")
    check(visible_views(page) == ["view-account"], "admin: بعد إغلاق اللوحة يبقى تبويب حسابي ظاهرًا")
    check(errors["page"] == [], "admin: لا أخطاء JavaScript: %s" % errors["page"][:3])
    check(no_noise(errors) == [], "admin: لا أخطاء console: %s" % no_noise(errors)[:3])
    check(mock.unknown == [], "admin: لم تُطلب مسارات غير معروفة: %s" % mock.unknown[:3])
    ctx.close()

    # غير أدمن: لا مدخل ولا لوحة ولا طلبات إدارية
    mock2 = LiveMock()
    errors2 = {"page": [], "console": []}
    ctx2, page2 = new_page(browser, URL, mock2.handler, tg=FAKE_TG_SCRIPT, errors=errors2, wait_ms=1200)
    goto_tab(page2, "account")
    check(count(page2, ".tadm-entry") == 0, "admin: الحساب العادي لا يرى مدخل لوحة الإدارة")
    check(count(page2, "#tadmOverlay") == 0 and page2.locator("#tadmOverlay").is_hidden(), "admin: لوحة الإدارة غير ظاهرة للحساب العادي")
    check(len(tma_calls(mock2, "GET", "/api/admin/stats")) == 0 and len(tma_calls(mock2, "GET", "/api/admin/users")) == 0, "admin: الحساب العادي لا يُرسل أي طلب /api/admin/*")
    check(errors2["page"] == [], "admin: لا أخطاء JavaScript للحساب العادي: %s" % errors2["page"][:3])
    ctx2.close()


# ============================ 5) البوابات والأخطاء ============================

def gate_scenario(browser, mode, expected_title, extra=None):
    mock = LiveMock()
    mock.mode = mode
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1200)
    gate = page.locator("#gate")
    check(gate.is_visible(), "gate[%s]: البوابة ظاهرة" % mode)
    check(expected_title in gate.inner_text(), "gate[%s]: الرسالة «%s»" % (mode, expected_title))
    check(count(page, "#gate a") == 0, "gate[%s]: لا روابط تجاوز في البوابة" % mode)
    check(count(page, "#balanceNum") == 0 and page.locator("#view-home").inner_text().strip() == "", "gate[%s]: لا يُعرض أي محتوى/بيانات خلف البوابة" % mode)
    check("away" in (page.locator("#nav").get_attribute("class") or "").split(), "gate[%s]: شريط التنقل مخفي خلف البوابة" % mode)
    # خلف البوابة يبقى الهيكل العظمي (skeleton) فقط: لا نص ولا بيانات ولا شيت مفتوح
    check(page.locator("#screen").inner_text().strip() == "", "gate[%s]: لا نص/بيانات ظاهرة في الشاشة خلف البوابة (skeleton فقط)" % mode)
    check(count(page, "#view-home .balance-card") == 0 and count(page, "#view-home .wheel-promo") == 0 and count(page, "#view-home .wheel-card") == 0, "gate[%s]: لا بطاقات بيانات (رصيد/عجلة) مرسومة خلف البوابة" % mode)
    check(count(page, "#sheetLayer.open") == 0, "gate[%s]: لا شيت مفتوح فوق البوابة" % mode)
    if extra:
        extra(page, mock)
    check(errors["page"] == [], "gate[%s]: لا أخطاء JavaScript: %s" % (mode, errors["page"][:3]))
    check(no_noise(errors) == [], "gate[%s]: لا أخطاء console غير فشل الموارد المتعمّد: %s" % (mode, no_noise(errors)[:3]))
    ctx.close()


def extra_rate_limit(page, mock):
    text = page.locator("#gate").inner_text()
    check("أعد المحاولة بعد" in text and "ثانية" in text, "gate[429]: عدّاد الانتظار من Retry-After يظهر في نص البوابة")
    check("أعد المحاولة بعد" in page.locator("#gateRateText").inner_text(), "gate[429]: نص العدّاد في #gateRateText")
    check(page.locator("#gateRetry").is_disabled(), "gate[429]: زر إعادة المحاولة معطّل أثناء التهدئة")
    check("انتظر" in page.locator("#gateRetry").inner_text() and "ثانية" in page.locator("#gateRetry").inner_text(), "gate[429]: نص الزر يعرض «انتظر N ثانية»")
    check(len(mock.calls) >= 1 and all(c[1] != "/api/tasks" for c in mock.calls), "gate[429]: لا تُجلب بيانات إضافية أثناء التهدئة")


def extra_down_retry(page, mock):
    check(count(page, "#gate [data-action='retry-load']") == 1, "gate[down]: زر إعادة المحاولة متاح")
    check(page.locator("#gateRetry").is_enabled() and page.locator("#gateRetry").inner_text().strip() == "إعادة المحاولة", "gate[down]: زر البوابة «إعادة المحاولة» مفعّل")
    mock.mode = "ok"
    page.locator("#gate [data-action='retry-load']").click()
    page.wait_for_timeout(1200)
    check(not page.locator("#gate").is_visible(), "gate[down]: إعادة المحاولة بعد عودة الخدمة تختفي البوابة")
    check(visible_views(page) == ["view-home"], "gate[down]: الرئيسية تظهر بعد إعادة المحاولة")
    check(money(page) == "50000.00", "gate[down]: الرصيد يظهر بعد إعادة المحاولة: %s" % money(page))
    check("away" not in (page.locator("#nav").get_attribute("class") or "").split(), "gate[down]: شريط التنقل يعود بعد نجاح التحميل")


def test_rate_limited_write(browser):
    mock = LiveMock()
    mock.on("POST", "/api/deposit/diamonds", 429, err_body("rate_limited"), headers={"Retry-After": "60"})
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1200)
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(500)
    page.locator("#starSubmit").click()
    page.wait_for_timeout(800)
    err_text = page.locator("#starError").inner_text()
    check("تم تجاوز عدد الطلبات المسموح به" in err_text, "429write: خطأ التجاوز يظهر في نموذج النجوم")
    check("ثانية" in err_text, "429write: الخطأ يذكر مدة الانتظار من Retry-After")
    check(page.locator("#starSubmit").is_disabled(), "429write: زر الدفع بالنجوم يتعطّل أثناء التهدئة")
    check("انتظر" in page.locator("#starSubmit").inner_text(), "429write: نص زر النجوم يعرض الانتظار")
    check(len(tma_calls(mock, "POST", "/api/deposit/diamonds")) == 1, "429write: طلب نجوم واحد فقط أُرسل")
    close_sheet(page)
    goto_tab(page, "account")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(1000)
    check(page.locator("#withdrawSubmit").is_disabled() and "انتظر" in page.locator("#withdrawSubmit").inner_text(), "429write: زر السحب معطّل أثناء التهدئة")
    check("تم تجاوز عدد الطلبات المسموح به" in page.locator("#withdrawError").inner_text(), "429write: رسالة التهدئة تظهر في صفحة السحب")
    page.locator("#withdrawAmount").fill("5000")
    page.locator("#withdrawAddress").fill("عنوان تجريبي")
    page.locator("#withdrawSubmit").click(force=True)
    page.wait_for_timeout(400)
    check(len(tma_calls(mock, "POST", "/api/withdraw")) == 0, "429write: لا طلب سحب أثناء التهدئة")
    check(errors["page"] == [], "429write: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_restricted_account(browser):
    mock = LiveMock()
    mock.on("GET", "/api/me", 200, profile_body(status="restricted"))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1200)
    check(not page.locator("#gate").is_visible(), "restricted: الحساب المقيّد يرى الرئيسية (قراءة فقط)")
    check(page.locator("#view-home .star-cta .star-cta-badge").inner_text().strip() == "غير متاح", "restricted: شارة النجوم «غير متاح»")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(500)
    check(page.locator("#starSubmit").is_disabled(), "restricted: زر الدفع بالنجوم معطّل")
    check("الدفع غير متاح لهذا الحساب" in page.locator("#starSubmit").inner_text(), "restricted: نص زر النجوم للحساب المقيّد")
    check("الحساب تحت المراجعة" in sheet_text(page), "restricted: ملاحظة المراجعة تظهر في صفحة الإيداع")
    close_sheet(page)
    goto_tab(page, "account")
    check(count(page, "#view-account [data-action='open-diamond-deposit']") == 1 and count(page, "#view-account [data-action='open-withdraw']") == 1, "restricted: زرّا الإيداع والسحب في حسابي يبقيان ظاهرين")
    check(not page.locator("#view-account [data-action='open-withdraw']").is_disabled(), "restricted: زر السحب في حسابي قابل للفتح (للعرض)")
    check(page.locator("#settingsSection [data-action='toggle-friend-notify']").is_disabled(), "restricted: مفتاح إشعار الصديق معطّل")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(900)
    check(page.locator("#withdrawSubmit").is_disabled() and page.locator("#withdrawSubmit").inner_text().strip() == "الطلب غير متاح", "restricted: زر السحب معطّل «الطلب غير متاح»")
    check("الحساب تحت المراجعة" in sheet_text(page), "restricted: ملاحظة المراجعة تظهر في صفحة السحب")
    check(len(tma_calls(mock, "POST", "/api/withdraw")) == 0, "restricted: لا طلب سحب للحساب المقيّد")
    close_sheet(page)
    goto_tab(page, "transactions")
    check(len(tx_texts(page)) == 3, "restricted: السجل يبقى قابلًا للقراءة (3 حركات)")
    check(errors["page"] == [], "restricted: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_star_without_open_invoice(browser):
    mock = LiveMock()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=tg_script(open_invoice=False), errors=errors, wait_ms=1200)
    check(not page.locator("#gate").is_visible(), "no-openInvoice: التطبيق يفتح عاديًا")
    page.locator("#view-home .star-cta").click()
    page.wait_for_timeout(500)
    check(page.locator("#starSubmit").is_enabled(), "no-openInvoice: زر النجوم يبقى مفعّلًا قبل الضغط")
    page.locator("#starSubmit").click()
    wait_text(page, "#starError", "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.")
    check(page.locator("#starError").inner_text().strip() == "الدفع بالنجوم متاح فقط من داخل تطبيق تيليجرام.", "no-openInvoice: رسالة عدم توفر الدفع تظهر")
    check(len(tma_calls(mock, "POST", "/api/deposit/diamonds")) == 0, "no-openInvoice: لا يُرسل طلب فاتورة بلا openInvoice")
    check(page.evaluate("typeof window.__invoice") == "undefined", "no-openInvoice: لم تُفتح أي فاتورة")
    check(errors["page"] == [], "no-openInvoice: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_withdraw_methods_error_retry(browser):
    mock = LiveMock()
    mock.on("GET", "/api/withdraw-methods", 500, err_body("db_error", "تعذّر القراءة الآن."))
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, mock.handler, tg=FAKE_TG_SCRIPT, errors=errors, wait_ms=1200)
    check(visible_views(page) == ["view-home"], "methods-err: فشل طرق السحب لا يمنع فتح الرئيسية")
    goto_tab(page, "account")
    page.locator("#view-account [data-action='open-withdraw']").click()
    page.wait_for_timeout(900)
    wd_text = sheet_text(page)
    check("تعذّر جلب طرق السحب: تعذّر القراءة الآن." in wd_text, "methods-err: رسالة خطأ طرق السحب تظهر في صفحة السحب")
    check(count(page, "#sheet [data-action='retry-withdraw-methods']") == 1, "methods-err: زر إعادة المحاولة متاح")
    check(count(page, "#sheet input[name=withdrawMethod]") == 0, "methods-err: لا طرق سحب وهمية عند الفشل")
    check(page.locator("#withdrawSubmit").is_disabled(), "methods-err: زر السحب معطّل عند فشل الطرق")
    check(page.locator("#withdrawSubmit").inner_text().strip() == "لا توجد طرق متاحة", "methods-err: نص زر السحب عند الفشل «لا توجد طرق متاحة»")
    mock.overrides.pop(("GET", "/api/withdraw-methods"), None)
    page.locator("#sheet [data-action='retry-withdraw-methods']").click()
    wait_selector(page, "#sheet input[name=withdrawMethod]")
    page.wait_for_timeout(500)
    check(
        radios_state(page) == [METHOD_ID + ":true:false", BINANCE_ID + ":false:false", LTC_ID + ":false:true"],
        "methods-err: إعادة المحاولة تجلب الطرق من الخادم (شام كاش محددة، بايننس متاحة، ليرتك مقفلة): %s" % radios_state(page),
    )
    check(not page.locator("#withdrawSubmit").is_disabled() and page.locator("#withdrawSubmit").inner_text().strip() == "إرسال طلب السحب", "methods-err: زر السحب يعود جاهزًا بعد النجاح")
    check("تعذّر جلب طرق السحب" not in sheet_text(page), "methods-err: رسالة الخطأ تختفي بعد النجاح")
    check(len(tma_calls(mock, "GET", "/api/withdraw-methods")) == 2, "methods-err: طرق السحب طُلبت مرتين (فشل ثم إعادة محاولة)")
    check(errors["page"] == [], "methods-err: لا أخطاء JavaScript: %s" % errors["page"][:3])
    ctx.close()


def test_telegram_required(browser):
    """بلا أي سكربت تيليجرام: بوابة «افتح التطبيق من تيليجرام» بلا زر ولا طلبات API، حتى مع ?demo=1."""
    for label, url in [("tg-req", URL), ("tg-req-demo", URL_DEMO)]:
        guard = DemoGuard()
        errors = {"page": [], "console": []}
        ctx, page = new_page(browser, url, guard.handler, errors=errors, wait_ms=1200)
        gate = page.locator("#gate")
        check(gate.is_visible(), "%s: البوابة ظاهرة" % label)
        check("افتح التطبيق من تيليجرام" in gate.inner_text(), "%s: رسالة «افتح التطبيق من تيليجرام»" % label)
        check(count(page, "#gateRetry") == 0, "%s: لا زر إعادة محاولة" % label)
        check(count(page, "#gate [data-action='retry-load']") == 0, "%s: لا زر تحميل في البوابة" % label)
        check(count(page, "#gate a") == 0, "%s: لا روابط في البوابة" % label)
        check(visible_views(page) == [], "%s: لا يظهر أي تبويب" % label)
        check("125,000" not in page.locator("body").inner_text(), "%s: لا بيانات تجريبية ظاهرة" % label)
        check("away" in (page.locator("#nav").get_attribute("class") or "").split(), "%s: شريط التنقل مخفي" % label)
        check(guard.api_calls == [], "%s: صفر طلبات API: %s" % (label, guard.api_calls[:3]))
        check(guard.external == [], "%s: لا طلبات شبكة خارجية: %s" % (label, guard.external[:3]))
        check(errors["page"] == [], "%s: لا أخطاء JavaScript: %s" % (label, errors["page"][:3]))
        ctx.close()


def test_no_initdata(browser):
    """Telegram.WebApp موجود لكن initData فارغ: لا تُرسل أي طلب ولا يُفتح التطبيق."""
    guard = DemoGuard()
    errors = {"page": [], "console": []}
    ctx, page = new_page(browser, URL, guard.handler, tg=tg_script(init_data=""), errors=errors, wait_ms=1200)
    gate = page.locator("#gate")
    check(gate.is_visible() and "افتح التطبيق من تيليجرام" in gate.inner_text(), "no-initdata: بوابة «افتح التطبيق من تيليجرام»")
    check(count(page, "#gateRetry") == 0 and count(page, "#gate [data-action='retry-load']") == 0, "no-initdata: لا زر إعادة محاولة")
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
        test_wheel_variants(browser)
        test_admin_panel(browser)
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

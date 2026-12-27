#!/usr/bin/env python3
"""يبني index.html من القالب: يضمّن خط Tajarib (base64) والتنسيقات والجسر والتطبيق ونَسْج التشويش،
ومكتبة Lottie المحلية (vendor/lottie.min.js) وأصول إيداع الماسات (نجمة PNG + ملصق TGS للنجاح) كـ base64
حتى يعمل كل شيء بدون أي طلب إنترنت خارجي."""
import base64
import json
import re
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
tpl = (ROOT / "index.template.html").read_text(encoding="utf-8")
styles = (ROOT / "styles.css").read_text(encoding="utf-8")
bridge = (ROOT / "bridge.js").read_text(encoding="utf-8")
app = (ROOT / "app.js").read_text(encoding="utf-8")
admin_css = (ROOT.parent / "admin" / "admin.css").read_text(encoding="utf-8")
admin_js = (ROOT.parent / "admin" / "admin.js").read_text(encoding="utf-8")

font_b64 = base64.b64encode((ROOT / "fonts" / "Tajarib-Bold.woff2").read_bytes()).decode("ascii")

# مكتبة Lottie (lottie-web) المستخدمة في تطبيق الجوائز — محلية داخل المشروع ولا تُحمّل من CDN.
lottie_js = (ROOT / "vendor" / "lottie.min.js").read_text(encoding="utf-8")
lottie_js = re.sub(r"</script", r"<\/script", lottie_js, flags=re.I)

# أصول إيداع الماسات: أيقونة النجمة المرفوعة + ملصق TGS (نجاح) من تطبيق الجوائز.
star_b64 = base64.b64encode((ROOT / "assets" / "star.png").read_bytes()).decode("ascii")
tgs_b64 = base64.b64encode((ROOT / "assets" / "success.tgs").read_bytes()).decode("ascii")
gem_b64 = base64.b64encode((ROOT / "assets" / "gem.tgs").read_bytes()).decode("ascii")
assets_json = json.dumps(
    {
        "star": "data:image/png;base64," + star_b64,
        "tgs": "data:application/x-tgsticker;base64," + tgs_b64,
        "gem": "data:application/x-tgsticker;base64," + gem_b64,
    },
    separators=(",", ":"),
)


def grain(seed: str, rgb: tuple[str, str, str], freq: str, slope: str, intercept: str) -> str:
    """نَسْج تشويش أحادي (أبيض/أسود فقط)."""
    r, g, b = rgb
    svg = (
        "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'>"
        "<filter id='n' x='0' y='0' width='100%' height='100%'>"
        f"<feTurbulence type='fractalNoise' baseFrequency='{freq}' numOctaves='3' seed='{seed}' stitchTiles='stitch'/>"
        "<feColorMatrix type='matrix' values='"
        f"0 0 0 0 {r}  0 0 0 0 {g}  0 0 0 0 {b}  0 0 0 {slope} {intercept}'/>"
        "</filter>"
        "<rect width='100%' height='100%' filter='url(#n)'/>"
        "</svg>"
    )
    return quote(svg, safe="")


white_grain = grain("11", ("1", "1", "1"), "0.86", "1.6", "-0.78")
gray_grain = grain("29", ("0", "0", "0"), "0.98", "1.7", "-0.82")


def dune() -> str:
    """صورة كثبان صحراوية عند الغروب (SVG محلي مضمّن) لخلفية بطاقة الرصيد."""
    svg = (
        "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 780 520' preserveAspectRatio='xMidYMid slice'>"
        "<defs>"
        "<linearGradient id='s' x1='0' y1='0' x2='0' y2='1'>"
        "<stop offset='0' stop-color='#232A58'/><stop offset='0.38' stop-color='#4E4276'/>"
        "<stop offset='0.66' stop-color='#B36B5C'/><stop offset='1' stop-color='#E9A56B'/>"
        "</linearGradient>"
        "<radialGradient id='g' cx='0.66' cy='0.62' r='0.52'>"
        "<stop offset='0' stop-color='#FFE2B4' stop-opacity='1'/>"
        "<stop offset='0.38' stop-color='#F2A76A' stop-opacity='0.34'/>"
        "<stop offset='1' stop-color='#F2A76A' stop-opacity='0'/>"
        "</radialGradient>"
        "<linearGradient id='d1' x1='0' y1='0' x2='1' y2='1'>"
        "<stop offset='0' stop-color='#E0A067'/><stop offset='1' stop-color='#A8683F'/>"
        "</linearGradient>"
        "<linearGradient id='d2' x1='0' y1='0' x2='1' y2='1'>"
        "<stop offset='0' stop-color='#8E5238'/><stop offset='1' stop-color='#4A2A3A'/>"
        "</linearGradient>"
        "<linearGradient id='d3' x1='0' y1='0' x2='1' y2='1'>"
        "<stop offset='0' stop-color='#3C2436'/><stop offset='1' stop-color='#181026'/>"
        "</linearGradient>"
        "</defs>"
        "<rect width='780' height='520' fill='url(#s)'/>"
        "<circle cx='530' cy='350' r='250' fill='url(#g)'/>"
        "<path d='M0 402 C120 372 210 414 320 396 C430 378 520 422 640 400 C700 388 750 398 780 392 L780 520 L0 520 Z' fill='url(#d1)'/>"
        "<path d='M0 446 C130 420 230 462 350 442 C470 422 560 468 700 444 C740 436 765 440 780 436 L780 520 L0 520 Z' fill='url(#d2)'/>"
        "<path d='M0 488 C140 466 250 506 390 484 C520 462 620 508 780 480 L780 520 L0 520 Z' fill='url(#d3)'/>"
        "</svg>"
    )
    return quote(svg, safe="")


dune_img = dune()

out = (
    tpl.replace("/*__LOTTIE__*/", lottie_js)
    .replace("__STAR_IMG__", "data:image/png;base64," + star_b64)
    .replace("/*__ASSETS__*/", assets_json)
    .replace("__FONT_B64__", font_b64)
    .replace("/*__STYLES__*/", styles)
    .replace("/*__ADMIN_CSS__*/", admin_css)
    .replace("/*__BRIDGE__*/", bridge)
    .replace("/*__APP__*/", app)
    .replace("/*__ADMIN_JS__*/", admin_js)
)
# نستبدل الحبيبات بعد إدخال CSS لأنها موضوعة داخل styles.css
out = out.replace("__GRAIN_WHITE__", white_grain).replace("__GRAIN_GRAY__", gray_grain)
out = out.replace("__DUNE_IMG__", dune_img)
(ROOT / "index.html").write_text(out, encoding="utf-8")
print("index.html:", len(out), "bytes")

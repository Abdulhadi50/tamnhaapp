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
(ROOT / "index.html").write_text(out, encoding="utf-8")
print("index.html:", len(out), "bytes")

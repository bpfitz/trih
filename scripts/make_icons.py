"""Generate simple home-screen icons (needs Pillow). Only run once; icons are committed."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "icons"
OUT.mkdir(exist_ok=True)
BG, FG = (22, 19, 15), (217, 164, 65)


def font(size):
    for name in ["DejaVuSerif-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"]:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


for size in (180, 192, 512):
    s = 1024
    img = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([70, 70, s - 70, s - 70], radius=120, outline=FG, width=28)
    f = font(300)
    text = "TRIH"
    w = d.textlength(text, font=f)
    d.text(((s - w) / 2, s / 2 - 210), text, font=f, fill=FG)
    small = font(92)
    sub = "HISTORY"
    w2 = d.textlength(sub, font=small)
    d.text(((s - w2) / 2, s / 2 + 150), sub, font=small, fill=(241, 233, 220))
    img.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
print("icons written")

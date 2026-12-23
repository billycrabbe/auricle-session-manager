"""Draws icon.png: a session split into stages, filled with colour up to the playhead.
Usage: python3 design/make_icon.py icon.png"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N, S = 1024, 2
W = N * S
WARM, COOL, NIGHT = (np.array(c, float) for c in ((255, 122, 69), (122, 92, 240), (11, 12, 14)))

def rgba(a): return Image.fromarray(np.clip(a, 0, 255).astype("uint8")).convert("RGBA")
def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

x, y = np.meshgrid(np.linspace(0, 1, W), np.linspace(0, 1, W))
rng = np.random.default_rng(7)

# night background, lit from behind: violet on the left, orange on the right
glow = np.exp(-(((x - .16) / .42) ** 2 + ((y - .30) / .36) ** 2))[..., None] * COOL * .46
glow = glow + np.exp(-(((x - .74) / .34) ** 2 + ((y - .22) / .34) ** 2))[..., None] * WARM * .42
grain = np.repeat(np.repeat(rng.normal(0, 1, (N, N)), S, 0), S, 1)[..., None]
img = rgba(NIGHT + glow + grain * 3)

# the colour the finished time is filled with
t = smooth((x - .10) / .56)[..., None]
fill = rgba(COOL * (1 - t) + WARM * t + 22 * (1 - y[..., None]) + grain * 7)

# stages: widths are time
x0, x1, top, bot, gap = .10, .90, .20, .74, .022
parts = [2, 4, 3, 1.6]
unit = (x1 - x0 - gap * (len(parts) - 1)) / sum(parts)
now = .665
r = int(.014 * W)
todo, done = Image.new("L", (W, W), 0), Image.new("L", (W, W), 0)
left = x0
for p in parts:
    box = [int(v * W) for v in (left, top, left + p * unit, bot)]
    ImageDraw.Draw(todo).rounded_rectangle(box, r, fill=255)
    left += p * unit + gap
done.paste(todo.crop((0, 0, int(now * W), W)), (0, 0))
rest = Image.new("L", (W, W), 0)
rest.paste(todo.crop((int(now * W), 0, W, W)), (int(now * W), 0))

halo = fill.copy(); halo.putalpha(done.filter(ImageFilter.GaussianBlur(70)).point(lambda v: int(v * .45)))
img.alpha_composite(halo)
img.alpha_composite(Image.merge("RGBA", [Image.new("L", (W, W), 255)] * 3 + [rest.point(lambda v: int(v * .15))]))
fill.putalpha(done); img.alpha_composite(fill)

# playhead
line = Image.new("RGBA", (W, W), (0, 0, 0, 0))
ImageDraw.Draw(line).rounded_rectangle([int((now - .008) * W), int(.145 * W), int((now + .008) * W), int(.795 * W)], int(.008 * W), fill=(242, 242, 240, 255))
img.alpha_composite(line.filter(ImageFilter.GaussianBlur(24))); img.alpha_composite(line)

# auricle mark, same size and place as the other add-ons
mark = Image.open(os.path.join(ROOT, "brand/mark-white.png")).convert("RGBA")
mark = mark.crop(mark.getbbox()); h = int(.10 * W)
img.alpha_composite(mark.resize((int(mark.width * h / mark.height), h), Image.LANCZOS), (int(.10 * W), W - int(.10 * W) - h))
img.convert("RGB").resize((N, N), Image.LANCZOS).save(sys.argv[1], optimize=True)

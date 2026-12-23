"""Develops the light hole.c collected into client/public/themes/hole-*.avif: exposure, a soft glow
like a real lens gives, and see-through wherever there's no disc, so the page's stars show around it.
Also makes the stars. Needs numpy, Pillow 11.3+ and
opencv-python-headless. Usage is at the top of hole.c."""
import sys
import cv2
import numpy as np
from PIL import Image

src, W, H, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
a = np.fromfile(src, np.float32).reshape(H, W, 4)
light, hide = a[..., :3], a[..., 3]


def blur(im, r):
    k = max(1, int(r // 6))
    small = cv2.resize(im, (W // k, H // k), interpolation=cv2.INTER_AREA)
    return cv2.resize(cv2.GaussianBlur(small, (0, 0), r / k), (W, H), interpolation=cv2.INTER_CUBIC)


s = W / 1400
glow = 0.66 * light + 0.16 * blur(light, 5 * s) + 0.11 * blur(light, 18 * s) + 0.045 * blur(light, 60 * s) * np.array((1.1, 0.95, 0.8))
v = 1 - np.exp(-1.25 * glow)
v = np.clip(v, 0, 1) ** (1 / 2.2)
v = np.clip((v - 0.05) / 0.95, 0, 1)
lum = v.mean(-1, keepdims=True)
v = np.clip(lum + (v - lum) * 1.25, 0, 1)
y, x = np.mgrid[0:H, 0:W].astype(np.float32)
d = np.hypot((x / W - 0.5) * 2, (y / H - 0.5) * 2)
fade = np.clip((1 - d) / 0.3, 0, 1)
fade = fade * fade * (3 - 2 * fade)
alpha = np.clip(np.maximum(v.max(-1), hide), 0, 1) * fade
rgb = np.where(alpha[..., None] > 1e-3, v * fade[..., None] / np.maximum(alpha[..., None], 1e-3), 0)
im = Image.fromarray((np.clip(np.dstack([rgb, alpha]), 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
im.save(f"{out}/hole-2880.avif", quality=62, speed=3)
im.resize((1440, 900), Image.LANCZOS).save(f"{out}/hole-1440.avif", quality=66, speed=3)
im.resize((320, 200), Image.LANCZOS).save(f"{out}/hole-thumb.webp", quality=84)


def stars(w, h, n, seed):
    """A quiet star field: many faint, few bright, each a soft point, in the colours stars have."""
    g = np.random.default_rng(seed)
    f = np.zeros((h, w, 3), np.float32)
    tint = np.array([(0.72, 0.82, 1.0), (0.9, 0.94, 1.0), (1.0, 0.95, 0.86), (1.0, 0.82, 0.64)], np.float32)
    for _ in range(n):
        cx, cy, b = g.random() * w, g.random() * h, 0.10 + 0.05 * g.pareto(1.5)
        b = min(b, 1.0)
        r = 0.75 + 0.7 * b
        c = tint[g.choice(4, p=(0.2, 0.4, 0.25, 0.15))]
        x0, y0 = int(cx) - 5, int(cy) - 5
        if x0 < 0 or y0 < 0 or x0 + 11 > w or y0 + 11 > h:
            continue
        yy, xx = np.mgrid[y0 : y0 + 11, x0 : x0 + 11]
        f[y0 : y0 + 11, x0 : x0 + 11] += (b * np.exp(-((xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2) / (2 * r * r)))[..., None] * c
    return np.clip(f, 0, 1)


f = stars(3840, 2160, 2600, 7)
page = np.array((4, 3, 3), np.float32) / 255  # the theme's own black
f = page + f * (1 - page)
b = Image.fromarray((np.clip(f, 0, 1) * 255 + 0.5).astype(np.uint8))
b.save(f"{out}/blackhole-3840.avif", quality=56, speed=3)
b.resize((1920, 1080), Image.LANCZOS).save(f"{out}/blackhole-1920.avif", quality=62, speed=3)
prev = b.resize((480, 270), Image.LANCZOS).convert("RGB")
t = im.resize((460, 288), Image.LANCZOS)
prev.paste(t, (90, -40), t)
prev.save(f"{out}/blackhole-thumb.webp", quality=84)

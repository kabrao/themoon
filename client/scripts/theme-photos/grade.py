"""
Turns the real photos behind the photo themes into backgrounds: dark where the words are, bright
where nothing is. Sources and credits: client/public/themes/CREDITS.md. Needs numpy, Pillow 11.3+
and opencv-python-headless. (The black hole is drawn, not a photo: client/scripts/black-hole.)

  mkdir /tmp/ph && cd /tmp/ph && N=https://images-assets.nasa.gov/image
  curl -o orbit.jpg $N/iss074e0150285/iss074e0150285~orig.jpg
  curl -o landing.jpg $N/as17-134-20435/as17-134-20435~orig.jpg
  curl -o earthrise.jpg $N/as11-44-6552/as11-44-6552~orig.jpg
  curl -o earth.jpg $N/as17-148-22727/as17-148-22727~orig.jpg
  python3 grade.py /tmp/ph <repo>/client/public/themes
"""
import sys
import cv2
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1:3]
only = sys.argv[3:]  # names of the pictures to make (all of them when left out)
wanted = lambda n: not only or n in only


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grid(h, w):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return y / h, x / w


def curve(a, gain, gamma, sat=1.0):
    """A curve on brightness only, so the colours stay the photo's own."""
    lum = (a @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    a = lum + (a - lum) * sat
    return a * gain * np.power(np.clip(lum, 1e-4, 1), gamma - 1)


def save(a, name):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(f"{out}/{name}-3840.avif", quality=54, speed=3)
    im.resize((1920, 1080), Image.LANCZOS).save(f"{out}/{name}-1920.avif", quality=60, speed=3)
    im.resize((480, 270), Image.LANCZOS).save(f"{out}/{name}-thumb.webp", quality=82)


W, H = 3840, 2160


def orbit():
    # From orbit: Italy, the Adriatic and central Europe at night under a red and green aurora. The planet
    # lies along the bottom, as it does out of the station's window, and the chats and rooms float in
    # the black above it. The photo has too little sky for that, so black and faint stars are added on top.
    im = Image.open(f"{src}/orbit.jpg").convert("RGB")
    k = W * 1.06 / im.width
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    # the lens left a few green dots of its own over the land and a blur in the corner: take them out
    y, x = grid(*a.shape[:2])
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    dots = ((g > 0.12) & (g > r * 1.45) & (g > b * 1.45) & ((y > 0.42) | ((y < 0.1) & (x < 0.4)))).astype(np.float32)
    m = Image.fromarray((dots * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.GaussianBlur(5))
    m = np.asarray(m, np.float32)[..., None] / 255
    a = a * (1 - m) + np.array((0.02, 0.02, 0.03), np.float32) * m
    top = round(H * 0.765 - 0.168 * a.shape[0])  # how far down the photo goes: the aurora's crest is 17% down it
    left = round(W * 0.03)
    a = a * smooth(0, 0.05, y)[..., None]
    full = np.zeros((H, W, 3), np.float32)
    full[top:] = a[: H - top, left : left + W]
    a = curve(full, 1.0, 1.1, 1.0)
    y, x = grid(H, W)
    a *= (1 - 0.35 * smooth(0.86, 1, y))[..., None]
    # softer where the chats end and your spaces sit
    a *= (0.42 + 0.58 * smooth(0.3, 0.52, x))[..., None]
    a += stars(W, H, 1500, 5) * (1 - smooth(0.5, 0.66, y))[..., None] * 0.8
    a += np.array((0.010, 0.015, 0.020), np.float32) * (1 - a)
    save(a, "orbit")


def stars(w, h, n, seed):
    g = np.random.default_rng(seed)
    f = np.zeros((h, w, 3), np.float32)
    for _ in range(n):
        x, y, b = g.integers(6, w - 6), g.integers(6, h - 6), min(0.9, 0.09 + 0.045 * g.pareto(1.6))
        yy, xx = np.mgrid[-4:5, -4:5]
        s = 0.8 + 0.7 * b
        f[y - 4 : y + 5, x - 4 : x + 5] += (b * np.exp(-(xx**2 + yy**2) / (2 * s * s)))[..., None]
    return f


def landing():
    # Moon landing: Apollo 17's valley, with the lander, an astronaut and the rover.
    # The photo sits low, so the ground is under everything and the sky (black by day, no air) is behind it.
    im = cv2.imread(f"{src}/landing.jpg")
    # the camera's glass plate had fine crosses on it, for measuring: they'd look like marks of the app's
    mask = np.zeros(im.shape[:2], np.uint8)
    grey_ = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    thin = cv2.morphologyEx(grey_, cv2.MORPH_BLACKHAT, np.ones((17, 17), np.uint8)).astype(np.float32)
    for cy in CROSS_Y:
        for cx in CROSS_X:
            n = 172 if (cx, cy) == (CROSS_X[2], CROSS_Y[2]) else 96
            box = thin[cy - 40 : cy + 41, cx - 40 : cx + 41]
            ey, ex = cy - 40 + int(np.argmax(box.mean(1))), cx - 40 + int(np.argmax(box.mean(0)))
            cv2.line(mask, (ex - n, ey), (ex + n, ey), 255, 13)
            cv2.line(mask, (ex, ey - n), (ex, ey + n), 255, 13)
    # only over ground: the crosses can't be seen on black sky, and the skyline must stay as it is
    ground = cv2.erode((cv2.medianBlur(grey_, 31) > 60).astype(np.uint8), np.ones((9, 9), np.uint8))
    mask *= ground
    im = cv2.inpaint(im, mask, 7, cv2.INPAINT_TELEA)
    k = 0.92 * W / im.shape[1]
    im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    p = im[..., ::-1].astype(np.float32) / 255
    # the ground is a neutral grey; age turned the film green. Gold foil and red fenders keep their colour
    lum = (p @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    mean = p[int(p.shape[0] * 0.42) : int(p.shape[0] * 0.5)].mean((0, 1))
    p = p * (mean.mean() / mean)
    warm = smooth(0.06, 0.18, p[..., 0] - p[..., 2])[..., None]
    grey = lum * np.array((1.0, 0.985, 0.965), np.float32)
    p = grey + (p - grey) * (0.12 + 1.0 * warm)
    p = np.clip((p - 0.075) / 0.925, 0, 1)
    left, top = round(0.13 * W), round(0.785 * H - 0.328 * p.shape[0])
    a = np.zeros((H, W, 3), np.float32)
    a[top:, left:] = p[: H - top, : W - left]
    y, x = grid(H, W)
    a = curve(a, 1.05, 1.22, 1.0)
    # the hill on the left goes into shade under the chats, and the ground gets darker toward us
    low = smooth(0.6, 0.82, y)  # under the chats, so it can be light sooner
    a *= (smooth(0.13, 0.27, x) * (0.10 + 0.90 * (smooth(0.36, 0.58, x) * (1 - low) + smooth(0.2, 0.42, x) * low)))[..., None]
    a *= (1 - 0.62 * smooth(0.86, 1.0, y))[..., None]
    a += np.array((0.016, 0.016, 0.017), np.float32) * (1 - a)
    save(a, "landing")


CROSS_X = [464, 1264, 2061, 2858, 3655]
CROSS_Y = [450, 1214, 2017]
EARTH = (1690, 1050, 2390, 1750)


def earthrise():
    # the Earth over the landing site, from Apollo 11's own photo of it over the moon. A picture of its
    # own, so each window size can put it where there's room
    e = Image.open(f"{src}/earthrise.jpg").convert("RGB").crop(EARTH).rotate(24, Image.BICUBIC)
    e = np.asarray(e.resize((320, 320), Image.LANCZOS), np.float32) / 255
    e = np.clip((e - 0.07) / 0.93, 0, 1)
    al = smooth(0.0, 0.10, cv2.GaussianBlur(e.max(-1), (0, 0), 1.2))
    y, x = grid(320, 320)
    al *= 1 - smooth(0.46, 0.5, np.hypot(x - 0.5, y - 0.5))
    Image.fromarray((np.dstack([e, al]) * 255 + 0.5).astype(np.uint8), "RGBA").save(f"{out}/earthrise.webp", quality=90)
    # the drawing of this theme in Settings has it too
    t = Image.open(f"{out}/landing-thumb.webp").convert("RGB")
    s = Image.fromarray((np.dstack([e, al]) * 255 + 0.5).astype(np.uint8), "RGBA").resize((40, 40), Image.LANCZOS)
    t.paste(s, (236, 40), s)
    t.save(f"{out}/landing-thumb.webp", quality=84)


def earth():
    # the app's mark in Moon landing: from the moon, the round thing in the sky is the Earth
    im = Image.open(f"{src}/earth.jpg").convert("RGB")
    a = np.asarray(im.convert("L"), np.float32)
    on = a > 40
    xs, ys = np.where(on.mean(0) > 0.02)[0], np.where(on.mean(1) > 0.02)[0]
    im = im.crop((xs[0], ys[0], xs[-1] + 1, ys[-1] + 1)).resize((512, 512), Image.LANCZOS)
    y, x = np.mgrid[0:512, 0:512] + 0.5
    al = np.clip(254 - np.hypot(x - 256, y - 256), 0, 1)
    out_ = Image.fromarray(np.dstack([np.asarray(im), (al * 255).astype(np.uint8)]), "RGBA")
    out_.resize((256, 256), Image.LANCZOS).save(f"{out}/earth.webp", quality=88)


for f in (orbit, landing, earthrise, earth):
    if wanted(f.__name__):
        f()

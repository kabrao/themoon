"""
Turns the real photos behind the photo themes into backgrounds: dark where the words are, bright
where nothing is. Sources and credits: client/public/themes/CREDITS.md. Needs numpy and Pillow 11.3+.

  mkdir /tmp/ph && cd /tmp/ph
  curl -o orbit.jpg https://images-assets.nasa.gov/image/iss074e0150285/iss074e0150285~orig.jpg
  curl -o dusk.jpg https://cdn.eso.org/images/large/potw1853a.jpg
  curl -o corona.jpg https://cdn.eso.org/images/large/eso1912m.jpg
  python3 grade.py /tmp/ph <repo>/client/public/themes
"""
import sys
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
    # From orbit: Italy, the Adriatic and central Europe at night under a red and green aurora. The photo
    # is black on its left, so more black is added there: the planet sits on the right, the list on the left.
    im = Image.open(f"{src}/orbit.jpg").convert("RGB")
    k = im.width / 1500
    wide = Image.new("RGB", (round(1800 * k), im.height))
    wide.paste(im, (round(330 * k), 0))
    im = wide.crop((0, round(10 * k), round(1740 * k), round(10 * k) + round(1740 * k * 9 / 16))).resize((W, H), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    y, x = grid(H, W)
    # the lens left a few green dots of its own over the land and a blur in the corner: take them out
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    dots = ((g > 0.12) & (g > r * 1.45) & (g > b * 1.45) & ((y > 0.42) | ((y < 0.1) & (x < 0.4)))).astype(np.float32)
    m = Image.fromarray((dots * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.GaussianBlur(5))
    m = np.asarray(m, np.float32)[..., None] / 255
    a = a * (1 - m) + np.array((0.02, 0.02, 0.03), np.float32) * m
    # the seam where black was added: ease the photo in
    a *= smooth(330 / 1740, 0.36, x)[..., None]
    a = curve(a, 0.95, 1.12, 1.0)
    land = smooth(0.24, 0.42, y)
    veil = (1 - 0.62 * land) * (0.22 + 0.78 * smooth(0.33, 0.62, x)) * (1 - 0.45 * smooth(0.8, 1, y))
    a = a * veil[..., None]
    a += np.array((0.010, 0.018, 0.024), np.float32) * (1 - a)
    save(a, "orbit")


def dusk():
    # Dusk: the last light over the Atacama desert
    im = Image.open(f"{src}/dusk.jpg").convert("RGB")
    cw = round(im.height * 16 / 9)
    im = im.crop((700, 0, 700 + cw, im.height)).resize((W, H), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    y, x = grid(H, W)
    lum = (a @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    a = curve(a, 0.74, 1.3, 1.3)
    # the brightest strip is nearly white in the photo, and white darkened is grey: let it keep the
    # peach of the light around it
    a = a * (1 - smooth(0.45, 0.85, lum) * (1 - np.array((1.08, 0.74, 0.62), np.float32)))
    veil = (0.34 + 0.66 * smooth(0.2, 0.62, x + 0.05 * (0.5 - y))) * (1 - 0.35 * smooth(0.6, 1, y))
    a = a * veil[..., None]
    a += np.array((0.035, 0.026, 0.058), np.float32) * (1 - a)
    save(a, "dusk")


def corona():
    # Eclipse: the sun's corona, cut square around the moon's black disc, which is exactly in the middle
    im = Image.open(f"{src}/corona.jpg").convert("RGB")
    a = np.asarray(im.convert("L"), np.float32)
    # the disc: the dark circle whose edge is the brightest ring
    best = None
    sm = np.asarray(im.convert("L").resize((im.width // 8, im.height // 8), Image.BOX), np.float32)
    t = np.linspace(0, 2 * np.pi, 120, endpoint=False)
    for cx in range(300, 350, 1):
        for cy in range(190, 235, 1):
            for rad in range(88, 108, 1):
                f = lambda q: sm[np.clip((cy + q * np.sin(t)).astype(int), 0, sm.shape[0] - 1), np.clip((cx + q * np.cos(t)).astype(int), 0, sm.shape[1] - 1)]
                s = np.minimum(f(rad + 3) - f(rad - 3), 90).mean()
                if best is None or s > best[0]:
                    best = (s, cx, cy, rad)
    _, cx, cy, rad = best
    print("disc", best)
    cx, cy, rad = cx * 8 + 4, cy * 8 + 4, rad * 8
    R = 1660
    big = Image.new("RGB", (R * 2, R * 2))
    big.paste(im, (R - cx, R - cy))
    S = 1400
    a = np.asarray(big.resize((S, S), Image.LANCZOS), np.float32) / 255
    y, x = grid(S, S)
    d = np.hypot(x - 0.5, y - 0.5) * 2
    floor = 0.17  # the photo's sky is dark grey: take that off so it melts into pure black
    a = np.clip((a - floor) / (1 - floor), 0, 1)
    a = curve(a, 1.0, 1.05, 0.9) * (1 - smooth(0.55, 0.97, d))[..., None]
    a *= smooth(rad / R - 0.006, rad / R + 0.004, d)[..., None]
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f"{out}/corona.avif", quality=66, speed=3)
    print("disc radius as a share of the picture's width", rad / R / 2)


for f in (orbit, dusk, corona):
    if wanted(f.__name__):
        f()

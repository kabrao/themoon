"""
Turns real night sky photos (ESO, CC BY 4.0, see client/public/sky/CREDITS.md) into the app's
backgrounds: dark where the words are, bright where nothing is. Needs Python with numpy and
Pillow 11.3+ (for AVIF).

  mkdir /tmp/sky && cd /tmp/sky
  curl -O https://cdn.eso.org/images/original/eso0934a.tif
  curl -O https://cdn.eso.org/images/large/eso0932a.jpg
  curl -O https://cdn.eso.org/images/large/potw2115a.jpg
  python3 grade.py /tmp/sky <repo>/client/public/sky
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1:3]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grade(im, gain, gamma, left, tint, sat=1.0, bottom=0.45):
    a = np.asarray(im, np.float32) / 255
    h, w, _ = a.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    x /= w
    y /= h
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    a = lum[..., None] + (a - lum[..., None]) * sat
    # a curve on brightness only, so the colors stay the photo's own
    curved = gain * np.power(np.clip(lum, 1e-4, 1), gamma)
    a *= (curved / np.clip(lum, 1e-4, 1))[..., None]
    # the greeting and the chats sit on the left, the spaces along the bottom
    veil = left + (1 - left) * smooth(0.12, 0.62, x + 0.10 * (0.5 - y))
    veil *= 1 - bottom * smooth(0.72, 1.0, y)
    a *= veil[..., None]
    a += np.array(tint, np.float32) * (1 - a)
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def save(im, name, big, q_small=58, q_big=52):
    for w, q in ((1920, q_small), (big, q_big)):
        s = im.resize((w, round(w * 9 / 16)), Image.LANCZOS) if im.width != w else im
        if w < im.width:
            s = s.filter(ImageFilter.UnsharpMask(0.6, 45, 2))
        s.save(f"{out}/{name}-{w}.avif", quality=q, speed=3)
    im.resize((480, 270), Image.LANCZOS).save(f"{out}/{name}-thumb.webp", quality=82)


def look(pan, w, h, fov, lon, lat, roll):
    """Points a wide lens at an all-sky panorama: a real view of the sky, with round stars up to
    the corners (a flat cut of the panorama stretches them into dashes near the poles)."""
    a = np.asarray(pan, np.float32)
    H, W, _ = a.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    k = 2 * np.tan(np.radians(fov) / 4) / (w / 2)
    x = (x - (w - 1) / 2) * k
    y = -(y - (h - 1) / 2) * k
    c, s = np.cos(np.radians(roll)), np.sin(np.radians(roll))
    x, y = x * c + y * s, -x * s + y * c
    r2 = x * x + y * y
    X, Y, Z = 4 * x / (4 + r2), 4 * y / (4 + r2), (4 - r2) / (4 + r2)
    b = np.radians(lat)
    Y, Z = Y * np.cos(b) + Z * np.sin(b), -Y * np.sin(b) + Z * np.cos(b)
    px = ((np.degrees(np.arctan2(X, Z)) + lon) / 360 + 0.5) * W - 0.5
    py = np.clip((0.5 - np.degrees(np.arcsin(np.clip(Y, -1, 1))) / 180) * H - 0.5, 0, H - 1.001)
    x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = (px - x0)[..., None], (py - y0)[..., None]
    g = lambda yy, xx: a[np.minimum(yy, H - 1), xx % W]
    m = (g(y0, x0) * (1 - fx) + g(y0, x0 + 1) * fx) * (1 - fy) + (g(y0 + 1, x0) * (1 - fx) + g(y0 + 1, x0 + 1) * fx) * fy
    return Image.fromarray((m + 0.5).clip(0, 255).astype(np.uint8))


NIGHT = (0.012, 0.016, 0.03)

# "Galactic core", the default: the whole Milky Way as a band across the sky
pan = Image.open(f"{src}/eso0932a.jpg").convert("RGB")
save(grade(look(pan, 2880, 1620, 150, -14, 6, 36), 0.92, 1.12, 0.5, NIGHT, 1.08), "core", 2880)

# "Star clouds": close up on the center, turned upside down so the busy side is on the right
im = Image.open(f"{src}/eso0934a.tif").convert("RGB").rotate(180)
w, h = im.size
ch = round(w * 9 / 16)
im = im.crop((0, (h - ch) // 2, w, (h - ch) // 2 + ch))
save(grade(im, 0.5, 1.6, 0.3, NIGHT, 1.05), "today-hd", 4096)

# "Deep space", the calmest: mostly dark sky with the two Magellanic Clouds, the Milky Way passing
# in the top right corner
save(grade(look(pan, 2560, 1440, 125, 50, -32, -20), 1.1, 1.25, 0.5, NIGHT, 1.1), "deep", 2560)

# "Over the hills": the Milky Way's arch over the desert, without the rocks in front
Image.MAX_IMAGE_PIXELS = None
im = Image.open(f"{src}/potw2115a.jpg").convert("RGB")
w, h = im.size
cw = round(w * 0.766)
im = im.crop((0, 0, cw, round(cw * 9 / 16))).resize((4096, 2304), Image.LANCZOS)
save(grade(im, 0.92, 1.12, 0.5, NIGHT, 1.05, bottom=0.1), "horizon", 4096)

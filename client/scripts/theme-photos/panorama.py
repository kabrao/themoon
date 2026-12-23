"""
Makes the ground of the Moon landing theme from Apollo 14's all-around photo of its landing site
(NASA, jsc2007e045377): the slow tilt of its skyline taken out, the join closed, the part around the
sun left out, darker so words read on it, and a mask of the lander so people can walk behind it.
Needs numpy, Pillow 11.3+ and opencv-python-headless.

  curl -o pano.jpg https://images-assets.nasa.gov/image/jsc2007e045377/jsc2007e045377~orig.jpg
  python3 panorama.py pano.jpg <repo>/client/public/themes
"""
import sys
import cv2
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
im = cv2.imread(src)
H, W = im.shape[:2]
g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)

# where the ground starts, away from the lander and the sun
xs, hz = [], []
for x in range(0, W, 60):
    if 7000 < x < 11700 or 14700 < x < 19700:
        continue
    c = (g[:, x : x + 12].mean(1) > 45).astype(np.float32)
    i = np.where(np.convolve(c, np.ones(80) / 80, "valid") > 0.9)[0]
    if len(i):
        xs.append(x + 6)
        hz.append(i[0])
hz = np.array(hz, float)
med = np.array([np.median(hz[max(0, i - 4) : i + 5]) for i in range(len(hz))])
ok = abs(hz - med) < 25
sky = np.interp(np.arange(W), np.array(xs)[ok], med[ok]).astype(np.float32)
# the slow tilt only (the real, small bumps stay), without mixing the photo's two ends
pad = 6000
ext = np.concatenate([2 * sky[0] - sky[pad:0:-1], sky, 2 * sky[-1] - sky[-2 : -pad - 2 : -1]])
slow = cv2.GaussianBlur(ext.reshape(1, -1), (0, 0), 900).ravel()[pad : pad + W]

START, END = 20500, W + 14300  # from just right of the sun, all the way round to just left of it
TOP, LOW = 1600, 1560  # rows of the photo above and below the skyline
OW = 8192
k = OW / (END - START)
OH = round((TOP + LOW) * k)
soft = cv2.GaussianBlur(im, (0, 0), 0.42 / k)
X = START + (np.arange(OW) + 0.5) / k


def part(x):
    x = np.clip(x, 0, W - 1)
    mx, my = np.meshgrid(x.astype(np.float32), (np.arange(OH) / k).astype(np.float32))
    my = my + (np.interp(x, np.arange(W), slow) - TOP)[None].astype(np.float32)
    return cv2.remap(soft, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT).astype(np.float32)


# the photo's ends don't quite meet: each runs on a little as its own mirror, and they fade into each other
join, half = W, 900
a = part(np.where(X < join, X, 2 * join - X))
b = part(np.where(X >= join, X - W, join - X))
t = np.clip((X - (join - half)) / (2 * half), 0, 1)
t = (t * t * (3 - 2 * t))[None, :, None]
o = a * (1 - t) + b * t

# grade: neutral grey, darker, foil and flag keep their colour
p = o[..., ::-1] / 255
lum = (p @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
sat = np.clip((p.max(-1, keepdims=True) - p.min(-1, keepdims=True) - 0.05) / 0.12, 0, 1)
p = lum * np.array((1.0, 0.99, 0.975)) + (p - lum) * (0.25 + 0.9 * sat)
p = np.clip((p - 0.05) / 0.95, 0, 1)
q = np.clip(lum, 1e-3, 1)
p = p * 0.74 * q**0.35
Image.fromarray((np.clip(p, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f"{out}/moon-ground.avif", quality=58, speed=3)

# the lander's shape
s = 0.5
sm = cv2.resize(o.astype(np.uint8), None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
px = lambda raw: int((raw + W - START) * k * s)
m = np.full(sm.shape[:2], cv2.GC_BGD, np.uint8)
x0, x1 = px(8330), px(11830)
m[2 : int(OH * s * 0.82), x0:x1] = cv2.GC_PR_FGD
hzrow = int(TOP * k * s)
gray = cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY)
body = np.zeros_like(gray)
poly = np.array([(9100, 0.40), (9300, 0.12), (10050, 0.06), (10480, 0.18), (10550, 0.47), (10700, 0.70), (9000, 0.73), (8850, 0.5)])
cv2.fillPoly(body, [np.array([(px(a_), int(b_ * OH * s)) for a_, b_ in poly])], 1)
m[(body == 1)] = cv2.GC_FGD
m[:hzrow - 4][(gray[: hzrow - 4] < 14) & (body[: hzrow - 4] == 0)] = cv2.GC_BGD
cv2.grabCut(sm, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
mask = ((m == 1) | (m == 3)).astype(np.uint8) * 255
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
Image.fromarray(mask[:, x0:x1]).save(f"{out}/moon-lander.webp", quality=70)
deg = 360 / W
print("size", OW, OH, "degrees wide", (END - START) * deg, "skyline", TOP * k / OH, "deg up", TOP * deg, "deg down", LOW * deg)
print("lander from", x0 / (OW * s) * (END - START) * deg, "to", x1 / (OW * s) * (END - START) * deg)

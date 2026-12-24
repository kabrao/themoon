"""Moonhouse's pictures, from the one kabra had made (1672 x 941) and the moon part of it upscaled 4x.

    python moonhouse.py picture.png moon-top.png moon-bottom.png out-dir

moon-top and moon-bottom are the boxes 1056,280-1652,536 and 1056,536-1652,812 through
Real-ESRGAN x4plus. The sky and clouds are soft, so they're simply enlarged. Needs numpy, scipy and Pillow 11.3+.
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

src, top, bottom, out = sys.argv[1:5]
im = Image.open(src).convert('RGB')
W, H = im.size
a = np.asarray(im).astype(np.float32)

# the few petals painted into the sky would hang there while the live ones fly past them
lum = a.max(2)
sky = np.stack([nd.median_filter(a[..., c], 25) for c in range(3)], 2)
box = np.zeros((H, W), bool)
box[470:625, 1140:1207] = True
spots = nd.binary_dilation(box & (lum > sky.max(2) + 14), iterations=3) & box
soft = nd.gaussian_filter(spots.astype(np.float32), 1)[..., None]
a = a * (1 - soft) + sky * soft

K = 4096 / W
size = (4096, round(H * K))
big = np.asarray(Image.fromarray(a.clip(0, 255).astype(np.uint8)).resize(size, Image.LANCZOS)).astype(np.float32)
x0, y0, x1, y1 = 1056, 280, 1652, 812
moon = np.concatenate([np.asarray(Image.open(p).convert('RGB')) for p in (top, bottom)], 0)
bx = [round(v * K) for v in (x0, y0, x1, y1)]
moon = np.asarray(Image.fromarray(moon).resize((bx[2] - bx[0], bx[3] - bx[1]), Image.LANCZOS)).astype(np.float32)
# keep some of the picture's own grain: the upscaler alone looks painted
part = big[bx[1]:bx[3], bx[0]:bx[2]]
moon = moon * 0.8 + part * 0.2
h, w = moon.shape[:2]
edge = np.minimum.reduce(np.meshgrid(np.minimum(np.arange(w), np.arange(w)[::-1]), np.minimum(np.arange(h), np.arange(h)[::-1])))
k = np.clip(edge / 60, 0, 1)[..., None]
# not over the petals taken out of the sky
sp = np.asarray(Image.fromarray((soft[..., 0] * 255).astype(np.uint8)).resize(size))[bx[1]:bx[3], bx[0]:bx[2], None] / 255
sp = np.clip(nd.gaussian_filter(sp[..., 0], 4) * 3, 0, 1)[..., None]
k = k * (1 - sp)
big[bx[1]:bx[3], bx[0]:bx[2]] = part * (1 - k) + moon * k
pic = Image.fromarray(big.clip(0, 255).astype(np.uint8))
pic.save(f'{out}/moonhouse-4096.avif', quality=62, speed=4)
small = pic.resize((1920, round(1920 * H / W)), Image.LANCZOS)
small.save(f'{out}/moonhouse-1920.avif', quality=66, speed=4)
small.crop((825, 310, 1920, 1081)).resize((520, 366), Image.LANCZOS).save(f'{out}/moonhouse-thumb.webp', quality=82)

# what moves: red = blossom that sways, green = lit windows and lanterns, blue = cloud
r, g, b = a[..., 0], a[..., 1], a[..., 2]
yy, xx = np.mgrid[0:H, 0:W]
tree = (xx > 1190) & (xx < 1562) & (yy > 398) & (yy < 650)
pink = tree & (r > 95) & (r > g * 1.35) & (b > g * 1.05)
# the roof and the trunk under the blossom hold still
pink &= ~((xx > 1345) & (xx < 1470) & (yy > 545))
pink &= ~((xx > 1290) & (yy > 575))
sway = np.clip(nd.gaussian_filter(nd.binary_dilation(pink, iterations=2).astype(np.float32), 5) * 1.25, 0, 1)
lit = (r > 185) & (g > 105) & (b < g * 0.92) & (yy > 560) & (yy < 690) & (xx > 1140)
glow = np.clip(nd.gaussian_filter(lit.astype(np.float32), 3) * 1.6, 0, 1)
solid = (((xx - 1352) / 300) ** 2 + ((yy - 520) / 285) ** 2 < 1)
cloud = np.clip((yy - 690) / 70, 0, 1) * (1 - np.clip(nd.gaussian_filter(solid.astype(np.float32), 14) * 1.3, 0, 1))
m = np.stack([sway, glow, cloud], 2)
mask = Image.fromarray((m * 255).astype(np.uint8)).resize((836, 470), Image.LANCZOS)
mask.save(f'{out}/moonhouse-mask.webp', quality=88, method=6)

# where blossoms hang, for the live ones: a random pick of the pink pixels, as x,y pairs
ys, xs = np.nonzero(pink & (sway > 0.35))
pick = np.random.default_rng(7).permutation(len(xs))[:900]
with open(f'{out}/../../src/components/sky/scene/bloom.ts', 'w') as f:
    f.write('// Made by client/scripts/theme-photos/moonhouse.py: where blossoms hang on Moonhouse\'s tree, x and y in the picture\n')
    f.write('export const BLOOM = [' + ', '.join(f'{xs[i]}, {ys[i]}' for i in pick) + '];\n')

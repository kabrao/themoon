"""
The app's mark in Moon landing: the Earth, cut out of Apollo 17's photo of it. And the maps From orbit
turns under you. Sources and credits: client/public/themes/CREDITS.md. Needs numpy and Pillow 11.3+.

  python3 earth.py <folder> <repo>/client/public/themes     the folder has:
    earth.jpg    images-assets.nasa.gov/image/as17-148-22727/as17-148-22727~orig.jpg
    day.jpg      the Blue Marble (NASA), 4096 x 2048
    night.jpg    solarsystemscope.com/textures, 8k_earth_nightmap
    clouds.jpg   solarsystemscope.com/textures, 2k_earth_clouds
"""
import sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1:3]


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



def maps():
    clouds = Image.open(f"{src}/clouds.jpg").convert("L")
    clouds.save(f"{out}/clouds.avif", quality=50)
    day = np.asarray(Image.open(f"{src}/day.jpg").convert("RGB").resize((1024, 512), Image.BICUBIC), float) / 255
    k = np.asarray(clouds.resize((1024, 512)), float)[..., None] / 255 * 0.92
    day = day**0.85 * 1.05 * (1 - k) + k * np.array([0.96, 0.97, 1.0])
    Image.fromarray((day.clip(0, 1) * 255).astype(np.uint8)).save(f"{out}/earth-day.avif", quality=60)
    # only how bright the lights are: their colour is added as they're drawn
    night = np.asarray(Image.open(f"{src}/night.jpg").convert("RGB"), np.float32)[..., 0] / 255
    night = np.clip((night - 0.055) / 0.945, 0, 1)
    Image.fromarray((night * 255).astype(np.uint8)).save(f"{out}/earth-lights.avif", quality=62, speed=4)


earth()
maps()

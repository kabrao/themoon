# The spacecraft behind the live rooms

Every live voice room on home is a small spacecraft you can grab and spin: a wheel, a satellite, a long truss station
and a garden under glass. These scripts build them from nothing. No downloaded models or pictures.

What comes out goes in `client/public/themes/stations/` (1.4 MB in all): `stations.glb` holds the shapes, and
`color`, `relief` and `finish.avif` are the one set of surfaces they share. The page draws them with
`client/src/components/sky/scene/stations.ts`, which also holds their movement and light.

## The files

- `atlas.py` draws the surfaces: painted hull, windows, foil, solar cells, moss, planks.
- `shapes.py` holds the basic shapes, and `parts.py` the kit made from them: wings, dishes, docking ports, rooms, the ferry.
- `crafts.py` puts the four craft together. Most changes happen here.
- `build.py` works out what shades what and what the lamps light up.
- `pack.mjs` squeezes everything into the files the site loads.

## Rebuilding

You need Python 3.13 and Node 22. Blender itself isn't needed, only its Python module. After `npm install`, Node has
what `pack.mjs` uses (`meshoptimizer` and `sharp`).

From the repo root, on Linux or WSL (on Windows the Python is `.venv\Scripts\python` instead):

```bash
python3.13 -m venv /tmp/stations/.venv
/tmp/stations/.venv/bin/pip install bpy==5.3.1 numpy pillow
P="/tmp/stations/.venv/bin/python -B"
$P client/scripts/stations/atlas.py /tmp/stations     # about a minute, only after changing atlas.py
$P client/scripts/stations/build.py /tmp/stations     # about a minute
node client/scripts/stations/pack.mjs /tmp/stations client/public/themes/stations
```

`FAST=1` before the last line makes a quick, slightly bigger version while you're trying things.

Keep each craft inside its circle: `build.py` prints how far it reaches, and it should stay at about 1.0 or less.

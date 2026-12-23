"""Draws the desk's surfaces: sprayed charcoal metal, worn paint, walnut trim and the padded armrest."""
import numpy as np
from PIL import Image, ImageFilter
rng = np.random.default_rng(1972)
def noise(h, w, cell, stretch=1.0, tile=False):
    """Smooth random field from 0 to 1."""
    gh, gw = max(2, int(h / cell)) + 1, max(2, int(w / (cell * stretch))) + 1
    g = rng.random((gh, gw)).astype(np.float32)
    if tile: g[-1] = g[0]; g[:, -1] = g[:, 0]
    y, x = np.linspace(0, gh - 1.001, h, dtype=np.float32), np.linspace(0, gw - 1.001, w, dtype=np.float32)
    yi, xi = y.astype(int), x.astype(int); fy, fx = (y - yi)[:, None], (x - xi)[None]; fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a, b, c, d = g[yi][:, xi], g[yi][:, xi + 1], g[yi + 1][:, xi], g[yi + 1][:, xi + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
def rgb(field, base): return np.clip(np.asarray(base, np.float32) + field[..., None], 0, 255).astype(np.uint8)
save = lambda a, n, q: Image.fromarray(a).save(f'src/art/{n}.webp', quality=q, method=6)

# Paint: wrinkle-finish charcoal, tiles in both directions
n = 256
grain = np.asarray(Image.fromarray((rng.random((n, n)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7)), np.float32) - 127
save(rgb(grain * .11 + (noise(n, n, 40, tile=True) - .5) * 5, (38, 40, 41)), 'paint', 70)

# Wear: bare aluminium where hands and sleeves have rubbed, strongest along the front and right-hand edges
h, w = 700, 1560
y, x = np.mgrid[0:h, 0:w].astype(np.float32)
edge = np.exp(-(h - y) / 21) * (.55 + .9 * noise(h, w, 190)) + np.exp(-(w - x) / 7) * (.5 + 1.1 * noise(h, w, 150)) + .8 * np.exp(-x / 9) * noise(h, w, 120) * 1.4
rough = .55 * noise(h, w, 26) + .3 * noise(h, w, 8) + .15 * noise(h, w, 3)
mask = np.clip((edge * .95 + rough * .62 - .84) * 9, 0, 1)
chips = np.clip((noise(h, w, 9) * .5 + noise(h, w, 4) * .3 + noise(h, w, 2.2) * .2 - .74) * 26, 0, 1) * np.clip((noise(h, w, 70) - .54) * 5, 0, 1)
scr = np.zeros((h, w), np.float32)
for _ in range(150):
    cx, cy, a, l = rng.random() * w, rng.random() * h, rng.normal(.2, .5), rng.integers(8, 90)
    for t in range(l):
        px, py = int(cx + t * np.cos(a)), int(cy + t * np.sin(a))
        if 0 <= px < w and 0 <= py < h: scr[py, px] = .32 * np.sin(np.pi * t / l)
alpha = np.maximum(np.maximum(mask * .9, chips * .55), scr)
metal = 150 + (noise(h, w, 2, 14) - .5) * 40 + (noise(h, w, 60) - .5) * 36
save(np.dstack([np.clip(metal, 0, 255), np.clip(metal + 1, 0, 255), np.clip(metal - 4, 0, 255), alpha * 255]).astype(np.uint8), 'wear', 62)

# Walnut: long grain running left to right
h, w = 64, 900
yy = np.arange(h, dtype=np.float32)[:, None] + (noise(h, w, 30, 9) - .5) * 26
grain = np.sin(yy * 1.05 + noise(h, w, 9, 30) * 7) * 9 + (noise(h, w, 1.6, 60) - .5) * 38 + (noise(h, w, 20, 10) - .5) * 22
g = grain[..., None] * np.asarray([1, .74, .52], np.float32) + np.asarray([92, 58, 36], np.float32)
save(np.clip(g, 0, 255).astype(np.uint8), 'walnut', 60)
Image.open('src/art/walnut.webp').rotate(90, expand=True).save('src/art/walnut-side.webp', quality=60, method=6)

# Armrest: black vinyl, grain only; the pleats are drawn in CSS
v = noise(128, 128, 4, tile=True) * .6 + noise(128, 128, 2, tile=True) * .4
save(rgb((v - .5) * 22, (27, 27, 28)), 'vinyl', 60)

# Rub marks: paint worn through to metal by decades of fingers. Laid behind the mutes and beside the faders
def rub(h, w, fall, bite, n):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    field = fall((x / w - .5) * 2, (y / h - .5) * 2) + (noise(h, w, 34) - .5) * .8 + (noise(h, w, 11) - .5) * .45 + (noise(h, w, 4) - .5) * .28
    bare, primer = np.clip((field - bite) * 7, 0, 1), np.clip((field - bite + .13) * 9, 0, 1)
    tone = 128 + (noise(h, w, 2, 9) - .5) * 40 + (noise(h, w, 40) - .5) * 30
    c = 82 * (1 - bare) + tone * bare
    fade = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / 5
    a = np.clip(primer * (.55 + .4 * bare), 0, 1) * np.clip(fade, 0, 1)
    save(np.dstack([c, c + 1, c - 3, a * 255]).clip(0, 255).astype(np.uint8), n, 60)
rub(110, 960, lambda x, y: 1.05 - np.abs(y) ** 2 * .75 - np.maximum(0, np.abs(x) - .9) * 6, .62, 'rub-mutes')

# Beside each fader: one hand-width cell per channel, streaked up and down, most worn around the zero mark
h, w = 420, 480
y, x = np.mgrid[0:h, 0:w].astype(np.float32)
cell, u = (x // 60).astype(int), (x % 60) / 60
mid, tall, wide = (rng.uniform(lo, hi, 8).astype(np.float32)[cell] for lo, hi in ((.24, .42), (.2, .36), (.26, .5)))
streak = noise(h, w, 60, .045) * .6 + noise(h, w, 24, .06) * .4
field = 1.02 - ((y / h - mid) / tall) ** 2 * .62 - (u / wide) ** 1.5 * .6 + (streak - .5) * 1.05 + (noise(h, w, 9) - .5) * .3 + (noise(h, w, 3) - .5) * .2
bare, primer = np.clip((field - .62) * 5, 0, 1), np.clip((field - .46) * 5, 0, 1)
tone = 112 + (streak - .5) * 60 + (noise(h, w, 30) - .5) * 24
c = 66 * (1 - bare) + tone * bare
a = primer * (.45 + .5 * bare) * np.clip((1 - u) * 5, 0, 1)
save(np.dstack([c, c + 1, c - 3, a * 255]).clip(0, 255).astype(np.uint8), 'rub-faders', 60)


# Armrest: cracked vinyl with the foam showing through
h, w = 40, 260
y, x = np.mgrid[0:h, 0:w].astype(np.float32)
a = np.zeros((h, w), np.float32)
for _ in range(14):
    cx, cy, ang = rng.normal(130, 34), rng.normal(17, 5), rng.normal(0, .22)
    u, v = (x - cx) * np.cos(ang) + (y - cy) * np.sin(ang), -(x - cx) * np.sin(ang) + (y - cy) * np.cos(ang) + (noise(h, w, 12) - .5) * 8
    a = np.maximum(a, np.clip(1.3 - np.abs(v) / (.35 + .75 * rng.random()) - (u / rng.integers(7, 24)) ** 2, 0, 1))
save(np.dstack([a * 0 + 112, a * 0 + 96, a * 0 + 68, a * 235]).astype(np.uint8), 'crack', 60)

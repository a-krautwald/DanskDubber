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
edge = np.exp(-(h - y) / 15) * (.55 + .9 * noise(h, w, 190)) + np.exp(-(w - x) / 7) * (.5 + 1.1 * noise(h, w, 150)) + .8 * np.exp(-x / 9) * noise(h, w, 120) * 1.4
rough = .55 * noise(h, w, 26) + .3 * noise(h, w, 8) + .15 * noise(h, w, 3)
mask = np.clip((edge * .95 + rough * .62 - .84) * 9, 0, 1)
chips = np.clip((noise(h, w, 5) - .93) * 30, 0, 1) * np.clip((noise(h, w, 70) - .62) * 5, 0, 1)
scr = np.zeros((h, w), np.float32)
for _ in range(46):
    cx, cy, a, l = rng.random() * w, rng.random() * h, rng.normal(.2, .5), rng.integers(8, 60)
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

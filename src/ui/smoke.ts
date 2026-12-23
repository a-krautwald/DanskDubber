interface Wisp { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; turn: number; spin: number; sprite: number; thick: number }

/** Soft smoke that drifts over the desk without getting in the way of the mouse. */
export function smoke() {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, still = matchMedia('(prefers-reduced-motion: reduce)');
  canvas.className = 'smoke'; canvas.setAttribute('aria-hidden', 'true'); document.body.append(canvas);
  // A few lumpy blobs, drawn once
  const sprites = Array.from({ length: 4 }, () => {
    const c = document.createElement('canvas'), s = c.getContext('2d')!; c.width = c.height = 96;
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * 6.28, r = 8 + Math.random() * 24, x = 48 + Math.cos(a) * r, y = 48 + Math.sin(a) * r, q = 8 + Math.random() * 13, f = s.createRadialGradient(x, y, 0, x, y, q);
      f.addColorStop(0, 'rgba(214,220,212,.2)'); f.addColorStop(1, 'rgba(214,220,212,0)'); s.fillStyle = f; s.fillRect(0, 0, 96, 96);
    }
    return c;
  });
  let wisps: Wisp[] = [], last = 0, clean = true;
  return {
    get count() { return wisps.length; },
    /** Let out a puff from an element, strength 0 to 1. */
    puff(from: HTMLElement, strength: number) {
      if (still.matches || document.hidden) return;
      const r = from.getBoundingClientRect(), n = 2 + Math.round(strength * 2.5);
      for (let i = 0; i < n && wisps.length < 200; i++) wisps.push({
        x: r.left + r.width * (0.2 + 0.6 * Math.random()), y: r.top + r.height * 0.12 * Math.random(),
        vx: (Math.random() - 0.5) * 26, vy: -(34 + 34 * Math.random() + 26 * strength), age: -0.18 * Math.random(), life: 1.5 + 1.3 * Math.random(),
        size: 12 + 9 * Math.random() + 7 * strength, turn: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.9, sprite: i % sprites.length, thick: 0.6 + 0.35 * strength,
      });
    },
    draw(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!wisps.length) { if (!clean) { g.clearRect(0, 0, canvas.width, canvas.height); clean = true; } return; }
      clean = false;
      const k = Math.min(devicePixelRatio || 1, 1.5), w = Math.round(innerWidth * k), h = Math.round(innerHeight * k);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
      wisps = wisps.filter((p) => (p.age += dt) < p.life);
      for (const p of wisps) {
        if (p.age < 0) continue;
        const t = p.age / p.life;
        p.vy *= 1 - 0.55 * dt; p.x += (p.vx + Math.sin(p.turn * 2 + p.age * 2.2) * 9) * dt; p.y += p.vy * dt; p.turn += p.spin * dt;
        const s = p.size * (1 + 2.4 * t) * k, c = Math.cos(p.turn), n = Math.sin(p.turn);
        g.globalAlpha = p.thick * Math.min(1, t * 7) * (1 - t) ** 1.3;
        g.setTransform(c, n, -n, c, p.x * k, p.y * k); g.drawImage(sprites[p.sprite], -s, -s, 2 * s, 2 * s);
      }
      g.globalAlpha = 1;
    },
  };
}

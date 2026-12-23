import mark from '../art/lion-mark.svg';
import { el } from './controls.ts';

const RED = '#c62a1f', GOLD = '#e9b52c', GREEN = '#2f8a3c', WOOD = '#7a4a26';

/** A string of beads with a carved lion, hung on the desk. It swings when the bass hits. */
export function charm() {
  const node = el('div', 'charm'); node.setAttribute('aria-hidden', 'true');
  const bead = (y: number, c: string, r = 4.6) => `<g transform="translate(30 ${y})"><ellipse rx="${r}" ry="${r * 0.86}" fill="${c}"/><ellipse rx="${r}" ry="${r * 0.86}" fill="url(#cb)"/></g>`;
  const beads = [RED, GOLD, GREEN, WOOD, RED, GOLD, GREEN].map((c, i) => bead(11 + i * 7.6, c, i === 3 ? 5.4 : 4.6)).join('');
  // Tassel of cotton threads in three bands
  const threads = Array.from({ length: 15 }, (_, i) => { const x = 23.2 + i * 0.97, c = i < 5 ? RED : i < 10 ? GOLD : GREEN, d = (i - 7) * 0.55; return `<path d="M${x.toFixed(1)} 121 q${(d * 0.4).toFixed(1)} 10 ${d.toFixed(1)} ${(20 + (i * 7) % 5).toFixed(1)}" stroke="${c}"/>`; }).join('');
  node.innerHTML = `<svg viewBox="0 0 60 148"><defs>
    <radialGradient id="cb" cx=".36" cy=".28" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".65"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-opacity=".55"/></radialGradient>
    <radialGradient id="cw" cx=".4" cy=".32" r=".8"><stop offset="0" stop-color="#d39f60"/><stop offset=".65" stop-color="#b07a41"/><stop offset="1" stop-color="#6d4420"/></radialGradient></defs>
    <path d="M30 0V120" stroke="#2b1c10" stroke-width="1.6"/>${beads}
    <circle cx="30" cy="87" r="21.5" fill="url(#cw)" stroke="#4a2b12" stroke-width="1.2"/>
    <g fill="none" stroke="#6d4420" stroke-width=".5" opacity=".55"><path d="M10 82q20-6 40 1M9 90q22-5 42 1M13 98q18-4 34 1M14 75q16-5 32 0"/></g>
    <circle cx="30" cy="87" r="18.2" fill="none" stroke="#2a1508" stroke-width="1"/><image href="${mark}" x="15" y="75.5" width="30" height="22"/>
    ${bead(113, GOLD, 4.4)}<path d="M23 118h14v4H23z" fill="${WOOD}"/><g fill="none" stroke-width="1.2" stroke-linecap="round">${threads}</g></svg>`;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let angle = 0, speed = 0, usual = 0, shown = 0, last = performance.now();
  return {
    node,
    /** Latest level of the mix: a jump above the usual gives it a push. */
    feel(peak: number) {
      const jump = peak - usual; usual += (peak - usual) * 0.12;
      if (jump > 0.06) speed += Math.min(0.5, jump) * 26 * (speed === 0 ? 1 : Math.sign(speed));
    },
    tick(now: number) {
      const dt = Math.min(0.04, (now - last) / 1000); last = now;
      if (still.matches) return;
      speed += (-angle * 21 - speed * 0.85) * dt; angle += speed * dt; // a pendulum of about 1.4 seconds
      if (Math.abs(angle) > 9) { angle = 9 * Math.sign(angle); speed *= 0.5; }
      if (Math.abs(angle) < 0.03 && Math.abs(speed) < 0.05) angle = speed = 0;
      if (Math.abs(angle - shown) > 0.02 || (angle === 0 && shown !== 0)) { shown = angle; node.style.transform = `rotate(${angle.toFixed(2)}deg)`; }
    },
  };
}

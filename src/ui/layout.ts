import { button } from './controls.ts';

/** Fits the desk to the window, and shows or hides the tape. Returns the button for it. */
export function layout(tape: HTMLElement) {
  // On wide displays the page may scroll, so the desk keeps its full size and the tape is tall. On narrower ones the faders and big knobs give way.
  const roomy = () => innerWidth >= 1500;
  const tapeB = button('Tape', '', 'small'); tapeB.title = 'Show or hide the tape'; 
  let reels = roomy() || innerHeight > 1040; try { const x = localStorage.getItem('danskdubber.tape'); if (x) reels = x === '1'; } catch { /* no memory here */ }
  const arrange = () => {
    const h = innerHeight, wide = roomy(), slim = reels && !wide && h < 1050, tall = reels && !wide ? slim ? 74 : 142 : 0, root = document.documentElement;
    tape.hidden = !reels; tapeB.classList.toggle('on', reels); tapeB.setAttribute('aria-pressed', String(reels));
    root.classList.toggle('slim', slim); root.classList.toggle('roomy', wide); root.classList.toggle('short', h - tall <= 1110); root.classList.toggle('tiny', h <= 860); root.style.setProperty('--deck', `${tall}px`);
  };
  tapeB.addEventListener('click', () => { reels = !reels; try { localStorage.setItem('danskdubber.tape', reels ? '1' : '0'); } catch { /* fine */ } arrange(); });
  addEventListener('resize', arrange); arrange();
  return tapeB;
}
/** The wheel turns whatever it starts on. If it starts on the bare desk it scrolls the page, and a knob that happens to pass under the pointer is left alone. */
export function guardWheel() {
  let spun = -1e9, scrolling = false;
  addEventListener('wheel', (e) => {
    if (e.timeStamp - spun > 350) scrolling = !(e.target as Element).closest?.('[data-id], .time, .oxide');
    spun = e.timeStamp; if (scrolling) e.stopPropagation();
  }, { capture: true, passive: true });
}

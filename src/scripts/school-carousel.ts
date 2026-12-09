/**
 * „Școala în imagini” (home, src/components/SchoolCarousel.astro): a perspective strip of 16:9 plates.
 *
 * Layout per plate, from its distance d to the chosen position (`pos`, fractional while moving):
 * sideways d · SPREAD of a plate width, back in depth |d| · DEPTH px, turned on Y up to TURN degrees, a little
 * smaller, and veiled with the paper tone the further it is. Depth is real 3D, so plates sort themselves
 * continuously (no z-index swap that could pop).
 *
 * Motion: exponential approach (≈ 14 % of the remaining distance per 60 Hz frame, made frame-rate
 * independent): starts briskly and eases into place, 90 % of the way in ≈ 0.25 s, no overshoot, no snap at
 * the end. One drag or swipe moves one
 * plate (the strip leans at most DRAG_LEAN of a step while held); a click on a side plate, the arrows,
 * ← → and the chips move to their target. No wrap-around. prefers-reduced-motion: instant.
 */
import { reducedMotion as isReduced } from '~/lib/motion';

const SPREAD = 0.74;
const DEPTH = 110;
const TURN = 38;
const DRAG_LEAN = 0.3;
const SWIPE_MIN_PX = 40;
const FLICK_SPEED = 0.45; // px/ms
/** time constant of the approach, s (90 % of the way after 2.3 · τ) */
const EASE_TAU = 0.11;

function mountOne(root: HTMLElement): void {
  if (root.dataset.mounted === '1') return;
  root.dataset.mounted = '1';

  const stage = root.querySelector<HTMLElement>('[data-stage]');
  if (!stage) return;
  const cards = [...stage.querySelectorAll<HTMLButtonElement>('[data-card]')];
  const prevBtn = root.querySelector<HTMLButtonElement>('[data-prev]');
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-next]');
  const counter = root.querySelector<HTMLElement>('[data-counter]');
  const catButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-cat-btn]')];
  // the system setting or "Animations off" in the accessibility panel, read at each move
  const reducedMotion = {
    get matches() {
      return isReduced();
    },
  };

  let list = cards.filter((c) => !c.hidden);
  let active = Math.floor(list.length / 2);
  let pos = active;
  let raf = 0;
  let last = 0;

  const render = () => {
    const w = list[0]?.offsetWidth ?? 400;
    list.forEach((card, i) => {
      const d = i - pos;
      const a = Math.min(Math.abs(d), 3);
      const turn = Math.max(-1, Math.min(1, -d)) * Math.min(a, 1.4) * TURN;
      card.style.transform = `translate3d(${(d * w * SPREAD).toFixed(2)}px, 0, ${(-a * DEPTH).toFixed(2)}px) rotateY(${turn.toFixed(2)}deg) scale(${(1 - a * 0.04).toFixed(4)})`;
      // far plates fade out entirely (they are off to the side); nearer ones stay opaque under a paper veil
      card.style.opacity = a > 2.2 ? String(Math.max(0, 1 - (a - 2.2) / 0.8)) : '1';
      const veil = card.querySelector<HTMLElement>('[data-veil]');
      if (veil) veil.style.opacity = (Math.min(a, 2) * 0.24).toFixed(3);
      const current = i === active;
      card.setAttribute('aria-current', current ? 'true' : 'false');
      card.tabIndex = current ? 0 : -1;
    });
    if (counter) counter.textContent = `${active + 1} / ${list.length}`;
    prevBtn?.toggleAttribute('data-off', active === 0);
    nextBtn?.toggleAttribute('data-off', active >= list.length - 1);
  };

  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    pos += (active - pos) * (1 - Math.exp(-dt / EASE_TAU));
    render();
    if (Math.abs(pos - active) < 0.001) {
      pos = active;
      raf = 0;
      render();
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  const goTo = (i: number) => {
    active = Math.max(0, Math.min(list.length - 1, i));
    if (reducedMotion.matches) {
      cancelAnimationFrame(raf);
      raf = 0;
      pos = active;
      render();
      return;
    }
    render();
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };

  const setCat = (id: string) => {
    for (const b of catButtons) b.setAttribute('aria-pressed', b.dataset.catBtn === id ? 'true' : 'false');
    for (const c of cards) c.hidden = id === 'all' ? c.dataset.first !== '1' : c.dataset.theme !== id;
    list = cards.filter((c) => !c.hidden);
    cancelAnimationFrame(raf);
    raf = 0;
    active = Math.floor(list.length / 2);
    pos = active;
    render();
  };

  // ── drag / swipe: lean while held, one plate per gesture on release ──
  let pointerId = -1;
  let startX = 0;
  let startPos = 0;
  let travel = 0;
  const samples: { t: number; x: number }[] = [];

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startPos = pos;
    travel = 0;
    samples.length = 0;
    samples.push({ t: performance.now(), x: e.clientX });
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    travel = Math.max(travel, Math.abs(dx));
    if (travel < 6) return; // still a click
    if (!stage.classList.contains('is-dragging')) {
      stage.classList.add('is-dragging');
      stage.setPointerCapture(e.pointerId);
      cancelAnimationFrame(raf);
      raf = 0;
    }
    const w = list[0]?.offsetWidth ?? 400;
    const pull = -dx / (w * SPREAD);
    pos = Math.max(active - DRAG_LEAN, Math.min(active + DRAG_LEAN, startPos + DRAG_LEAN * Math.tanh(pull / DRAG_LEAN / 2)));
    const now = performance.now();
    samples.push({ t: now, x: e.clientX });
    while (samples.length > 2 && now - samples[0]!.t > 100) samples.shift();
    render();
  });
  const release = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    pointerId = -1;
    if (!stage.classList.contains('is-dragging')) return; // a click: the card's own handler decides
    stage.classList.remove('is-dragging');
    try {
      stage.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    const dx = e.clientX - startX;
    const a = samples[0]!;
    const b = samples[samples.length - 1]!;
    const speed = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const swipe = Math.abs(dx) >= SWIPE_MIN_PX || (Math.abs(speed) > FLICK_SPEED && Math.abs(dx) > 15);
    goTo(swipe ? active - Math.sign(dx || speed) : active);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  // a click on a side plate brings it forward (but not the click that ends a drag)
  for (const card of cards) {
    card.addEventListener('click', () => {
      if (travel >= 6) return;
      const i = list.indexOf(card);
      if (i >= 0 && i !== active) goTo(i);
    });
  }

  prevBtn?.addEventListener('click', () => goTo(active - 1));
  nextBtn?.addEventListener('click', () => goTo(active + 1));
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(active - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(active + 1);
    }
  });
  for (const b of catButtons) b.addEventListener('click', () => setCat(b.dataset.catBtn ?? 'all'));
  window.addEventListener('resize', render, { passive: true });

  render();
}

export function mount(): void {
  const init = () => document.querySelectorAll<HTMLElement>('[data-school-carousel]').forEach(mountOne);
  init();
  document.addEventListener('astro:page-load', init);
}

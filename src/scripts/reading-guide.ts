/**
 * Reading guide (accessibility panel → Reading): a band that follows the mouse like a ruler laid under the line
 * ("line"), or a window of about three lines with the rest of the page shaded ("mask"). Keyboard users get it too:
 * it moves to the element that takes the focus. Mouse only (hidden on touch screens by src/styles/a11y.css),
 * decorative for assistive technology, and drawn with transforms alone (one CSS variable per frame).
 */
export function mountReadingGuide(): void {
  const root = document.documentElement;
  let el: HTMLDivElement | null = null;
  let y = window.innerHeight / 2;
  let raf = 0;
  let listening = false;

  const paint = () => {
    raf = 0;
    el?.style.setProperty('--rg-y', `${Math.round(y)}px`);
  };
  const schedule = () => {
    raf ||= requestAnimationFrame(paint);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    y = e.clientY;
    schedule();
  };
  const onFocus = (e: FocusEvent) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    // after the browser has scrolled the focused element into view
    requestAnimationFrame(() => {
      const r = t.getBoundingClientRect();
      if (!r.height) return;
      y = r.top + r.height / 2;
      schedule();
    });
  };

  const build = () => {
    const g = document.createElement('div');
    g.className = 'reading-guide';
    g.setAttribute('aria-hidden', 'true');
    for (const part of ['line', 'shade reading-guide__shade--top', 'shade reading-guide__shade--bottom']) {
      const d = document.createElement('div');
      d.className = `reading-guide__${part}`;
      g.appendChild(d);
    }
    document.body.appendChild(g);
    return g;
  };

  const update = () => {
    const mode = root.dataset.guide;
    if (mode !== 'line' && mode !== 'mask') {
      if (el) el.hidden = true;
      return;
    }
    el ||= build();
    el.dataset.mode = mode;
    el.hidden = false;
    paint();
    if (!listening) {
      listening = true;
      window.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('focusin', onFocus);
    }
  };

  update();
  window.addEventListener('honterus:a11y', update);
}

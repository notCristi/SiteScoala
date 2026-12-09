/**
 * Accessibility preferences, applied before the first paint (inlined into <head> by src/layouts/Base.astro).
 *
 * The visitor's choices from the accessibility panel (src/components/A11yPanel.astro) live in localStorage only:
 * public pages never set cookies, and the HTML stays identical for everyone, so the edge cache keeps working.
 * Each choice becomes a data-* attribute on <html>; src/styles/a11y.css does the rest.
 *
 * The site is always printed on light paper unless the reader picks the night edition ("dark") or "automatic"
 * (follow the device). Contrast and reduced motion follow the operating system until the reader decides.
 * The attributes are always resolved here (data-theme="light|dark", data-contrast="more", data-motion="reduce"),
 * so CSS and scripts read one place, and the admin (which never runs this script) is not touched by any of it.
 *
 * window.honterusA11y = { read, save, apply, system } is the small API used by the panel and the reading guide.
 * Every change fires `honterus:a11y` on window.
 */
(() => {
  const KEY = 'honterus:a11y';
  const root = document.documentElement;
  /** allowed values per setting; anything else in storage is ignored */
  const ALLOWED = {
    text: ['125', '150', '175'],
    font: ['readable'],
    spacing: ['wide'],
    theme: ['dark', 'auto'],
    contrast: ['more', 'normal'],
    motion: ['reduce'],
    links: ['highlight'],
    focus: ['strong'],
    guide: ['line', 'mask'],
  };
  const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
  const system = {
    dark: mq('(prefers-color-scheme: dark)'),
    more: mq('(prefers-contrast: more)'),
    reduce: mq('(prefers-reduced-motion: reduce)'),
  };
  const clean = (p) => {
    const out = {};
    for (const k of Object.keys(ALLOWED)) if (p && ALLOWED[k].includes(p[k])) out[k] = p[k];
    return out;
  };
  const read = () => {
    try {
      return clean(JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch {
      return {};
    }
  };
  const set = (name, value) => (value ? root.setAttribute(`data-${name}`, value) : root.removeAttribute(`data-${name}`));
  const apply = (prefs) => {
    const p = clean(prefs || read());
    set('text', p.text);
    set('font', p.font);
    set('spacing', p.spacing);
    set('theme', p.theme === 'dark' || (p.theme === 'auto' && system.dark.matches) ? 'dark' : 'light');
    set('contrast', (p.contrast || (system.more.matches ? 'more' : 'normal')) === 'more' ? 'more' : null);
    set('motion', p.motion || (system.reduce.matches ? 'reduce' : null));
    set('links', p.links);
    set('focus', p.focus);
    set('guide', p.guide);
    set('a11y', Object.keys(p).length ? 'custom' : null);
    window.dispatchEvent(new CustomEvent('honterus:a11y', { detail: p }));
    return p;
  };
  const save = (prefs) => {
    const p = clean(prefs);
    try {
      if (Object.keys(p).length) localStorage.setItem(KEY, JSON.stringify(p));
      else localStorage.removeItem(KEY);
    } catch {}
    return apply(p);
  };
  window.honterusA11y = { read, save, apply, system };
  apply();
  // the system changed (dark mode at sunset, contrast, motion) or another tab saved new choices
  for (const m of Object.values(system)) m.addEventListener('change', () => apply());
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) apply();
  });
  // "Animations off" also skips the cross-page view transition (the system setting already does, in CSS)
  const skip = (e) => {
    if (root.dataset.motion === 'reduce' && e.viewTransition) e.viewTransition.skipTransition();
  };
  window.addEventListener('pageswap', skip);
  window.addEventListener('pagereveal', skip);
})();

/**
 * Home page, desktop: the news list fills the height of the side column ("De actualitate",
 * "Urmează", "Acces rapid"). The server renders a few extra entries hidden (.entry--extra); this
 * reveals, in order, those whose bottom still fits beside the side column. Phones and tablets
 * (single column) and visitors without JS keep the base list. Everything runs in one synchronous
 * pass, so nothing paints half-measured, and entries only appear in empty space (no layout shift).
 */
const DESKTOP = '(min-width: 64rem)';
/** how far an entry may hang below the side column and still be shown (px) */
const SLACK = 32;

function fill(): void {
  const list = document.querySelector<HTMLElement>('[data-news-fill]');
  if (!list) return;
  const extras = [...list.querySelectorAll<HTMLElement>('.entry--extra')];
  extras.forEach((e) => e.classList.remove('is-shown'));
  if (!extras.length || !matchMedia(DESKTOP).matches) return;
  const ends = [...document.querySelectorAll<HTMLElement>('[data-news-side-end]')].map((e) => e.getBoundingClientRect().bottom);
  if (!ends.length) return;
  const limit = Math.max(...ends) + SLACK;
  for (const e of extras) {
    e.classList.add('is-shown');
    if (e.getBoundingClientRect().bottom > limit) {
      e.classList.remove('is-shown');
      break;
    }
  }
}

export function mountNewsFill(): void {
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fill);
  };
  fill();
  // web fonts change line heights, and the cover image may load late; re-measure after both
  void document.fonts?.ready.then(schedule);
  window.addEventListener('load', schedule, { once: true });
  window.addEventListener('resize', schedule, { passive: true });
}

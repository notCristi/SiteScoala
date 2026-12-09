/**
 * One answer to "should this move?" for scripts: the visitor's own choice in the accessibility panel
 * (data-motion on <html>, set by src/scripts/a11y-boot.js) or the operating system's reduced-motion setting.
 */
export const reducedMotion = (): boolean =>
  document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Calls `fn` whenever the answer may have changed (panel choice, system setting, another tab). */
export const onMotionChange = (fn: (reduce: boolean) => void): void => {
  window.addEventListener('honterus:a11y', () => fn(reducedMotion()));
};

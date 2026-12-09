/**
 * Types for the accessibility preferences API that src/scripts/a11y-boot.js puts on window before the first paint.
 * The panel (src/components/A11yPanel.astro) and the reading guide (src/scripts/reading-guide.ts) use it.
 */
export type A11yKey = 'text' | 'font' | 'spacing' | 'theme' | 'contrast' | 'motion' | 'links' | 'focus' | 'guide';
export type A11yPrefs = Partial<Record<A11yKey, string>>;

export interface A11yApi {
  /** the stored choices (only explicit ones; "automatic" settings are absent) */
  read(): A11yPrefs;
  /** stores the choices (an empty object clears them) and applies them to <html> */
  save(prefs: A11yPrefs): A11yPrefs;
  apply(prefs?: A11yPrefs): A11yPrefs;
  system: { dark: MediaQueryList; more: MediaQueryList; reduce: MediaQueryList };
}

declare global {
  interface Window {
    honterusA11y?: A11yApi;
  }
  interface WindowEventMap {
    'honterus:a11y': CustomEvent<A11yPrefs>;
  }
}

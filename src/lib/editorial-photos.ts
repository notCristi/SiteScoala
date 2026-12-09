import type { RouteId } from '~/i18n/routes';

export const editorialPhotos: Partial<Record<RouteId, readonly string[]>> = {
  school: ['scoala-a', 'scoala-c'],
  honterus: ['tipografia'],
  campus: ['scoala-a', 'scoala-b', 'scoala-c'],
  primar: ['honterusfest-1912'],
  gimnaziu: ['scoala-a'],
  liceu: ['scoala-c'],
  german: ['curtea-honterus-2'],
  coetus: ['honterusfest-1912'],
};

export const lifePhotos: Partial<Record<string, string>> = {
  honterusfest: 'honterusfest-1912',
  biblioteca: 'scoala-c',
};

export const newsPhotos: Partial<Record<string, string>> = {
  'oferta-educationala-2026-2027': 'curtea-honterus',
  'clasa-pregatitoare-2026-2027': 'scoala-b',
};

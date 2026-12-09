import type { Project } from '~/server/content';

export const programmeLogos = {
  dsd: {
    label: 'Deutsches Sprachdiplom der Kultusministerkonferenz',
    source: 'https://www.auslandsschulwesen.de/zfa-de/schulnetz/dsd-schulen',
    width: 460,
    height: 340,
  },
  pasch: {
    label: 'PASCH – Schulen: Partner der Zukunft',
    source: 'https://zagreb.diplo.de/hr-de/willkommen-in-kroatien/03-willkommen/kultur-und-bildung/pasch-2099278',
    width: 480,
    height: 362,
  },
  zfa: {
    label: 'ZfA – Zentralstelle für das Auslandsschulwesen',
    source: 'https://pristina.diplo.de/xk-de/deutschland-und-kosovo/wirtschaft/2353604-2353604',
    width: 480,
    height: 181,
  },
  erasmus: {
    label: 'Erasmus+',
    source: 'https://www.erasmusplus.ro/identitate-vizuala-in-proiecte',
    width: 185,
    height: 35,
  },
  debattiert: {
    label: 'Jugend debattiert',
    source: 'https://www.jugend-debattiert-weltweit.de/',
    width: 400,
    height: 328,
  },
  troisdorf: {
    label: 'Europaschule Troisdorf',
    source: 'https://www.europaschule-troisdorf.de/',
    width: 300,
    height: 121,
  },
  pretoria: {
    label: 'Deutsche Internationale Schule Pretoria',
    source: 'https://www.dspretoria.co.za/',
    width: 339,
    height: 480,
  },
} as const;

export type ProgrammeLogoId = keyof typeof programmeLogos;

export function projectLogo({ kind, slug }: Pick<Project, 'kind' | 'slug'>): ProgrammeLogoId | undefined {
  if (kind === 'dsd' || kind === 'pasch' || kind === 'erasmus') return kind;
  if (slug === 'schimb-troisdorf') return 'troisdorf';
  if (slug === 'schimb-pretoria') return 'pretoria';
  return undefined;
}

export function lifeLogo(slug: string): ProgrammeLogoId | undefined {
  return slug === 'jugend-debattiert' ? 'debattiert' : undefined;
}

export function articleLogo(slug: string): ProgrammeLogoId | undefined {
  if (slug === 'erasmus-ka1-mobilitati-2025-2026') return 'erasmus';
  if (slug === 'schimb-de-elevi-europaschule-troisdorf-2023') return 'troisdorf';
  return undefined;
}

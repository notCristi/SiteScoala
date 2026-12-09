import type { Locale } from '~/i18n/locales';
import { ANNOUNCEMENT_CATEGORIES, type AnnouncementCategory } from '~/db/schema';

type L = Record<Locale, string>;
const l = (ro: string, de: string, en: string): L => ({ ro, de, en });

export const ANNOUNCEMENT_CATEGORY_LABELS: Record<AnnouncementCategory, L> = {
  admitere: l('Admitere și transferuri', 'Aufnahme und Schulwechsel', 'Admissions and transfers'),
  examene: l('Examene naționale', 'Nationale Prüfungen', 'National examinations'),
  burse: l('Burse și sprijin social', 'Stipendien und Förderung', 'Scholarships and support'),
  proiecte: l('Proiecte și mobilități', 'Projekte und Mobilitäten', 'Projects and mobilities'),
  olimpiade: l('Olimpiade și concursuri', 'Olympiaden und Wettbewerbe', 'Olympiads and competitions'),
  'viata-scolara': l('Viața școlii', 'Schulleben', 'School life'),
  administrativ: l('Administrativ', 'Verwaltung', 'Administration'),
};

export function isAnnouncementCategory(v: string | null | undefined): v is AnnouncementCategory {
  return !!v && (ANNOUNCEMENT_CATEGORIES as readonly string[]).includes(v);
}

/**
 * Time-based edge-cache purges (run by the 5-minute cron in src/worker.ts).
 *
 * Public HTML is cached at the edge and purged on publish — but some pages change when a date passes,
 * without anyone publishing: an urgent banner expires (every page), a guide step opens or closes
 * ("Open now", the "next step" box), an event drops out of "Coming up", a document's validity ends.
 * Resume from a persisted checkpoint (up to seven days back) so missed cron runs do not lose boundaries.
 * Advance only after affected tags have been durably queued; failed cache purges are retried separately.
 */
import { and, between, eq, lte, or, sql } from 'drizzle-orm';
import { db, schema as s } from './db';
import { purge } from './admin/purge';
import { PURGE_TAGS } from './cache';

/** Without a usable checkpoint, retain the original two-period look-back. */
const WINDOW = 11 * 60_000;
const DAY = 86_400_000;
const CHECKPOINT = '_cron.dateBoundaries';

export async function purgeDateBoundaries(now = Date.now()): Promise<string[]> {
  const d = db();
  const [checkpoint] = await d.select({ value: s.settings.valueJson }).from(s.settings).where(eq(s.settings.key, CHECKPOINT)).limit(1);
  let last: unknown;
  try {
    last = JSON.parse(checkpoint?.value ?? 'null');
  } catch {
    /* A malformed checkpoint uses the first-run window. */
  }
  const from = Math.max(
    now - 7 * DAY,
    typeof last === 'number' && Number.isFinite(last) && last >= 0 && last <= now ? last : now - WINDOW,
  );
  const a = s.announcements;
  const one = sql<number>`1`;
  // Every table with publishedAt in schema.ts, paired with its publish purge tags.
  const publications = [
    ['announcements', s.announcements],
    ['documents', s.documents],
    ['pages', s.pages],
    ['guides', s.guides],
    ['projects', s.projects],
    ['student_life', s.studentLife],
    ['galleries', s.galleries],
  ] as const;
  const [banners, steps, events, docs, ...published] = await d.batch([
    d.select({ x: one }).from(a).where(and(eq(a.pinnedBanner, true), between(a.bannerUntil, from, now))).limit(1),
    d
      .select({ x: one })
      .from(s.guideSteps)
      .where(or(between(s.guideSteps.startsAt, from, now), between(s.guideSteps.endsAt, from, now)))
      .limit(1),
    // the home page keeps an event in "Coming up" until a day after it ends (src/views/Home.astro)
    d
      .select({ x: one })
      .from(a)
      .where(
        and(
          eq(a.type, 'event'),
          or(between(a.eventStart, from, now), sql`coalesce(${a.eventEnd}, ${a.eventStart}) + ${DAY} between ${from} and ${now}`),
        ),
      )
      .limit(1),
    d.select({ x: one }).from(s.documents).where(between(s.documents.validUntil, from, now)).limit(1),
    ...publications.map(([, table]) =>
      d.select({ x: one }).from(table).where(and(eq(table.status, 'published'), between(table.publishedAt, from, now))).limit(1),
    ),
  ]);
  const tags = new Set<string>();
  if (banners.length) tags.add('layout');
  if (steps.length) ['guides', 'home'].forEach((t) => tags.add(t));
  if (events.length) ['home', 'ann'].forEach((t) => tags.add(t));
  if (docs.length) ['docs', 'home', 'guides', 'search'].forEach((t) => tags.add(t));
  publications.forEach(([entity], i) => {
    if (published[i]?.length) PURGE_TAGS[entity]?.forEach((t) => tags.add(t));
  });
  if (tags.size) await purge(undefined, [], [...tags]);
  // A concurrent older run must not move the checkpoint backwards.
  await d
    .insert(s.settings)
    .values({ key: CHECKPOINT, valueJson: JSON.stringify(now), updatedAt: now })
    .onConflictDoUpdate({
      target: s.settings.key,
      set: { valueJson: JSON.stringify(now), updatedAt: now },
      setWhere: lte(s.settings.updatedAt, now),
    });
  return [...tags];
}

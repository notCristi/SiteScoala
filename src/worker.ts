/**
 * Worker entry: Astro handles every request; the cron (every 5 minutes, wrangler.jsonc) retries
 * queued edge-cache purges, purges pages whose content changes when a date passes (banner expiry,
 * guide steps opening/closing, events, document validity), and cleans up expired sessions and old purge rows.
 *
 * Legacy redirects for paths outside /ro|de|en (the old site, /lic/… and WordPress permalinks) are answered
 * here, before Astro: Astro's i18n routing ('prefix-always') post-processes every page response whose path has
 * no locale segment into a 404 — it kept our Location header but changed 301 into 404, so browsers stayed on
 * an empty page. Locale paths keep their redirect lookup in src/middleware.ts.
 */
import { handle } from '@astrojs/cloudflare/handler';
import { processPurgeQueue } from './server/admin/purge';
import { purgeDateBoundaries } from './server/scheduled';
import { lookupRedirect } from './server/redirects';

const LOCALE_PREFIX = /^\/(ro|de|en)(\/|$)/i;
/** Paths Astro owns outside the locale tree (admin, APIs, R2 delivery, sitemap, the root redirect). */
const APP_PATH = /^\/(admin|api|files|img|_astro|_server-islands|_image)(\/|$)|^\/sitemap\.xml$/;
/** Old WordPress permalinks on the root (`/?p=123`) are handled by the middleware's root branch. */
const isLegacyCandidate = (path: string) => path !== '/' && path !== '' && !LOCALE_PREFIX.test(path) && !APP_PATH.test(path);

function legacyRedirect(location: string, status: number, https: boolean): Response {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (https) headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  return new Response(null, { status, headers });
}

async function fetchHandler(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const method = request.method;
  if (method === 'GET' || method === 'HEAD') {
    const url = new URL(request.url);
    if (isLegacyCandidate(url.pathname)) {
      try {
        const hit = await lookupRedirect(url.pathname, url.search);
        if (hit) {
          ctx.waitUntil(hit.touch());
          return legacyRedirect(hit.to, hit.code, url.protocol === 'https:');
        }
      } catch (e) {
        // the database is optional for this step: fall through to Astro (house 404)
        console.error('legacy redirect lookup failed', e);
      }
      // the whole old WordPress tree lands on the home page rather than a 404
      if (/^\/(lic|wp-)/i.test(url.pathname)) return legacyRedirect('/ro/', 301, url.protocol === 'https:');
    }
  }
  return handle(request, env, ctx);
}

export default {
  fetch: fetchHandler,
  async scheduled(_controller, _env, ctx) {
    ctx.waitUntil(
      purgeDateBoundaries()
        .catch((e) => console.error('date-boundary purge failed', e))
        .then(() => processPurgeQueue())
        .catch((e) => console.error('purge queue failed', e)),
    );
  },
} satisfies ExportedHandler<Env>;

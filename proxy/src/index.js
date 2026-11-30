/**
 * Cloudflare Worker: CORS proxy for state parcel/assessment APIs.
 * Only proxies requests to explicitly allowlisted government data domains.
 * Deploy: wrangler deploy (from /proxy directory)
 */

const ALLOWED_DOMAINS = new Set([
  // New York — ORPTS assessment data
  'data.ny.gov',
  // NYS Statewide GIS parcels (ArcGIS Online)
  'services6.arcgis.com',
  // Westchester County GIS
  'giswww.westchestergov.com',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
    }

    const { searchParams } = new URL(request.url);
    const target = searchParams.get('url');

    if (!target) {
      return new Response(JSON.stringify({ error: 'Missing url parameter' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    let targetUrl;
    try {
      targetUrl = new URL(target);
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid url parameter' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (!ALLOWED_DOMAINS.has(targetUrl.hostname)) {
      return new Response(JSON.stringify({ error: `Domain not in allowlist: ${targetUrl.hostname}` }), {
        status: 403,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    try {
      const res = await fetch(target, {
        headers: { Accept: 'application/json', 'User-Agent': 'PropertyTaxAppealTool/1.0' },
        cf: { cacheTtl: 300, cacheEverything: true },
      });

      const body = await res.arrayBuffer();

      return new Response(body, {
        status: res.status,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': res.headers.get('Content-Type') || 'application/json',
          'Cache-Control': 'public, max-age=300',
        },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: `Upstream error: ${e.message}` }), {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }
  },
};

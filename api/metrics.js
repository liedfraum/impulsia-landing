/* ============================================================
   /api/metrics — capa de proyección del dashboard.
   Un endpoint, varios adapters intercambiables, estado honesto
   por fuente. null = "sin conector"; 0 = "conector vivo y el
   conteo real es cero". La UI (dashboard.html) solo pinta esto.

   Adapters:
   - Vercel Web Analytics API → visitas, únicos, páginas top,
     fuentes de tráfico, % móvil (plan Hobby: ventana 30 días).
   - Upstash Redis (contador propio vía /api/track) → clics CTA
     y envíos del kit → tasa de clics.

   Env: VERCEL_TOKEN (+ opcional VERCEL_PROJECT_ID/VERCEL_TEAM_ID),
   UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, DASHBOARD_SECRET.
   ============================================================ */
const { verifySession, upstash, vercelQuery } = require('./_lib.js');

const RANGE_DAYS = 30;

const isoDay = (d) => d.toISOString().slice(0, 10);
const lastNDays = (n) => {
  const days = [];
  for (let i = 0; i < n; i++) days.push(isoDay(new Date(Date.now() - i * 864e5)));
  return days;
};

/* --- Adapter: totales de visitas/visitantes (visits/count) --- */
async function fetchTotals(since, until) {
  const r = await vercelQuery('visits/count', { since, until });
  if (!r.configured || r.error) return r;
  const d = r.json && r.json.data;
  return { configured: true, visits: d ? d.pageviews : null, visitors: d ? d.visitors : null };
}

/* --- Adapter: agregado por dimensión (visits/aggregate) --- */
async function fetchBreakdown(by, since, until, limit) {
  const r = await vercelQuery('visits/aggregate', { since, until, by, limit: String(limit) });
  if (!r.configured || r.error) return r;
  return { configured: true, rows: (r.json && r.json.data) || [] };
}

/* --- Adapter: clics propios (Upstash, claves diarias) --- */
async function fetchClicks() {
  const configured =
    (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) ||
    (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  if (!configured) return { configured: false };
  const days = lastNDays(RANGE_DAYS);
  const keys = (name) => days.map((d) => `evt:${name}:${d}`);
  const r = await upstash([
    ['MGET', ...keys('cta_click')],
    ['MGET', ...keys('kit_submit')],
  ]);
  if (!r || !Array.isArray(r) || r.length < 2) return { configured: true, error: 'redis_failed' };
  const sum = (arr) => (arr || []).reduce((a, v) => a + (Number(v) || 0), 0);
  return { configured: true, cta: sum(r[0].result), kit: sum(r[1].result) };
}

const live = (a) => a && a.configured && !a.error;
const src = (ok, liveNote, pendingNote) =>
  ok ? { status: 'live', note: liveNote } : { status: 'pending', note: pendingNote };

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (!verifySession(req)) return res.status(401).json({ error: 'unauthorized' });

  const since = isoDay(new Date(Date.now() - RANGE_DAYS * 864e5));
  const until = isoDay(new Date(Date.now() + 864e5)); // mañana: incluye el día en curso

  // Fuentes independientes en paralelo: una caída degrada su tile a "—",
  // nunca tumba el endpoint entero.
  const [totals, pages, referrers, devices, clicks] = await Promise.all([
    fetchTotals(since, until),
    fetchBreakdown('requestPath', since, until, 6),
    fetchBreakdown('referrerHostname', since, until, 6),
    fetchBreakdown('deviceType', since, until, 8),
    fetchClicks(),
  ]);

  const totalsLive = live(totals);
  const clicksLive = live(clicks);
  const visits = totalsLive ? totals.visits : null;

  /* % móvil: pageviews de deviceType=mobile ÷ suma de todos los devices */
  let mobileShare = null;
  if (live(devices) && devices.rows.length) {
    const all = devices.rows.reduce((a, r) => a + (r.pageviews || 0), 0);
    const mob = devices.rows
      .filter((r) => /mobile|tablet/i.test(String(r.deviceType)))
      .reduce((a, r) => a + (r.pageviews || 0), 0);
    if (all > 0) mobileShare = mob / all;
  }

  /* tasa de clics = (clics CTA + envíos kit) ÷ visitas */
  const clickRate =
    clicksLive && totalsLive && visits > 0 ? (clicks.cta + clicks.kit) / visits : null;

  const toShare = (rows, key) => {
    const total = visits != null && visits > 0
      ? visits
      : rows.reduce((a, r) => a + (r.pageviews || 0), 0);
    return rows.map((r) => ({
      [key === 'referrerHostname' ? 'source' : 'path']:
        r[key] == null || r[key] === '' ? 'directo' : r[key],
      visits: r.pageviews != null ? r.pageviews : null,
      share: total > 0 && r.pageviews != null ? r.pageviews / total : null,
    }));
  };

  return res.status(200).json({
    updated_at: new Date().toISOString(),
    range_label: `últimos ${RANGE_DAYS} días`,
    overview: {
      visits,
      visitors: totalsLive ? totals.visitors : null,
      click_rate: clickRate,
      mobile_share: mobileShare,
      cta_clicks: clicksLive ? clicks.cta : null,
      kit_submits: clicksLive ? clicks.kit : null,
    },
    pages: live(pages) ? toShare(pages.rows, 'requestPath') : [],
    referrers: live(referrers) ? toShare(referrers.rows, 'referrerHostname') : [],
    sources: {
      overview:
        totalsLive && clicksLive
          ? { status: 'live', note: 'vercel analytics + contador · en vivo' }
          : totalsLive
            ? { status: 'pending', note: 'parcial · contador de clics pendiente' }
            : { status: 'pending', note: 'vercel analytics · configura VERCEL_TOKEN' },
      pages: src(live(pages), 'vercel analytics · en vivo', 'vercel analytics · pendiente'),
      referrers: src(live(referrers), 'vercel analytics · en vivo', 'vercel analytics · pendiente'),
    },
  });
};

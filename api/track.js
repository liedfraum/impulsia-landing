/* ============================================================
   /api/track — contador propio de eventos (los custom events de
   Vercel requieren Pro; esto es el equivalente gratis).
   Recibe beacons {event} del sitio y hace INCR de un contador
   diario en Upstash Redis: evt:<nombre>:<YYYY-MM-DD> (TTL 90 días).
   ============================================================ */
const { upstash } = require('./_lib.js');

const ALLOWED = new Set(['cta_click', 'kit_submit']);
const TTL_90D = 90 * 24 * 60 * 60;

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  let name;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    name = body.event;
  } catch {
    /* body ilegible → cae al 400 de abajo */
  }
  if (!ALLOWED.has(name)) return res.status(400).json({ error: 'unknown_event' });

  const key = `evt:${name}:${new Date().toISOString().slice(0, 10)}`;
  const r = await upstash([
    ['INCR', key],
    ['EXPIRE', key, TTL_90D, 'NX'],
  ]);
  if (!r) return res.status(503).json({ error: 'store_unavailable' });

  return res.status(204).end();
};

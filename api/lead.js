/* ============================================================
   /api/lead — captura del formulario "Agenda tu cita".

   Guarda el lead en Upstash: lista `leads:list` (un JSON por
   elemento, los más nuevos primero, tope 500) y suma el contador
   diario evt:lead_submit:<YYYY-MM-DD> que lee el panel.

   El visitante NO recibe nada: el lead es interno. La respuesta
   solo confirma que quedó guardado.
   ============================================================ */
const { upstash } = require('./_lib.js');

const MAX_LEADS = 500;       // tope de la lista: los viejos caen por LTRIM
const TTL_90D = 90 * 24 * 60 * 60;
const MAX_POR_MINUTO = 5;    // anti-spam por IP

const clean = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: 'bad_json' });
  }

  const name = clean(body.name, 120);
  const email = clean(body.email, 160).toLowerCase();
  const message = clean(body.message, 1000);
  if (!name) return res.status(400).json({ error: 'name_required' });
  if (!isEmail(email)) return res.status(400).json({ error: 'email_invalid' });

  /* Anti-spam: contador por IP y minuto, se autodestruye a los 2 min. */
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sin-ip';
  const rlKey = `rl:lead:${ip}:${new Date().toISOString().slice(0, 16)}`;
  const rl = await upstash([
    ['INCR', rlKey],
    ['EXPIRE', rlKey, 120, 'NX'],
  ]);
  if (!rl) return res.status(503).json({ error: 'store_unavailable' });
  if (Number(rl[0].result) > MAX_POR_MINUTO) return res.status(429).json({ error: 'too_many' });

  const evtKey = `evt:lead_submit:${new Date().toISOString().slice(0, 10)}`;
  const lead = JSON.stringify({ ts: new Date().toISOString(), name, email, message });
  const w = await upstash([
    ['LPUSH', 'leads:list', lead],
    ['LTRIM', 'leads:list', 0, MAX_LEADS - 1],
    ['INCR', evtKey],
    ['EXPIRE', evtKey, TTL_90D, 'NX'],
  ]);
  if (!w) return res.status(503).json({ error: 'store_unavailable' });

  return res.status(201).json({ ok: true });
};

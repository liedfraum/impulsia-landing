/* ============================================================
   /api/leads — listado de leads para el panel.

   El dashboard es público, así que ESTE endpoint no lo es: los
   leads llevan nombre y email de personas reales. Exige la clave
   de LEADS_KEY en la cabecera x-leads-key. Sin esa env var el
   endpoint no sirve nada (503) — nunca filtra por descuido.
   ============================================================ */
const crypto = require('crypto');
const { upstash } = require('./_lib.js');

/* Comparación en tiempo constante: no filtra la clave carácter a carácter. */
function claveOk(dada, esperada) {
  const a = Buffer.from(String(dada));
  const b = Buffer.from(String(esperada));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

  const esperada = process.env.LEADS_KEY;
  if (!esperada) return res.status(503).json({ error: 'no_configurado' });
  if (!claveOk(req.headers['x-leads-key'] || '', esperada)) {
    return res.status(401).json({ error: 'clave_invalida' });
  }

  const pedido = parseInt((req.query && req.query.limit) || '', 10);
  const limit = Math.min(Math.max(Number.isFinite(pedido) ? pedido : 50, 1), 200);

  const r = await upstash([
    ['LRANGE', 'leads:list', 0, limit - 1],
    ['LLEN', 'leads:list'],
  ]);
  if (!r) return res.status(503).json({ error: 'store_unavailable' });

  const items = (r[0].result || [])
    .map((s) => {
      try {
        return JSON.parse(s);
      } catch {
        return null; // elemento corrupto: se ignora, no tumba la lista
      }
    })
    .filter(Boolean);

  return res.status(200).json({ total: Number(r[1].result) || 0, items });
};

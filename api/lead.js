/* ============================================================
   /api/lead — captura de correos de la landing. Dos orígenes:
   - source "cita" (por defecto): formulario "Agendar cita".
     Nombre obligatorio, mensaje opcional.
   - source "kit": el correo que se deja para entrar al Kit
     Atención IA. Solo email; el nombre no se pide.

   Guarda el lead en Upstash: lista `leads:list` (un JSON por
   elemento, los más nuevos primero, tope 500) y suma el contador
   diario del origen — evt:lead_submit / evt:kit_submit — que lee
   el panel. El origen viaja en el propio lead para que el panel
   lo etiquete.

   El visitante NO recibe nada por email: el lead es interno y el
   kit se entrega en la web. La respuesta solo confirma el guardado.

   Origen "kit": además firma la cookie kit_access (HMAC, 30 días)
   que abre /kit-atencion-ia. Es HttpOnly — el navegador no puede
   fabricarla — y la verifica middleware.js en el Edge.
   ============================================================ */
const crypto = require('crypto');
const { upstash } = require('./_lib.js');

const MAX_LEADS = 500;       // tope de la lista: los viejos caen por LTRIM
const TTL_90D = 90 * 24 * 60 * 60;
const MAX_POR_MINUTO = 5;    // anti-spam por IP
const ORIGENES = ['cita', 'kit'];
/* Contador diario por origen. kit_submit es el mismo evento que ya
   pinta el panel: aquí lo contamos en servidor (lead guardado de
   verdad) en lugar del beacon del cliente, para no duplicar. */
const EVENTO = { cita: 'lead_submit', kit: 'kit_submit' };

const ACCESO_MS = 30 * 24 * 60 * 60 * 1000; // lo que dura el acceso al kit

const clean = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

/* Cookie de acceso al kit: exp.HMAC(exp). Mismo formato y mismo
   secreto que valida middleware.js en el Edge. */
function cookieDeAcceso(secret) {
  const exp = String(Date.now() + ACCESO_MS);
  const sig = crypto.createHmac('sha256', secret).update(exp).digest('hex');
  return `kit_access=${exp}.${sig}; Path=/; Max-Age=${ACCESO_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: 'bad_json' });
  }

  const source = ORIGENES.includes(body.source) ? body.source : 'cita';
  const name = clean(body.name, 120);
  const email = clean(body.email, 160).toLowerCase();
  const message = clean(body.message, 1000);
  // El kit solo pide correo; la cita necesita saber con quién habla.
  if (source === 'cita' && !name) return res.status(400).json({ error: 'name_required' });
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

  const evtKey = `evt:${EVENTO[source]}:${new Date().toISOString().slice(0, 10)}`;
  const lead = JSON.stringify({ ts: new Date().toISOString(), source, name, email, message });
  const w = await upstash([
    ['LPUSH', 'leads:list', lead],
    ['LTRIM', 'leads:list', 0, MAX_LEADS - 1],
    ['INCR', evtKey],
    ['EXPIRE', evtKey, TTL_90D, 'NX'],
  ]);
  if (!w) return res.status(503).json({ error: 'store_unavailable' });

  /* El acceso se firma solo después de guardar el lead: sin correo
     capturado no hay cookie, y sin cookie el Edge no sirve el kit. */
  const secret = process.env.KIT_SECRET || process.env.DASHBOARD_SECRET;
  if (source === 'kit' && secret) res.setHeader('set-cookie', cookieDeAcceso(secret));

  return res.status(201).json({ ok: true });
};

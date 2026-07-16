/* ============================================================
   /api/login — intercambia la contraseña por una cookie firmada.
   Runtime Node → node:crypto. SHA-256(password) comparado en
   tiempo constante contra DASHBOARD_PASSWORD_HASH (env). Si
   coincide: cookie dash_session=<exp>.<HMAC> (ver api/_lib.js).
   Sin base de datos: la firma ES la sesión.
   ============================================================ */
const crypto = require('crypto');
const { signSession } = require('./_lib.js');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  // .trim() defiende del clásico "\n" colado al setear la env var con echo
  const hash = (process.env.DASHBOARD_PASSWORD_HASH || '').trim();
  if (!hash || !process.env.DASHBOARD_SECRET) {
    return res.status(503).json({ error: 'not_configured' });
  }

  let password;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    password = body.password;
  } catch { /* cae al 400 */ }
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'bad_request' });
  }

  const got = crypto.createHash('sha256').update(password).digest('hex');
  let match = false;
  try {
    match = crypto.timingSafeEqual(Buffer.from(got), Buffer.from(hash));
  } catch { /* longitudes distintas → no match */ }

  if (!match) {
    await new Promise((r) => setTimeout(r, 400)); // frena fuerza bruta
    return res.status(401).json({ error: 'invalid_password' });
  }

  const s = signSession(); // 7 días
  res.setHeader(
    'Set-Cookie',
    `${s.name}=${s.value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${s.maxAge}`,
  );
  return res.status(200).json({ ok: true });
};

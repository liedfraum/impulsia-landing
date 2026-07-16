/* ============================================================
   ImpulsIA — helpers compartidos del data layer (privado: el
   prefijo "_" evita que Vercel lo exponga como función).
   Sesión firmada (compartida con /api/login del gate) +
   clientes mínimos de Upstash Redis y Vercel Web Analytics API.
   ============================================================ */
const crypto = require('crypto');

const COOKIE = 'dash_session';

/* --- Sesión: cookie `dash_session=<expiraMs>.<hmac>` --- */
function verifySession(req) {
  const secret = process.env.DASHBOARD_SECRET;
  if (!secret) return false; // sin secreto configurado → nadie entra
  const raw = (req.headers.cookie || '')
    .split(/;\s*/)
    .find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return false;
  const [exp, sig] = decodeURIComponent(raw.slice(COOKIE.length + 1)).split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', secret).update(exp).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

/* Usada por /api/login (skill deploy-gated-site) para emitir la cookie. */
function signSession(ttlMs = 7 * 24 * 60 * 60 * 1000) {
  const secret = process.env.DASHBOARD_SECRET;
  if (!secret) return null;
  const exp = String(Date.now() + ttlMs);
  const sig = crypto.createHmac('sha256', secret).update(exp).digest('hex');
  return { name: COOKIE, value: `${exp}.${sig}`, maxAge: Math.floor(ttlMs / 1000) };
}

/* --- Upstash Redis (REST pipeline; sin dependencias npm) ---
   El marketplace de Vercel nombra las env vars KV_REST_API_URL/TOKEN
   (integración Upstash for Redis vía Storage); se acepta también el
   nombre clásico UPSTASH_REDIS_REST_URL/TOKEN por si se conecta distinto. */
async function upstash(commands) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null; // adapter no configurado
  try {
    const r = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(commands),
    });
    if (!r.ok) return null;
    return await r.json(); // [{ result }, …] en el orden de los comandos
  } catch {
    return null;
  }
}

/* --- Vercel Web Analytics API (GET /v1/query/web-analytics/…) --- */
async function vercelQuery(endpoint, params) {
  const token = process.env.VERCEL_TOKEN;
  if (!token) return { configured: false };
  const qs = new URLSearchParams({
    projectId: process.env.VERCEL_PROJECT_ID || 'prj_aDCp0KSoogEcFAjKstrSZQQOUXaf',
    teamId: process.env.VERCEL_TEAM_ID || 'team_AcQosR6Sr6jErR3l5qhtYDTu',
    ...params,
  });
  try {
    const r = await fetch(
      `https://api.vercel.com/v1/query/web-analytics/${endpoint}?${qs}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!r.ok) return { configured: true, error: `http_${r.status}` };
    return { configured: true, json: await r.json() };
  } catch {
    return { configured: true, error: 'fetch_failed' };
  }
}

module.exports = { COOKIE, verifySession, signSession, upstash, vercelQuery };

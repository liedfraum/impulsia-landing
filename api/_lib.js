/* ============================================================
   ImpulsIA — helpers compartidos del data layer (privado: el
   prefijo "_" evita que Vercel lo exponga como función).
   Clientes mínimos de Upstash Redis y Vercel Web Analytics API.
   Panel público: sin sesión ni candado.
   ============================================================ */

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

module.exports = { upstash, vercelQuery };

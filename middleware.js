/* ============================================================
   Edge Middleware — el candado del panel.
   Corre en el CDN ANTES de servir el archivo: una petición sin
   sesión válida a /dashboard recibe un 302 a /login y el HTML
   nunca sale. Runtime Edge → Web Crypto (nada de node:crypto;
   la misma HMAC vive en api/_lib.js para el runtime Node).
   ============================================================ */
export const config = { matcher: ['/dashboard', '/dashboard.html'] };

const enc = new TextEncoder();

async function hasValidSession(req, secret) {
  const cookie = (req.headers.get('cookie') || '')
    .match(/(?:^|;\s*)dash_session=([^;]+)/);
  if (!cookie) return false;
  const [exp, sig] = decodeURIComponent(cookie[1]).split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;

  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(exp)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');

  if (hex.length !== sig.length) return false;
  let diff = 0; // comparación en tiempo constante
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export default async function middleware(req) {
  const secret = process.env.DASHBOARD_SECRET;
  if (secret && (await hasValidSession(req, secret))) return; // sigue al estático

  const url = new URL(req.url);
  const login = new URL('/login', url);
  login.searchParams.set('next', url.pathname);
  return Response.redirect(login, 302);
}

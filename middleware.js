/* ============================================================
   Edge Middleware — el candado del Kit Atención IA.
   Corre en el CDN ANTES de servir el archivo: una petición sin
   cookie válida a /kit-atencion-ia recibe un 302 a /#kit y el
   HTML del kit nunca sale. La cookie la firma /api/lead cuando
   el correo queda guardado de verdad.

   Runtime Edge → Web Crypto (nada de node:crypto; la misma HMAC
   vive en api/lead.js para el runtime Node).

   Sin secreto configurado el candado se abre en lugar de cerrarse:
   un KIT_SECRET olvidado dejaría el kit inaccesible para todo el
   mundo y el embudo muerto sin que nadie se entere. Configúralo.
   ============================================================ */
export const config = { matcher: ['/kit-atencion-ia', '/kit-atencion-ia.html'] };

const enc = new TextEncoder();

async function accesoValido(req, secret) {
  const cookie = (req.headers.get('cookie') || '').match(/(?:^|;\s*)kit_access=([^;]+)/);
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
  const secret = process.env.KIT_SECRET || process.env.DASHBOARD_SECRET;
  if (!secret) {
    console.warn('[kit] KIT_SECRET sin configurar: el kit queda abierto.');
    return; // sigue al estático
  }
  if (await accesoValido(req, secret)) return;

  return Response.redirect(new URL('/#kit', req.url), 302);
}

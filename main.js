/* ImpulsIA landing — interactivity (vanilla JS, no build) */

/* ---- Métricas: beacon al contador propio (/api/track) ----
   Los custom events de Vercel requieren Pro; contamos clics con
   nuestro endpoint. sendBeacon sobrevive a la navegación (clave
   en el submit del kit, que redirige). Falla en silencio en local. */
function track(name) {
  try {
    const payload = JSON.stringify({ event: name });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/track', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/track', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
    if (window.va) window.va('event', { name }); // Vercel custom events (si el plan los soporta)
  } catch (_) { /* nunca romper la UI por métricas */ }
}

/* ---- Hero wave pattern (ported from the design's WavePattern) ---- */
(function buildWave() {
  const svg = document.getElementById('heroWave');
  if (!svg) return;
  const W = 1400, H = 720, count = 180;
  const NS = 'http://www.w3.org/2000/svg';
  let markup = '';
  for (let i = 0; i < count; i++) {
    const x = (i / count) * W;
    const y1 = H / 2 + Math.sin(i * 0.15) * 80;
    const y2 = H / 2 + Math.sin(i * 0.15 + 1.2) * 80;
    const op = 0.25 + 0.65 * Math.abs(Math.sin(i * 0.08));
    const size = 1.5 + 2.5 * Math.abs(Math.cos(i * 0.1));
    markup += `<circle cx="${x.toFixed(1)}" cy="${y1.toFixed(1)}" r="${size.toFixed(2)}" fill="#FF5500" opacity="${op.toFixed(3)}"/>`;
    markup += `<circle cx="${x.toFixed(1)}" cy="${y2.toFixed(1)}" r="${(size * 0.7).toFixed(2)}" fill="#FF5500" opacity="${(op * 0.5).toFixed(3)}"/>`;
  }
  svg.innerHTML = markup;
})();

/* ---- Demo modal ---- */
(function modal() {
  const overlay = document.getElementById('demoModal');
  const form = document.getElementById('demoForm');
  const ok = document.getElementById('demoOk');
  if (!overlay) return;

  const open = () => { overlay.hidden = false; document.body.style.overflow = 'hidden'; };
  const close = () => { overlay.hidden = true; document.body.style.overflow = ''; if (ok) ok.hidden = true; if (form) form.reset(); };

  document.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => {
    track('cta_click');
    open();
  }));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !overlay.hidden) close(); });

  /* Captura de leads: POST a /api/lead → se guarda en Upstash y sale
     en el panel. Si el envío falla, lo decimos: es preferible que la
     persona reintente a darle una confirmación falsa. */
  if (form) {
    const err = document.getElementById('demoError');
    const btn = form.querySelector('button[type="submit"]');
    const ERRORES = {
      email_invalid: 'Revisa el email e inténtalo de nuevo.',
      name_required: 'Nos falta tu nombre.',
      too_many: 'Demasiados envíos seguidos. Espera un minuto.',
    };

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (err) err.hidden = true;
      const original = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }

      const data = new FormData(form);
      try {
        const r = await fetch('/api/lead', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: data.get('name'),
            email: data.get('email'),
            message: data.get('message'),
          }),
        });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(ERRORES[j.error] || 'No hemos podido enviarlo. Inténtalo en un momento.');
        }
        form.reset();
        if (ok) ok.hidden = false;
      } catch (e2) {
        if (err) { err.textContent = e2.message; err.hidden = false; }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = original; }
      }
    });
  }
})();

/* ---- Lead magnet: fire-and-redirect (Kit) ---- */
(function kitLeadMagnet() {
  const form = document.getElementById('kit-form');
  if (!form) return;
  const btn = document.getElementById('kit-submit');
  const err = document.getElementById('kit-error');
  const ASSET = 'kit-atencion-ia.html';

  form.addEventListener('submit', e => {
    const email = form.querySelector('input[type="email"]');
    if (!email || !email.value) return; // deja que la validación nativa actúe
    e.preventDefault();
    form.removeAttribute('target'); // JS toma el control
    track('kit_submit');
    if (err) err.hidden = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
    const go = () => { window.location.href = ASSET; };
    // no-cors: respuesta opaca, pero la suscripción + email de confirmación
    // se disparan del lado de Kit. Redirigimos pase lo que pase.
    fetch(form.action, { method: 'POST', mode: 'no-cors', body: new FormData(form) })
      .then(go).catch(go);
  });
})();

/* ---- Copy-to-clipboard (página del kit) ---- */
(function copyButtons() {
  const btns = document.querySelectorAll('.imp-copy');
  if (!btns.length) return;
  btns.forEach(btn => {
    btn.addEventListener('click', async () => {
      const target = document.querySelector(btn.getAttribute('data-copy'));
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.innerText);
        const prev = btn.textContent;
        btn.textContent = '¡Copiado!';
        btn.classList.add('is-done');
        setTimeout(() => { btn.textContent = prev; btn.classList.remove('is-done'); }, 1800);
      } catch (_) {
        const range = document.createRange();
        range.selectNodeContents(target);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    });
  });
})();

/* ---- Nav scroll-spy ---- */
(function scrollSpy() {
  const links = Array.from(document.querySelectorAll('.imp-nav__links a'));
  const map = links.map(a => ({ a, sec: document.querySelector(a.getAttribute('href')) })).filter(x => x.sec);
  if (!map.length) return;
  const onScroll = () => {
    const y = window.scrollY + 120;
    let current = map[0];
    for (const m of map) if (m.sec.offsetTop <= y) current = m;
    links.forEach(a => a.classList.remove('active'));
    current.a.classList.add('active');
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

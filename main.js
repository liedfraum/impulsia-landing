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

  /* Si el botón dice de qué servicio viene (data-service), lo dejamos
     escrito en el mensaje: el lead llega al panel ya etiquetado y la
     persona solo tiene que completar la frase. */
  const open = servicio => {
    const msg = form && form.querySelector('#f-msg');
    if (msg && servicio) msg.value = `Me interesa: ${servicio}. `;
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
  };
  const close = () => { overlay.hidden = true; document.body.style.overflow = ''; if (ok) ok.hidden = true; if (form) form.reset(); };

  document.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => {
    track('cta_click');
    open(b.getAttribute('data-service'));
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
            source: 'cita',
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

/* ---- Servicios: detalle desplegable ----
   La tarjeta entera es clicable porque entera se comporta como clicable
   (se eleva al pasar por encima). El botón sigue siendo el control real
   para teclado y lectores de pantalla; el clic en la tarjeta solo lo
   dispara. Dentro del detalle no togglea: ahí vive "Agendar cita". */
(function servicios() {
  const grid = document.querySelector('.imp-services');

  document.querySelectorAll('.imp-service').forEach(card => {
    const btn = card.querySelector('.imp-service__cta');
    const panel = btn && document.getElementById(btn.getAttribute('aria-controls'));
    if (!btn || !panel) return;

    const label = btn.querySelector('.imp-service__cta-label');
    const toggle = () => {
      const abierto = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!abierto));
      panel.hidden = abierto;
      if (label) label.textContent = abierto ? 'Conocer más' : 'Cerrar';
      if (grid) grid.classList.toggle('imp-services--abierto', !!grid.querySelector('.imp-service__detail:not([hidden])'));
    };

    btn.addEventListener('click', toggle);
    card.addEventListener('click', e => {
      if (e.target.closest('.imp-service__cta, .imp-service__detail')) return;
      toggle();
    });
  });
})();

/* ---- Lead magnet: correo → acceso al kit ----
   No enviamos nada por email: guardamos el lead en /api/lead
   (source: kit, sale etiquetado en el panel) y abrimos la página
   del kit, donde se copia o se descarga. El acceso lo abre la
   cookie firmada que devuelve ese POST — el candado real vive en
   middleware.js, no aquí. Si el guardado falla no redirigimos. */
(function kitLeadMagnet() {
  const form = document.getElementById('kit-form');
  if (!form) return;
  const btn = document.getElementById('kit-submit');
  const err = document.getElementById('kit-error');
  const input = form.querySelector('input[type="email"]');
  const ASSET = '/kit-atencion-ia';
  const ERRORES = {
    email_invalid: 'Revisa el email e inténtalo de nuevo.',
    too_many: 'Demasiados envíos seguidos. Espera un minuto.',
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (err) err.hidden = true;
    if (!input || !input.value.trim()) {
      if (err) { err.textContent = 'Escribe tu email para entrar.'; err.hidden = false; }
      if (input) input.focus();
      return;
    }

    const original = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Abriendo…'; }
    try {
      const r = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin', // la respuesta trae la cookie de acceso
        body: JSON.stringify({ email: input.value.trim(), source: 'kit' }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(ERRORES[j.error] || 'No hemos podido abrirlo. Inténtalo en un momento.');
      }
      window.location.href = ASSET;
    } catch (e2) {
      if (err) { err.textContent = e2.message; err.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = original; }
    }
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

/* ---- Descargar el kit (.md armado desde la propia página) ----
   Sin archivo suelto que mantener: si cambia el contenido de la
   página, cambia la descarga. */
(function kitDownload() {
  const btn = document.getElementById('kit-download');
  if (!btn) return;
  const texto = sel => { const el = document.querySelector(sel); return el ? el.innerText.trim() : ''; };

  const construir = () => {
    const pasos = Array.from(document.querySelectorAll('.imp-kit-steps > li')).map((li, i) => {
      const h = li.querySelector('h4');
      const p = li.querySelector('p');
      return `${i + 1}. **${h ? h.innerText.trim() : ''}** — ${p ? p.innerText.trim() : ''}`;
    }).join('\n');

    return [
      '# Kit Atención IA — ImpulsIA',
      'Tu primer asistente de atención al cliente, en 15 minutos.',
      '',
      '## 1. La skill',
      'Pégala como instrucción del sistema en tu herramienta de IA.',
      '', '```', texto('#skill-src'), '```', '',
      '## 2. El prompt',
      'Rellena los corchetes y mándalo a tu IA para generar tu base de FAQ.',
      '', '```', texto('#prompt-src'), '```', '',
      '## 3. La guía',
      '', pasos, '',
      '---',
      '¿Quieres que lo dejemos funcionando por ti? Agenda una cita:',
      'https://impulsia-landing.vercel.app/#contacto',
      '',
    ].join('\n');
  };

  btn.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([construir()], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kit-atencion-ia-impulsia.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const prev = btn.textContent;
    btn.textContent = '¡Descargado!';
    setTimeout(() => { btn.textContent = prev; }, 2000);
  });
})();

/* ---- Nav scroll-spy ---- */
(function scrollSpy() {
  const links = Array.from(document.querySelectorAll('.imp-nav__links a'));
  /* Solo los anclas de esta página. En el kit los enlaces apuntan a
     index.html y querySelector('index.html') lanza SyntaxError. */
  const map = links.map(a => {
    const href = a.getAttribute('href') || '';
    return { a, sec: href.startsWith('#') ? document.querySelector(href) : null };
  }).filter(x => x.sec);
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

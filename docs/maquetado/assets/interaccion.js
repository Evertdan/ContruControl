/* Interacciones de la maqueta: selección, filtros, interruptores y avisos. No es código de producción. */
(() => {
  const dinamica = document.getElementById('plantilla'), raiz = document.querySelector('[role=dialog]') || document.body;
  const reglas = { 'Críticos': /vence en|excede|Falla/, 'Cobros': /\+\$/, 'Gastos': /−\$/, 'Activas': /En orden|Desfasada|Activa/, 'Vencidas': /[Vv]encid/, 'Próximas': /Próxima|29 ene/, 'Por recibir': /Por recibir|Parcial/, 'Cimentación': /Cimentación|cadenas/, 'Estructura': /losa/i, 'Muros': /Muros/ };
  const avisos = { 'Guardar cambios': 'Cambios guardados', 'Guardar límites': 'Límites guardados', 'Marcar como leídos': 'Avisos marcados como leídos', 'Limpiar': 'Firma borrada', 'Limpiar filtros': 'Filtros quitados', 'Agregar foto': 'Aquí se abre la cámara', 'Descargar PDF': 'Aquí se descarga el PDF', 'WhatsApp': 'Aquí se abre WhatsApp' };
  function aviso(t) {
    let p = document.getElementById('aviso');
    if (!p) { p = document.createElement('p'); p.id = 'aviso'; p.setAttribute('role', 'status'); p.style.cssText = 'position:fixed;left:50%;bottom:92px;transform:translateX(-50%);margin:0;padding:12px 18px;border-radius:8px;background:#222A32;color:#fff;font:600 15px Inter,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);z-index:9'; document.body.append(p); }
    p.textContent = t; p.hidden = false; clearTimeout(aviso.t); aviso.t = setTimeout(() => { p.hidden = true; }, 2200);
  }
  function filtrar(t) {
    const filas = [...raiz.querySelectorAll('main tbody tr')].length ? [...raiz.querySelectorAll('main tbody tr')] : [...raiz.querySelectorAll('main section > div > a, main section > div > div[style*="border-top"], main a[href*="Foto"]')];
    const todo = /^Tod[oa]s?$/.test(t), r = reglas[t] || new RegExp(t.replace(/s$/, ''), 'i'); let n = 0;
    for (const f of filas) { const v = todo || r.test(f.textContent + (f.getAttribute('aria-label') || '')); f.style.display = v ? (f.dataset.d ?? f.style.display) : (f.dataset.d ??= f.style.display, 'none'); n += v; }
    aviso(todo ? 'Mostrando todo' : n ? n + (n === 1 ? ' resultado' : ' resultados') : 'Nada con este filtro');
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !raiz.contains(b)) return;
    const t = (b.getAttribute('aria-label') || b.textContent).trim();
    if (dinamica) { if (avisos[t]) aviso(avisos[t]); return; }
    if (b.getAttribute('role') === 'switch') {
      const on = b.getAttribute('aria-checked') !== 'true', s = b.firstElementChild;
      b.setAttribute('aria-checked', on); s.style.justifyContent = on ? 'flex-end' : 'flex-start'; s.style.background = on ? '#222A32' : '#94A3B8'; if (s.firstElementChild) s.firstElementChild.style.background = on ? '#F58220' : '#FFFFFF'; return;
    }
    if (b.hasAttribute('aria-pressed')) {
      const a = [...b.parentElement.children].find((x) => x.getAttribute('aria-pressed') === 'true');
      if (a && a !== b) { const s = a.style.cssText; a.style.cssText = b.style.cssText; b.style.cssText = s; a.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true'); }
      if (b.style.borderRadius === '99px') filtrar(t); return;
    }
    if (t === 'Imprimir') { window.print(); return; }
    aviso(avisos[t] || 'Acción de ejemplo: ' + t);
  });
  document.querySelectorAll('main input[type=search]').forEach((i) => i.addEventListener('input', () => {
    const q = i.value.trim().toLowerCase();
    for (const f of document.querySelectorAll('main tbody tr, main section > div > a')) { f.dataset.d ??= f.style.display; f.style.display = f.textContent.toLowerCase().includes(q) ? f.dataset.d : 'none'; }
  }));
})();

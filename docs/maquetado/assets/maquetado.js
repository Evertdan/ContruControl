/* Motor mínimo del maquetado: rellena {{valores}}, condiciones y listas. No es código de producción. */
class DCLogic { constructor(p) { this.props = p; this.state = {}; } setState(o) { Object.assign(this.state, typeof o === 'function' ? o(this.state) : o); this._pinta(); } }
function montar(C, props) {
  const c = new C(props), tpl = document.getElementById('plantilla').content, app = document.getElementById('app');
  c.props = props;
  const get = (p, s) => p === 'true' ? true : p === 'false' ? false : p.split('.').reduce((o, k) => (o == null ? o : o[k]), s);
  const uno = /^\{\{\s*([\w.]+)\s*\}\}$/, txt = (t, s) => t.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => { const v = get(p, s); return v == null ? '' : v; });
  const val = (t, s) => { const m = uno.exec(t); return m ? get(m[1], s) : txt(t, s); };
  function nodos(src, s, out) {
    for (const n of src.childNodes) {
      if (n.nodeType === 3) { out.append(txt(n.data, s)); continue; }
      if (n.nodeType !== 1) continue;
      if (n.localName === 'sc-if') { if (val(n.getAttribute('value'), s)) nodos(n, s, out); continue; }
      if (n.localName === 'sc-for') { (val(n.getAttribute('list'), s) || []).forEach((x, i) => nodos(n, Object.assign({}, s, { [n.getAttribute('as')]: x, $index: i }), out)); continue; }
      const e = n.cloneNode(false);
      for (const a of [...n.attributes]) {
        if (!a.value.includes('{{')) continue;
        const v = val(a.value, s);
        if (/^on/.test(a.name)) { e.removeAttribute(a.name); let t = a.name.slice(2).toLowerCase(); if (t === 'change' && n.localName !== 'select') t = 'input'; if (v) e.addEventListener(t, v); }
        else if (v === false && !a.name.startsWith('aria-') || v == null) e.removeAttribute(a.name);
        else e.setAttribute(a.name, v === true && !a.name.startsWith('aria-') ? '' : v);
      }
      nodos(n, s, e); out.append(e);
      if (n.localName === 'select' && n.hasAttribute('value')) e.value = val(n.getAttribute('value'), s);
    }
  }
  const F = 'a,button,input,select,textarea';
  c._pinta = () => {
    const l = [...app.querySelectorAll(F)], i = l.indexOf(document.activeElement), a = l[i]; let r = null;
    try { r = a && a.selectionStart; } catch (e) { r = null; }
    const f = document.createDocumentFragment(); nodos(tpl, c.renderVals(), f); app.replaceChildren(f);
    if (i >= 0) { const e = app.querySelectorAll(F)[i]; if (e) { e.focus({ preventScroll: true }); if (r != null) try { e.setSelectionRange(r, r); } catch (x) { /* tipos sin cursor */ } } }
  };
  c._pinta();
}

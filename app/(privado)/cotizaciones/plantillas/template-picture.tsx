/* eslint-disable @next/next/no-img-element -- a small drawing of the app itself */

/** A drawing that only decorates: it follows the name because a template has no type of work. */
export function TemplatePicture({ name }: { name: string }) {
  const drawing = /bodega|nave|industrial|taller/i.test(name) ? 'bodega' : /remodela|ampliaci|acabado|reparaci/i.test(name) ? 'remodelacion' : 'casa';
  return <img className="cc-drawing" src={`/ilustraciones/${drawing}.svg`} alt="" />;
}

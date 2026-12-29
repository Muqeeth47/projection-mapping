/**
 * LAB FX: the drawing helpers every atmospheric module was carrying its own copy of.
 * Load after core/lab-core.js.
 *
 *   Lab.fx.offscreen(w, h)            a canvas to paint a static layer into, once
 *   Lab.fx.rng(seed)                  repeatable random numbers, so a texture survives a resize
 *   Lab.fx.radialSprite(size, stops)  a soft round glow to stamp instead of using shadowBlur
 *   Lab.fx.edgeShade(w, h, margin)    a black fade on all four sides, for projector contrast
 *   Lab.fx.pool(size, make)           a fixed set of reusable particles: no new, no splice
 *   Lab.fx.scaled(n, min)             n particles at full detail, fewer when frames run slow
 */
(function (root) {
  'use strict';
  const Lab = root.Lab;
  if (!Lab) throw new Error('Load core/lab-core.js before core/lab-fx.js');

  function offscreen(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  }

  /** stops: [[0, 'rgba(...)'], [1, 'rgba(...)']] from the centre outward. */
  function radialSprite(size, stops) {
    const c = offscreen(size, size), g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, colour] of stops) grad.addColorStop(at, colour);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function edgeShade(w, h, margin) {
    const c = offscreen(w, h), g = c.getContext('2d'), m = margin || Math.min(w, h) * 0.13;
    const side = (x0, y0, x1, y1, x, y, sw, sh) => {
      const grad = g.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(0.25, 'rgba(0,0,0,0.75)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x, y, sw, sh);
    };
    side(0, 0, m, 0, 0, 0, m, h);
    side(w, 0, w - m, 0, w - m, 0, m, h);
    side(0, 0, 0, m, 0, 0, w, m);
    side(0, h, 0, h - m, 0, h - m, w, m);
    return c;
  }

  /**
   * A fixed pool. `make()` builds one blank particle; every particle gets a `life` field.
   * spawn() hands back the next slot, reusing the oldest when the pool is full.
   * A particle is alive while life > 0.
   */
  function pool(size, make) {
    const items = Array.from({ length: size }, () => Object.assign({ life: 0 }, make ? make() : null));
    let cursor = 0;
    return {
      items,
      spawn() {
        const p = items[cursor];
        cursor = (cursor + 1) % size;
        return p;
      },
      clear() { for (const p of items) p.life = 0; },
      get alive() { let n = 0; for (const p of items) if (p.life > 0) n++; return n; }
    };
  }

  function scaled(n, min) {
    return Math.max(min || 1, Math.round(n * Lab.perf.quality));
  }

  Lab.fx = { offscreen, rng, radialSprite, edgeShade, pool, scaled };
})(window);

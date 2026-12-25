/**
 * LAB ZONES: outlines drawn around real things on your wall (a lamp, a shelf, a picture frame).
 *
 * This is the idea most of @buildwbrendan's builds rest on: mark where the real objects are
 * inside the projected picture, then let code react to each region. Zones are drawn once in
 * wall-mapper.html and saved in localStorage, so every module can treat your furniture as part
 * of the game: balls bounce off it, eyes sit on it, the cat naps on it.
 *
 * Zones live in screen space as fractions (0..1), so they survive a change of resolution.
 * They are placed by eye on the projected picture, which means they need no camera calibration.
 */
(function (root) {
  'use strict';
  const KEY = 'lab.zones';
  const Lab = root.Lab;
  let prevFrame = null;

  const zones = {
    list: [],

    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
        this.list = Array.isArray(raw) ? raw.filter(z => z && Array.isArray(z.pts) && z.pts.length >= 3) : [];
      } catch (e) { this.list = []; }
      return this.list;
    },
    save() { try { localStorage.setItem(KEY, JSON.stringify(this.list)); } catch (e) {} },

    /** pts: [[nx, ny], ...] in 0..1 screen fractions. */
    add(pts, effect) {
      const zone = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), pts, effect: effect || 'glow' };
      this.list.push(zone);
      this.save();
      return zone;
    },
    remove(zone) {
      this.list = this.list.filter(z => z !== zone);
      this.save();
    },
    clear() { this.list = []; this.save(); },

    /** Outline in canvas pixels. */
    px(zone, w, h) { return zone.pts.map(p => ({ x: p[0] * w, y: p[1] * h })); },

    bounds(zone, w, h) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of zone.pts) {
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
        y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
      }
      return { x: x0 * w, y: y0 * h, w: (x1 - x0) * w, h: (y1 - y0) * h, cx: (x0 + x1) / 2 * w, cy: (y0 + y1) / 2 * h };
    },

    contains(zone, x, y, w, h) { return Lab.math.pointInPoly(x, y, this.px(zone, w, h)); },

    /** The zone under a point, topmost (most recently drawn) first. */
    at(x, y, w, h) {
      for (let i = this.list.length - 1; i >= 0; i--) if (this.contains(this.list[i], x, y, w, h)) return this.list[i];
      return null;
    },

    /**
     * Push a circle out of every zone and report what it hit. Used for balls bouncing off real objects.
     * Returns { zone, nx, ny } for the deepest contact, or null.
     */
    collideCircle(c, w, h) {
      let hit = null;
      for (const zone of this.list) {
        const poly = this.px(zone, w, h);
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const q = Lab.math.closestOnSegment(c.x, c.y, a.x, a.y, b.x, b.y);
          if (q.d < c.r && q.d > 0.0001) {
            const nx = (c.x - q.x) / q.d, ny = (c.y - q.y) / q.d;
            c.x = q.x + nx * c.r; c.y = q.y + ny * c.r;
            hit = { zone, nx, ny };
          }
        }
      }
      return hit;
    },

    /**
     * Camera-based trigger: how much each zone's patch of the camera image changed since the last call.
     * This is the "something entered the frame" trigger: it reacts to any object, not only hands.
     * Returns a Map of zone -> 0..1 change. Call it a few times a second, not every frame.
     */
    motion() {
      const W = 96, H = 54, out = new Map();
      const frame = Lab.grabFrame(W, H);
      if (!frame) { prevFrame = null; return out; }
      const cur = Lab.vision.toGray(frame.data, W, H);
      if (prevFrame) {
        for (const zone of this.list) {
          const cam = zone.pts.map(p => Lab.screenToCam(p[0], p[1]));
          let x0 = W, y0 = H, x1 = 0, y1 = 0;
          for (const c of cam) {
            x0 = Math.min(x0, c[0] * W); x1 = Math.max(x1, c[0] * W);
            y0 = Math.min(y0, c[1] * H); y1 = Math.max(y1, c[1] * H);
          }
          x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
          x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
          let sum = 0, n = 0;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { sum += Math.abs(cur[y * W + x] - prevFrame[y * W + x]); n++; }
          out.set(zone, n ? Math.min(1, sum / n / 40) : 0);
        }
      }
      prevFrame = cur;
      return out;
    }
  };

  zones.load();
  Lab.zones = zones;
})(window);

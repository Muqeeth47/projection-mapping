/**
 * LAB MATH: the pure maths and pixel helpers the lab is built on.
 * No browser needed, so Node can unit test them:  node tests/core.test.js
 *
 *   math     homography fit and inverse, convex hull, point in polygon, closest point on a segment
 *   vision   grey conversion, calibration dot finder, colour blob finder
 *
 * Load this before core/lab-core.js.
 */
(function (root) {
  'use strict';

  // =====================================================================
  // 1. MATH
  // =====================================================================

  /** Solve A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.concat([b[i]]));
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
      }
      if (Math.abs(M[pivot][col]) < 1e-12) return null;
      const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp;
      for (let r = col + 1; r < n; r++) {
        const f = M[r][col] / M[col][col];
        if (f === 0) continue;
        for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
      x[r] = s / M[r][r];
    }
    return x;
  }

  /**
   * Fit a homography H (3x3, row-major, H[8] = 1) so that dst ~ H * src.
   * Works with exactly 4 point pairs, and does a least-squares fit when given more,
   * which is what makes the 9-dot auto calibration tolerant of a noisy dot or two.
   */
  function fitHomography(src, dst) {
    if (src.length < 4 || src.length !== dst.length) return null;
    const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const Atb = new Array(8).fill(0);
    const addRow = (row, rhs) => {
      for (let i = 0; i < 8; i++) {
        if (row[i] === 0) continue;
        Atb[i] += row[i] * rhs;
        for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
      }
    };
    for (let k = 0; k < src.length; k++) {
      const x = src[k][0], y = src[k][1], u = dst[k][0], v = dst[k][1];
      addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
      addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
    }
    const h = solveLinear(AtA, Atb);
    return h ? h.concat([1]) : null;
  }

  function applyH(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  function invertH(H) {
    const [a, b, c, d, e, f, g, h, i] = H;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-14) return null;
    const inv = [
      A, -(b * i - c * h), b * f - c * e,
      B, a * i - c * g, -(a * f - c * d),
      C, -(a * h - b * g), a * e - b * d
    ].map(v => v / det);
    return inv.map(v => v / inv[8]);
  }

  /** Root-mean-square distance between H*src and dst. */
  function reprojectionError(H, src, dst) {
    let sum = 0;
    for (let k = 0; k < src.length; k++) {
      const p = applyH(H, src[k][0], src[k][1]);
      sum += (p[0] - dst[k][0]) ** 2 + (p[1] - dst[k][1]) ** 2;
    }
    return Math.sqrt(sum / src.length);
  }

  /** Convex hull (Andrew's monotone chain) of {x, y} points, counter-clockwise. */
  function hull(points) {
    const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [];
    for (const pt of p) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
      lower.push(pt);
    }
    const upper = [];
    for (let i = p.length - 1; i >= 0; i--) {
      const pt = p[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
      upper.push(pt);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Closest point on segment AB to P. Returns the point, the distance and the 0..1 position along AB. */
  function closestOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + dx * t, y = ay + dy * t;
    return { x, y, t, d: Math.hypot(px - x, py - y) };
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // =====================================================================
  // 2. VISION (works on plain pixel arrays, no camera needed)
  // =====================================================================

  /** RGBA bytes to a luminance array. */
  function toGray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    }
    return g;
  }

  /**
   * Find the one bright dot that appeared between two grayscale frames.
   * `base` is the wall with a black projection, `frame` is the wall with one white dot projected.
   * Returns the brightness-weighted centroid in normalized 0..1 camera coordinates, or null.
   */
  function findDot(base, frame, w, h) {
    let max = 0;
    const diff = new Float32Array(w * h);
    for (let i = 0; i < diff.length; i++) {
      const d = frame[i] - base[i];
      diff[i] = d;
      if (d > max) max = d;
    }
    if (max < 18) return null; // nothing got brighter: dot is outside the camera's view
    const thr = Math.max(12, max * 0.5);
    let sx = 0, sy = 0, sw = 0, count = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = diff[y * w + x];
        if (d >= thr) { sx += x * d; sy += y * d; sw += d; count++; }
      }
    }
    if (count < 3 || count > w * h * 0.2) return null; // too small to trust, or the whole room changed
    return { x: (sx / sw + 0.5) / w, y: (sy / sw + 0.5) / h, strength: max, count };
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return [h, max === 0 ? 0 : d / max, max];
  }

  /**
   * Connected-component blob finder.
   * `match(r, g, b)` decides which pixels belong; blobs smaller than `minArea` pixels are dropped.
   * Returns boxes and centroids in normalized 0..1 coordinates, biggest first.
   */
  function findBlobs(rgba, w, h, match, minArea) {
    const mask = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
      if (match(rgba[j], rgba[j + 1], rgba[j + 2])) mask[i] = 1;
    }
    const blobs = [];
    const stack = [];
    for (let start = 0; start < mask.length; start++) {
      if (mask[start] !== 1) continue;
      let area = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      stack.push(start);
      mask[start] = 2;
      while (stack.length) {
        const idx = stack.pop();
        const x = idx % w, y = (idx - x) / w;
        area++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && mask[idx - 1] === 1) { mask[idx - 1] = 2; stack.push(idx - 1); }
        if (x < w - 1 && mask[idx + 1] === 1) { mask[idx + 1] = 2; stack.push(idx + 1); }
        if (y > 0 && mask[idx - w] === 1) { mask[idx - w] = 2; stack.push(idx - w); }
        if (y < h - 1 && mask[idx + w] === 1) { mask[idx + w] = 2; stack.push(idx + w); }
      }
      if (area >= minArea) {
        blobs.push({
          x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h,
          cx: (sx / area + 0.5) / w, cy: (sy / area + 0.5) / h, area
        });
      }
    }
    return blobs.sort((a, b) => b.area - a.area);
  }

  const math = { solveLinear, fitHomography, applyH, invertH, reprojectionError, hull, pointInPoly, closestOnSegment, dist, lerp, clamp };
  const vision = { toGray, findDot, rgbToHsv, findBlobs };

  const api = { math, vision };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LabMath = api;
})(typeof window !== 'undefined' ? window : globalThis);

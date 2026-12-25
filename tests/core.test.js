/**
 * Tests for the pure math and vision helpers in core/lab-core.js.
 * Run with:  node tests/core.test.js
 * These cover the parts a projector setup depends on and that cannot be eyeballed:
 * the homography fit, the calibration dot finder and the sticky-note blob finder.
 */
const assert = require('assert');
const { math, vision } = require('../core/lab-core.js');

// --- homography: recover a known perspective warp from 9 noisy dots
const truth = [0.9, 0.12, 0.03, -0.08, 1.1, 0.02, 0.15, -0.1, 1];
const screen = [];
for (const y of [0.12, 0.5, 0.88]) for (const x of [0.12, 0.5, 0.88]) screen.push([x, y]);
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
const camera = screen.map(p => math.applyH(math.invertH(truth), p[0], p[1]).map(v => v + rand() * 0.002));
const H = math.fitHomography(camera, screen);
assert(H, 'fit returned a matrix');
assert(math.reprojectionError(H, camera, screen) < 0.003, 'nine-dot fit is within 0.3% of the picture');

// --- exactly four corners also works (manual calibration)
const idx = [0, 2, 8, 6];
const H4 = math.fitHomography(idx.map(i => camera[i]), idx.map(i => screen[i]));
const mid = math.applyH(H4, camera[4][0], camera[4][1]);
assert(Math.abs(mid[0] - 0.5) < 0.01 && Math.abs(mid[1] - 0.5) < 0.01, 'four-corner fit maps the centre correctly');

// --- inverse really is the inverse
const back = math.applyH(math.invertH(H), ...math.applyH(H, 0.3, 0.7));
assert(Math.abs(back[0] - 0.3) < 1e-9 && Math.abs(back[1] - 0.7) < 1e-9, 'invertH round-trips');

// --- degenerate input is refused rather than returning garbage
assert.strictEqual(math.fitHomography([[0, 0], [1, 1], [2, 2], [3, 3]], [[0, 0], [1, 0], [1, 1], [0, 1]]), null, 'collinear points are rejected');

// --- dot finder: one bright square on a dim wall
const w = 160, h = 90;
const base = new Float32Array(w * h).fill(30);
const lit = Float32Array.from(base);
for (let y = 38; y < 44; y++) for (let x = 100; x < 106; x++) lit[y * w + x] = 200;
const dot = vision.findDot(base, lit, w, h);
assert(dot && Math.abs(dot.x - 103 / w) < 0.01 && Math.abs(dot.y - 41 / h) < 0.01, 'dot centre found');
assert.strictEqual(vision.findDot(base, base, w, h), null, 'no dot when nothing changed');
const flood = Float32Array.from(base, v => v + 120);
assert.strictEqual(vision.findDot(base, flood, w, h), null, 'room lights switching on is not a dot');

// --- blob finder: one yellow note, plus specks that must be ignored
const img = new Uint8ClampedArray(w * h * 4);
for (let y = 10; y < 30; y++) for (let x = 20; x < 60; x++) { img[(y * w + x) * 4] = 250; img[(y * w + x) * 4 + 1] = 220; }
img[(70 * w + 140) * 4] = 250; img[(70 * w + 140) * 4 + 1] = 220; // a single stray pixel
const isYellow = (r, g, b) => { const [hue, s, v] = vision.rgbToHsv(r, g, b); return Math.abs(hue - 55) < 20 && s > 0.4 && v > 0.4; };
const blobs = vision.findBlobs(img, w, h, isYellow, 20);
assert.strictEqual(blobs.length, 1, 'one note found, speck dropped');
assert(Math.abs(blobs[0].x0 - 20 / w) < 1e-9 && Math.abs(blobs[0].x1 - 60 / w) < 1e-9, 'note box is right');

// --- geometry helpers
assert.strictEqual(math.hull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 2 }]).length, 4, 'hull drops the inner point');
assert(math.pointInPoly(1, 1, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]), 'point in square');
assert(Math.abs(math.closestOnSegment(1, 5, 0, 0, 2, 0).d - 5) < 1e-9, 'distance to segment');

console.log('core tests passed');

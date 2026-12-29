/**
 * Tests for the pure math and vision helpers in core/lab-math.js.
 * Run with:  node tests/core.test.js
 * These cover the parts a projector setup depends on and that cannot be eyeballed:
 * the homography fit, the calibration dot finder and the sticky-note blob finder.
 */
const assert = require('assert');
const { math, vision } = require('../core/lab-math.js');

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

// --- wiring: every project in the registry has its page and script, loaded the way the engine needs
const fs = require('fs'), path = require('path');
const rootDir = path.join(__dirname, '..');
global.window = {};
require('../core/projects.js');
const CORE = ['core/lab-math.js', 'core/lab-sound.js', 'core/lab-core.js', 'core/lab-fx.js'];
assert(window.LAB_PROJECTS.length >= 26, 'registry lists every project');
for (const proj of window.LAB_PROJECTS) {
  const pagePath = path.join(rootDir, proj.href);
  assert(fs.existsSync(pagePath), proj.href + ' exists');
  const html = fs.readFileSync(pagePath, 'utf8');
  const name = proj.href.replace('.html', '');
  assert(fs.existsSync(path.join(rootDir, 'modules', name + '.js')), 'modules/' + name + '.js exists');
  const order = CORE.concat(['modules/' + name + '.js']).map(src => html.indexOf('src="' + src + '"'));
  assert(order.every(i => i >= 0), proj.href + ' loads the four core scripts and its module');
  assert(order.every((v, i) => i === 0 || v > order[i - 1]), proj.href + ' loads them in order');
  assert(html.includes('data-lab'), proj.href + ' has the shared toolbar');
  assert(!/lucide@latest|@mediapipe\/hands\/|camera_utils/.test(html), proj.href + ' uses pinned libraries and no private camera');
  assert(window.LAB_GROUPS[proj.group], proj.href + ' has a known group');
}
// no module keeps a private tracker, camera or audio context
assert(fs.readFileSync(path.join(rootDir, 'wall-mapper.html'), 'utf8').includes('src="core/lab-plugs.js"'), 'Wall Mapper loads the plug helper');
for (const file of fs.readdirSync(path.join(rootDir, 'modules'))) {
  const src = fs.readFileSync(path.join(rootDir, 'modules', file), 'utf8');
  assert(!/new Hands\(|new Camera\(|getUserMedia|new \(?window\.AudioContext|new AudioContext/.test(src), file + ' goes through the shared engine');
}

// --- smart plugs: the address each kind of plug is called on
const plugs = require('../core/lab-plugs.js');
assert.strictEqual(plugs.urlFor({ kind: 'shelly1', host: '192.168.1.40' }, 'on'), 'http://192.168.1.40/relay/0?turn=on');
assert.strictEqual(plugs.urlFor({ kind: 'shelly1', host: 'http://192.168.1.40/' }, 'toggle'), 'http://192.168.1.40/relay/0?turn=toggle');
assert.strictEqual(plugs.urlFor({ kind: 'shelly2', host: 'plug.local:8080' }, 'off'), 'http://plug.local:8080/rpc/Switch.Set?id=0&on=false');
assert.strictEqual(plugs.urlFor({ kind: 'shelly2', host: '10.0.0.5' }, 'toggle'), 'http://10.0.0.5/rpc/Switch.Toggle?id=0');
assert.strictEqual(plugs.urlFor({ kind: 'tasmota', host: '10.0.0.6' }, 'on'), 'http://10.0.0.6/cm?cmnd=Power%20On');
assert.strictEqual(plugs.urlFor({ kind: 'custom', onUrl: 'http://hub.local/on', offUrl: 'http://hub.local/off' }, 'off'), 'http://hub.local/off');
assert.strictEqual(plugs.urlFor({ kind: 'custom', onUrl: 'javascript:alert(1)', offUrl: 'http://hub.local/off' }, 'on'), null, 'only web addresses are accepted');
assert.strictEqual(plugs.urlFor({ kind: 'shelly1', host: '' }, 'on'), null, 'no address, no call');
assert.strictEqual(plugs.isSetUp({ kind: 'custom', onUrl: 'http://a/on', offUrl: '' }), false, 'a custom plug needs both addresses');
assert.strictEqual(plugs.isSetUp({ kind: 'tasmota', host: '10.0.0.6' }), true);

// --- house style: none of the stock "AI template" tells in what ships
const stockHex = ('6366F1 8B5CF6 A855F7 3B82F6 06B6D4 EC4899 030712 09090B 0F172A 1E293B F8FAFC F9FAFB E2E8F0 475569 F59E0B FCD34D 1C1917 10B981 ' +
  'EF4444 F43F5E F97316 FBBF24 EAB308 22C55E 34D399 4F46E5 818CF8 F1F5F9 64748B 94A3B8 CBD5E1 334155 7C3AED 2563EB A78BFA C084FC F472B6 22D3EE 14B8A6 0EA5E9').split(' ');
const stockHexRe = new RegExp('#(' + stockHex.join('|') + ')\\b', 'i');
const stockFontRe = /\b(Inter|Geist|Roboto|Plus Jakarta Sans|Space Grotesk|JetBrains Mono|Space Mono)\b['",;]/;
const stockCssRe = /backdrop-filter:\s*blur|background-clip:\s*text|blur-3xl|ui-monospace|font-family:\s*monospace|textFont\('monospace'\)/;
const stockCopyRe = /supercharge|elevate|unlock|seamless|revolutioni[sz]e|next-gen|effortless|unleash|all-in-one|empower|tailored|say goodbye|trusted by|most popular|happy users|Acme|John Doe/i;
const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
const shipped = fs.readdirSync(rootDir).filter(f => f.endsWith('.html')).map(f => f)
  .concat(fs.readdirSync(path.join(rootDir, 'core')).map(f => 'core/' + f))
  .concat(fs.readdirSync(path.join(rootDir, 'modules')).map(f => 'modules/' + f));
for (const file of shipped) {
  const src = fs.readFileSync(path.join(rootDir, file), 'utf8');
  const hex = src.match(stockHexRe);
  assert(!hex, file + ' uses a stock framework colour ' + (hex && hex[0]));
  assert(!stockFontRe.test(src), file + ' uses a stock font');
  assert(!stockCssRe.test(src), file + ' uses blur, gradient text or a monospace fallback');
  assert(!emojiRe.test(src), file + ' has an emoji');
  if (file.endsWith('.html') || file === 'core/projects.js') {
    const word = src.replace(/<script[\s\S]*?<\/script>/g, '').match(stockCopyRe);
    assert(!word, file + ' has template copy: ' + (word && word[0]));
  }
}

console.log('core tests passed');

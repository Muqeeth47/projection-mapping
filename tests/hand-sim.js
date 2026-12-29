/**
 * HAND SIM: drive a module with made-up camera hands, for testing without a camera.
 *
 * The mouse fallback only ever gives one hand, never a fist, and is skipped by swipe
 * gestures. This tool feeds the engine the same thing MediaPipe would: 21 landmarks per hand
 * in camera coordinates. Everything after that point is the real code path: mapping,
 * smoothing, hand matching, pinch and fist detection, velocity.
 *
 * It also takes over the clock, so a "frame" is always 1/60 s no matter how fast the test
 * loop really runs. Without that, speeds (and so swipes and slaps) would be meaningless.
 *
 * Use it from the browser console on any module page:
 *
 *   const s = document.createElement('script'); s.src = 'tests/hand-sim.js'; document.head.appendChild(s);
 *   HandSim.start();
 *   HandSim.run(60, i => [{ x: 0.3 + i * 0.005, y: 0.5, pose: 'open' }, { x: 0.7, y: 0.5, pose: 'fist' }]);
 *   HandSim.stop();
 *
 * x and y are where the palm should be on screen, as fractions; pose is open, fist, pinch or
 * point; size is the palm length as a fraction of the screen height (default 0.11).
 *
 * Two settings make it behave like a real tracker instead of a perfect one:
 *   HandSim.rate = 25     the tracker reports 25 times a second while the page draws 60
 *   HandSim.jitter = 3    every landmark wobbles by up to 3 pixels on each report
 */
(function (root) {
  'use strict';

  // One right hand, fingers up, in units of palm length (wrist to middle knuckle). Wrist at 0,0.
  const MCP = { thumb: [-0.3, -0.15], index: [-0.3, -0.95], middle: [0, -1], ring: [0.25, -0.93], pinky: [0.45, -0.8] };
  const STRAIGHT = {
    thumb: [[-0.55, -0.35], [-0.7, -0.55], [-0.82, -0.75]],
    index: [[-0.33, -1.35], [-0.35, -1.62], [-0.36, -1.85]],
    middle: [[0, -1.45], [0, -1.75], [0, -2]],
    ring: [[0.27, -1.33], [0.28, -1.6], [0.29, -1.8]],
    pinky: [[0.5, -1.1], [0.53, -1.3], [0.55, -1.47]]
  };
  const curl = m => [[m[0], m[1] - 0.3], [m[0] + 0.02, m[1] - 0.08], [m[0] + 0.02, m[1] + 0.14]];
  const FINGERS = ['index', 'middle', 'ring', 'pinky'];

  function shape(pose) {
    const f = {};
    for (const name of FINGERS) f[name] = pose === 'fist' || (pose === 'point' && name !== 'index') ? curl(MCP[name]) : STRAIGHT[name];
    f.thumb = pose === 'fist' || pose === 'point' ? [[-0.5, -0.3], [-0.65, -0.38], [-0.76, -0.42]] : STRAIGHT.thumb;
    if (pose === 'pinch') {
      // thumb tip and index tip meet in front of the palm
      f.thumb = [[-0.55, -0.4], [-0.6, -0.75], [-0.52, -1.08]];
      f.index = [[-0.42, -1.3], [-0.5, -1.25], [-0.5, -1.1]];
    }
    const pts = [[0, 0], MCP.thumb, ...f.thumb];
    for (const name of FINGERS) pts.push(MCP[name], ...f[name]);
    return pts;
  }

  // the palm centre the engine computes is the mean of points 0, 5, 9, 13, 17
  const PALM = [0, 5, 9, 13, 17].map(i => shape('open')[i]).reduce((a, p) => [a[0] + p[0] / 5, a[1] + p[1] / 5], [0, 0]);

  let clock = 0, realNow = null, running = false;

  const HandSim = {
    frames: 0,
    errors: [],
    rate: 60,          // tracker reports per second
    jitter: 0,         // landmark noise, in screen pixels
    _due: 0,

    start() {
      if (running) return;
      running = true;
      realNow = root.performance.now.bind(root.performance);
      clock = realNow();
      root.performance.now = () => clock;
      if (root.noLoop) root.noLoop();
    },

    stop() {
      if (!running) return;
      running = false;
      root.performance.now = realNow;
      root.Lab.track.raw = [];
      if (root.loop) root.loop();
    },

    /** Landmarks for one hand, in the camera coordinates the tracker would report. */
    landmarks(h) {
      const W = root.innerWidth, H = root.innerHeight, size = (h.size || 0.11) * H, turn = h.turn || 0;
      const c = Math.cos(turn), s = Math.sin(turn);
      return shape(h.pose || 'open').map(p => {
        const lx = (p[0] - PALM[0]) * (h.left ? -1 : 1), ly = p[1] - PALM[1];
        const j = this.jitter;
        const sx = h.x * W + (lx * c - ly * s) * size + (Math.random() * 2 - 1) * j, sy = h.y * H + (lx * s + ly * c) * size + (Math.random() * 2 - 1) * j;
        const cam = root.Lab.screenToCam(sx / W, sy / H);
        return { x: cam[0], y: cam[1], z: 0 };
      });
    },

    /** Show these hands to the engine for one frame, then draw it. */
    frame(hands) {
      clock += 1000 / 60;
      const Lab = root.Lab;
      this._due += this.rate / 60;
      if (this._due >= 1) {                                 // the tracker has a new reading
        this._due -= Math.floor(this._due);
        Lab.track.raw = (hands || []).map(h => this.landmarks(h));
        Lab.track.lastResultAt = clock;
      }
      Lab.track.state = 'live';
      Lab.pointer.x = -1;                                   // no mouse: only the made-up hands
      root.deltaTime = 1000 / 60;
      try { root.draw(); } catch (e) { this.errors.push(String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); throw e; }
      this.frames++;
    },

    /** Run n frames. hands(i) returns the hands for frame i. */
    run(n, hands) {
      for (let i = 0; i < n; i++) this.frame(typeof hands === 'function' ? hands(i, n) : hands);
    },

    /**
     * A general workout that every module should survive: one hand, two hands, fist, pinch,
     * fast swipes both ways, hands leaving, pointing. Returns what the engine made of it.
     */
    workout() {
      const seen = { maxHands: 0, fist: false, pinch: false, open: false, fastest: 0, nan: false, error: null };
      const note = () => {
        const hs = root.Lab.hands;
        seen.maxHands = Math.max(seen.maxHands, hs.length);
        for (const h of hs) {
          if (h.mouse) continue;
          seen.fist = seen.fist || h.fist; seen.pinch = seen.pinch || h.pinch; seen.open = seen.open || h.open;
          seen.fastest = Math.max(seen.fastest, Math.round(h.speed));
          if (!isFinite(h.palm.x + h.palm.y + h.vel.x + h.vel.y + h.size)) seen.nan = true;
        }
      };
      const go = (n, hands) => { for (let i = 0; i < n; i++) { this.frame(hands(i, n)); note(); } };
      const circle = (i, cx, cy, r, w) => ({ x: cx + Math.cos(i * w) * r, y: cy + Math.sin(i * w) * r });
      try {
        go(90, i => [{ ...circle(i, 0.4, 0.5, 0.12, 0.06), pose: 'open' }]);
        go(60, i => [{ ...circle(i, 0.32, 0.5, 0.1, 0.06), pose: 'open' }, { ...circle(i, 0.7, 0.5, 0.1, -0.05), pose: 'open', left: true }]);
        go(50, i => [{ ...circle(i, 0.32, 0.5, 0.1, 0.06), pose: 'fist' }, { ...circle(i, 0.7, 0.45, 0.08, -0.05), pose: 'pinch', left: true }]);
        go(14, (i, n) => [{ x: 0.15 + 0.7 * i / n, y: 0.5, pose: 'open' }]);                 // swipe right
        go(10, () => [{ x: 0.85, y: 0.5, pose: 'open' }]);
        go(14, (i, n) => [{ x: 0.85 - 0.7 * i / n, y: 0.5, pose: 'open' }]);                 // swipe left
        go(10, () => [{ x: 0.5, y: 0.8, pose: 'open' }]);
        go(12, (i, n) => [{ x: 0.5, y: 0.8 - 0.6 * i / n, pose: 'open' }]);                  // swipe up
        go(12, (i, n) => [{ x: 0.5, y: 0.2 + 0.6 * i / n, pose: 'open' }]);                  // swipe down
        go(40, () => []);                                                                    // nobody there
        go(60, (i, n) => [{ x: 0.3 + 0.4 * i / n, y: 0.45 + 0.1 * Math.sin(i * 0.2), pose: 'point' }]);
        go(30, i => [{ x: 0.5, y: 0.5, pose: i > 8 && i < 22 ? 'pinch' : 'open' }]);
        go(20, i => [{ x: 0.5 + (i % 4 < 2 ? 0.07 : -0.07), y: 0.5, pose: 'fist' }]);         // a shake
        go(20, () => []);
      } catch (e) { seen.error = this.errors[this.errors.length - 1]; }
      return seen;
    }
  };

  root.HandSim = HandSim;
})(window);

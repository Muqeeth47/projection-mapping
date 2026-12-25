/**
 * LAB CORE: the shared engine for Hand Play Lab modules.
 *
 * What it does, in the order data flows through it:
 *   1. CAMERA     getUserMedia with a device picker (webcam, USB camera, phone-as-webcam)
 *   2. TRACKING   MediaPipe Hands turns each video frame into 21 landmarks per hand
 *   3. MAPPING    camera coordinates become screen coordinates, either mirrored
 *                 (webcam facing you) or through a homography (camera facing a projected wall)
 *   4. GESTURES   pinch, fist, open hand, velocity, with stable hand ids across frames
 *   5. FALLBACK   the mouse stands in as a hand when no camera is available
 *
 * A module only needs:  Lab.start();  then every frame  Lab.update(width, height);  and read Lab.hands.
 *
 * The pure math and vision helpers are also exported for Node so they can be unit tested.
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

  // Node (tests) stops here: everything below needs a browser.
  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { math, vision };
    return;
  }

  // =====================================================================
  // 3. SETTINGS (shared by every module through localStorage)
  // =====================================================================

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  };

  // mode 'mirror'    = webcam faces you, picture is flipped like a mirror
  // mode 'projector' = camera faces the wall, picture is warped by the saved calibration
  // source 'device' = a camera plugged into this computer, 'phone' = a phone streaming over WebRTC
  const settings = Object.assign({ mode: 'mirror', cameraId: '', muted: false, source: 'device', phoneRoom: '' }, store.get('lab.settings', {}));
  let calib = store.get('lab.calib', null);
  if (calib && (!Array.isArray(calib.H) || calib.H.length !== 9)) calib = null;

  function saveSettings() { store.set('lab.settings', settings); }

  function setCalibration(H, meta) {
    calib = H ? Object.assign({ H, at: Date.now() }, meta || {}) : null;
    store.set('lab.calib', calib);
    if (H) { settings.mode = 'projector'; saveSettings(); }
    refreshPanel();
  }

  function setMode(mode) {
    settings.mode = mode === 'projector' ? 'projector' : 'mirror';
    saveSettings();
    refreshPanel();
  }

  /** Normalized camera point (0..1) to normalized screen point (0..1). */
  function camToScreen(nx, ny) {
    if (settings.mode === 'projector') {
      return calib ? applyH(calib.H, nx, ny) : [nx, ny];
    }
    return [1 - nx, ny];
  }

  /** The reverse: where on the camera image a screen point is. Used to watch a wall region for movement. */
  let inverseFor = null, inverseH = null;
  function screenToCam(nx, ny) {
    if (settings.mode === 'projector') {
      if (!calib) return [nx, ny];
      if (inverseFor !== calib.H) { inverseFor = calib.H; inverseH = invertH(calib.H); }
      return inverseH ? applyH(inverseH, nx, ny) : [nx, ny];
    }
    return [1 - nx, ny];
  }

  // =====================================================================
  // 4. CAMERA
  // =====================================================================

  const cam = { video: null, stream: null, state: 'idle', error: '', devices: [], label: '' };

  function describeCameraError(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission is blocked. Allow it from the address bar, then retry.';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera found. Plug one in, then retry.';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'Another app is using the camera. Close it, then retry.';
    return 'The camera did not start (' + (name || 'unknown error') + ').';
  }

  function ensureVideo() {
    if (cam.video) return cam.video;
    const v = document.createElement('video');
    v.setAttribute('playsinline', '');
    v.muted = true;
    v.autoplay = true;
    v.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(v);
    cam.video = v;
    return v;
  }

  async function listCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    cam.devices = all.filter(d => d.kind === 'videoinput');
    return cam.devices;
  }

  function stopCamera() {
    if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
    cam.stream = null;
    cam.state = 'idle';
  }

  /** Ask for a camera. Pass a deviceId to pick a specific one; omit it to reuse the saved choice. */
  async function startCamera(deviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cam.state = 'error';
      cam.error = 'Browsers only share the camera on https or localhost. Open this page from one of those.';
      refreshPanel();
      return false;
    }
    const wanted = deviceId !== undefined ? deviceId : settings.cameraId;
    stopCamera();
    cam.state = 'starting';
    cam.error = '';
    refreshPanel();

    const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    const attempts = wanted ? [Object.assign({ deviceId: { exact: wanted } }, base), base] : [base];
    let lastErr = null;
    for (const video of attempts) {
      try {
        cam.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        // A saved camera that was unplugged throws OverconstrainedError: fall through to any camera.
        if (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError') break;
      }
    }
    if (lastErr) {
      cam.state = 'error';
      cam.error = describeCameraError(lastErr);
      refreshPanel();
      return false;
    }

    const trackInfo = cam.stream.getVideoTracks()[0];
    const used = trackInfo.getSettings ? trackInfo.getSettings() : {};
    settings.cameraId = used.deviceId || wanted || '';
    settings.source = 'device';
    saveSettings();
    await adoptStream(cam.stream, trackInfo.label || 'Camera');
    await listCameras(); // labels are only readable once permission is granted
    refreshPanel();
    return true;
  }

  /** Make any MediaStream (local camera or a phone's WebRTC stream) the lab's camera. */
  async function adoptStream(stream, label) {
    cam.stream = stream;
    const v = ensureVideo();
    v.srcObject = stream;
    try { await v.play(); } catch (e) {}
    cam.label = label;
    cam.state = 'live';
    cam.error = '';
    const t = stream.getVideoTracks()[0];
    if (t) t.addEventListener('ended', () => {
      if (cam.stream !== stream) return;
      cam.state = 'error';
      cam.error = label + ' was disconnected.';
      refreshPanel();
    });
    refreshPanel();
  }

  // ---------------------------------------------------------------------
  // PHONE CAMERA over WebRTC.
  // Uses two open source libraries, loaded only when you pick the phone:
  //   PeerJS (MIT)            WebRTC connection + its free public signalling server
  //   qrcode-generator (MIT)  draws the QR code the phone scans
  // The laptop waits in a "room" named by a random code. The phone opens phone.html
  // with that code and calls in with its camera. Video then flows phone -> laptop
  // directly (peer to peer); only the room code passes through the signalling server.
  // ---------------------------------------------------------------------

  const phone = { peer: null, state: 'off', error: '', retry: 0 };
  const PEER_PREFIX = 'handplaylab-';

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector('script[src="' + src + '"]')) return resolve();
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => reject(new Error('Could not load ' + src));
      document.head.appendChild(el);
    });
  }

  function newRoomCode() {
    const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes such as O/0 or I/1
    let code = '';
    const rnd = new Uint32Array(6);
    crypto.getRandomValues(rnd);
    for (const n of rnd) code += letters[n % letters.length];
    return code;
  }

  function phoneUrl() {
    return new URL('phone.html?room=' + settings.phoneRoom, location.href).href;
  }

  function stopPhoneLink() {
    if (phone.peer) { try { phone.peer.destroy(); } catch (e) {} }
    phone.peer = null;
    phone.state = 'off';
  }

  async function startPhoneLink() {
    stopCamera();
    settings.source = 'phone';
    if (!settings.phoneRoom) settings.phoneRoom = newRoomCode();
    saveSettings();
    phone.state = 'waiting';
    phone.error = '';
    refreshPanel();
    try {
      await Promise.all([
        loadScript('https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'),
        loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js')
      ]);
    } catch (e) {
      phone.state = 'error';
      phone.error = 'Could not load the phone link. Check your connection.';
      refreshPanel();
      return;
    }
    openRoom(0);
  }

  function openRoom(attempt) {
    if (settings.source !== 'phone') return;
    if (phone.peer) { try { phone.peer.destroy(); } catch (e) {} }
    const peer = new root.Peer(PEER_PREFIX + settings.phoneRoom);
    phone.peer = peer;
    peer.on('call', call => {
      call.answer(); // we only receive video, we send nothing back
      call.on('stream', stream => {
        phone.state = 'live';
        adoptStream(stream, 'Phone camera');
      });
      const dropped = () => {
        if (phone.peer !== peer) return;
        phone.state = 'waiting';
        cam.state = 'idle';
        refreshPanel();
      };
      call.on('close', dropped);
      call.on('error', dropped);
    });
    peer.on('disconnected', () => { if (phone.peer === peer && !peer.destroyed) peer.reconnect(); });
    peer.on('error', err => {
      if (phone.peer !== peer) return;
      // Moving between lab pages reopens the same room; the server may need a moment to free the name.
      if (err.type === 'unavailable-id' && attempt < 8) {
        setTimeout(() => openRoom(attempt + 1), 1200);
        return;
      }
      if (err.type === 'peer-unavailable') return;
      phone.state = 'error';
      phone.error = 'The phone link failed (' + err.type + ').';
      refreshPanel();
    });
    refreshPanel();
  }

  let grabCanvas = null;
  /** Current camera frame, scaled to w x h, as ImageData (not mirrored). Null until the camera is live. */
  function grabFrame(w, h) {
    const v = cam.video;
    if (!v || cam.state !== 'live' || v.readyState < 2) return null;
    if (!grabCanvas) grabCanvas = document.createElement('canvas');
    if (grabCanvas.width !== w || grabCanvas.height !== h) { grabCanvas.width = w; grabCanvas.height = h; }
    const ctx = grabCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  }

  // =====================================================================
  // 5. HAND TRACKING
  // =====================================================================

  const track = { model: null, state: 'idle', raw: [], busy: false, lastTime: -1, fps: 0, lastResultAt: 0 };

  function startTracking(maxHands) {
    if (track.model) return;
    if (typeof root.Hands === 'undefined') {
      track.state = 'unavailable'; // MediaPipe script did not load (offline?)
      return;
    }
    track.model = new root.Hands({ locateFile: f => 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/' + f });
    track.model.setOptions({
      maxNumHands: maxHands || 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.55,
      minTrackingConfidence: 0.5
    });
    track.model.onResults(res => {
      track.raw = res.multiHandLandmarks || [];
      const now = performance.now();
      if (track.lastResultAt) track.fps = lerp(track.fps, 1000 / Math.max(1, now - track.lastResultAt), 0.1);
      track.lastResultAt = now;
      track.state = 'live';
    });
    track.state = 'loading';
    requestAnimationFrame(pump);
  }

  // Feed the model one video frame at a time. A frame is skipped while the previous one is still
  // being processed, so a slow laptop drops tracking rate instead of building up lag.
  async function pump() {
    const v = cam.video;
    if (track.model && v && cam.state === 'live' && v.readyState >= 2 && !track.busy && v.currentTime !== track.lastTime) {
      track.busy = true;
      track.lastTime = v.currentTime;
      try { await track.model.send({ image: v }); } catch (e) { track.state = 'error'; }
      track.busy = false;
    }
    requestAnimationFrame(pump);
  }

  // =====================================================================
  // 6. HANDS: landmarks in screen pixels, plus gestures
  // =====================================================================

  const SMOOTH = 0.6;          // 1 = raw landmarks, lower = smoother but laggier
  const PINCH_ON = 0.3;        // thumb-to-index distance, as a fraction of hand size, to start a pinch
  const PINCH_OFF = 0.5;       // has to open this far to end it (hysteresis stops flicker)
  const FINGERS = [[8, 6], [12, 10], [16, 14], [20, 18]]; // [tip, middle joint]

  let prevHands = [];
  let nextId = 1;
  let lastUpdate = 0;
  const pointer = { x: -1, y: -1, down: false, movedAt: 0 };

  function centroid(pts, ids) {
    let x = 0, y = 0;
    for (const i of ids) { x += pts[i].x; y += pts[i].y; }
    return { x: x / ids.length, y: y / ids.length };
  }

  function buildHand(pts, prev, dt, isMouse) {
    if (prev && !isMouse) {
      for (let i = 0; i < pts.length; i++) {
        pts[i].x = lerp(prev.pts[i].x, pts[i].x, SMOOTH);
        pts[i].y = lerp(prev.pts[i].y, pts[i].y, SMOOTH);
      }
    }
    const palm = centroid(pts, [0, 5, 9, 13, 17]);
    const size = Math.max(8, dist(pts[0], pts[9]));
    const pinchRatio = dist(pts[4], pts[8]) / size;
    const wasPinch = prev ? prev.pinch : false;
    const pinch = isMouse ? pointer.down : (wasPinch ? pinchRatio < PINCH_OFF : pinchRatio < PINCH_ON);

    // A finger counts as extended when its tip is clearly further from the wrist than its middle joint.
    let extended = 0;
    if (isMouse) extended = pointer.down ? 2 : 4;
    else for (const [tip, pip] of FINGERS) if (dist(pts[tip], pts[0]) > dist(pts[pip], pts[0]) * 1.12) extended++;

    let vx = 0, vy = 0;
    if (prev) {
      vx = lerp(prev.vel.x, (palm.x - prev.palm.x) / dt, 0.4);
      vy = lerp(prev.vel.y, (palm.y - prev.palm.y) / dt, 0.4);
    }
    let cachedHull = null;
    return {
      id: prev ? prev.id : nextId++,
      mouse: !!isMouse,
      pts, palm, size,
      index: pts[8],
      pinch,
      pinchStart: pinch && !wasPinch,
      pinchEnd: !pinch && wasPinch,
      pinchPoint: { x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 },
      extended,
      open: extended >= 3 && !pinch,
      fist: extended === 0 && !pinch,
      vel: { x: vx, y: vy },
      speed: Math.hypot(vx, vy),
      age: prev ? prev.age + 1 : 0,
      get hull() { return cachedHull || (cachedHull = hull(pts)); }
    };
  }

  /** A hand-shaped ring of 21 points around the mouse, so silhouette-based modules still work. */
  function mousePoints() {
    const pts = [];
    const r = 34;
    for (let i = 0; i < 21; i++) {
      const a = Math.PI / 2 + (i / 21) * Math.PI * 2;
      pts.push({ x: pointer.x + Math.cos(a) * r, y: pointer.y + Math.sin(a) * r * 1.15 });
    }
    pts[9] = { x: pointer.x, y: pointer.y - r * 0.9 };
    if (pointer.down) { pts[4] = { x: pointer.x, y: pointer.y }; pts[8] = { x: pointer.x, y: pointer.y }; }
    return pts;
  }

  /**
   * Call once per frame with the canvas size. Fills Lab.hands.
   * Hands keep the same id while they stay in view, so modules can hang state off hand.id.
   */
  function update(w, h) {
    const now = performance.now();
    const dt = clamp((now - lastUpdate) / 1000, 0.001, 0.1);
    lastUpdate = now;

    const next = [];
    const claimed = new Set();
    const stale = now - track.lastResultAt > 600; // camera stalled: do not freeze ghost hands on screen
    const raw = stale ? [] : track.raw;

    for (const lm of raw) {
      const pts = lm.map(p => { const s = camToScreen(p.x, p.y); return { x: s[0] * w, y: s[1] * h }; });
      const palm = centroid(pts, [0, 5, 9, 13, 17]);
      // MediaPipe may swap the order of hands between frames, so match by position instead of index.
      let best = null, bestD = Infinity;
      for (const ph of prevHands) {
        if (ph.mouse || claimed.has(ph.id)) continue;
        const d = dist(ph.palm, palm);
        if (d < bestD) { bestD = d; best = ph; }
      }
      if (best && bestD < 0.3 * Math.max(w, h)) claimed.add(best.id); else best = null;
      next.push(buildHand(pts, best, dt, false));
    }

    // Mouse fallback: only when the camera sees no hands and the pointer was used recently.
    if (next.length === 0 && pointer.x >= 0 && (pointer.down || now - pointer.movedAt < 4000)) {
      const prev = prevHands.find(ph => ph.mouse) || null;
      next.push(buildHand(mousePoints(), prev, dt, true));
    }

    prevHands = next;
    Lab.hands = next;
    return next;
  }

  function bindPointer() {
    const onCanvas = e => e.target && e.target.tagName === 'CANVAS';
    window.addEventListener('pointermove', e => {
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.movedAt = performance.now();
    });
    window.addEventListener('pointerdown', e => {
      sound.unlock();
      if (!onCanvas(e)) return;
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.down = true; pointer.movedAt = performance.now();
    });
    window.addEventListener('pointerup', () => { pointer.down = false; });
    window.addEventListener('pointercancel', () => { pointer.down = false; });
    document.addEventListener('pointerleave', () => { pointer.down = false; });
  }

  /** Light-touch hand markers. Kept small on purpose: on a projector, anything drawn lands on your hand. */
  function drawHands(ctx, color) {
    ctx.save();
    for (const hnd of Lab.hands) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = color || 'rgba(255,255,255,0.75)';
      ctx.fillStyle = color || 'rgba(255,255,255,0.9)';
      const p = hnd.pinch ? hnd.pinchPoint : hnd.palm;
      const r = hnd.pinch ? 9 : (hnd.fist ? 16 : 22);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      if (hnd.pinch) ctx.fill(); else ctx.stroke();
    }
    ctx.restore();
  }

  // =====================================================================
  // 7. SOUND (tiny Web Audio synth, no sample files)
  // =====================================================================

  const sound = {
    ctx: null,
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    get ready() { return !!this.ctx && this.ctx.state === 'running' && !settings.muted; },
    /** A single note. `slideTo` bends the pitch over the note's length. */
    tone(freq, dur, type, vol, slideTo) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol || 0.1, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    },
    _noiseBuffer: null,
    _noise() {
      if (!this._noiseBuffer) {
        const len = this.ctx.sampleRate;
        this._noiseBuffer = this.ctx.createBuffer(1, len, len);
        const d = this._noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      return this._noiseBuffer;
    },
    /** A burst of filtered noise: splashes, thuds, pops. */
    noise(dur, vol, freq, q) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq || 1200;
      filter.Q.value = q || 0.8;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol || 0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.02);
    },
    /** A continuous hiss whose loudness you set every frame (pouring sand, wind). */
    hiss(freq) {
      const self = this;
      let gain = null;
      return {
        level(v) {
          if (!self.ready) { if (gain) gain.gain.value = 0; return; }
          if (!gain) {
            const src = self.ctx.createBufferSource();
            src.buffer = self._noise();
            src.loop = true;
            const filter = self.ctx.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = freq || 3000;
            gain = self.ctx.createGain();
            gain.gain.value = 0;
            src.connect(filter).connect(gain).connect(self.ctx.destination);
            src.start();
          }
          gain.gain.setTargetAtTime(clamp(v, 0, 0.3), self.ctx.currentTime, 0.08);
        }
      };
    }
  };

  // =====================================================================
  // 8. PAGE CHROME: camera panel, fullscreen, hide controls
  // =====================================================================

  const ui = { panel: null, toolbar: null, preview: null, hidden: false };

  function icon(name) { return '<i data-lucide="' + name + '" class="lucide-icon"></i>'; }
  function paintIcons() { if (root.lucide) root.lucide.createIcons(); }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  }

  function toggleChrome(force) {
    ui.hidden = force !== undefined ? force : !ui.hidden;
    document.body.classList.toggle('lab-clean', ui.hidden);
  }

  function toggleMute() {
    settings.muted = !settings.muted;
    saveSettings();
    const btn = document.getElementById('lab-mute');
    if (btn) { btn.innerHTML = icon(settings.muted ? 'volume-x' : 'volume-2'); paintIcons(); }
  }

  function statusText() {
    if (settings.source === 'phone' && cam.state !== 'live') {
      return phone.state === 'error' ? phone.error : 'Waiting for your phone. Scan the code below with it.';
    }
    if (cam.state === 'error') return cam.error;
    if (cam.state === 'starting') return 'Starting the camera…';
    if (cam.state === 'idle') return 'Camera is off. The mouse works too: move to hover, hold to pinch.';
    if (track.state === 'unavailable') return 'Hand tracking could not load. Check your connection.';
    if (track.state === 'loading') return 'Camera is on. Loading the hand tracker…';
    const n = track.raw.length;
    return n ? (n === 1 ? '1 hand in view' : n + ' hands in view') : 'Camera is on. Show it a hand.';
  }

  function ago(ts) {
    const mins = Math.round((Date.now() - ts) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    const hrs = Math.round(mins / 60);
    return hrs < 24 ? hrs + ' h ago' : Math.round(hrs / 24) + ' d ago';
  }

  function refreshPanel() {
    if (!ui.panel) return;
    const sel = ui.panel.querySelector('#lab-cam-select');
    const options = cam.devices.map((d, i) =>
      '<option value="' + d.deviceId + '"' + (d.deviceId === settings.cameraId ? ' selected' : '') + '>' +
      (d.label || 'Camera ' + (i + 1)).replace(/</g, '&lt;') + '</option>').join('');
    const all = (options || '<option value="">Default camera</option>') +
      '<option value="__phone__"' + (settings.source === 'phone' ? ' selected' : '') + '>Phone camera (wireless)</option>';
    if (sel.dataset.sig !== all) { sel.innerHTML = all; sel.dataset.sig = all; }
    const pair = ui.panel.querySelector('#lab-pair');
    pair.hidden = settings.source !== 'phone';
    if (!pair.hidden && pair.dataset.room !== settings.phoneRoom + (root.qrcode ? '1' : '0')) {
      pair.dataset.room = settings.phoneRoom + (root.qrcode ? '1' : '0');
      const url = phoneUrl();
      let qr = '';
      if (root.qrcode) {
        const q = root.qrcode(0, 'M');
        q.addData(url);
        q.make();
        qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      }
      const local = /^(localhost|127\.|\[::1\])/.test(location.hostname) || location.protocol === 'file:';
      pair.innerHTML = '<div class="lab-qr">' + qr + '</div>' +
        '<p class="lab-note">Scan with your phone, or open <b>phone.html</b> on it and type the code <b class="lab-code">' +
        settings.phoneRoom + '</b>.</p>' +
        (local ? '<p class="lab-note lab-warn">Your phone cannot open “localhost”. Use the https address of your deployed site on both devices.</p>' : '');
    }
    ui.panel.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === settings.mode));
    ui.panel.querySelector('#lab-calib-note').textContent =
      settings.mode !== 'projector' ? 'Your picture is flipped like a mirror.'
        : calib ? 'Using the calibration saved ' + ago(calib.at) + '.'
        : 'Not calibrated yet, so hands will not line up with the wall.';
    ui.panel.querySelector('#lab-retry').hidden = cam.state === 'live' || cam.state === 'starting' || settings.source === 'phone';
    if (ui.preview && cam.stream && ui.preview.srcObject !== cam.stream) ui.preview.srcObject = cam.stream;
    if (ui.preview) ui.preview.style.transform = settings.mode === 'mirror' ? 'scaleX(-1)' : 'none';
  }

  function mountChrome() {
    const bar = document.querySelector('.top-toolbar[data-lab]');
    if (!bar) return;
    ui.toolbar = bar;
    const group = document.createElement('div');
    group.className = 'tool-group';
    group.innerHTML =
      '<span class="divider"></span>' +
      '<button class="tool-btn" id="lab-cam" title="Camera and projector" aria-expanded="false">' + icon('camera') + '<span>Camera</span></button>' +
      '<button class="tool-btn icon-only" id="lab-mute" title="Sound (M)" aria-label="Toggle sound">' + icon(settings.muted ? 'volume-x' : 'volume-2') + '</button>' +
      '<button class="tool-btn icon-only" id="lab-fs" title="Fullscreen (F)" aria-label="Fullscreen">' + icon('maximize') + '</button>' +
      '<button class="tool-btn icon-only" id="lab-hide" title="Hide controls (H)" aria-label="Hide controls">' + icon('eye-off') + '</button>' +
      '<a class="tool-btn icon-only" href="index.html" title="All projects" aria-label="All projects">' + icon('layout-grid') + '</a>';
    bar.appendChild(group);

    const panel = document.createElement('div');
    panel.className = 'lab-panel';
    panel.hidden = true;
    panel.innerHTML =
      '<video class="lab-preview" playsinline muted autoplay></video>' +
      '<p class="lab-status" id="lab-status" role="status"></p>' +
      '<button class="lab-btn" id="lab-retry" hidden>Retry camera</button>' +
      '<label class="lab-label" for="lab-cam-select">Camera</label>' +
      '<select class="lab-select" id="lab-cam-select"></select>' +
      '<div id="lab-pair" hidden></div>' +
      '<span class="lab-label" id="lab-mode-label">The camera points at</span>' +
      '<div class="lab-seg" role="group" aria-labelledby="lab-mode-label">' +
        '<button data-mode="mirror">Me</button><button data-mode="projector">The wall</button>' +
      '</div>' +
      '<p class="lab-note" id="lab-calib-note"></p>' +
      '<a class="lab-btn lab-btn-primary" href="projector-setup.html">Calibrate the projector</a>';
    document.body.appendChild(panel);
    ui.panel = panel;
    ui.preview = panel.querySelector('.lab-preview');

    const camBtn = document.getElementById('lab-cam');
    camBtn.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      camBtn.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) { listCameras().then(refreshPanel); refreshPanel(); }
    });
    document.getElementById('lab-mute').addEventListener('click', toggleMute);
    document.getElementById('lab-fs').addEventListener('click', toggleFullscreen);
    document.getElementById('lab-hide').addEventListener('click', () => toggleChrome());
    panel.querySelector('#lab-retry').addEventListener('click', () => startCamera());
    panel.querySelector('#lab-cam-select').addEventListener('change', e => {
      if (e.target.value === '__phone__') startPhoneLink();
      else { stopPhoneLink(); startCamera(e.target.value); }
    });
    panel.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

    setInterval(() => {
      const text = statusText();
      const el = document.getElementById('lab-status');
      if (el && el.textContent !== text) el.textContent = text;
      const badge = document.getElementById('lab-cam-status');
      if (badge) {
        const short = cam.state === 'live' ? '' : cam.state === 'error' ? 'Camera problem: open Camera' : settings.source === 'phone' ? 'Waiting for your phone: open Camera' : 'No camera yet, mouse works';
        if (badge.textContent !== short) badge.textContent = short;
      }
      camBtn.classList.toggle('warn', cam.state === 'error');
    }, 400);

    // With the controls hidden, any key or a tap in the top corner brings them back.
    window.addEventListener('keydown', e => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      sound.unlock();
      const k = e.key.toLowerCase();
      if (k === 'f') toggleFullscreen();
      else if (k === 'h') toggleChrome();
      else if (k === 'm') toggleMute();
      else if (k === 'escape' && ui.hidden) toggleChrome(false);
    });
    paintIcons();
    refreshPanel();
  }

  // =====================================================================
  // 9. PUBLIC API
  // =====================================================================

  const Lab = {
    math, vision, sound, settings, cam, track, pointer,
    hands: [],
    get calibration() { return calib; },
    /** Start camera + tracking. Options: { maxHands: 2, camera: true, tracking: true }. */
    start(opts) {
      const o = Object.assign({ maxHands: 2, camera: true, tracking: true }, opts || {});
      bindPointer();
      mountChrome();
      if (o.tracking) startTracking(o.maxHands);
      if (o.camera) { if (settings.source === 'phone') startPhoneLink(); else startCamera(); }
    },
    update, drawHands, camToScreen, screenToCam, grabFrame,
    startCamera, stopCamera, listCameras, startPhoneLink, stopPhoneLink, phone,
    setCalibration, setMode,
    toggleFullscreen, toggleChrome, statusText, paintIcons
  };

  root.Lab = Lab;
})(typeof window !== 'undefined' ? window : globalThis);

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
 * The maths lives in core/lab-math.js and the synth in core/lab-sound.js; load both before this file.
 * Drawing helpers and the particle pool are in core/lab-fx.js, loaded after it.
 */
(function (root) {
  'use strict';

  if (typeof window === 'undefined') return;
  if (!root.LabMath || !root.LabSound) throw new Error('Load core/lab-math.js and core/lab-sound.js before core/lab-core.js');
  const { math, vision } = root.LabMath;
  const sound = root.LabSound;
  const { applyH, invertH, hull, dist, lerp, clamp } = math;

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
  sound.muted = !!settings.muted;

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
    track.model = new root.Hands({ locateFile: f => 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/' + f });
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
    tickPerf(now);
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
  // 8. PAGE CHROME: camera panel, fullscreen, hide controls
  // =====================================================================

  const ui = { panel: null, toolbar: null, preview: null, hidden: false };

  // Frame rate and automatic quality. `quality` runs from 0.4 to 1: modules multiply particle
  // counts by it and skip optional layers when it is low, so a slow laptop loses detail, not speed.
  const perf = { fps: 60, quality: 1, shown: !!settings.showPerf, last: 0, slowFor: 0, fastFor: 0, el: null };

  function tickPerf(now) {
    const gap = now - perf.last;
    perf.last = now;
    if (gap <= 0 || gap > 250) return;                       // first frame, or the tab was in the background
    perf.fps = lerp(perf.fps, 1000 / gap, 0.05);
    if (perf.fps < 50) { perf.slowFor += gap; perf.fastFor = 0; }
    else if (perf.fps > 57) { perf.fastFor += gap; perf.slowFor = 0; }
    else { perf.slowFor = 0; perf.fastFor = 0; }
    if (perf.slowFor > 1500) { perf.quality = Math.max(0.4, perf.quality - 0.15); perf.slowFor = 0; }
    if (perf.fastFor > 6000) { perf.quality = Math.min(1, perf.quality + 0.1); perf.fastFor = 0; }
  }

  function togglePerf(force) {
    perf.shown = force !== undefined ? force : !perf.shown;
    settings.showPerf = perf.shown;
    saveSettings();
    paintPerf();
  }

  function paintPerf() {
    if (!perf.shown) { if (perf.el) perf.el.hidden = true; return; }
    if (!perf.el) {
      perf.el = document.createElement('div');
      perf.el.id = 'lab-perf';
      perf.el.style.cssText = 'position:fixed;left:10px;bottom:64px;z-index:60;padding:6px 10px;border-radius:8px;background:rgba(0,0,0,0.72);color:#fff;font:600 13px/1.35 "Familjen Grotesk",sans-serif;font-variant-numeric:tabular-nums;pointer-events:none;white-space:pre';
      document.body.appendChild(perf.el);
    }
    perf.el.hidden = false;
    const text = Math.round(perf.fps) + ' fps drawn\n' + (track.state === 'live' ? Math.round(track.fps) + ' hand reads a second' : 'no hand tracking') + '\ndetail ' + Math.round(perf.quality * 100) + '%';
    if (perf.el.textContent !== text) perf.el.textContent = text;
  }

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
    sound.muted = settings.muted;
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
      paintPerf();
    }, 400);

    // With the controls hidden, any key or a tap in the top corner brings them back.
    window.addEventListener('keydown', e => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      sound.unlock();
      const k = e.key.toLowerCase();
      if (k === 'f') toggleFullscreen();
      else if (k === 'h') toggleChrome();
      else if (k === 'm') toggleMute();
      else if (k === 'p') togglePerf();
      else if (k === 'escape' && ui.hidden) toggleChrome(false);
    });
    paintIcons();
    refreshPanel();
  }

  // =====================================================================
  // 9. PUBLIC API
  // =====================================================================

  const Lab = {
    math, vision, sound, settings, cam, track, pointer, perf,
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
    toggleFullscreen, toggleChrome, togglePerf, statusText, paintIcons
  };

  root.Lab = Lab;
})(typeof window !== 'undefined' ? window : globalThis);

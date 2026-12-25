/**
 * PROJECTOR SETUP: works out where the projected picture sits inside the camera's view.
 *
 * Auto mode (structured light, the same idea professional projector-camera rigs use):
 *   1. Project black, photograph the wall                -> baseline
 *   2. Project one white dot at a known screen position  -> photograph again
 *   3. Subtract the baseline: the only thing that got brighter is the dot.
 *      Its brightness-weighted centre is the dot's position in camera pixels.
 *   4. Repeat for a 3x3 grid, giving 9 (camera point -> screen point) pairs.
 *   5. Least-squares fit a homography through the pairs and throw out bad dots.
 *
 * Manual mode: click the four corners of the projected picture in the camera preview.
 *
 * The result is saved in localStorage, so every module on this site picks it up.
 */
(function () {
  'use strict';
  const { fitHomography, applyH, invertH, reprojectionError } = Lab.math;
  const { toGray, findDot } = Lab.vision;

  const GRID = [0.12, 0.5, 0.88];        // dot positions across the screen, as fractions
  const SAMPLE_W = 320, SAMPLE_H = 180;  // camera frames are shrunk to this for dot finding
  const SETTLE_MS = 450;                 // wait for projector + camera to catch up after each change

  const preview = document.getElementById('preview');
  const pctx = preview.getContext('2d');
  const stage = document.getElementById('stage');
  const stageCanvas = stage.querySelector('canvas');
  const sctx = stageCanvas.getContext('2d');
  const result = document.getElementById('result');
  const caption = document.getElementById('caption');
  const autoBtn = document.getElementById('auto');
  const testBtn = document.getElementById('test');
  const manualBtn = document.getElementById('manual');

  let foundDots = [];      // camera-space dots from the last auto run, for the preview overlay
  let manualPoints = null; // null, or the corners clicked so far
  let testing = false;
  let running = false;

  const wait = ms => new Promise(r => setTimeout(r, ms));

  function say(text, kind) {
    result.textContent = text;
    result.className = 'result' + (kind ? ' ' + kind : '');
  }

  // ---------------------------------------------------------------- stage
  function sizeStage() {
    const r = stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    stageCanvas.width = Math.round(r.width * dpr);
    stageCanvas.height = Math.round(r.height * dpr);
  }

  async function openStage() {
    stage.hidden = false;
    try { if (stage.requestFullscreen) await stage.requestFullscreen(); } catch (e) { /* still works windowed */ }
    await wait(150);
    sizeStage();
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, stageCanvas.width, stageCanvas.height);
  }

  async function closeStage() {
    stage.hidden = true;
    if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (e) {} }
  }

  function drawDot(nx, ny) {
    const w = stageCanvas.width, h = stageCanvas.height;
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, w, h);
    if (nx === null) return;
    sctx.fillStyle = '#fff';
    sctx.beginPath();
    sctx.arc(nx * w, ny * h, Math.min(w, h) * 0.05, 0, Math.PI * 2);
    sctx.fill();
  }

  /** Average a few camera frames into one grayscale image to beat sensor noise. */
  async function averagedGray(frames) {
    const sum = new Float32Array(SAMPLE_W * SAMPLE_H);
    let got = 0;
    for (let i = 0; i < frames; i++) {
      const img = Lab.grabFrame(SAMPLE_W, SAMPLE_H);
      if (img) {
        const g = toGray(img.data, SAMPLE_W, SAMPLE_H);
        for (let k = 0; k < sum.length; k++) sum[k] += g[k];
        got++;
      }
      await wait(70);
    }
    if (!got) return null;
    for (let k = 0; k < sum.length; k++) sum[k] /= got;
    return sum;
  }

  // ---------------------------------------------------------------- auto calibration
  async function autoCalibrate() {
    if (running) return;
    if (Lab.cam.state !== 'live') {
      say('The camera is not on yet. Open Camera in the bar at the top and pick one first.', 'bad');
      return;
    }
    running = true;
    autoBtn.disabled = true;
    manualPoints = null;
    foundDots = [];
    say('Flashing dots. Keep out of the picture for a few seconds…');

    await openStage();
    drawDot(null);
    await wait(900); // let auto-exposure settle on the dark wall
    const base = await averagedGray(4);

    const camPts = [], screenPts = [];
    if (base) {
      for (const ny of GRID) {
        for (const nx of GRID) {
          drawDot(nx, ny);
          await wait(SETTLE_MS);
          const frame = await averagedGray(2);
          const dot = frame && findDot(base, frame, SAMPLE_W, SAMPLE_H);
          if (dot) {
            camPts.push([dot.x, dot.y]);
            screenPts.push([nx, ny]);
            foundDots.push(dot);
          }
        }
      }
    }
    drawDot(null);
    await closeStage();
    running = false;
    autoBtn.disabled = false;

    if (camPts.length < 4) {
      say('The camera only saw ' + camPts.length + ' of 9 dots. Make sure it sees the whole picture, dim the lights, then try again. You can also mark the corners by hand below.', 'bad');
      return;
    }

    // Fit, drop any dot that disagrees badly with the rest (a reflection, someone walking past), fit again.
    let src = camPts, dst = screenPts;
    let H = fitHomography(src, dst);
    if (H && src.length > 5) {
      const errs = src.map((p, i) => { const q = applyH(H, p[0], p[1]); return Math.hypot(q[0] - dst[i][0], q[1] - dst[i][1]); });
      const sorted = errs.slice().sort((a, b) => a - b);
      const limit = Math.max(0.02, sorted[Math.floor(sorted.length / 2)] * 3);
      const keep = errs.map((e, i) => (e <= limit ? i : -1)).filter(i => i >= 0);
      if (keep.length >= 4 && keep.length < src.length) {
        src = keep.map(i => src[i]);
        dst = keep.map(i => dst[i]);
        H = fitHomography(src, dst) || H;
      }
    }
    if (!H) { say('Could not work out the mapping from those dots. Try again.', 'bad'); return; }

    const rms = reprojectionError(H, src, dst);
    Lab.setCalibration(H, { rms, points: src.length, method: 'auto' });
    const pct = (rms * 100).toFixed(1);
    if (rms < 0.02) say('Calibrated with ' + src.length + ' dots, off by about ' + pct + '% of the picture. Now try “Test with my hand”.', 'good');
    else say('Calibrated, but it is loose (off by about ' + pct + '%). Dim the lights or move the camera so it faces the wall more squarely, then run it again.', '');
  }

  // ---------------------------------------------------------------- manual corners
  function startManual() {
    manualPoints = [];
    foundDots = [];
    preview.classList.add('picking');
    preview.scrollIntoView({ block: 'center', behavior: 'smooth' });
    say('Click the top left corner of the projected picture in the camera preview.');
  }

  const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];

  preview.addEventListener('pointerdown', e => {
    if (!manualPoints) return;
    const r = preview.getBoundingClientRect();
    manualPoints.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
    if (manualPoints.length < 4) {
      say('Now the ' + CORNER_NAMES[manualPoints.length] + ' corner.');
      return;
    }
    const H = fitHomography(manualPoints, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    manualPoints = null;
    preview.classList.remove('picking');
    if (!H) { say('Those corners do not make a usable shape. Try again.', 'bad'); return; }
    Lab.setCalibration(H, { rms: 0, points: 4, method: 'manual' });
    say('Corners saved. Now try “Test with my hand”.', 'good');
  });

  // ---------------------------------------------------------------- hand test
  async function startTest() {
    if (!Lab.calibration) { say('Calibrate first, then test.', 'bad'); return; }
    Lab.setMode('projector');
    await openStage();
    testing = true;
  }

  function drawTest() {
    const w = stageCanvas.width, h = stageCanvas.height;
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, w, h);
    sctx.strokeStyle = 'rgba(120,160,255,0.35)';
    sctx.lineWidth = 2;
    sctx.strokeRect(4, 4, w - 8, h - 8);
    sctx.fillStyle = 'rgba(255,255,255,0.8)';
    sctx.font = '600 ' + Math.round(h * 0.035) + 'px Fredoka, sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText('Touch the wall. A ring should sit right on your hand. Press Esc to finish.', w / 2, h * 0.08);
    const hands = Lab.update(w, h);
    for (const hand of hands) {
      sctx.strokeStyle = hand.pinch ? '#ffd84d' : '#6ee7a8';
      sctx.lineWidth = 6;
      sctx.beginPath();
      sctx.arc(hand.palm.x, hand.palm.y, hand.size * 1.3, 0, Math.PI * 2);
      sctx.stroke();
      sctx.fillStyle = '#fff';
      sctx.beginPath();
      sctx.arc(hand.index.x, hand.index.y, 10, 0, Math.PI * 2);
      sctx.fill();
    }
  }

  function stopTest() {
    if (!testing) return;
    testing = false;
    closeStage();
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && testing) { testing = false; stage.hidden = true; } });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') stopTest(); });
  stage.addEventListener('pointerdown', () => { if (testing && !document.fullscreenElement) stopTest(); });
  window.addEventListener('resize', () => { if (!stage.hidden) sizeStage(); });

  // ---------------------------------------------------------------- camera preview
  function drawPreview() {
    const w = preview.width, h = preview.height;
    const v = Lab.cam.video;
    pctx.fillStyle = '#1b1e2b';
    pctx.fillRect(0, 0, w, h);
    if (v && Lab.cam.state === 'live' && v.readyState >= 2) {
      pctx.drawImage(v, 0, 0, w, h);
    } else {
      pctx.fillStyle = '#fff';
      pctx.font = '600 18px Fredoka, sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText(Lab.cam.state === 'error' ? 'Camera problem. Open Camera above.' : 'Waiting for the camera…', w / 2, h / 2);
    }

    const cal = Lab.calibration;
    const inv = cal && invertH(cal.H);
    if (inv && !manualPoints) {
      // Screen corners pushed back into camera space: the outline of the projection as the camera sees it.
      const quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(c => applyH(inv, c[0], c[1]));
      pctx.strokeStyle = '#4d8dff';
      pctx.lineWidth = 3;
      pctx.beginPath();
      quad.forEach((p, i) => (i ? pctx.lineTo(p[0] * w, p[1] * h) : pctx.moveTo(p[0] * w, p[1] * h)));
      pctx.closePath();
      pctx.stroke();
    }
    pctx.fillStyle = '#ffd84d';
    for (const d of foundDots) { pctx.beginPath(); pctx.arc(d.x * w, d.y * h, 5, 0, Math.PI * 2); pctx.fill(); }
    if (manualPoints) {
      pctx.fillStyle = '#ff6b8b';
      pctx.strokeStyle = '#ff6b8b';
      pctx.lineWidth = 2;
      pctx.beginPath();
      manualPoints.forEach((p, i) => (i ? pctx.lineTo(p[0] * w, p[1] * h) : pctx.moveTo(p[0] * w, p[1] * h)));
      pctx.stroke();
      for (const p of manualPoints) { pctx.beginPath(); pctx.arc(p[0] * w, p[1] * h, 6, 0, Math.PI * 2); pctx.fill(); }
    }
  }

  function loop() {
    if (testing) drawTest();
    else if (!running) drawPreview();
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- wiring
  autoBtn.addEventListener('click', autoCalibrate);
  manualBtn.addEventListener('click', startManual);
  testBtn.addEventListener('click', startTest);
  document.getElementById('clear').addEventListener('click', () => {
    Lab.setCalibration(null);
    Lab.setMode('mirror');
    foundDots = [];
    say('Calibration forgotten. The lab is back to plain webcam mode.');
  });

  Lab.start({ maxHands: 2 });
  const cal = Lab.calibration;
  if (cal) caption.textContent += ' A calibration from an earlier session is loaded.';
  requestAnimationFrame(loop);
})();

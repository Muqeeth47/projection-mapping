/**
 * WALL MAPPER: draw outlines around the real things on your wall, then make them react.
 *
 * Modelled on the tool behind most of @buildwbrendan's builds: borders drawn around real
 * objects in the projected picture, each one wired to a behaviour.
 *
 *   Edit mode   drag with the mouse to trace around an object. A straight drag makes a box.
 *               Click an outline to select it, then pick its effect or delete it.
 *   Play mode   touch an object and it lights up and plays its own note, so your shelf,
 *               lamp and picture frames become an instrument.
 *
 * Two triggers, as in his series: a tracked hand entering the outline, or (optional) any
 * movement the camera sees inside it, which also catches a ball, a book or a cat.
 *
 * The outlines are saved by core/lab-zones.js and reused by Wall Breaker, Wall Eyes and Laser Cat.
 *
 * Smart plugs: an outline can also carry a real plug (core/lab-plugs.js). Outline your lamp,
 * give the outline the plug's address, and touching the lamp on the wall switches the lamp.
 */

const EFFECTS = ['glow', 'rainbow', 'sparkle', 'pulse'];
const ZONE_COLORS = ['#7cc4ff', '#ff8fb1', '#ffe45c', '#7fe3a0', '#ffb061', '#c9a6ff'];
const NOTES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

let editing = true;
let cameraTrigger = false;
let selected = null;
let trace = null;            // points of the outline being drawn, in pixels
let heat = new Map();        // zone.id -> 0..1 how lit it is
let inside = new Map();      // zone.id -> was a hand inside last frame
let sparks = [];
let lastMotionAt = 0;
let plugNote = null;       // the last thing a plug reported, shown briefly in play mode

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  refreshUi();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }

function zoneColor(zone) { return ZONE_COLORS[Lab.zones.list.indexOf(zone) % ZONE_COLORS.length]; }
function zoneFreq(zone) { return 261.63 * Math.pow(2, NOTES[Lab.zones.list.indexOf(zone) % NOTES.length] / 12); }

// ------------------------------------------------------------------ drawing outlines with the mouse
function mousePressed(e) {
  // ignore clicks on the toolbar: only presses on the canvas start an outline
  if (!editing || !e || !e.target || e.target.tagName !== 'CANVAS') return;
  const hit = Lab.zones.at(mouseX, mouseY, width, height);
  if (hit) { selected = hit; refreshUi(); return; }
  selected = null;
  trace = [{ x: mouseX, y: mouseY }];
  refreshUi();
}

function mouseDragged() {
  if (!trace) return;
  const last = trace[trace.length - 1];
  if (Math.hypot(mouseX - last.x, mouseY - last.y) > 10) trace.push({ x: mouseX, y: mouseY });
}

function mouseReleased() {
  if (!trace) return;
  let pts = trace;
  trace = null;
  if (pts.length < 2) return;
  const first = pts[0], last = { x: mouseX, y: mouseY };
  const box = [first, { x: last.x, y: first.y }, last, { x: first.x, y: last.y }];
  if (keyIsDown(SHIFT)) pts = box;
  else {
    pts = simplify(pts, 6);
    // A straight drag is not an outline: read it as the diagonal of a box instead.
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
    const xs0 = pts.map(p => p.x), ys0 = pts.map(p => p.y);
    const boxArea = (Math.max(...xs0) - Math.min(...xs0)) * (Math.max(...ys0) - Math.min(...ys0));
    if (pts.length < 3 || Math.abs(area) / 2 < boxArea * 0.2) pts = box;
  }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  if (Math.max(...xs) - Math.min(...xs) < 24 || Math.max(...ys) - Math.min(...ys) < 24) return; // a slip, not an outline
  selected = Lab.zones.add(pts.map(p => [p.x / width, p.y / height]), EFFECTS[Lab.zones.list.length % EFFECTS.length]);
  Lab.sound.tone(zoneFreq(selected), 0.2, 'triangle', 0.08);
  refreshUi();
}

/** Ramer-Douglas-Peucker: keeps the corners of a hand-drawn outline and drops the wobble. */
function simplify(pts, tolerance) {
  if (pts.length < 3) return pts;
  let far = 0, index = 0;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Lab.math.closestOnSegment(pts[i].x, pts[i].y, a.x, a.y, b.x, b.y).d;
    if (d > far) { far = d; index = i; }
  }
  if (far <= tolerance) return [a, b];
  return simplify(pts.slice(0, index + 1), tolerance).slice(0, -1).concat(simplify(pts.slice(index), tolerance));
}

// ------------------------------------------------------------------ triggering
function fire(zone, x, y) {
  heat.set(zone.id, 1);
  if (zone.plug) Lab.plugs.trigger(zone.plug, r => { plugNote = { text: r.ok ? 'Plug: sent' : 'Plug: ' + r.reason, until: millis() + 2500, ok: r.ok }; });
  const f = zoneFreq(zone);
  Lab.sound.tone(f, 0.6, 'triangle', 0.1);
  Lab.sound.tone(f * 2, 0.3, 'sine', 0.04);
  if (zone.effect === 'sparkle') {
    const b = Lab.zones.bounds(zone, width, height);
    for (let i = 0; i < 26; i++) {
      const a = random(TWO_PI), v = random(60, 320);
      sparks.push({ x: x !== undefined ? x : b.cx, y: y !== undefined ? y : b.cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color: zoneColor(zone) });
    }
  }
}

function updateTriggers() {
  // 1. a hand (or the mouse) entering an outline
  for (const zone of Lab.zones.list) {
    let now = false, hx, hy;
    for (const hand of Lab.hands) {
      const p = hand.mouse ? hand.palm : hand.index;
      if (Lab.zones.contains(zone, p.x, p.y, width, height) || Lab.zones.contains(zone, hand.palm.x, hand.palm.y, width, height)) { now = true; hx = p.x; hy = p.y; }
    }
    if (now && !inside.get(zone.id)) fire(zone, hx, hy);
    inside.set(zone.id, now);
    if (now) heat.set(zone.id, Math.max(heat.get(zone.id) || 0, 0.6));
  }
  // 2. anything moving inside an outline, as seen by the camera. A lit zone is skipped for a
  //    moment, because on a projector its own glow would look like movement and retrigger it.
  if (cameraTrigger && millis() - lastMotionAt > 160) {
    lastMotionAt = millis();
    for (const [zone, amount] of Lab.zones.motion()) {
      if (amount > 0.3 && (heat.get(zone.id) || 0) < 0.05) fire(zone);
    }
  }
}

// ------------------------------------------------------------------ drawing
function drawZone(zone, dt) {
  const poly = Lab.zones.px(zone, width, height);
  const h = Math.max(0, (heat.get(zone.id) || 0) - dt * (zone.effect === 'pulse' ? 0.5 : 0.9));
  heat.set(zone.id, h);
  const base = color(zoneColor(zone));
  const t = millis() * 0.001;

  let fillCol = null;
  if (zone.effect === 'rainbow' && h > 0.01) {
    colorMode(HSB, 360, 100, 100, 1);
    fillCol = color((t * 160 + poly[0].x) % 360, 80, 100, h);
    colorMode(RGB, 255);
  } else if (zone.effect === 'pulse' && h > 0.01) {
    fillCol = color(red(base), green(base), blue(base), 255 * h * (0.5 + 0.5 * Math.sin(t * 14)));
  } else if (h > 0.01) {
    fillCol = color(red(base), green(base), blue(base), 230 * h);
  }

  if (fillCol) fill(fillCol); else noFill();
  const isSelected = editing && zone === selected;
  stroke(isSelected ? 255 : base);
  strokeWeight(isSelected ? 5 : 3);
  if (editing && !isSelected) drawingContext.setLineDash([10, 8]);
  beginShape();
  for (const p of poly) vertex(p.x, p.y);
  endShape(CLOSE);
  drawingContext.setLineDash([]);

  if (editing) {
    const b = Lab.zones.bounds(zone, width, height);
    noStroke();
    fill(255);
    textFont('Fredoka');
    textSize(18);
    textAlign(CENTER, CENTER);
    text((Lab.zones.list.indexOf(zone) + 1) + '  ' + zone.effect + (zone.plug && Lab.plugs.isSetUp(zone.plug) ? '  + plug' : ''), b.cx, b.cy);
  }
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  background(0);
  Lab.update(width, height);
  if (!editing) updateTriggers();

  for (const zone of Lab.zones.list) drawZone(zone, dt);

  if (trace) {
    noFill();
    stroke(255);
    strokeWeight(3);
    if (keyIsDown(SHIFT)) rect(trace[0].x, trace[0].y, mouseX - trace[0].x, mouseY - trace[0].y);
    else { beginShape(); for (const p of trace) vertex(p.x, p.y); vertex(mouseX, mouseY); endShape(); }
  }

  noStroke();
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 300 * dt; s.life -= dt * 1.3;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    const c = color(s.color); c.setAlpha(255 * s.life);
    fill(c);
    circle(s.x, s.y, 4 + 8 * s.life);
  }

  if (editing) {
    // crosshair, so you can line the outline up with the real object while watching the wall
    stroke(255, 120);
    strokeWeight(1);
    line(mouseX - 16, mouseY, mouseX + 16, mouseY);
    line(mouseX, mouseY - 16, mouseX, mouseY + 16);
  } else Lab.drawHands(drawingContext);

  if (plugNote && millis() < plugNote.until) {
    noStroke();
    fill(plugNote.ok ? color(127, 227, 160) : color(255, 120, 120));
    textFont('Fredoka'); textSize(20); textAlign(CENTER, TOP);
    text(plugNote.text, width / 2, height * 0.16);
  }
}

// ------------------------------------------------------------------ controls
function setEditing(on) {
  editing = on;
  if (!on) selected = null;
  refreshUi();
}

function cycleEffect() {
  if (!selected) return;
  selected.effect = EFFECTS[(EFFECTS.indexOf(selected.effect) + 1) % EFFECTS.length];
  Lab.zones.save();
  heat.set(selected.id, 1);
  refreshUi();
}

function deleteSelected() {
  if (!selected) return;
  Lab.zones.remove(selected);
  selected = null;
  Lab.sound.tone(220, 0.15, 'triangle', 0.06, 110);
  refreshUi();
}

// ------------------------------------------------------------------ smart plug panel
function togglePlugPanel(force) {
  const panel = document.getElementById('plug-panel');
  const show = force !== undefined ? force : panel.hidden;
  panel.hidden = !show || !selected;
  if (!panel.hidden) fillPlugPanel();
}

function fillPlugPanel() {
  const byId = id => document.getElementById(id);
  const kind = byId('plug-kind');
  if (!kind.options.length) {
    for (const k in Lab.plugs.KINDS) kind.add(new Option(Lab.plugs.KINDS[k].label, k));
  }
  const plug = (selected && selected.plug) || { kind: 'shelly1', host: '', onUrl: '', offUrl: '', mode: 'toggle', seconds: 5 };
  kind.value = plug.kind;
  byId('plug-host').value = plug.host || '';
  byId('plug-on').value = plug.onUrl || '';
  byId('plug-off').value = plug.offUrl || '';
  byId('plug-seconds').value = plug.seconds || 5;
  showPlugPanelState(plug);
  byId('plug-status').textContent = location.protocol === 'https:' ? 'This page is on https, which browsers do not let call a plug on your network. Open the lab from http://localhost.' : '';
}

function showPlugPanelState(plug) {
  const byId = id => document.getElementById(id);
  byId('plug-host-row').hidden = plug.kind === 'custom';
  byId('plug-custom-row').hidden = plug.kind !== 'custom';
  byId('plug-seconds-row').hidden = plug.mode !== 'timed';
  byId('plug-mode-toggle').classList.toggle('active', plug.mode !== 'timed');
  byId('plug-mode-timed').classList.toggle('active', plug.mode === 'timed');
}

/** Read the panel back into the selected outline and save it. */
function plugChanged() {
  if (!selected) return;
  const byId = id => document.getElementById(id);
  const old = selected.plug || {};
  selected.plug = {
    kind: byId('plug-kind').value,
    host: byId('plug-host').value.trim(),
    onUrl: byId('plug-on').value.trim(),
    offUrl: byId('plug-off').value.trim(),
    mode: old.mode === 'timed' ? 'timed' : 'toggle',
    seconds: Math.max(1, Math.min(600, Number(byId('plug-seconds').value) || 5))
  };
  Lab.zones.save();
  showPlugPanelState(selected.plug);
  refreshUi();
}

function setPlugMode(mode) {
  if (!selected) return;
  plugChanged();
  selected.plug.mode = mode;
  Lab.zones.save();
  showPlugPanelState(selected.plug);
}

async function testPlug(action) {
  if (!selected) return;
  plugChanged();
  const status = document.getElementById('plug-status');
  if (!Lab.plugs.isSetUp(selected.plug)) { status.textContent = 'Fill in the address first.'; return; }
  status.textContent = 'Sending';
  const r = await Lab.plugs.send(selected.plug, action);
  status.textContent = r.ok ? 'Sent "' + action + '". If the plug did not switch, check the address and the plug type.' : r.reason + '.';
}

function removePlug() {
  if (!selected) return;
  delete selected.plug;
  Lab.zones.save();
  togglePlugPanel(false);
  refreshUi();
}

function toggleCameraTrigger() {
  cameraTrigger = !cameraTrigger;
  refreshUi();
}

function refreshUi() {
  const byId = id => document.getElementById(id);
  byId('mode-edit').classList.toggle('active', editing);
  byId('mode-play').classList.toggle('active', !editing);
  byId('zone-effect').hidden = !selected;
  byId('zone-delete').hidden = !selected;
  byId('zone-plug').hidden = !selected;
  if (!selected) byId('plug-panel').hidden = true;
  else if (!byId('plug-panel').hidden) fillPlugPanel();
  if (selected) byId('zone-plug-label').textContent = selected.plug && Lab.plugs.isSetUp(selected.plug) ? 'Smart plug: set' : 'Smart plug';
  byId('cam-trigger').hidden = editing;
  byId('cam-trigger').classList.toggle('active', cameraTrigger);
  if (selected) byId('zone-effect-label').textContent = 'Effect: ' + selected.effect;
  const n = Lab.zones.list.length;
  byId('hint').textContent = editing
    ? (selected ? 'Outline ' + (Lab.zones.list.indexOf(selected) + 1) + ' selected. Change its effect or delete it.'
      : n ? n + (n === 1 ? ' outline' : ' outlines') + ' saved. Drag to trace another, or click one to change it.'
        : 'Trace around a real object on the wall with the mouse. A straight drag makes a box.')
    : (n ? 'Touch an outlined object to light it up and play its note.' : 'Nothing outlined yet. Switch to Edit and trace an object first.');
}

function keyPressed() {
  if (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (key === 'e' || key === 'E') setEditing(!editing);
  else if ((keyCode === DELETE || keyCode === BACKSPACE) && selected) deleteSelected();
  else if (key === 't' || key === 'T') cycleEffect();
}

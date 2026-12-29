/**
 * NEON MARKER: draw glowing lines on the wall with a finger or a pen held in your hand.
 *
 *   One finger pointing   draws from the fingertip for as long as you point
 *   Hand holding a pen    the line starts a little past the index finger, where the pen tip is;
 *                         pinch thumb and index together (the grip tightening) to draw
 *   Mouse                 hold the button and drag
 *
 * Finished lines are painted once into an offscreen layer, so a wall full of them costs one
 * drawImage a frame. Only the lines still being drawn are stroked live.
 *
 * Keys: 1 to 5 pick a colour, E toggles the eraser, C clears the wall.
 */

const NEON_COLORS = ['#00f0ff', '#ff0077', '#10b981', '#f59e0b', '#ffffff'];
const PEN_REACH = 1.65;      // how far past the fingertip the pen tip sits, in finger-direction lengths
const MIN_STEP = 4;          // px between stored points
const DEADZONE = 1.2;        // px of tremor ignored before the tip moves

let strokes = [];            // finished: { points: [{x, y}], color, size, isEraser }
let pens = new Map();        // hand.id -> { x, y, touching, stroke }
let currentColor = NEON_COLORS[0];
let brushSize = 12;
let isEraser = false;
let layer = null;            // offscreen canvas holding every finished stroke

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  rebuildLayer();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  rebuildLayer();
}

function draw() {
  Lab.update(width, height);
  background(0);

  trackPens();

  const ctx = drawingContext;
  ctx.drawImage(layer, 0, 0);
  for (const pen of pens.values()) if (pen.stroke) paintStroke(ctx, pen.stroke, true);
  for (const pen of pens.values()) drawLaserGuide(pen.x, pen.y, pen.touching);
}

// ------------------------------------------------------------------ hands

function isExtended(hand, tip, pip) {
  const wrist = hand.pts[0];
  return Lab.math.dist(hand.pts[tip], wrist) > Lab.math.dist(hand.pts[pip], wrist) * 1.12;
}

/** Where the drawing tip is for this hand, and whether it is drawing. */
function readPen(hand) {
  if (hand.mouse) return { x: Lab.pointer.x, y: Lab.pointer.y, touching: hand.pinch };

  const tip = hand.pts[8], pip = hand.pts[6], mcp = hand.pts[5];
  const pointing = !isExtended(hand, 12, 10) && !isExtended(hand, 16, 14) && !isExtended(hand, 20, 18);

  if (pointing) {
    // One finger out: the fingertip is the pen, and it draws while the finger is out.
    return { x: tip.x, y: tip.y, touching: hand.pinch || isExtended(hand, 8, 6) };
  }
  // Holding a pen: carry on along the finger to where the pen tip would be.
  const dx = (tip.x - pip.x) * 0.6 + (pip.x - mcp.x) * 0.4;
  const dy = (tip.y - pip.y) * 0.6 + (pip.y - mcp.y) * 0.4;
  return { x: tip.x + dx * PEN_REACH, y: tip.y + dy * PEN_REACH, touching: hand.pinch };
}

function trackPens() {
  const live = new Set();
  for (const hand of Lab.hands) {
    live.add(hand.id);
    const read = readPen(hand);
    let pen = pens.get(hand.id);
    if (!pen) {
      pen = { x: read.x, y: read.y, touching: false, stroke: null };
      pens.set(hand.id, pen);
    } else if (Math.hypot(read.x - pen.x, read.y - pen.y) > DEADZONE) {
      // The mouse is already steady; a hand gets a little extra easing for cleaner lines.
      const ease = hand.mouse ? 1 : 0.45;
      pen.x = lerp(pen.x, read.x, ease);
      pen.y = lerp(pen.y, read.y, ease);
    }
    pen.touching = read.touching;
    handlePenInput(pen);
  }
  for (const [id, pen] of pens) {
    if (live.has(id)) continue;
    commitStroke(pen);
    pens.delete(id);
  }
}

function handlePenInput(pen) {
  if (!pen.touching) { commitStroke(pen); return; }
  if (!pen.stroke) {
    pen.stroke = { points: [{ x: pen.x, y: pen.y }], color: currentColor, size: brushSize, isEraser: isEraser };
    Lab.sound.tone(400, 0.04, 'sine', 0.08);
    return;
  }
  const pts = pen.stroke.points, last = pts[pts.length - 1];
  if (Math.hypot(last.x - pen.x, last.y - pen.y) > MIN_STEP) pts.push({ x: pen.x, y: pen.y });
}

function commitStroke(pen) {
  if (!pen.stroke) return;
  strokes.push(pen.stroke);
  paintStroke(layer.getContext('2d'), pen.stroke, false);
  pen.stroke = null;
}

// ------------------------------------------------------------------ drawing

function rebuildLayer() {
  layer = Lab.fx.offscreen(width, height);
  const g = layer.getContext('2d');
  for (const s of strokes) paintStroke(g, s, false);
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

/**
 * One neon line: two wide faint passes for the glow, the coloured tube, then a white core.
 * `live` is true on the visible canvas, where an eraser has to paint black; in the layer it
 * cuts the pixels out instead.
 */
function paintStroke(ctx, s, live) {
  const pts = s.points;
  if (!pts || !pts.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  tracePath(ctx, pts);
  if (s.isEraser) {
    if (!live) ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = s.size * 2.5;
    ctx.stroke();
  } else {
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = 0.1;  ctx.lineWidth = s.size + 30; ctx.stroke();
    ctx.globalAlpha = 0.22; ctx.lineWidth = s.size + 14; ctx.stroke();
    ctx.globalAlpha = 1;    ctx.lineWidth = s.size + 4;  ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = s.size * 0.38;
    ctx.stroke();
  }
  ctx.restore();
}

function drawLaserGuide(x, y, touching) {
  push();
  if (touching) {
    if (isEraser) {
      noFill();
      stroke(255, 255, 255, 200);
      strokeWeight(2);
      circle(x, y, brushSize * 2.5);
    } else {
      noStroke();
      fill(255, 255, 255, 220);
      circle(x, y, brushSize * 1.3);
    }
  } else {
    noStroke();
    const c = color(isEraser ? '#ffffff' : currentColor);
    c.setAlpha(70);
    fill(c);
    circle(x, y, 22);
    fill(255, 255, 255, 240);
    circle(x, y, 6);
  }
  pop();
}

// ------------------------------------------------------------------ buttons and keys

function refreshButtons() {
  document.querySelectorAll('.swatch-btn').forEach(b => {
    b.classList.toggle('active', !isEraser && b.dataset.color === currentColor);
  });
  const eraser = document.getElementById('eraser-btn');
  if (eraser) eraser.classList.toggle('active', isEraser);
}

function setNeonColor(hex) {
  currentColor = hex;
  isEraser = false;
  refreshButtons();
}

function toggleEraser() {
  isEraser = !isEraser;
  refreshButtons();
}

function setBrushSize(value) {
  brushSize = constrain(parseInt(value, 10) || 12, 4, 30);
  const label = document.getElementById('brush-val');
  if (label) label.textContent = brushSize + ' px';
}

function clearCanvasStrokes() {
  strokes = [];
  for (const pen of pens.values()) pen.stroke = null;
  rebuildLayer();
  Lab.sound.tone(300, 0.1, 'sine', 0.08, 180);
}

function keyPressed() {
  if (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (key === 'c' || key === 'C') clearCanvasStrokes();
  else if (key === 'e' || key === 'E') toggleEraser();
  else if (key >= '1' && key <= '5') setNeonColor(NEON_COLORS[+key - 1]);
}

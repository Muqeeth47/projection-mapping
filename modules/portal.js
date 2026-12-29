/**
 * PORTAL: pinch to open a swirling portal on the wall and look through to another world.
 *
 *   Pinch empty wall     opens a portal there (three at most; the oldest one goes)
 *   Pinch a portal       closes it, or opens it again while it is still shrinking
 *   Hand near a portal   sends ripples across it
 *
 * Keys: W next world, 1 2 3 portal colour, C close every portal.
 * Camera, tracking, the mouse fallback and sound all come from core/lab-core.js.
 */

const MAX_PORTALS = 3;
const FULL_RADIUS = 120;

const THEMES = {
  blue: { inner: '#1e1b4b', ring: '#4f46e5', glow: '#818cf8', particle: '#c7d2fe' },
  orange: { inner: '#431407', ring: '#f97316', glow: '#fb923c', particle: '#fed7aa' },
  green: { inner: '#022c22', ring: '#10b981', glow: '#34d399', particle: '#a7f3d0' }
};
let currentTheme = 'blue';

// What you see through the portal
const SCENES = ['starfield', 'ocean', 'fire', 'matrix'];
const SCENE_NAMES = { starfield: 'Starfield', ocean: 'Deep ocean', fire: 'Inferno', matrix: 'Matrix' };
let currentSceneIdx = 0;

let portals = [];          // { x, y, radius, targetRadius, openness, theme, particles, rotation, ripples, birthTime }
let ambientParticles = [];
const glowSprites = {};    // theme name -> pre-rendered ring glow (stands in for shadowBlur)

// ------------------------------------------------------------------ setup
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });

  for (let i = 0; i < 80; i++) {
    ambientParticles.push({
      x: random(width), y: random(height),
      vx: random(-0.3, 0.3), vy: random(-0.3, 0.3),
      size: random(1, 3), alpha: random(30, 80)
    });
  }
  updateStatus();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }

function hexToRgb(hexColor) {
  const n = parseInt(hexColor.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A soft glowing ring: clear in the middle, brightest where the portal rim sits, fading outward. */
function glowSprite(themeName) {
  if (!glowSprites[themeName]) {
    const [r, g, b] = hexToRgb(THEMES[themeName].glow);
    const c = 'rgba(' + r + ',' + g + ',' + b + ',';
    glowSprites[themeName] = Lab.fx.radialSprite(256, [[0, c + '0)'], [0.42, c + '0)'], [0.68, c + '0.55)'], [0.82, c + '0.22)'], [1, c + '0)']]);
  }
  return glowSprites[themeName];
}

// ------------------------------------------------------------------ draw
function draw() {
  Lab.update(width, height);
  background(5, 5, 16);

  updateAmbientParticles();
  processHands();
  updatePortals();

  renderAmbientParticles();
  renderPortals();
  Lab.drawHands(drawingContext, 'rgba(255,255,255,0.8)');

  updateStatus();
}

// ------------------------------------------------------------------ hands
function processHands() {
  for (const hand of Lab.hands) {
    if (hand.pinchStart) openPortalAt(hand.pinchPoint.x, hand.pinchPoint.y);
  }
}

// ------------------------------------------------------------------ portals
function openPortalAt(x, y) {
  // Pinching an existing portal toggles it
  for (const p of portals) {
    if (Math.hypot(x - p.x, y - p.y) < p.radius + 50) {
      p.targetRadius = p.targetRadius > 60 ? 0 : FULL_RADIUS;
      playPortalSound(p.targetRadius > 0);
      return;
    }
  }

  if (portals.length >= MAX_PORTALS) portals.shift();

  portals.push({
    x, y,
    radius: 0,
    targetRadius: FULL_RADIUS,
    openness: 0,
    theme: currentTheme,
    particles: [],
    rotation: 0,
    ripples: [],
    birthTime: millis()
  });

  playPortalSound(true);
}

function closeAllPortals() {
  if (!portals.length) return;
  portals = [];
  playPortalSound(false);
}

function updatePortals() {
  for (let i = portals.length - 1; i >= 0; i--) {
    const p = portals[i];

    p.radius = lerp(p.radius, p.targetRadius, 0.08);
    p.openness = p.radius / FULL_RADIUS;
    p.rotation += 0.02;

    if (p.targetRadius === 0 && p.radius < 2) {
      portals.splice(i, 1);
      continue;
    }

    // Swirl particles spiral inward
    if (p.openness > 0.2 && random() < 0.4 * Lab.perf.quality) {
      const angle = random(TWO_PI);
      const d = p.radius * random(0.8, 1.5);
      p.particles.push({
        x: p.x + cos(angle) * d,
        y: p.y + sin(angle) * d,
        angle, dist: d,
        speed: random(0.02, 0.06),
        life: 1.0,
        decay: random(0.01, 0.03),
        size: random(2, 5)
      });
    }

    for (let j = p.particles.length - 1; j >= 0; j--) {
      const pt = p.particles[j];
      pt.angle += pt.speed;
      pt.dist *= 0.985;
      pt.x = p.x + cos(pt.angle) * pt.dist;
      pt.y = p.y + sin(pt.angle) * pt.dist;
      pt.life -= pt.decay;
      if (pt.life <= 0 || pt.dist < 5) p.particles.splice(j, 1);
    }

    // A hand close by ripples the surface
    for (const hand of Lab.hands) {
      const d = Math.hypot(hand.palm.x - p.x, hand.palm.y - p.y);
      if (d < p.radius * 1.5 && random() < 0.1) {
        p.ripples.push({ radius: 0, maxRadius: p.radius * 0.8, alpha: 200 });
      }
    }

    for (let r = p.ripples.length - 1; r >= 0; r--) {
      p.ripples[r].radius += 2;
      p.ripples[r].alpha -= 4;
      if (p.ripples[r].alpha <= 0) p.ripples.splice(r, 1);
    }
  }
}

// ------------------------------------------------------------------ rendering
function renderPortals() {
  const ctx = drawingContext;
  for (const p of portals) {
    if (p.radius < 1) continue;
    const theme = THEMES[p.theme];

    push();
    translate(p.x, p.y);

    // Outer glow: a stamped sprite, added on top of what is there
    const glowR = (p.radius + 24) * 1.4;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = constrain(p.openness, 0, 1);
    ctx.drawImage(glowSprite(p.theme), -glowR, -glowR, glowR * 2, glowR * 2);
    ctx.restore();

    // Event horizon rings, wobbling as they turn
    noFill();
    for (let ring = 3; ring >= 0; ring--) {
      const r = p.radius + ring * 8;
      const alpha = constrain(map(ring, 0, 3, 200, 30) * p.openness, 0, 255);
      stroke(theme.ring + hex(Math.floor(alpha), 2));
      strokeWeight(3 - ring * 0.5);

      beginShape();
      for (let a = 0; a < TWO_PI; a += 0.1) {
        const wobble = sin(a * 3 + p.rotation * 2 + ring) * (4 + ring * 2) * p.openness;
        vertex(cos(a) * (r + wobble), sin(a) * (r + wobble));
      }
      endShape(CLOSE);
    }

    // The other world, clipped to the portal mouth
    push();
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, p.radius * 0.95, 0, Math.PI * 2);
    ctx.clip();
    renderInnerScene(p);
    ctx.restore();
    pop();

    noStroke();
    for (const pt of p.particles) {
      fill(theme.particle + hex(Math.floor(constrain(pt.life, 0, 1) * 180), 2));
      circle(pt.x - p.x, pt.y - p.y, pt.size);
    }

    noFill();
    for (const r of p.ripples) {
      stroke(theme.glow + hex(Math.floor(constrain(r.alpha, 0, 255)), 2));
      strokeWeight(2);
      circle(0, 0, r.radius * 2);
    }

    pop();
  }
}

function renderInnerScene(portal) {
  const scene = SCENES[currentSceneIdx];
  const t = (millis() - portal.birthTime) * 0.001;
  const r = portal.radius;

  if (scene === 'starfield') {
    fill(5, 5, 30);
    noStroke();
    rect(-r, -r, r * 2, r * 2);

    fill(255, 255, 255);
    for (let i = 0; i < 40; i++) {
      const sx = sin(i * 73.7 + t * 0.5) * r * 0.9;
      const sy = cos(i * 127.3 + t * 0.3) * r * 0.9;
      const sz = (sin(i * 31.1 + t) + 1) * 2 + 1;
      circle(sx, sy, sz);
    }

    // Nebula
    fill(79, 70, 229, 30);
    circle(sin(t * 0.2) * r * 0.3, cos(t * 0.3) * r * 0.3, r * 0.8);
    fill(168, 85, 247, 20);
    circle(cos(t * 0.15) * r * 0.4, sin(t * 0.25) * r * 0.2, r * 0.6);

  } else if (scene === 'ocean') {
    fill(5, 20, 50);
    noStroke();
    rect(-r, -r, r * 2, r * 2);

    noFill();
    for (let wave = 0; wave < 8; wave++) {
      stroke(0, 150 + wave * 12, 255, 40 + wave * 10);
      strokeWeight(2);
      beginShape();
      for (let x = -r; x <= r; x += 8) {
        vertex(x, sin(x * 0.03 + t * 2 + wave * 0.8) * (15 + wave * 5) + (wave - 4) * 20);
      }
      endShape();
    }

    // Fish
    fill(0, 240, 255, 120);
    noStroke();
    for (let i = 0; i < 6; i++) {
      circle(sin(i * 50 + t * (1 + i * 0.2)) * r * 0.7, cos(i * 80 + t * 0.5) * r * 0.5, 4);
    }

  } else if (scene === 'fire') {
    fill(20, 5, 0);
    noStroke();
    rect(-r, -r, r * 2, r * 2);

    for (let i = 0; i < 30; i++) {
      const fx = sin(i * 47 + t) * r * 0.6;
      const fy = r * 0.5 - abs(sin(i * 23 + t * 3)) * r;
      const sz = (sin(i * 13 + t * 2) + 1) * 10 + 5;
      fill(255, map(sin(i * 7 + t * 2), -1, 1, 80, 200), 0, 100);
      circle(fx, fy, sz);
    }

    fill(255, 200, 50, 40);
    circle(0, r * 0.2, r);

  } else if (scene === 'matrix') {
    fill(0, 5, 0);
    noStroke();
    rect(-r, -r, r * 2, r * 2);

    textFont('monospace');
    textSize(12);
    textAlign(CENTER, CENTER);
    for (let col = 0; col < 8; col++) {
      const x = (col - 3.5) * 25;
      for (let row = 0; row < 10; row++) {
        const y = ((row * 20 + t * 60 + col * 30) % (r * 2)) - r;
        const ch = String.fromCharCode(0x30A0 + Math.floor(sin(col * 50 + row * 30 + t) * 46 + 46));
        fill(0, 255, 65, map(y, -r, r, 255, 30));
        text(ch, x, y);
      }
    }
  }
}

function updateAmbientParticles() {
  for (const p of ambientParticles) {
    p.x += p.vx;
    p.y += p.vy;
    if (p.x < 0) p.x = width;
    if (p.x > width) p.x = 0;
    if (p.y < 0) p.y = height;
    if (p.y > height) p.y = 0;

    // Open portals pull the dust in
    for (const portal of portals) {
      if (portal.openness < 0.3) continue;
      const d = Math.hypot(p.x - portal.x, p.y - portal.y);
      if (d < 300 && d > 20) {
        const pull = (portal.openness * 0.3) / d;
        p.vx += (portal.x - p.x) * pull;
        p.vy += (portal.y - p.y) * pull;
      }
    }

    p.vx *= 0.98;
    p.vy *= 0.98;
  }
}

function renderAmbientParticles() {
  push();
  noStroke();
  for (const p of ambientParticles) {
    fill(255, 255, 255, p.alpha);
    circle(p.x, p.y, p.size);
  }
  pop();
}

// ------------------------------------------------------------------ controls
function setPortalTheme(theme) {
  if (!THEMES[theme]) return;
  currentTheme = theme;
  document.querySelectorAll('[id^="theme-"]').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('theme-' + theme);
  if (btn) btn.classList.add('active');
}

function cycleScene() {
  currentSceneIdx = (currentSceneIdx + 1) % SCENES.length;
  updateStatus();
  Lab.sound.tone(660, 0.12, 'sine', 0.1);
}

function keyPressed() {
  if (key === 'w' || key === 'W') cycleScene();
  else if (key === '1') setPortalTheme('blue');
  else if (key === '2') setPortalTheme('orange');
  else if (key === '3') setPortalTheme('green');
  else if (key === 'c' || key === 'C') closeAllPortals();
}

// ------------------------------------------------------------------ status
function setText(id, value) {
  const el = document.getElementById(id);
  if (el && el.textContent !== value) el.textContent = value;
}

function updateStatus() {
  const n = portals.filter(p => p.openness > 0.1).length;
  setText('portal-status', n === 0 ? 'No portals open' : n === 1 ? '1 portal open' : n + ' portals open');
  setText('scene-name', SCENE_NAMES[SCENES[currentSceneIdx]]);
}

// ------------------------------------------------------------------ sound
function playPortalSound(opening) {
  Lab.sound.tone(opening ? 200 : 600, 0.35, 'sine', 0.12, opening ? 600 : 200);
}

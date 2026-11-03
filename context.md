# Hand Play Lab — Architecture & Module Context Documentation

This repository contains 14 modular interactive camera-driven games and spatial computing tools running completely client-side in the browser at 60 FPS. All modules use **Google MediaPipe Hands** for hand tracking and **Web Audio API** for synthesized sound — no external assets or server dependencies.

Inspired by TikTok/YouTube creator **@buildwbrendan** and his interactive projection mapping projects.

---

## 🏠 Hub: Main Landing Page (`index.html`)

### Design & Layout:
- **Light theme** — soft gray background (`#f5f7fb`), white frosted-glass nav bar, white cards with subtle shadows.
- **Animated particle canvas** — 80 floating particles with connection lines drawn between nearby particles (< 120px), rendered on a full-screen `<canvas>` behind all content.
- **Top navigation** — fixed glassmorphism bar with links to all 14 modules. Teal/purple gradient brand icon.
- **Hero section** — gradient text title (dark slate → teal → purple), badge, and subtitle.
- **Project grid** — 14 cards in a responsive 3-column grid (2-col on tablet, 1-col on mobile). Each card has:
  - Unique accent color via CSS custom properties (`--card-glow`, `--card-border-hover`, `--card-shadow-color`)
  - Mouse-following radial glow effect (tracks `--glow-x`, `--glow-y` on mousemove)
  - Staggered `fadeUp` entrance animations (0.1s–0.4s delays)
  - Play and About buttons
- **About modal system** — `aboutData` JS object with icon, description, controls, and themed "Play Now" button per module. White card with frosted backdrop.
- **Quick Launch bar** — difficulty selector (Easy/Medium/Hard chips) + "Launch Ping Pong" button.

### Routing:
- Hash-based for Ping Pong: `#/home` (landing), `#/pingpong` (game view)
- Direct links for all other modules (each is a standalone HTML page)

### Shared CDN Stack (all modules):
- `p5.js 1.9.4` — 2D canvas rendering
- `@mediapipe/hands` — 21-landmark hand tracking (WASM + WebGL)
- `@mediapipe/camera_utils` — webcam feed
- `Lucide Icons` — UI iconography
- `Google Fonts` — Fredoka (display) + JetBrains Mono (monospace)

---

## 🏓 1. Module: Ping Pong (AR Hand Keep-Up)
**Route / File:** `/#/pingpong` • [`index.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/index.html) • [`sketch.js`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/sketch.js)

### How AI Detects the Hands:
- **Model / Tool:** **Google MediaPipe Hands** (`@mediapipe/hands` v0.4 via WebAssembly SIMD & WebGL).
- **Landmark Mesh:** Tracks 21 3D joints per hand across palm, knuckles, and all 5 fingertips.
- **Hitbox Math:** Euclidean distance calculation $\sqrt{(x_1 - x_2)^2 + (y_1 - y_2)^2} < r_{\text{ball}} + r_{\text{node}}$ checked on all 21 keypoints.
- **Two-Hand Smash:** Detects proximity between both hands ($|y_1 - y_2| < 80\text{px} \land |x_1 - x_2| < 200\text{px}$) for $+135\%$ velocity boost.
- **Audio:** Web Audio API synthesizer with harmonic chord progressions on 5-hit streaks.

---

## 🖊️ 2. Module: Smart Wall Neon Marker & Giant Pen Tracker
**Route / File:** [`neon-marker.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/neon-marker.html) • [`neon-marker.js`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/neon-marker.js) • [`camera-stream.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/camera-stream.html)

### How the Model / Vision Pipeline Detects the 17cm Giant Pen:

```
[ Physical 17cm Pen (Baby Blue Cap / Tip) ]
                       │ (Webcam / USB-C Phone Stream)
                       ▼
       [ 1. Color Segmentation & Centroid Finder ]
          - RGB Euclidean & HSV Distance Matching
          - Locates Tip (X, Y) Centroid & Pixel Mass Area
                       │
                       ▼
       [ 2. Hover vs. Touch Proximity Detection ]
          - Hovering (Low Mass/Dispersed): Renders glowing laser guide cursor
          - Touching (High Mass / Contact): Emits neon crayon drawing stroke
                       │
                       ▼
       [ 3. 4-Point Homography Warp Matrix (H) ]
          - Maps Camera Angle -> TV/Projector Screen Space
                       │
                       ▼
       [ 4. Glowing Neon Crayon Drawing Canvas ]
```

### Open Source Tools & Repositories for Giant Pen / Stylus Tracking:

1. **OpenCV.js / WebGL Color & Contour Segmentation** *(Current lightweight & zero-latency implementation)*:
   - Tracks the distinctive **Baby Blue (or wrapped neon cap)** color of the 17cm Hauser container pen.
   - Extracts bounding circle centroid $(x, y)$ and contour area at 60 FPS directly in the browser with 0ms neural inference lag.

2. **MediaPipe Objectron / 3D Bounding Box**:
   - Google's open-source 3D object detection pipeline for cylindrical everyday objects (pens, bottles, cups) estimating 6-DOF orientation in space.

3. **YOLOv8-Nano / YOLOv11 Web (ONNX.js / TensorFlow.js)**:
   - High-speed neural object detection model trained to detect bounding boxes of pens/markers in hand.

4. **WebRTC Local Video Ingestion**:
   - Connects Phone Camera via native USB-C webcam mode or wireless local WebRTC stream ([`camera-stream.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/camera-stream.html)).

### Screen Perspective Calibration:
- **Homography Matrix ($H$)**: Solves an $8 \times 8$ Direct Linear Transform (DLT) matrix from 4 tapped screen corners:
  $$u = \frac{h_{00}x + h_{01}y + h_{02}}{h_{20}x + h_{21}y + 1}, \quad v = \frac{h_{10}x + h_{11}y + h_{12}}{h_{20}x + h_{21}y + 1}$$
- Allows the camera to be positioned at any angle (beside the TV or on a tripod) while strokes align with sub-pixel precision.

---

## 👤 3. Module: Shadow Play (Hand Shadow Physics)
**Route / File:** [`shadow-play.html`](shadow-play.html) • [`shadow-play.js`](shadow-play.js)

Inspired by @buildwbrendan's "Shadows" series. Your hand's shadow becomes a solid object that pushes physics objects around the screen.

### How It Works:
- **Hand Shadow Extraction:** Builds a convex hull polygon from all 21 MediaPipe hand landmarks using Andrew's monotone chain algorithm.
- **Physics Engine:** Custom 2D physics with gravity, wall/floor bounce, air friction, and rotation (for boxes).
- **Hand-Object Collision:** Point-in-polygon (ray casting) for boxes, polygon-circle overlap for balls. Objects are pushed away from palm center with velocity transfer from hand movement.
- **Object-to-Object Collision:** Elastic collision resolution between all physics objects. Overlap is resolved by separating objects along the collision normal. Spark particles spawn when collision speed exceeds threshold.
- **Object Spawning:** Boxes (with rotation) and balls, spawned in batches of 12, max 60 objects on screen.
- **Spark Effects:** 4 particles per high-speed collision with randomized velocity, color decay, and short lifespan.
- **Audio:** Collision sounds with frequency mapped to distance from palm center.

---

## 🌀 4. Module: Portal (Pinch-to-Open Portals)
**Route / File:** [`portal.html`](portal.html) • [`portal.js`](portal.js)

Inspired by @buildwbrendan's "How I Built a Portal." Pinch your fingers to tear open glowing portals on your wall that reveal other worlds.

### How It Works:
- **Pinch Gesture Detection:** Monitors thumb tip (landmark 4) to index tip (landmark 8) Euclidean distance. When < 50px → pinch detected → opens/closes portal at hand position.
- **Portal Rendering:** Wobbling ring with multiple glow layers, animated open/close radius transition. Max 3 simultaneous portals.
- **Inner Scenes:** 4 procedural worlds visible "through" the portal via clipped circle rendering:
  - **Starfield:** Nebula gradient + parallax stars
  - **Deep Ocean:** Sine waves + animated fish
  - **Inferno:** Fire particles rising with random flicker
  - **Matrix:** Falling katakana characters (green rain)
- **Swirl Particles:** Spiral inward toward portal center for a vortex effect.
- **Ambient Interaction:** Background particles get gravitationally pulled toward open portals. Ripple effects when hand is near.
- **Audio:** Portal open/close sweep sound (frequency ramp 200→600 Hz or 600→200 Hz).

---

## 🧱 5. Module: Brick Breaker (Hand-Controlled Paddle)
**Route / File:** [`brick-breaker.html`](brick-breaker.html) • [`brick-breaker.js`](brick-breaker.js)

Classic brick breaker where your hand is the paddle. Inspired by @buildwbrendan's projection mapping game.

### How It Works:
- **Hand Tracking Paddle:** Palm center (landmark 9, mirrored) controls paddle X; paddle Y follows hand Y (constrained to bottom half). Smooth movement via `lerp(0.3)`.
- **Ball Physics:** Wall/ceiling bounce, paddle deflection angle based on hit offset from paddle center. Speed increases per level.
- **Brick Grid:** 5+ rows × 10 columns. Top rows have 2+ HP (level 3+ top row has 3 HP). Crack indicator on damaged bricks.
- **Power-Ups:** 15% random drop chance on brick break — Wide Paddle, Slow Ball, +1 Life. Fall with gravity.
- **Progressive Difficulty:** More rows per level, paddle shrinks, ball speeds up.
- **Particles:** Burst on brick break, trail on paddle hit.
- **Mouse Fallback:** When no hands detected, mouse controls the paddle.

---

## 💡 6. Module: Light Switch (Flick the Light)
**Route / File:** [`light-switch.html`](light-switch.html) • [`light-switch.js`](light-switch.js)

Inspired by @buildwbrendan's "How I Made a Light Switch." A virtual light switch on your wall that you flick with a swipe gesture to turn the room lights on/off.

### How It Works:
- **Swipe/Flick Detection:** Tracks index finger tip (landmark 8) Y-position history over 8 frames. When near the switch plate (< 120px) and a fast vertical swipe is detected (speed > 0.3 px/ms, displacement > 30px), the switch flicks.
  - Swipe up → lights ON
  - Swipe down → lights OFF
- **Room Scene Rendering:** Entire room transitions between dark and lit states via animated `lightBrightness` (0→1). Three scenes: Bedroom (bed, nightstand, lamp, window with moonlight), Hallway (door, picture frame, coat hooks), Studio (desk, monitor, shelves).
- **Ceiling Light:** Cone of light from a ceiling fixture with animated glow.
- **Dust Particles:** Floating particles visible only when light is on (brightness > 0.3).
- **Switch Plate:** Animated toggle with grip lines, ON/OFF labels, highlight ring when hand is near.
- **Audio:** Mechanical click (square wave frequency sweep) + electrical hum (120 Hz sine) on turn-on.
- **Mouse Fallback:** Click the switch plate to toggle.

---

## 🥁 7. Module: Hand Drums (Virtual Beat Pad)
**Route / File:** [`hand-drums.html`](hand-drums.html) • [`hand-drums.js`](hand-drums.js)

### How AI Detects Drum Hits:
- **Model / Tool:** **Google MediaPipe Hands** — tracks all 5 fingertips per hand (landmarks 4, 8, 12, 16, 20).
- **Hit Detection:** Each fingertip is checked against a grid of rectangular drum pads. When a fingertip enters a pad's bounding box and wasn't inside it the previous frame, a hit fires. State tracking per-finger prevents rapid re-triggers.
- **10-Finger Polyphony:** Both hands tracked simultaneously = up to 10 independent triggers.
- **Sound Synthesis:** All percussion sounds are synthesized in real-time using **Web Audio API** — no sample files:
  - **Classic Kit:** Kick (sine sweep 150→40 Hz), Snare (noise burst + triangle), Hi-Hat (bandpass filtered noise), Tom (sine sweep 200→80 Hz), Crash (wide noise + high shelf), Clap (stacked noise bursts), Rim (short square pulse), Cowbell (dual square oscillators).
  - **Electronic Kit:** Bass (sub-sine), Snap (short click), Tick (tiny impulse), Zap (fast frequency sweep), Bleep (sine + vibrato), Buzz (sawtooth), Pop (resonant sine), Chirp (fast rising sweep), Drop (slow falling sweep).
  - **Lo-Fi Kit:** Thud (filtered sine), Brush (gentle noise), Tap (soft click), Knock (wood-like filtered square), Shaker (modulated noise), Click (tiny impulse), Bump (low sine burst), Swish (swept noise), Ping (high damped sine).
- **Visual Feedback:** Glow border + scale pulse on hit, 12-particle burst from hit point, expanding ripple ring.
- **Layouts:** 3×3 (default), 2×4+1, 4×2+1 grid arrangements. Pads recompute positions on resize.
- **Keyboard Fallback:** Keys 1-9 trigger pads directly. Mouse/touch click also supported.

---

## 🪟 8. Module: Virtual Window (Scenic Views with Curtains)
**Route / File:** [`virtual-window.html`](virtual-window.html) • [`virtual-window.js`](virtual-window.js)

Inspired by @buildwbrendan's projection window. A window frame on your wall reveals dynamic outdoor scenes you can cycle through.

### How It Works:
- **Window Frame:** Rendered with cross dividers, sill, and animated curtains with fold details.
- **4 Scenes:** Rain City (buildings with lit windows, diagonal raindrops, glass streaks), Beach (sunset gradient, sun, waves, palm trees, birds), Space (nebula clouds, twinkling stars, shooting stars, earth arc), Snow (hills, snow-covered trees, drifting snowflakes).
- **Hand Interaction:** Wipe the glass in rain scene, swipe left/right to change scene, pinch to toggle curtains.
- **Audio:** Transition sound on scene change, curtain rustle on toggle.
- **Keyboard:** 1-4 for scenes, C for curtains.

---

## 🌦️ 9. Module: Wall Weather (Immersive Weather Projection)
**Route / File:** [`wall-weather.html`](wall-weather.html) • [`wall-weather.js`](wall-weather.js)

Project weather onto your wall. 5 atmospheric modes with full particle systems and ambient audio.

### How It Works:
- **Rain:** 300 diagonal raindrops with puddle ripples, gray sky, clouds.
- **Thunder:** Rain + forked lightning bolts with white flash, thunder crack sound.
- **Snow:** 250 snowflakes with drift/wobble, accumulation bar at bottom.
- **Sunny:** Blue sky, animated sun with rays, clouds, dust motes, lens flare, bird chirps.
- **Aurora:** Starfield with 5 animated aurora ribbons, tree silhouettes.
- **Hand Repulsion:** Moving your hand pushes rain/snow particles away.
- **Swipe Detection:** Swipe up/down to cycle through weather modes.
- **Audio:** Ambient loops per weather type.

---

## 🔥 10. Module: Fireplace (Cozy Projected Fireplace)
**Route / File:** [`fireplace.html`](fireplace.html) • [`fireplace.js`](fireplace.js)

A brick fireplace with realistic fire you can control with your hands.

### How It Works:
- **Fire Particles:** Up to 600 particles following a yellow→orange→red lifecycle.
- **Logs & Embers:** 2-5 logs with ember particles rising, smoke particles drifting.
- **Ambient Glow:** Wall glow with noise-driven flicker simulating real firelight.
- **Hand Controls:** Hand height → flame intensity. Pinch → add log. Wave → blow flames.
- **Flame Levels:** Low, Medium, High intensity via toolbar.
- **Audio:** Crackling (filtered noise bursts), pop sounds, log thud on add.

---

## 📚 11. Module: Projected Shelf (Interactive Physics Shelf)
**Route / File:** [`projected-shelf.html`](projected-shelf.html) • [`projected-shelf.js`](projected-shelf.js)

Project shelves onto your wall and interact with objects using hand gestures.

### How It Works:
- **Shelves:** 4 shelves with 12 physics objects (books, trophies, plants, picture frames, clock, vases).
- **Physics Engine:** Gravity, friction, bounce, object-to-object collision resolution.
- **Hand Interaction:** Pinch to grab objects, drag them around, throw with velocity transfer. Objects land on shelves realistically.
- **Visual Styles:** 3 themes (Modern, Rustic, Neon) changing shelf and object appearance.
- **Audio:** Thud on landing, clink on object collision, whoosh on throw.

---

## 🎨 12. Module: Wall Graffiti (Spray Paint Your Wall)
**Route / File:** [`wall-graffiti.html`](wall-graffiti.html) • [`wall-graffiti.js`](wall-graffiti.js)

Spray paint graffiti onto a procedural brick wall using hand gestures.

### How It Works:
- **Brick Wall:** Procedurally generated brick texture fills the canvas.
- **Fist Detection:** Fingertips below MCPs = fist = spray mode. Gaussian spray spread pattern.
- **Paint Drips:** Heavy spray areas accumulate drips that run downward.
- **Shake Detection:** X-direction velocity reversals trigger color switch with rattle sound.
- **Stencils:** 4 stencil shapes (star, circle, arrow, heart) that can be placed on the wall.
- **Offscreen Buffer:** Paint layer rendered to separate graphics buffer for clean compositing.
- **Audio:** Spray hiss while painting, rattle sound on shake.

---

## 🧗 13. Module: Climbing Wall (Virtual Rock Climbing)
**Route / File:** [`climbing-wall.html`](climbing-wall.html) • [`climbing-wall.js`](climbing-wall.js)

A virtual climbing wall projected onto your wall with procedurally generated routes.

### How It Works:
- **Route Generation:** Procedural algorithm creates routes with 12 (Easy), 16 (Medium), or 20 (Hard) holds.
- **Hold Types:** 3 types — jug (large, easy grip), crimp (small, precise), sloper (angled, tricky).
- **Sequential Grab:** Holds must be grabbed in order. Next 3 holds pulse to guide the climber.
- **Timer:** Tracks ascent time from first grab to route completion.
- **Celebration:** Particle burst and fanfare audio on completion.
- **Pre-rendered Texture:** Wall texture computed once to a graphics buffer for performance.

---

## 🌊 14. Module: Reactive Wallpaper (Living Hand-Reactive Patterns)
**Route / File:** [`reactive-wallpaper.html`](reactive-wallpaper.html) • [`reactive-wallpaper.js`](reactive-wallpaper.js)

Generative art patterns that react to your hand movements, projected as living wallpaper.

### How It Works:
- **4 Patterns:** Sine Waves (flowing wave field), Geometric (hexagonal tessellation), Organic (Perlin noise blobs), Galaxy (spiral particle system).
- **HSB Color Mode:** All patterns use HSB for smooth hue cycling.
- **Hand Distortion:** Open palm creates ripple effects, fist compresses the pattern around your hand.
- **Speed Toggle:** Switch between normal and fast pattern speeds.
- **Audio:** Ambient drone oscillator that shifts with pattern changes.

---

## 📁 Repository Structure & Routing

```
pingpong/
├── index.html              # Main Lab Hub & AR Ping Pong Game (/#/home, /#/pingpong)
├── sketch.js               # Ping Pong Engine (MediaPipe Hands + Web Audio)
├── neon-marker.html        # Smart Wall Neon Marker Studio
├── neon-marker.js          # Color Segmentation, Homography DLT Math, & Neon Engine
├── shadow-play.html        # Shadow Play — Hand Shadow Physics
├── shadow-play.js          # Convex Hull, 2D Physics, Hand-Object Collision
├── portal.html             # Portal — Pinch-to-Open Dimensional Portals
├── portal.js               # Pinch Detection, Inner Scenes, Swirl Particles
├── brick-breaker.html      # Brick Breaker — Hand-Controlled Paddle Game
├── brick-breaker.js        # Ball Physics, Brick Grid, Power-Ups, Levels
├── light-switch.html       # Light Switch — Flick the Light On/Off
├── light-switch.js         # Swipe Detection, Room Scene Rendering, Light Transition
├── hand-drums.html         # Hand Drums — Virtual Beat Pad
├── hand-drums.js           # Fingertip Hit Detection, Web Audio Percussion Synth
├── virtual-window.html     # Virtual Window — Scenic Views with Curtains
├── virtual-window.js       # Scene Rendering, Curtain Animation, Glass Wipe
├── wall-weather.html       # Wall Weather — Immersive Weather Projection
├── wall-weather.js         # 5 Weather Modes, Particle Systems, Ambient Audio
├── fireplace.html          # Fireplace — Cozy Projected Fire
├── fireplace.js            # Fire Particles, Logs, Embers, Crackling Audio
├── projected-shelf.html    # Projected Shelf — Interactive Physics Shelf
├── projected-shelf.js      # 2D Physics, Grab/Throw, Object Collision
├── wall-graffiti.html      # Wall Graffiti — Spray Paint Art
├── wall-graffiti.js        # Fist Detection, Spray Paint, Stencils, Drips
├── climbing-wall.html      # Climbing Wall — Virtual Rock Climbing
├── climbing-wall.js        # Route Generation, Sequential Grab, Timer
├── reactive-wallpaper.html # Reactive Wallpaper — Living Patterns
├── reactive-wallpaper.js   # Generative Patterns, Hand Distortion, HSB Color
├── camera-stream.html      # Mobile Camera Streamer
├── favicon.svg             # Project SVG Favicon
├── vercel.json             # Vercel Deployment Configuration
└── context.md              # Modular Architecture & Game Context
```

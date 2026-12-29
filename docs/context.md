# Hand Play Lab: module context

What every module does and how it works. For the folder layout, the shared engine and how to add a module, read [ARCHITECTURE.md](ARCHITECTURE.md). For what inspired the lab, read [RESEARCH.md](RESEARCH.md). The user-facing guide is `manual.html`.

Twenty-four modules plus a projector setup tool, all client-side. Hand tracking is **Google MediaPipe Hands**; sound is synthesised with the **Web Audio API**. Inspired by the interactive projection mapping builds of **@buildwbrendan**.

---

## Hub (`index.html`)

- Light theme, sticky-note wall. Each project is a note; note colour means type (yellow games, pink toys, blue ambience, green tools).
- Built at load time from the registry in `core/projects.js`. No project markup is written by hand.
- Filter chips (All, Games, Toys, Ambience, Tools); the choice is kept in the URL hash.
- The hero holds a small physics toy (balls you swat with the cursor) as a taste of the real thing.
- Links to `manual.html` (main action) and `projector-setup.html`.

## Shared engine (`core/lab-core.js`)

Used by modules 15 to 24, Koi Pond, Wall Weather (module 9) and Fireplace (module 10), and the setup page. Camera picker, wireless phone camera, mirror or projector mapping, gestures, mouse fallback, sound, and the toolbar extras. Details in ARCHITECTURE.md. The other modules numbered 1 to 14 predate it and carry their own MediaPipe setup (mirror mode only).

### CDN stack
- `p5.js 1.9.4`, `@mediapipe/hands`, `Lucide` icons, Google Fonts (Fredoka, Familjen Grotesk)
- `@mediapipe/camera_utils` in modules 1 to 14 only
- `PeerJS` and `qrcode-generator`, loaded on demand for the phone camera

---

## 🏓 1. Module: Ping Pong (AR Hand Keep-Up)
**Route / File:** [`ping-pong.html`](../ping-pong.html) • [`modules/ping-pong.js`](../modules/ping-pong.js)

### How AI Detects the Hands:
- **Model / Tool:** **Google MediaPipe Hands** (`@mediapipe/hands` v0.4 via WebAssembly SIMD & WebGL).
- **Landmark Mesh:** Tracks 21 3D joints per hand across palm, knuckles, and all 5 fingertips.
- **Hitbox Math:** Euclidean distance calculation $\sqrt{(x_1 - x_2)^2 + (y_1 - y_2)^2} < r_{\text{ball}} + r_{\text{node}}$ checked on all 21 keypoints.
- **Two-Hand Smash:** Detects proximity between both hands ($|y_1 - y_2| < 80\text{px} \land |x_1 - x_2| < 200\text{px}$) for $+135\%$ velocity boost.
- **Audio:** Web Audio API synthesizer with harmonic chord progressions on 5-hit streaks.

---

## 🖊️ 2. Module: Smart Wall Neon Marker & Giant Pen Tracker
**Route / File:** [`neon-marker.html`](../neon-marker.html)/Downloads/Code/pingpong/neon-marker.html) • [`modules/neon-marker.js`](../modules/neon-marker.js)/Downloads/Code/pingpong/neon-marker.js) • [`phone.html`](../phone.html)/Downloads/Code/pingpong/phone.html)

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
   - Connects Phone Camera via native USB-C webcam mode or wireless local WebRTC stream ([`phone.html`](../phone.html)/Downloads/Code/pingpong/phone.html)).

### Screen Perspective Calibration:
- **Homography Matrix ($H$)**: Solves an $8 \times 8$ Direct Linear Transform (DLT) matrix from 4 tapped screen corners:
  $$u = \frac{h_{00}x + h_{01}y + h_{02}}{h_{20}x + h_{21}y + 1}, \quad v = \frac{h_{10}x + h_{11}y + h_{12}}{h_{20}x + h_{21}y + 1}$$
- Allows the camera to be positioned at any angle (beside the TV or on a tripod) while strokes align with sub-pixel precision.

---

## 👤 3. Module: Shadow Play (Hand Shadow Physics)
**Route / File:** [`shadow-play.html`](../shadow-play.html) • [`modules/shadow-play.js`](../modules/shadow-play.js)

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
**Route / File:** [`portal.html`](../portal.html) • [`modules/portal.js`](../modules/portal.js)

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
**Route / File:** [`brick-breaker.html`](../brick-breaker.html) • [`modules/brick-breaker.js`](../modules/brick-breaker.js)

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
**Route / File:** [`light-switch.html`](../light-switch.html) • [`modules/light-switch.js`](../modules/light-switch.js)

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
**Route / File:** [`hand-drums.html`](../hand-drums.html) • [`modules/hand-drums.js`](../modules/hand-drums.js)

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
**Route / File:** [`virtual-window.html`](../virtual-window.html) • [`modules/virtual-window.js`](../modules/virtual-window.js)

Inspired by @buildwbrendan's projection window. A window frame on your wall reveals dynamic outdoor scenes you can cycle through.

### How It Works:
- **Window Frame:** Rendered with cross dividers, sill, and animated curtains with fold details.
- **4 Scenes:** Rain City (buildings with lit windows, diagonal raindrops, glass streaks), Beach (sunset gradient, sun, waves, palm trees, birds), Space (nebula clouds, twinkling stars, shooting stars, earth arc), Snow (hills, snow-covered trees, drifting snowflakes).
- **Hand Interaction:** Wipe the glass in rain scene, swipe left/right to change scene, pinch to toggle curtains.
- **Audio:** Transition sound on scene change, curtain rustle on toggle.
- **Keyboard:** 1-4 for scenes, C for curtains.

---

## 🌦️ 9. Module: Wall Weather (Immersive Weather Projection)
**Route / File:** [`wall-weather.html`](../wall-weather.html) • [`modules/wall-weather.js`](../modules/wall-weather.js)

Five kinds of weather for the wall, each one touchable. Runs on the shared engine, so it works with the camera picker, the phone camera and projector mode.

### How It Works:
- **Rain:** three depths of drops, drawn as three stroke calls a frame. A hand is an umbrella: drops burst on its upper side with a tick, and the air below it stays dry.
- **Thunder:** the same storm with forked lightning. The flash lights the clouds from inside; the thunder follows after a delay, later and quieter for a distant strike. Pinch calls a bolt down at your hand.
- **Snow:** flakes in three depths. A moving hand drags the air with it and swirls them; a fast sideways sweep raises a gust across the whole scene. A drift builds along the bottom.
- **Sunny:** a sun with turning rays, clouds sliding at two speeds, pollen that scatters from a hand, and birds that sing as they cross. Reach near the sun for a string of glare.
- **Aurora:** curtains built from thin columns of one stretched sprite, added together. They bend toward a hand and brighten; a hand moving through them plays a pentatonic note, higher to the right. Shooting stars now and then.
- **Painted once:** each scene's sky, hills, pines and ground go into an offscreen canvas the first time that weather is shown. Clouds are one tileable strip. A black fade on all four sides keeps a projector from throwing a bright frame.
- **Pools:** one pool of 120 particles serves whichever weather is showing; ripples and splashes use a second pool of 24. No `shadowBlur`, no per-frame gradients.
- **Changing weather:** swipe a real hand up or down, press 1 to 5 or the arrow keys, or use the toolbar. The scene closes to black and opens on the new one.
- **Audio (`Lab.sound`):** standing rain, wind and drone levels per scene, plus the event sounds above.

---

## 🔥 10. Module: Fireplace (Cozy Projected Fireplace)
**Route / File:** [`fireplace.html`](../fireplace.html) • [`modules/fireplace.js`](../modules/fireplace.js)

A brick fireplace with a fire you tend by hand. Runs on the shared engine, so it works with the camera picker, the phone camera and projector mode.

### How It Works:
- **Flames:** tongues (bezier flame shapes swaying on smooth noise, two per burning log and a tall one in the middle) drawn additively in three nested layers, plus a pool of soft flame sprites that break off them.
- **Painted once:** brickwork, mantle, hearth and andirons go into one offscreen canvas at full firelight. Each frame stamps it and lays a black wash over it, thinner when the fire is high, so the room brightens with the fire. Each log is two sprites: charred bark, and glowing cracks added as it catches.
- **Pools:** 84 flame particles, 24 embers, 12 smoke puffs. No per-frame allocation, no `shadowBlur`; glows are pre-rendered radial sprites.
- **Logs:** five slots on the pile. A new log falls in, lands, and takes about three seconds to catch. A sixth log burns the oldest away.
- **Hand Controls:** a real hand's height sets the fire (the mouse does not, so it can reach the buttons). Pinch adds a log. A fast sideways wave leans the flames, flares the fire and throws sparks.
- **Flame Levels:** Low, Medium, High from the toolbar or keys 1, 2, 3; L adds a log.
- **Audio (`Lab.sound`):** a steady roar that follows the fire's height, a draught hiss when fanned, crackles that each launch a visible spark, pops that throw a burst, and a thud when a log lands.

---

## 📚 11. Module: Projected Shelf (Interactive Physics Shelf)
**Route / File:** [`projected-shelf.html`](../projected-shelf.html) • [`modules/projected-shelf.js`](../modules/projected-shelf.js)

Project shelves onto your wall and interact with objects using hand gestures.

### How It Works:
- **Shelves:** 4 shelves with 12 physics objects (books, trophies, plants, picture frames, clock, vases).
- **Physics Engine:** Gravity, friction, bounce, object-to-object collision resolution.
- **Hand Interaction:** Pinch to grab objects, drag them around, throw with velocity transfer. Objects land on shelves realistically.
- **Visual Styles:** 3 themes (Modern, Rustic, Neon) changing shelf and object appearance.
- **Audio:** Thud on landing, clink on object collision, whoosh on throw.

---

## 🎨 12. Module: Wall Graffiti (Spray Paint Your Wall)
**Route / File:** [`wall-graffiti.html`](../wall-graffiti.html) • [`modules/wall-graffiti.js`](../modules/wall-graffiti.js)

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
**Route / File:** [`climbing-wall.html`](../climbing-wall.html) • [`modules/climbing-wall.js`](../modules/climbing-wall.js)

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
**Route / File:** [`reactive-wallpaper.html`](../reactive-wallpaper.html) • [`modules/reactive-wallpaper.js`](../modules/reactive-wallpaper.js)

Generative art patterns that react to your hand movements, projected as living wallpaper.

### How It Works:
- **4 Patterns:** Sine Waves (flowing wave field), Geometric (hexagonal tessellation), Organic (Perlin noise blobs), Galaxy (spiral particle system).
- **HSB Color Mode:** All patterns use HSB for smooth hue cycling.
- **Hand Distortion:** Open palm creates ripple effects, fist compresses the pattern around your hand.
- **Speed Toggle:** Switch between normal and fast pattern speeds.
- **Audio:** Ambient drone oscillator that shifts with pattern changes.

---

## 15. Module: Sticky Jumper (real notes as platforms)
**Route / File:** [`sticky-jumper.html`](../sticky-jumper.html) • [`modules/sticky-jumper.js`](../modules/sticky-jumper.js)

A projected character, Pip, walks and hops across platforms. The platforms are real sticky notes on the wall.

- **Note detection:** every 120 ms a 192×108 camera frame is matched against the note colour in HSV, grouped into blobs (`Lab.vision.findBlobs`), and each blob's corners are mapped to the screen with `Lab.camToScreen`. Detections are matched to the previous scan by distance and eased, and survive 450 ms of dropouts.
- **Colour choice:** presets (yellow, pink, green, blue, orange, off) or "Match my note", which samples the centre of the camera view.
- **Other platforms:** projected notes you drag with a pinch, and an open hand (the palm is a platform, so you can carry Pip).
- **Pip:** one-way platforms, rides moving platforms, hops at the end of a note and whenever a higher platform is within reach ahead. Collect every star to level up.
- **Projector detail:** real notes get an outline only, so projector light does not wash out the paper.

## 16. Module: Koi Pond
**Route / File:** [`koi-pond.html`](../koi-pond.html) • [`modules/koi-pond.js`](../modules/koi-pond.js)

- **Boids:** separation, alignment and cohesion, plus smooth-noise wandering and a soft pond edge.
- **Hands:** a slow hand (< 220 px/s) attracts the fish into an orbit; a fast one (> 520 px/s) scatters them with a speed burst. Pinch drops food and the school races for it; fish that eat grow a little.
- **Bodies:** nine segments dragged behind the head, with a wagging tail and fins. Lily pads drift and get nudged by hands. Ripples follow fast movement.

## 17. Module: Sand Fall
**Route / File:** [`sand-fall.html`](../sand-fall.html) • [`modules/sand-fall.js`](../modules/sand-fall.js)

- **Cellular automaton** on a grid of about 150 rows: grains fall, slide diagonally, water also spreads sideways, sand sinks through water. Two steps per frame, scanned from the end grains fall toward.
- **Hands as solids:** each hand's convex hull is rasterised into the grid every frame. Grains caught inside are shoved in the hand's direction of travel, else upward.
- **Pinch** pours a stream from the fingertips. Flip gravity, switch sand and water, automatic drain when the wall is 40% full.
- Rendered through a grid-sized `ImageData` scaled up without smoothing.

## 18. Module: Marble Run
**Route / File:** [`marble-run.html`](../marble-run.html) • [`modules/marble-run.js`](../modules/marble-run.js)

- **Pinch and move** draws a ramp (a polyline). Pinching a bell or the spout drags it instead. A fist rubs out ramps under it.
- **Physics:** circle against segment using the closest point, three sub-steps per frame against tunnelling, low restitution so marbles roll. Marbles also collide with each other, with bells, and with an open hand that passes on its velocity.
- **Sound:** a hard hit plucks a pentatonic note; shorter ramps are higher. Bells ring their own note.

## 19. Module: Blob Bop
**Route / File:** [`blob-bop.html`](../blob-bop.html) • [`modules/blob-bop.js`](../modules/blob-bop.js)

- 45 second rounds. Green blobs +10, gold +30 and brief, spiky −20.
- **A hit needs speed:** the hand must be over the blob and moving faster than about 330 px/s (or pinch, or click). Resting a hand does nothing.
- Streak multiplier up to ×5, spawn rate and blob lifetime tighten as the round goes on, best score kept in `localStorage`.
- **Dwell button:** hold a hand on the circle for 0.8 s to start, so no keyboard is needed at the wall.

## Shared outlines (`core/lab-zones.js`)

Outlines drawn around real objects on the wall, stored in `localStorage` (`lab.zones`) as screen fractions. Drawn in Wall Mapper, read by Wall Breaker, Wall Eyes and Laser Cat. Offers point-in-outline tests, circle collision with the outline edges, and a camera movement measure per outline.

## 20. Module: Wall Mapper (outline real objects)
**Route / File:** [`wall-mapper.html`](../wall-mapper.html) • [`modules/wall-mapper.js`](../modules/wall-mapper.js)

- **Edit:** trace around an object with the mouse (simplified with Ramer-Douglas-Peucker); a straight drag becomes a box. Click an outline to change its effect (glow, rainbow, sparkle, pulse) or delete it.
- **Play:** a hand entering an outline lights it and plays its note from a pentatonic scale, so the wall's objects form an instrument.
- **Any movement triggers (optional):** frame differencing inside each outline's patch of the camera image. A lit outline is skipped until it fades, because its own glow would retrigger it on a projector.

## 21. Module: Wall Breaker
**Route / File:** [`wall-breaker.html`](../wall-breaker.html) • [`modules/wall-breaker.js`](../modules/wall-breaker.js)

- Brick breaker with a hand-steered paddle; pinch launches.
- **Outlines are solid:** the ball is reflected around the normal of the outline edge it touched and the object flashes. Projected bricks are left out wherever they would overlap an outline.
- Four sub-steps per frame, constant ball speed, a minimum vertical speed so it never stalls sideways.

## 22. Module: Wall Eyes
**Route / File:** [`wall-eyes.html`](../wall-eyes.html) • [`modules/wall-eyes.js`](../modules/wall-eyes.js)

- A pair of eyes per wide outline, one large eye per tall one; three default pairs when nothing is outlined.
- Pupils are damped springs chasing the nearest hand; they widen as it approaches. Pairs blink together.
- Pinch or slap an eye and it squeezes shut and shudders. Twelve seconds with nobody around and they sleep; a returning hand startles them awake.

## 23. Module: X-ray Lens
**Route / File:** [`xray-lens.html`](../xray-lens.html) • [`modules/xray-lens.js`](../modules/xray-lens.js)

- The inside of the wall (studs, insulation, right-angle pipe runs, wiring, a leak) is generated into an offscreen buffer.
- Each frame the canvas is clipped to the lens circles and the buffer drawn through the clip. One lens per hand, or one large lens between two pinching hands.
- A mouse hides in the wall; hold a lens on it for 0.7 s and it runs to a new spot.

## 24. Module: Laser Cat
**Route / File:** [`laser-cat.html`](../laser-cat.html) • [`modules/laser-cat.js`](../modules/laser-cat.js)

- **State machine:** sit, stalk, chase, wiggle, pounce, proud, walk to bed, sleep.
- The dot follows the index fingertip, or a real laser pointer: the brightest pixels of a 160×90 frame count as the dot only if they form one compact spot.
- With outlines saved, the cat walks to the top of the nearest one to sleep.

## Tool: Projector Setup
**Route / File:** [`projector-setup.html`](../projector-setup.html) • [`modules/projector-setup.js`](../modules/projector-setup.js)

Nine-dot structured-light calibration with a four-corner manual fallback and a live hand test. See ARCHITECTURE.md, "Calibration".

## Tool: Phone camera
**Route / File:** [`phone.html`](../phone.html)

Opened on a phone. Streams its camera to the laptop over WebRTC (PeerJS), redials on its own, keeps the screen awake.

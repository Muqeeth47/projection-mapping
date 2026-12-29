# Architecture

Hand Play Lab is a static site. There is no build step and no server code: every page is plain HTML that loads a few scripts. Open `index.html` through any static server (or deploy the folder to Vercel) and it runs.

## Folder layout

```
/                     pages, one .html per module, so URLs stay short
  index.html          the hub (sticky-note wall), built from core/projects.js
  manual.html         the user manual: laptop, phone, projector
  projector-setup.html  camera-to-projector calibration
  phone.html          opened on a phone to turn it into the wireless camera
  ping-pong.html, koi-pond.html, ...   module pages
core/
  lab-math.js         pure maths and pixel helpers (homography, hull, blobs); runs in Node for tests
  lab-sound.js        the Web Audio synth: tone, noise, hiss
  lab-core.js         the engine: camera, tracking, mapping, gestures, mouse fallback, controls
  lab-fx.js           drawing helpers: offscreen layers, sprites, seeded random, particle pools
  lab-zones.js        outlines around real wall objects, shared between modules
  lab-plugs.js        switches a real smart plug (Shelly, Tasmota, or your own address) from an outline
  lab-chrome.css      design tokens + the light toolbar, camera panel and hint bar
  projects.js         the project registry the hub renders from
modules/
  <name>.js           one script per module, named after its page
tests/
  core.test.js        node tests for the maths, the vision helpers, plug addresses and the site's wiring
  hand-sim.js         browser tool: feeds made-up camera hands into the engine, to test without a camera
docs/
  ARCHITECTURE.md     this file
  context.md          what every module does and how
  RESEARCH.md         notes on the projects that inspired the lab
```

## How a frame gets from the camera to the wall

```
 camera (webcam | USB camera | phone over WebRTC)
        │  MediaStream
        ▼
 hidden <video>  ──────────────►  Lab.grabFrame()  ──►  colour/blob vision (sticky notes, calibration dots)
        │  one frame at a time
        ▼
 MediaPipe Hands  ──►  21 landmarks per hand, in camera space (0..1)
        │
        ▼
 Lab.camToScreen()   mirror mode:     x → 1 − x            (webcam facing you)
                     projector mode:  point × homography H  (camera facing the wall)
        │
        ▼
 Lab.update(w, h)  ──►  Lab.hands[]: pixels + pinch / fist / open / velocity, stable ids
        │
        ▼
 module draw()  ──►  <canvas> filling the window  ──►  screen or projector
```

The projector is not special to the code. It is a second display; the module's canvas is fullscreen on it. Black pixels emit no light, so module backgrounds are black and only the bright shapes appear on the wall.

## Camera sources

All three are handled in `core/lab-core.js` and chosen from the Camera panel on any module page.

| Source | How it arrives | Notes |
| --- | --- | --- |
| Laptop webcam, USB camera, phone plugged in as a USB webcam | `navigator.mediaDevices.getUserMedia` with a device picker (`enumerateDevices`) | The choice is remembered in `localStorage`. A saved camera that was unplugged falls back to any camera. |
| Phone, wireless | The laptop opens a PeerJS room named by a random 6 character code. `phone.html?room=CODE` calls it with the phone's camera. | Video travels phone to laptop peer to peer. Only the room code goes through PeerJS's public signalling server. The phone redials on its own when the laptop moves to another page. |

Browsers only allow camera access on `https://` or `localhost`. A phone cannot reach the laptop's `localhost`, so the phone link needs the deployed https address.

## Calibration (projector mode)

`projector-setup.html` finds the homography `H` that maps camera coordinates to screen coordinates:

1. Project black, average a few camera frames: the baseline.
2. Project one white dot at a known screen position, grab frames again.
3. Subtract. The brightness-weighted centroid of what got brighter is the dot in camera space (`Lab.vision.findDot`).
4. Repeat over a 3×3 grid, giving nine point pairs.
5. Least-squares fit `H` (`Lab.math.fitHomography`), drop dots whose error is more than three times the median, fit again.

The manual fallback takes four clicked corners. `H` is stored in `localStorage` under `lab.calib`, in normalised coordinates, so it holds at any resolution as long as modules run fullscreen on the same display.

## Outlines around real objects

`core/lab-zones.js` stores polygons the user traced around real things on the wall (in `wall-mapper.html`). They are kept in screen fractions in `localStorage` under `lab.zones`, and any module can load them:

```js
Lab.zones.list                          // [{ id, pts: [[nx, ny], ...], effect }]
Lab.zones.px(zone, w, h)                // outline in pixels
Lab.zones.bounds(zone, w, h)
Lab.zones.contains(zone, x, y, w, h)
Lab.zones.collideCircle(ball, w, h)     // pushes a circle out, returns the surface normal
Lab.zones.motion()                      // per-zone change in the camera image since last call
```

Because outlines are placed by eye on the projected picture, they work without calibration. Only `motion()` needs the camera mapping. A page that uses them loads `core/lab-zones.js` after the core scripts.

## The core API

```js
Lab.start({ maxHands: 2 });       // once, in setup(): camera + tracker + toolbar extras
Lab.update(width, height);        // every frame, before reading hands
for (const hand of Lab.hands) {
  hand.id            // stable while the hand stays in view
  hand.pts           // 21 landmarks, canvas pixels
  hand.palm, hand.index, hand.size
  hand.pinch, hand.pinchStart, hand.pinchEnd, hand.pinchPoint
  hand.open, hand.fist, hand.extended
  hand.vel, hand.speed            // pixels per second
  hand.hull          // convex outline, for silhouette collisions
  hand.mouse         // true when this "hand" is the mouse fallback
}
Lab.grabFrame(w, h)               // ImageData of the camera, for your own vision
Lab.camToScreen(nx, ny)           // map any camera point the same way hands are mapped
Lab.math.*   Lab.vision.*         // homography, hull, segments, blobs, HSV
Lab.sound.tone() .noise() .hiss() // small Web Audio synth
Lab.fx.offscreen() .rng() .radialSprite() .edgeShade() .pool() .scaled()
Lab.perf.fps, Lab.perf.quality    // measured frame rate; 0.4 to 1 detail level
```

The mouse fallback produces a hand-shaped ring of points with `pinch` on mouse down, so every module is usable without a camera.

## Adding a module

1. Copy a small page such as `koi-pond.html`. It needs a `#canvas-container`, a `.top-toolbar[data-lab]` holding the module's own buttons, and a `.status-badge` with a `#hint`.
2. Write `modules/<name>.js` in p5 global mode: call `Lab.start()` in `setup()`, `Lab.update(width, height)` first thing in `draw()`. Size things from `width`/`height`, not fixed pixels, so they hold up on a projector.
3. Keep the background black, and keep anything drawn on top of hands small: on a wall it lands on the player.
4. Add one entry to `core/projects.js`. The hub picks it up.
5. Describe it in `docs/context.md`.

The core adds the Camera, sound, fullscreen, hide and home buttons to the toolbar by itself, and handles the `F`, `H`, `M` and `P` keys. A module must not bind those.

A page loads the core as four plain scripts, in this order: `lab-math.js`, `lab-sound.js`, `lab-core.js`, `lab-fx.js` (then `lab-zones.js` if it uses outlines), then its module. They are classic scripts, not ES modules, on purpose: module scripts run after classic ones, and p5 global mode needs `setup` and `draw` to be globals.

## Frame rate and detail

Press `P` on any module page for a small meter: frames drawn per second, hand reads per second, and the detail level. The core measures the gap between `Lab.update()` calls. If the rate stays under 50 for a second and a half, `Lab.perf.quality` drops a step (down to 0.4); after six smooth seconds it climbs back. Modules use it through `Lab.fx.scaled(n)` for particle counts and by skipping optional layers. Gaps over 250 ms are ignored, so a background tab does not lower the detail.

## Testing without a camera

The mouse is one hand that can only open and pinch. `tests/hand-sim.js` goes further: it hands the engine 21 landmarks per hand, in camera coordinates, exactly where MediaPipe would, so mapping, smoothing, hand matching, pinch, fist and speed all run for real. It can show two hands, any of four hand shapes, a slow tracker (`HandSim.rate = 25`) and shaky landmarks (`HandSim.jitter = 3`), and it owns the clock so a frame is always 1/60 s.

```js
const s = document.createElement('script'); s.src = 'tests/hand-sim.js'; document.head.appendChild(s);
HandSim.start();
HandSim.workout();     // one hand, two hands, fist, pinch, swipes, nobody: returns what the engine saw
HandSim.run(60, i => [{ x: 0.3 + i * 0.005, y: 0.5, pose: 'fist' }]);
HandSim.stop();
```

It checks logic and thresholds. It cannot tell you how well MediaPipe sees your hands in your room's light.

## Drawing budget

The hand tracker shares the machine, so module drawing stays cheap:

- Paint anything static once into `Lab.fx.offscreen()` canvases in `setup()` and on resize, and stamp it with one `drawImage`.
- No `shadowBlur` in the frame loop. Glows are `Lab.fx.radialSprite()` images drawn with `globalCompositeOperation = 'lighter'`, or extra faint wide strokes.
- Particles live in fixed pools (`Lab.fx.pool`), about 120 at most. No `new` and no `splice` per frame.
- `pixelDensity(1)`, and bright scenes fade to black at the edges (`Lab.fx.edgeShade`), because a projector throws whatever is not black.

## Design rules for pages

The look is stationery: ivory card stock, ink outlines, sticky-note pastels. No framework default colours (Tailwind's indigo, slate, emerald, amber and so on), no stock fonts, no blur, no gradient text, no emoji, no template copy. `node tests/core.test.js` fails if any of those appear in a page, a core file or a module. Colours drawn on the wall are picked for a projector, bright on black, and are listed at the top of each module.

Tokens live at the top of `core/lab-chrome.css`: one ink colour, one paper colour, four sticky-note pastels that mean something (yellow games, pink toys, blue ambience, green tools) and a single cobalt accent reserved for the main action on a page. Display type is Fredoka, text is Familjen Grotesk. Controls use a 2px ink outline with a hard drop shadow.

## Third-party code

| Library | Licence | Used for |
| --- | --- | --- |
| p5.js 1.9.4 | LGPL-2.1 | canvas drawing loop |
| MediaPipe Hands 0.4.1675469240 | Apache-2.0 | hand landmarks |
| PeerJS 1.5.4 | MIT | phone camera link (loaded only when chosen) |
| qrcode-generator 1.4.4 | MIT | pairing QR code (loaded only when chosen) |
| Lucide 1.96.0 | ISC | icons |

All are loaded from public CDNs at run time; none are vendored.

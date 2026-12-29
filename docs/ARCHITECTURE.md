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
  lab-core.js         the shared engine (camera, tracking, mapping, gestures, sound, controls)
  lab-zones.js        outlines around real wall objects, shared between modules
  lab-chrome.css      design tokens + the light toolbar, camera panel and hint bar
  projects.js         the project registry the hub renders from
modules/
  <name>.js           one script per module, named after its page
tests/
  core.test.js        node tests for the math and vision helpers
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

Because outlines are placed by eye on the projected picture, they work without calibration. Only `motion()` needs the camera mapping. A page that uses them loads `core/lab-zones.js` after `core/lab-core.js`.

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
```

The mouse fallback produces a hand-shaped ring of points with `pinch` on mouse down, so every module is usable without a camera.

## Adding a module

1. Copy a small page such as `koi-pond.html`. It needs a `#canvas-container`, a `.top-toolbar[data-lab]` holding the module's own buttons, and a `.status-badge` with a `#hint`.
2. Write `modules/<name>.js` in p5 global mode: call `Lab.start()` in `setup()`, `Lab.update(width, height)` first thing in `draw()`. Size things from `width`/`height`, not fixed pixels, so they hold up on a projector.
3. Keep the background black, and keep anything drawn on top of hands small: on a wall it lands on the player.
4. Add one entry to `core/projects.js`. The hub picks it up.
5. Describe it in `docs/context.md`.

The core adds the Camera, sound, fullscreen, hide and home buttons to the toolbar by itself, and handles the `F`, `H` and `M` keys.

## Two generations of modules

The ten newest modules, Fireplace, Wall Weather and the setup page use `core/lab-core.js`, so they get the camera picker, the phone link and projector calibration. The twelve other older modules still carry their own copy of the MediaPipe setup and always run in mirror mode. They share the visual chrome through `core/lab-chrome.css`. Porting one means replacing its `initMediaPipe` and landmark mirroring with `Lab.start()` / `Lab.update()`.

## Design rules for pages

Tokens live at the top of `core/lab-chrome.css`: one ink colour, one paper colour, four sticky-note pastels that mean something (yellow games, pink toys, blue ambience, green tools) and a single cobalt accent reserved for the main action on a page. Display type is Fredoka, text is Familjen Grotesk. Controls use a 2px ink outline with a hard drop shadow.

## Third-party code

| Library | Licence | Used for |
| --- | --- | --- |
| p5.js 1.9.4 | LGPL-2.1 | canvas drawing loop |
| MediaPipe Hands | Apache-2.0 | hand landmarks |
| PeerJS 1.5.4 | MIT | phone camera link (loaded only when chosen) |
| qrcode-generator 1.4.4 | MIT | pairing QR code (loaded only when chosen) |
| Lucide | ISC | icons |

All are loaded from public CDNs at run time; none are vendored.

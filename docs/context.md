# Hand Play Lab: module context

What every module does and how it works. For the folder layout, the shared engine and how to add a module, read [ARCHITECTURE.md](ARCHITECTURE.md). For what inspired the lab, read [RESEARCH.md](RESEARCH.md). The user-facing guide is `manual.html`.

Twenty-six modules plus a projector setup tool, all client-side. Hand tracking is **Google MediaPipe Hands**; sound is synthesised with the **Web Audio API**. Inspired by the interactive projection mapping builds of **@buildwbrendan**.

---

## Hub (`index.html`)

- Light theme, sticky-note wall. Each project is a note; note colour means type (yellow games, pink toys, blue ambience, green tools).
- Built at load time from the registry in `core/projects.js`. No project markup is written by hand.
- Filter chips (All, Games, Toys, Ambience, Tools); the choice is kept in the URL hash.
- The hero holds a small physics toy (balls you swat with the cursor) as a taste of the real thing.
- Links to `manual.html` (main action) and `projector-setup.html`.

## Shared engine (`core/`)

Every module uses it. `lab-math.js` (homography, geometry, pixel helpers), `lab-sound.js` (the synth), `lab-core.js` (camera picker, wireless phone camera, mirror or projector mapping, gestures, mouse fallback, toolbar extras, frame-rate meter) and `lab-fx.js` (offscreen layers, sprites, seeded random, particle pools). Details in ARCHITECTURE.md.

### CDN stack
- `p5.js 1.9.4`, `@mediapipe/hands@0.4.1675469240`, `lucide@1.96.0`, Google Fonts (Fredoka, Familjen Grotesk). Versions are pinned so an upstream release cannot change the site.
- `PeerJS` and `qrcode-generator`, loaded on demand for the phone camera

---

## 🏓 1. Module: Ping Pong (AR Hand Keep-Up)
**Route / File:** [`ping-pong.html`](../ping-pong.html) • [`modules/ping-pong.js`](../modules/ping-pong.js)

- **Play:** keep the ball in the air. Any of the 21 points of a hand bats it; both palms close together is a smash. The mouse is one round bat.
- **Start:** pinch, click or Space. Enter pauses (P belongs to the engine). 1, 2, 3 pick Easy, Medium, Hard; changing level restarts, because ball size and gravity belong to the level.
- **Field:** the game still runs in its original 640 x 480 units, scaled to fill the window, so speeds and radii are unchanged.
- Power-ups, streaks and the shield are as before. Score, best and shield state show in the hint bar and on the canvas.

---

## 🖊️ 2. Module: Smart Wall Neon Marker & Giant Pen Tracker
**Route / File:** [`neon-marker.html`](../neon-marker.html) • [`modules/neon-marker.js`](../modules/neon-marker.js)

- **Draw:** point one finger and the fingertip draws. Holding a pen (other fingers out), the tip is projected 1.65 finger-lengths past the index finger and draws while pinched. With the mouse, hold and drag. Two hands can draw at once.
- **Glow without `shadowBlur`:** each line is two faint wide passes, the colour tube and a white core. Finished lines are painted once into an offscreen layer; the eraser cuts them out of that layer.
- **Controls:** five colours (1 to 5), eraser (E), clear (C), brush thickness slider.
- The module's old private four-corner calibration is gone: the engine's projector calibration replaces it.

---

## 👤 3. Module: Shadow Play (Hand Shadow Physics)
**Route / File:** [`shadow-play.html`](../shadow-play.html) • [`modules/shadow-play.js`](../modules/shadow-play.js)

- **Hand as a solid:** the convex hull of each hand (`hand.hull`) pushes boxes and balls away from the palm and passes on the hand's speed.
- **Mouse:** the ring round the pointer pushes; a click drops one shape.
- **Keys:** B boxes, N balls, X mix, C clear, G gravity. Sparks are capped at 200. Physics is per frame.

---

## 🌀 4. Module: Portal (Pinch-to-Open Portals)
**Route / File:** [`portal.html`](../portal.html) • [`modules/portal.js`](../modules/portal.js)

- **Pinch** on empty wall opens a portal at the pinch point (three at most; the oldest goes). Pinch a portal to close it. A palm near a portal ripples it.
- **Worlds:** W steps through them; 1, 2, 3 pick the ring colour; C closes all.
- The ring glow is a pre-rendered sprite.

---

## 🧱 5. Module: Brick Breaker (Hand-Controlled Paddle)
**Route / File:** [`brick-breaker.html`](../brick-breaker.html) • [`modules/brick-breaker.js`](../modules/brick-breaker.js)

- **Paddle:** follows the palm sideways, and vertically in the lower half. With the mouse it follows the cursor on the bottom line.
- **Pinch or Space** goes to the next level after a clear and restarts after game over. Enter pauses, R starts a new game.
- Bricks glow with a wider faint outline, the ball with a sprite. Score, level, lives and bricks left sit in the hint bar and on the canvas.

---

## 💡 6. Module: Light Switch (Flick the Light)
**Route / File:** [`light-switch.html`](../light-switch.html) • [`modules/light-switch.js`](../modules/light-switch.js)

- **Flick** a fingertip fast up or down across the projected switch, or pinch it, and the room's lights go on or off (500 ms cooldown per hand). Space or S also toggles.
- **Rooms:** bedroom, hallway, studio (1 to 3). The lit room fades to black at the edges for the projector.

---

## 🥁 7. Module: Hand Drums (Virtual Beat Pad)
**Route / File:** [`hand-drums.html`](../hand-drums.html) • [`modules/hand-drums.js`](../modules/hand-drums.js)

- **Ten fingertips:** each fingertip (`pts[4, 8, 12, 16, 20]` of two hands) plays a pad when it crosses into it, with a 0.1 s cooldown per fingertip. Click a pad with the mouse, or press 1 to 9.
- **Three kits** (classic, electronic, lo-fi), all built from `Lab.sound.tone` and `Lab.sound.noise`. Two pad layouts.

---

## 🪟 8. Module: Virtual Window (Scenic Views with Curtains)
**Route / File:** [`virtual-window.html`](../virtual-window.html) • [`modules/virtual-window.js`](../modules/virtual-window.js)

A framed window in a dark wall, with curtains, looking out on one of four views.

- **Parallax:** each view is four layers painted once, wider than the pane. They slide by different amounts as the hands (the viewer) move: the far layer follows you, the layer just outside the glass barely moves. This is what makes it read as a window.
- **Rain city:** the pane is misted. A hand wipes it clear; drops run down the glass and cut trails; the mist creeps back. The mist is a half-size canvas, erased with `destination-out` and topped up twice a second.
- **Beach:** sunset, glints on the water, three lines of surf with a surf sound that follows them, gulls that keep clear of a hand.
- **Space:** nebula, ringed planet, twinkling stars. Pinch in the sky for a shooting star.
- **Snow:** mountains, pines, a cabin with a firelit window, three depths of flakes. Frost grows in from the pane's edges and melts under a hand.
- **Curtains:** pinch the cloth or its leading edge and drag; C or the button toggles. The cloth is one pre-rendered strip squeezed sideways, so its folds bunch as it gathers. Closed curtains dim the room light and muffle the sound.
- **Room light:** the wall and frame exist twice, dark and lit by the current view; the lit one is blended in by how open the curtains are.
- **Change view:** fast sideways swipe (real hands), 1 to 4, arrow keys or the toolbar.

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

- **Pinch** within 80 px of a thing picks up the nearest; moving carries it; letting go drops or throws it with the hand's velocity. Only the hand that grabbed a thing moves it.
- **Styles:** modern, rustic, neon (1 to 3). R puts everything back.

---

## 🎨 12. Module: Wall Graffiti (Spray Paint Your Wall)
**Route / File:** [`wall-graffiti.html`](../wall-graffiti.html) • [`modules/wall-graffiti.js`](../modules/wall-graffiti.js)

- **Spray:** a closed hand (`hand.extended === 0`) sprays at the index fingertip; an open hand only aims. Shake the can side to side to rattle it. With the mouse, hold the button.
- **Controls:** five colours (1 to 5), three sizes (6, 7, 8), stencils (T), clean wall (C).
- The brick wall is a seeded texture painted once, fading to black at the edges. Spray sound is `Lab.sound.hiss`.

---

## 🧗 13. Module: Climbing Wall (Virtual Rock Climbing)
**Route / File:** [`climbing-wall.html`](../climbing-wall.html) • [`modules/climbing-wall.js`](../modules/climbing-wall.js)

- **Climb:** any hand point touching one of the next three holds grabs it. Routes are generated fresh; difficulty 1 to 3, N for a new route, T for the timer.
- With the mouse, hold the button on a hold.

---

## 🌊 14. Module: Reactive Wallpaper (Living Hand-Reactive Patterns)
**Route / File:** [`reactive-wallpaper.html`](../reactive-wallpaper.html) • [`modules/reactive-wallpaper.js`](../modules/reactive-wallpaper.js)

- **Four patterns** (waves, geometric, organic, galaxy; 1 to 4). Each hand bends the pattern around its palm: an open hand pushes one way, a closed hand or pinch the other, and faster moves dent more.
- S cycles speed. Organic uses larger tiles when `Lab.perf.quality` drops.
- The drone is an oscillator on the engine's audio context, so it obeys the mute button.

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
- **Look:** a felt pegboard painted once; glass marble sprites that turn as they roll; brass bell sprites; everything throws a soft shadow down and to the right; struck ramps glow; sparks on hard hits.
- **Pools:** 48 marbles and 60 sparks, fixed. Nothing is allocated while it runs.
- **Sound:** a hard hit plucks a pentatonic note with a knock under it; shorter ramps are higher. Bells ring their own note. Marbles click on each other, and a rolling hiss follows the fastest rolling marble.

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
- **Smart plug (optional):** select an outline, press Smart plug, and give it a plug on your network. Touching the outline then switches the real thing: outline the lamp, touch the lamp, the lamp turns on. A touch either flips the plug or turns it on for a set number of seconds after the last touch. See `core/lab-plugs.js` below.

## Smart plugs (`core/lab-plugs.js`)

Builds the web address for a plug and calls it. Knows Shelly first generation (`/relay/0?turn=on`), Shelly Plus and Pro (`/rpc/Switch.Set?id=0&on=true`), Tasmota (`/cm?cmnd=Power%20On`), and "other", where you paste one address for on and one for off (a home hub's webhook, an ESP32, anything). The plug is saved on its outline in `lab.zones`.

- **Needs http://localhost.** A browser will not let an https page call a plain http address on your network, so plugs do not work from the deployed site. Run `python -m http.server 8123` and open the lab from there. The panel says so when it applies.
- **"Sent", not "confirmed".** The plug's answer cannot be read across origins. A plug that is off at the wall shows as "No answer".
- Calls are at most one every 0.7 s per plug, so a hand resting on an outline's edge cannot chatter a relay.
- Tested against a stand-in server that logs the calls, not against a physical plug.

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

## 25. Module: Pose Lock
**Route / File:** [`pose-lock.html`](../pose-lock.html) • [`modules/pose-lock.js`](../modules/pose-lock.js)

After Brendan's body-in-outline trigger, done with hands so it needs no body tracker.

- Outlines appear on the wall, each asking for a hand shape: open, fist or pinch. Hold every outline at once for 0.55 s and the round locks in.
- The bright part of each ring is the time left. Rounds shorten as the streak grows (5 s down to 1.8 s). A miss resets the streak, not the score.
- Two outlines per round once two real hands have been seen; one outline, open or pinch only, with the mouse.
- Best score is kept in `localStorage` (`lab.poselock.best`).

## 26. Module: Camera Portal
**Route / File:** [`camera-portal.html`](../camera-portal.html) • [`modules/camera-portal.js`](../modules/camera-portal.js)

After Brendan's live camera portal.

- The wall stays black. The camera picture shows only inside round portals: one follows each open hand, and a pinch pins one to the wall (four at most). Pinch a pinned portal to close it.
- **Feed:** each frame the camera is copied once into a 480 x 270 canvas. A portal is that canvas drawn full-screen through a circular clip.
- **Echo:** every third feed goes into a ring of 30 canvases; Echo shows the oldest, about a second and a half ago.
- **Negative and Heat** use the canvas `filter` property. Browsers without it show the plain picture.
- With no camera there is a moving test picture, so everything can be tried with the mouse.
- In projector mode the picture is not registered to the wall; pointed at its own projection it makes a hall-of-mirrors loop.

## Tool: Projector Setup
**Route / File:** [`projector-setup.html`](../projector-setup.html) • [`modules/projector-setup.js`](../modules/projector-setup.js)

Nine-dot structured-light calibration with a four-corner manual fallback and a live hand test. See ARCHITECTURE.md, "Calibration".

## Tool: Phone camera
**Route / File:** [`phone.html`](../phone.html)

Opened on a phone. Streams its camera to the laptop over WebRTC (PeerJS), redials on its own, keeps the screen awake.

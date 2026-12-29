# Research: the builds that inspired the lab

Notes on the projects of **@buildwbrendan** ("Playful tech no one asked for"), gathered on 2026-12-25, and how each one maps to a module here.

## Sources and their limits

- His YouTube channel is all Shorts (35 at the time). The notes below come from those titles and YouTube's auto-generated captions. Each id is `https://www.youtube.com/shorts/<id>`.
- `buildwbrendan.com` is a page of links, with no project write-ups. Patreon has one locked post (a portal parts list).
- No articles or forum threads turned up. TikTok, Instagram and X were not read.
- He does not name a camera model, a library or a language in any caption, and never mentions a depth sensor. Anything marked *inferred* is our reading, not his words.
- No transcript API key was available in this project, so nothing beyond the public captions was used.

## How he works (as stated)

- **The core tool is an outline editor.** A program lets him draw borders around real objects inside the projected picture and attach code to each one. Most of the numbered series reuses it.
- **Triggers grew in three steps:** a mouse click on an outline, then a person standing inside a projected outline, then any object entering the camera's view of it.
- **Camera placement:** mounted on the projector, or simply the laptop webcam.
- **Camera to projector mapping** is only described for the Shadows series: a calibration program projects a known pattern so the camera can work out sizes on the wall. *Inferred:* a homography. Before that, outlines were placed by eye in projector space, which needs no calibration.
- **Tracking is done with simple cues:** brightness contrast, a laser dot, a head position, a custom crayon. No heavy models are mentioned.
- **Physical outputs go over Wi-Fi:** a smart switch for a lamp, a hacked bulb remote, a motorised guide rail.

## Project by project

| # | His build (Short id) | What happens | Here |
| --- | --- | --- | --- |
| 1 | Lamp control (6wQfp8yCrjE) | Click a projected border around a real lamp and it turns on | **Wall Mapper**: outline objects, touch to trigger. We light and sound them; no smart-home hardware |
| 2 | Bookshelf (jg3tp7TqbPE) | Outlined shelf objects get colours and sounds; one makes a real book fall | **Wall Mapper** effects; Projected Shelf is the all-virtual cousin |
| 3 | Real-life Brick Breaker (f4kEfAOOKRw) | The ball bounces off real wall objects; a motor rail is the paddle | **Wall Breaker**: ball reflects off your outlines; a hand is the paddle |
| 5 | Interactive Brick Breaker (X_XY_rvEdFc) | The game is driven by whether a person is inside a projected outline | Brick Breaker (hand paddle). Pose Lock does the outline trigger with hands |
| 7 | See through walls (U7hXBdApDXo) | A tracked magnifying glass reveals a video of wiring inside the lens | **X-ray Lens**: the hand is the lens, the wall interior is generated |
| 9 | Drawing on walls (45cBu-adFng) | A giant crayon with touch-sensing electronics draws projected lines | Neon Marker (colour-tracked pen, no electronics) |
| 10 | Portals (ew5zPCfxfgI) | Camera sees one side of a frame, projector shows it mirrored on the other; anything entering triggers | Portal (pinch-opened, generated worlds) and Camera Portal (the live camera inside round portals) |
| 12, 13 | Light flick, light switch (Q4XE-mx-yuo, 0pk7Eo_EoEU) | A flick sends light between real bulbs | Light Switch (projected room) |
| 14 | Interactive eyes (Dxk0ZrARj9Q) | Eyes projected on objects, tracked sunglasses, eyeball physics | **Wall Eyes**: eyes on your outlines, spring-driven pupils. Drawn from scratch; his version adapts the open-source Uncanny Eyes, ours does not |
| 15 | Shadows series (u9ZmpTxhIxI and others) | Projected black reads as shadow; ten shadow modes; calibration by projected pattern | Shadow Play; the nine-dot calibration in Projector Setup is the same idea |
| 16 | Digital cat (E2g8VQXyY5w, EMYwXmk9obI) | A cat character visits wall objects, later chases a tracked laser pointer | **Laser Cat**: finger or real laser, naps on your outlines |
| 4, 6, 8, 17 | Popcorn rail, fire, Doodle Jump tilt rig, printer lamp | Mostly mechanical builds | Not built: they need custom hardware |

## Ours, not his

Sticky Jumper (real sticky notes as platforms), Koi Pond, Sand Fall, Marble Run and Blob Bop are original to this lab, as are the older ambience modules. The sticky-note idea came from wanting a second way, besides outlines, for real objects to enter the game: colour detection instead of hand-drawn borders.

## Ideas left on the table

- **Person-in-outline trigger** (his #5): Pose Lock covers it with hands. A whole-body version still needs a body or silhouette detector; MediaPipe Pose would do, at the cost of a second model.
- **Live portal** (his #10): Camera Portal shows the feed inside portals. Still open: tying a portal to an outline from Wall Mapper, registered to the wall.
- **Shadow mirrors** (his favourite shadow mode): project a mirrored copy of the real shadow's silhouette.
- **Real-world outputs:** built. An outline in Wall Mapper can switch a smart plug over its local web address (`core/lab-plugs.js`). Still open: lights with colour (Hue, WLED).

/**
 * The project registry. The hub (index.html) builds itself from this list,
 * so adding a module means adding one entry here plus its page and script.
 */
window.LAB_GROUPS = {
  game: { label: 'Games', dot: 'var(--note-yellow)' },
  toy: { label: 'Toys', dot: 'var(--note-pink)' },
  ambient: { label: 'Ambience', dot: 'var(--note-blue)' },
  tool: { label: 'Tools', dot: 'var(--note-green)' }
};
window.LAB_PROJECTS = [
  // built on the outline tool, after @buildwbrendan's wall projects
  { href: 'wall-mapper.html', name: 'Wall Mapper', group: 'tool', icon: 'scan-line', isNew: true, line: 'Outline your real lamp, shelf and frames. Touch them and they light up, sing, or switch a real smart plug.', how: 'Trace with the mouse' },
  { href: 'wall-breaker.html', name: 'Wall Breaker', group: 'game', icon: 'gamepad-2', isNew: true, line: 'Brick breaker where the ball bounces off the real things on your wall.', how: 'Slide, pinch to launch' },
  { href: 'wall-eyes.html', name: 'Wall Eyes', group: 'ambient', icon: 'eye', isNew: true, line: 'Your furniture grows eyes that follow you, blink and doze off.', how: 'Wave, poke' },
  { href: 'xray-lens.html', name: 'X-ray Lens', group: 'toy', icon: 'search', isNew: true, line: 'Your hand is a lens that shows the pipes, wires and mice inside the wall.', how: 'Open hand' },
  { href: 'laser-cat.html', name: 'Laser Cat', group: 'toy', icon: 'cat', isNew: true, line: 'A cat on your wall that stalks and pounces on a dot, or a real laser pointer.', how: 'Point a finger' },
  { href: 'pose-lock.html', name: 'Pose Lock', group: 'game', icon: 'scan-face', isNew: true, line: 'Outlines appear on the wall. Fit your hands into them before time runs out.', how: 'Open, fist, pinch' },
  { href: 'camera-portal.html', name: 'Camera Portal', group: 'toy', icon: 'aperture', isNew: true, line: 'Holes in the wall that show the camera: live, delayed, negative or as heat.', how: 'Open hand, pinch' },
  { href: 'sticky-jumper.html', name: 'Sticky Jumper', group: 'game', icon: 'sticky-note', isNew: true, line: 'Real sticky notes on your wall become platforms for a tiny jumper.', how: 'Move notes, open hand' },
  { href: 'marble-run.html', name: 'Marble Run', group: 'toy', icon: 'spline', isNew: true, line: 'Draw ramps in the air. Marbles roll down them and play a tune.', how: 'Pinch to draw' },
  { href: 'koi-pond.html', name: 'Koi Pond', group: 'ambient', icon: 'fish', isNew: true, line: 'Koi follow a slow hand, bolt from a fast one and race for food.', how: 'Wave, pinch to feed' },
  { href: 'sand-fall.html', name: 'Sand Fall', group: 'toy', icon: 'hourglass', isNew: true, line: 'Rainbow sand pours down the wall and piles up in your palms.', how: 'Open hand, pinch' },
  { href: 'blob-bop.html', name: 'Blob Bop', group: 'game', icon: 'ghost', isNew: true, line: 'Critters pop out of the wall. Slap them before they duck.', how: 'Swing fast' },
  { href: 'ping-pong.html', name: 'Ping Pong', group: 'game', icon: 'circle-dot', line: 'Keep the ball in the air with both hands. Power-ups and streaks.', how: 'Two hands' },
  { href: 'brick-breaker.html', name: 'Brick Breaker', group: 'game', icon: 'brick-wall', line: 'Your hand is the paddle. Break bricks, catch power-ups, level up.', how: 'Slide your hand' },
  { href: 'climbing-wall.html', name: 'Climbing Wall', group: 'game', icon: 'mountain', line: 'Race up a new climbing route every time, hold by hold.', how: 'Grab in order' },
  { href: 'shadow-play.html', name: 'Shadow Play', group: 'toy', icon: 'hand', line: 'Your hand’s shadow turns solid and shoves boxes and balls around.', how: 'Push and fling' },
  { href: 'portal.html', name: 'Portal', group: 'toy', icon: 'orbit', line: 'Pinch to tear open a glowing portal into another world.', how: 'Pinch' },
  { href: 'hand-drums.html', name: 'Hand Drums', group: 'toy', icon: 'drum', line: 'A beat pad on the wall. Ten fingers, three drum kits.', how: 'Tap with fingertips' },
  { href: 'wall-graffiti.html', name: 'Wall Graffiti', group: 'toy', icon: 'spray-can', line: 'Spray paint a brick wall. Shake the can to switch colour.', how: 'Fist to spray' },
  { href: 'projected-shelf.html', name: 'Projected Shelf', group: 'toy', icon: 'library', line: 'Shelves of things you can pick up, drag and throw.', how: 'Pinch to grab' },
  { href: 'light-switch.html', name: 'Light Switch', group: 'ambient', icon: 'lightbulb', line: 'Flick a projected switch and the whole room reacts.', how: 'Swipe up or down' },
  { href: 'virtual-window.html', name: 'Virtual Window', group: 'ambient', icon: 'blinds', line: 'A window onto rain, a beach, space or snow. The view shifts as you move.', how: 'Move, wipe, pinch' },
  { href: 'wall-weather.html', name: 'Wall Weather', group: 'ambient', icon: 'cloud-rain', line: 'Rain, thunder, snow, sun or aurora. Each one reacts to your hands.', how: 'Swipe up or down' },
  { href: 'fireplace.html', name: 'Fireplace', group: 'ambient', icon: 'flame', line: 'A cosy fire. Raise your hand to stoke it, pinch to add a log.', how: 'Raise, pinch' },
  { href: 'reactive-wallpaper.html', name: 'Reactive Wallpaper', group: 'ambient', icon: 'waves', line: 'Living patterns that ripple around your hands.', how: 'Open hand, fist' },
  { href: 'neon-marker.html', name: 'Neon Marker', group: 'tool', icon: 'pen-tool', line: 'Turn a real pen into a glowing neon marker on a TV or wall.', how: 'A bright pen' },
  { href: 'projector-setup.html', name: 'Projector Setup', group: 'tool', icon: 'scan', line: 'Line the camera up with the projected picture in ten seconds.', how: 'Nine dots' }
];


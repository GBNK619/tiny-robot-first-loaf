# Strategy — tiny-robot-first-loaf

## The joke

A tiny, earnest kitchen robot has baked its very first sourdough loaf and is
absolutely bursting with pride — even though the loaf is hilariously lopsided,
one end tall and round, the other sagging and drooping over the edge of the
tray. The robot is dusted head-to-toe in flour, chef hat askew, a flour
handprint slapped on its apron, yet it gazes up at the loaf like it just won
a trophy. One curl of steam even blooms into a heart. The comedy is the gap
between the robot's pride and the loaf's shape; no text needed.

## Composition

- The robot stands tiptoe on a small wooden stool at left-center, which makes
  it feel tiny and stretches its thin arms along a long diagonal tray that
  carries the eye rightward to the loaf.
- The huge drooping loaf dominates the right half, silhouetted against the
  glowing arched mouth of a brick oven, so the warm rim light and orange glow
  frame it as the prize.
- A deep navy-teal night kitchen (instead of a flat beige daytime one) with a
  warm pendant-lamp spotlight gives high contrast: cream robot, coral accents,
  golden crust — big shapes that stay readable at thumbnail size.
- Small storytelling props stay at the edges: tipped flour sack with spill and
  footprints, rolling pin, wheat stalks, shelf of jars.

## Technique

- Dependency-free Node only: a hand-rolled rasteriser (alpha-blended pixels,
  ellipses, polygons, thick lines, arc strokes) draws into a 1024×1024 RGBA
  buffer, and a hand-rolled PNG encoder (own CRC32 table plus
  `node:zlib` `deflateSync`) writes `entry.png` under 1 MiB.
- Fully deterministic: a seeded PRNG drives every speckle, no `Date` and no
  `Math.random`, so every run produces byte-identical output.
- Output goes to `MAKEFUN_OUTPUT_DIR` (default `/output`), with explicit
  validation of buffer length, PNG signature, and the 1 MiB size limit.

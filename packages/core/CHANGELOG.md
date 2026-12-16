# @alexinea/garden-graph-core

## 0.2.0

### Minor Changes

- Node shapes and card sizes as data: `DEFAULT_CARD_SIZE`, `FALLBACK_CARD_SIZE`, `CARD_PORT`, `CARD_READABLE_WIDTH`, `cardSize()`, `isCardShape()`, `toShapeSize()`, `cardHalfWorld()`, `cardHalfDiagonal()`. `normalizeGraph(input, { shapes })` fills `shape` / `w` / `h` on each node; nodes without a shape rule stay circles and the default output is byte-identical to 0.1.0. Shape does not enter `structuralSignature()`, so resizing never re-lays out.
- Card packing on top of any layout: `cardPack()`, `cardOverlaps()`, `CARD_PACK_DEFAULTS`. Footprint is derived from area and aspect, separated by AABB with a weak re-anchor, then a closing pure-separation pass — force, constellation and array all keep working with cards. `layoutMetrics()` dispatches overlap by shape.
- Geometry and camera helpers for cards: `rectPort()` (edge attaches on the card border, shared by every front end), `scaleForCardWidth()` (the readable floor: the narrowest card is kept at least 168px wide), and `layoutBounds(layout, extra)` so `fitCamera` accounts for card extents instead of node centres only.
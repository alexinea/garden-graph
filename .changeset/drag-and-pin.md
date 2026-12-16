---
"@alexinea/garden-graph": minor
---

Node drag and pinning (backlog #5, decision D15).

- Pressing a node with the primary button drags that node instead of the camera; moving past the 4px click slop pins it at the dropped world position (quantized to 4 decimals) while edges and card ports follow live. A press that never moves is still a click.
- Double-clicking a node toggles its pin; double-clicking empty space still refits. Pinned nodes keep their position across `setMode`, `setCards` / `setShapes` and `setGraph`, and are dropped when their node disappears.
- New on the handle: `pinned`, `pin(id, at?)`, `unpin(id)`, `setPins(pins)`. New on `createGraph`: `pins`, `onPinsChange`. `renderFrame` accepts `pinned` and draws an accent dot at the node's upper-right (outside the corner for cards).
- New exports: `applyPins`, `quantizePin`, `readPins`, `snapshotPins`, type `PinnedPositions`.
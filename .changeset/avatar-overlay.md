---
"@alexinea/garden-graph": minor
---

Avatar discs and the host overlay hook (backlog #3, decision D17).

- `createGraph` accepts `avatar(node)`: the host returns a decoded `CanvasImageSource` (or `null` to keep the dot). The engine centre-crops it into a circular disc sized by `avatarRadius(radius)` (10–18px), draws the background isolation ring and hairline, and moves match / hover rings and the pin mark onto the disc. Cards never take avatars.
- `createGraph` accepts `drawOverlay(ctx, frame)`: called once per frame after nodes and before labels, wrapped in `save` / `restore`. `frame.nodes` carries the engine's own per-node `screen`, `radius`, `avatarRadius`, `alpha` (dimming and intro already folded in), `culled`, `hit`, `match`, so host-drawn overlays (avatar bubble rings, badges) line up exactly.
- `renderFrame` accepts the same `avatar` / `drawOverlay` options; the `Canvas2D` interface now includes `clip` and `drawImage`.
- New exports: `avatarRadius`, `AVATAR_RADIUS`, `isDarkTheme`, and the `OverlayFrame` / `OverlayNode` types.
- `sample/live.html` gains an「头像」toggle (generated 64×64 discs on the 8 `core` nodes plus 0.9s bubble rings drawn from `drawOverlay`); `pnpm smoke:interaction` asserts the avatar hook is polled, bubble rings are drawn, and the host stops repainting after 0.9s (screenshot: `artifacts/live-avatars.png`).
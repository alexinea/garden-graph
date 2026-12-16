---
"@alexinea/garden-graph": minor
---

Optional minimap module (backlog #2, decision D18).

- New `createMinimap({ container, graph, theme?, padding?, throttle?, navigate?, visible?, onUpdate? })`: mounts a canvas inside `container` (or uses a `<canvas>` passed directly), draws a bird's-eye thumbnail and the main viewport rectangle from the same `scene` and `camera`, repaints (throttled to 120ms, with a trailing frame) on `graph.subscribe`, and recentres the main graph through `graph.centerOn()` on click / drag. Returns a `MinimapHandle` (`canvas`, `metrics`, `render(force?)`, `setTheme()`, `destroy()`).
- Pure helpers for hosts that own their 2D context: `renderMinimap(ctx, view)`, `minimapMetrics(scene, width, height, padding?, visible?)`, `minimapPoint`, `minimapWorld` and `MINIMAP_DEFAULTS`, plus the `Minimap2D`, `MinimapMetrics`, `MinimapOptions`, `MinimapSource`, `MinimapView` types. `CanvasRenderingContext2D` satisfies `Minimap2D`.
- `GraphHandle` gains `viewport` and `theme` getters, `centerOn(world)` (moves the camera without changing zoom) and `subscribe(listener)` (called after every completed frame; returns an unsubscribe function).
- `sample/live.html` gains a bottom-left「鸟瞰」panel (node count · zoom readout) and `pnpm smoke:interaction` adds six real-browser checks for it (screenshot: `artifacts/live-minimap.png`).
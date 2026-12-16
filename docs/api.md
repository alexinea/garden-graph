# API reference

Two packages, one dependency direction: `canvas` depends on `core`, never the other way round.

```bash
npm i @alexinea/garden-graph                # renderer + controller (pulls core in)
npm i @alexinea/garden-graph-core           # layouts only, if you draw yourself
```

Everything below is exported from the package root; there are no deep imports.

---

## `@alexinea/garden-graph`

### `createGraph(options): GraphHandle`

Mounts a canvas into `options.container`, computes a layout, and wires pointer + keyboard input. It draws no chrome — toolbars, search boxes and mode switches belong to the host, which talks to the handle.

```ts
import { createGraph } from "@alexinea/garden-graph";

const graph = createGraph({
  container: document.querySelector("#graph")!,
  graph: { nodes, edges },
  seed: 7,
  onSelect: (id) => console.log("selected", id),
});

graph.setMode("array");
graph.fit();
```

#### `CreateGraphOptions`

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `container` | `HTMLElement` | — | Required. The canvas fills it and follows resize. |
| `graph` | `LooseGraph` | — | Required. Raw nodes/edges; normalization and dedup happen inside. |
| `layout` | `Layout` | computed | Pre-existing coordinates (e.g. a host cache). Skipped on first paint; switching mode still recomputes. |
| `mode` | `GraphMode` | `"force"` | `"force" \| "constellation" \| "array"`. |
| `seed` | `number` | `1` | Seeds the force layout. Same seed + same graph = same coordinates. |
| `theme` | `GraphTheme` | `defaultTheme` | See [theme](#theme). |
| `padding` | `number` | `56` | Screen-space inset used by `fit()`. |
| `onSelect` | `(id \| null) => void` | — | Fires on click and on keyboard focus changes. |
| `onFocusChange` | `(id \| null) => void` | — | Fires when the focus hull target changes. |
| `onHover` | `(id \| null, point \| null) => void` | — | Pointer-driven hover for host-drawn tooltips. Fires on entering a node, again on every pointer move while it stays on the same node (same id = still hovering, moved — the plugin's `schedule` / `move` split), and `(null, null)` on leaving the node or canvas, on pointerdown, and when the hovered node vanishes from `setGraph`. `point` is CSS pixels relative to the canvas's top-left; add `canvas.getBoundingClientRect()` for viewport coordinates. `setHover()` is programmatic and does not echo. |
| `searchText` | `(node) => string` | `node.label` | The only search seam. Concatenate aliases, pinyin, English names here. |
| `constellationRings` | `Record<string, number>` | core `RINGS` | Type → ring radius. **Any vocabulary other than the built-in one must pass this**, or every type collapses onto the 0.7 fallback ring. |
| `shapes` | `ShapeOptions` | none (circles) | `{ card: true }` draws every node as a card; per-node `shape: "rect"` also works. `size` overrides `DEFAULT_CARD_SIZE` per type. |
| `card` | `CardPackOptions \| false` | on when cards exist | `gap` (30), `aspect` (1.6 — pass the viewport ratio), `areaFactor`, rounds. `false` disables packing, which **will** overlap cards. |
| `readableCardWidth` | `number` | `CARD_READABLE_WIDTH` (168) | Floor for **automatic** fits: the narrowest card never drops below this screen width. `0` disables it. See [readable fits](#readable-fits). |
| `pins` | `PinnedPositions` | `{}` | Restore a saved pin table: `{ id: [x, y] }` in world coordinates. Unknown ids are dropped, coordinates quantized to 4 decimals. |
| `onPinsChange` | `(pins: PinnedPositions) => void` | — | Fires after a user drag, a double-click toggle, or `pin()` / `unpin()` with a JSON-safe `{ id: [x, y] }` snapshot. `setPins` does not echo back. |
| `avatar` | `(node: SceneNode) => CanvasImageSource \| null \| undefined` | — | Host-decoded avatar images (D17). Return the loaded image; `null` / `undefined` falls back to the type-coloured dot. The engine owns circular clipping, radius (`avatarRadius`, 10–18px), neighbourhood dimming and the background isolation ring; decode and cache on the host and call `handle.render()` when an image arrives. Cards never take avatars — their avatars belong to the host DOM card layer. |
| `drawOverlay` | `(ctx: CanvasRenderingContext2D, frame: OverlayFrame) => void` | — | Host overlay, called once per frame **after nodes and before labels** (e.g. avatar bubble rings, badges). `frame` carries the same per-node geometry the engine just drew: `scene`, `camera`, `viewport`, `theme`, `k`, `hoverId`, `focusId`, `matches`, `active`, and `nodes: OverlayNode[]` with `screen`, `radius`, `avatarRadius`, `alpha`, `culled`, `hit`, `match` (D17). The engine wraps the call in `save` / `restore`. Animation timing is the host's job: drive repaints with `handle.render()`. |

#### `GraphHandle`

| Member | Type | Notes |
| --- | --- | --- |
| `canvas` | `HTMLCanvasElement` | Owned by the handle; do not reparent. |
| `scene` | `Scene` | Built from graph + layout; radii, degree and active flags are resolved here. |
| `camera` | `Camera` | Read-only snapshot; mutate through the methods below. |
| `mode` | `GraphMode` | Current layout mode. |
| `matches` | `ReadonlySet<NodeId>` | Current search result, ranked. |
| `focusId` | `NodeId \| null` | Node whose 1-hop hull is drawn. |
| `hoverId` | `NodeId \| null` | Node currently hovered (by the pointer or `setHover`). |
| `viewport` | `{ width, height }` | Current viewport in CSS pixels (read-only). |
| `theme` | `GraphTheme` | Theme in effect (read-only); change it through `setTheme`. |
| `pinned` | `ReadonlySet<NodeId>` | Nodes currently pinned: they keep their world position across relayouts. |
| `pin(id, at?)` | `boolean` | Pins the node at `at` (world coordinates), or where it currently sits. `false` if the id is unknown. Fires `onPinsChange`. |
| `unpin(id)` | `boolean` | Releases the pin; the node falls back to the layout's own coordinate. Returns whether it was pinned. Fires `onPinsChange`. |
| `setPins(pins)` | `void` | Replaces the whole pin table (e.g. after loading saved state asynchronously). Unknown ids are dropped; does not fire `onPinsChange`. |
| `render()` | `void` | Force a repaint. Needed after you mutate the theme object in place. |
| `fit(options?)` | `void` | Reframe all nodes using `padding`. `{ readable: true }` honours `readableCardWidth` (used by automatic fits); the default is a strict fit that fills the viewport. |
| `setGraph(graph, options?)` | `void` | Swap the data under a live view. Camera, focus and selection survive; ids that no longer exist are cleared. See [setGraph](#setgraph-and-setgraphoptions). |
| `setHover(id)` | `void` | `null` clears. Cheap; safe on every `pointermove`. |
| `setFocus(id)` | `void` | `null` clears the hull and un-dims the rest. |
| `setSearch(q)` | `ReadonlySet<NodeId>` | Returns and stores matches; ranks exact → prefix → contains. Empty string clears. |
| `setMode(mode)` | `void` | Recomputes the layout and refits. |
| `setCards(on)` | `void` | Point graph ⇄ cards at runtime. Re-normalizes from the original data (so shapes never stack), re-lays out, keeps focus and selection, refits with the readable floor. |
| `setShapes(shapes)` | `void` | Same path with your own shape rules; `setCards(true)` is `setShapes({ card: true })`. |
| `setTheme(theme)` | `void` | Repaint with another theme; `undefined` restores the default. Cheaper than remounting, which would drop the camera. |
| `centerOn(world)` | `void` | Moves the camera so `{ x, y }` (world coordinates) sits at the viewport centre, keeping `scale`. Used by `createMinimap` for click / drag navigation. |
| `subscribe(listener)` | `() => void` | Calls `listener()` after every completed frame; returns an unsubscribe function. Listeners are iterated over a copy, so unsubscribing inside a callback is safe. |
| `focusNext(delta)` | `NodeId \| null` | Walks the match list, or reading order when there is no search. |
| `destroy()` | `void` | Detaches listeners, drops the canvas, releases resize observers. Call it in `onunload`. |

`setCards` / `setShapes` are the one place where the handle re-normalizes: which nodes are rectangles, and how big, is decided while building the graph data, so the original `LooseGraph` is kept from `setGraph`. Camera is not reset — only the readable floor can change the scale, so whatever the user was looking at stays under their eyes.

**Pinning.** Layouts are pure functions, so there is no live simulation to hold a node in place. Instead the handle keeps a pin table — `id → world coordinate` — overlaid on the planner's layout on every render pass (D15). Pressing a node with the primary button drags that node instead of the camera; moving more than 4px (`CLICK_SLOP`) writes its position into the table live, so edges and card ports follow, and dropping it fires `onPinsChange`. A press that never moves is still a click. Double-clicking a node toggles its pin; double-clicking empty space still refits. Pinned nodes survive `setMode`, `setCards` / `setShapes` and `setGraph`; a node that disappears takes its pin with it. Pinned positions are rendered as an accent dot at the upper-right of the node (outside the corner for cards), and a pinned node that is out of the layout's ±0.86 frame simply widens `fit()`. Unlike the Obsidian view's live simulation, dragging here does not tug neighbours — it highlights the 1-hop neighbourhood instead.

#### `setGraph` and `SetGraphOptions`

`createGraph` takes the graph once; `setGraph` re-points a mounted view at new data. This is the difference between "a graph viewer" and "a graph you keep looking at while it changes".

```ts
handle.setGraph(nextGraph);                // camera stays where the user put it
handle.setGraph(nextGraph, { refit: true }); // reframe to fit
handle.setGraph(nextGraph, { layout });      // reuse a layout you already computed
```

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `layout` | `Layout` | recomputed | Pass a cached layout to skip the layout pass. `mode` is still recorded, so a later `setMode` recomputes. |
| `refit` | `boolean` | `false` | Reframe the camera. Default `false` because the user is looking at the view while the data changes; a jump loses their place. An empty-to-populated swap refits on its own. |

What survives a swap: camera, inertia, focus, selection, active search highlights (filtered to ids that still exist). What does not: nothing else — a node that disappeared takes its selection with it, and `onSelect(null)` fires.

Order matters if you also search: call `setGraph` first, then `setSearch`. Searching against the old scene returns ids that are about to vanish.

### Swap and sync helpers

Same computation the handle uses, exposed for hosts that manage their own painted surface — a native widget, a worker, or a test.

| Export | Notes |
| --- | --- |
| `layoutForGraph(graph, mode, options?)` | The single dispatch behind mount, `setMode` and `setGraph`. Pass `seed` and `constellationRings` here. |
| `planSwap(graph, input)` | Pure: normalize → lay out → build scene → keep focus/selection that still exist. Returns `{ graph, layout, scene, focusId, selectedId }`. |
| `planSwapOn(graph, input)` | Same, but takes an already-normalized graph, so switching layout doesn't re-normalize. |
| `createSync(initial?, options?)` | Turns a props diff into `setGraph` → `setMode` → `setCards` → `setSearch` → `setFocus` → `setTheme`, in that order. Shared by the React and Vue bindings so the two cannot drift. `setCards` goes before `setSearch` because changing shapes rebuilds the scene, and matches must be computed against the new one; `setFocus` is last so it can centre on a node that still exists. Targets from before 0.2 may omit the last three methods — they are optional and simply skipped. |

### Interaction helpers

Exported for hosts that drive their own canvas or need the same ranking rules.

| Function | Signature | Notes |
| --- | --- | --- |
| `matchNodes` | `(nodes, query, options?) => NodeId[]` | Ranking: exact, prefix, contains. Case- and width-insensitive. |
| `readingOrder` | `(nodes) => NodeId[]` | Row by row, left to right — the order arrow keys walk. |
| `nextId` | `(ids, current, delta) => NodeId \| null` | Clamped wrap-around. |
| `midpoint` / `spanOf` | `(pair) => ScreenPoint \| number` | Two-finger helpers. |
| `pinchBetween` | `(prev, next) => PinchStep \| null` | Returns `null` below `PINCH_LIMITS.minSpan`; feeds pan + zoom in one step. |
| `velocityFromSamples` | `(samples) => Point` | `{x, y, t}` samples → px/s, used for inertia. |
| `applyPins(layout, pins)` | `(Layout, Map<NodeId, LayoutPoint>) => Layout` | Overlays pinned coordinates onto a layout without mutating it; returns the input when nothing applies. |
| `quantizePin(x, y)` | `(number, number) => LayoutPoint \| null` | Rounds to the layouts' 4 decimals; `null` for non-finite input. |
| `readPins(input)` / `snapshotPins(pins)` | plain object ⇄ `Map` | JSON-safe `{ id: [x, y] }` round-trip for host persistence; malformed entries are skipped. |

### Scene and rendering

| Export | Notes |
| --- | --- |
| `buildScene(graph, layout)` | Resolves radius, degree, angle and visibility per node. |
| `activeSet(scene, hoverId?, focusId?)` | `null` when nothing is dimmed, otherwise the set that stays lit. |
| `renderFrame(ctx, scene, camera, viewport, options?)` | One full paint. `Canvas2D` is the minimal 2D context surface it needs (now including `clip` / `drawImage`). `options.pinned` draws the pin mark; `options.avatar` / `options.drawOverlay` are the D17 hooks; `options.matches` / `hoverId` / `focusId` / `arrayMode` / `theme` behave as before. |
| `avatarRadius(screenRadius)` | `Math.max(10, Math.min(18, screenRadius * 1.35 + 3))` — node screen radius → avatar disc radius (px). Shared so host overlays draw bubbles around the same circle the engine drew (`AVATAR_RADIUS` holds the three constants). |
| `isDarkTheme(theme)` | `boolean` — decides the avatar hairline colour from the background's relative luminance (`#rgb`, `#rrggbb`, `rgb()`); the theme has no explicit dark flag. |
| `zoomFactor(camera)` | `camera.scale` clamped to the visible band; radii and label sizes scale by it. |

`OverlayFrame` / `OverlayNode` are exported types: `OverlayNode` is `{ id, node, screen, radius, avatarRadius, alpha, culled, hit, match }`, where `alpha` already folds in neighbourhood dimming and `intro`.

### Minimap (optional module)

A bird's-eye thumbnail with a viewport rectangle, drawn on its own canvas from the same `scene` and `camera` as the main graph (D18). The engine draws what is inside the canvas; the frame, title, position and size belong to the host.

```ts
import { createGraph, createMinimap } from "@alexinea/garden-graph";

const graph = createGraph({ container, graph: data });
const minimap = createMinimap({
  container: document.querySelector("#minimap")!,   // a <canvas> or any element to append one to
  graph,                                             // scene · camera · canvas (+ optional viewport · theme · subscribe · centerOn)
  onUpdate: ({ nodes, zoom }) => (label.textContent = `${nodes} 节点 · ${Math.round(zoom * 100)}%`),
});

// later
minimap.destroy();
```

| `createMinimap` option | Type | Default | Notes |
| --- | --- | --- | --- |
| `container` | `HTMLElement \| HTMLCanvasElement` | — | Required. An element whose `tagName` is `CANVAS` is used directly; anything else gets a fresh `100% × 100%` canvas appended, removed again on `destroy()`. |
| `graph` | `MinimapSource` | — | Required. Only `scene`, `camera`, `canvas` are required; `viewport`, `theme`, `subscribe`, `centerOn` are used when present. |
| `theme` | `GraphTheme` | `graph.theme` / `defaultTheme` | Edge colour switches with the background's brightness (`isDarkTheme`). |
| `padding` | `number` | `7` | World-bounds inset in minimap px; equal on all four sides. |
| `throttle` | `number` | `120` | Minimum ms between repaints driven by `graph.subscribe` (0 = every main frame); the last skipped frame is redrawn by a trailing timer. |
| `navigate` | `boolean` | `true` | Click / drag recentres the main graph through `graph.centerOn`. Ignored when the source has no `centerOn`. |
| `visible` | `(node: SceneNode) => boolean` | — | Filters nodes out of the bounds, dots and edges (e.g. type filters). |
| `onUpdate` | `({ nodes, zoom }) => void` | — | After each repaint: visible node count and `zoomFactor(camera)` (1 = design base). |

`createMinimap` returns a `MinimapHandle`:

| Member | Type | Notes |
| --- | --- | --- |
| `canvas` | `HTMLCanvasElement` | The canvas being drawn into (owned or supplied). |
| `metrics` | `MinimapMetrics \| null` | Last mapping, or `null` when the map is empty or the canvas is too small. `metrics.nodes` is the visible node count. |
| `render(force?)` | `void` | Repaint now. `force: true` bypasses the throttle, e.g. after resizing the container. |
| `setTheme(theme?)` | `void` | Swap palette and repaint; `undefined` restores the default light theme. |
| `destroy()` | `void` | Unsubscribes, clears timers, removes the pointer listeners, removes a canvas it created. |

Pure helpers, for hosts that drive their own 2D context (a worker, an offscreen canvas, a test):

| Export | Signature | Notes |
| --- | --- | --- |
| `minimapMetrics` | `(scene, width, height, padding?, visible?) => MinimapMetrics \| null` | Uniform-scale bounds of the visible nodes, centred with `padding` on every side. `null` for an empty scene or when `width` / `height` is not more than `2 × padding`. |
| `minimapPoint` / `minimapWorld` | `(metrics, x, y) => { x, y }` | World ⇄ minimap CSS pixels, exact inverses. |
| `renderMinimap` | `(ctx: Minimap2D, view: MinimapView) => MinimapMetrics \| null` | Clears the rect, then draws edges → dots → viewport rectangle. `Minimap2D` is the small 2D surface it needs (`clearRect`, paths, `arc`, `fill`, `stroke`, `strokeRect`); a `CanvasRenderingContext2D` satisfies it. |
| `MINIMAP_DEFAULTS` | — | `padding 7`, `throttle 120`, edge colours `rgba(140,140,140,.18)` / `rgba(150,150,150,.16)`, `edgeWidth .6`, `nodeRadius 1.35`, `leafRadius .9`, `nodeAlpha .9`, `leafAlpha .55`, `viewportMin 4`, `viewportWidth 1`, `viewportAlpha .85`. |

`MinimapView` is `{ scene, camera, viewport, width, height, theme?, padding?, visible? }`: `width` / `height` are the minimap's own CSS size, `viewport` is the main graph's viewport, whose four corners are mapped back to world space for the accent rectangle (minimum 4×4 px, stroke `theme.accent`). Dots with edges use `nodeRadius` / `nodeAlpha`; isolated nodes use `leafRadius` / `leafAlpha`; colour is `theme.types[type] ?? theme.fallback`. Edges are drawn only when both ends are visible. `createMinimap` takes the viewport from `graph.viewport` when it is non-zero, otherwise from the source canvas's CSS size; it sizes its backing store by `min(devicePixelRatio, 2)` and reads `clientWidth` / `clientHeight`; a zero-sized container leaves `metrics` at `null` until it grows.

### Theme

```ts
import { lightTheme, darkTheme, themeFor } from "@alexinea/garden-graph";
```

| Export | Notes |
| --- | --- |
| `lightTheme` / `darkTheme` | Complete palettes; do not mutate — clone and patch instead. |
| `defaultTheme` | Alias of `lightTheme`. |
| `themeFor("light" \| "dark")` | Convenience selector. |
| `LABEL_FONT` | `11px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif` |
| `GRID_STEP` | `28` — dot-grid spacing in screen pixels. |

---

## `@alexinea/garden-graph-react`

Peer dependency `react >= 18`. The binding owns nothing but the lifecycle: create on mount, forward diffs, destroy on unmount. Camera, inertia, selection and hover stay inside the handle.

```tsx
import { GardenGraph } from "@alexinea/garden-graph-react";

<GardenGraph graph={graph} mode={mode} search={query} seed={7} />
```

### `useGardenGraph(container, graph, options?)`

Returns `RefObject<GraphHandle | null>`. `null` only before mount and after unmount.

- **Mount-only options:** `padding`, `seed`, `searchText`, `constellationRings`, and the details of `shapes` / `card`. Changing them later does not rebuild the engine — a rebuild would drop the camera and the selection.
- **Live options:** `graph`, `mode`, `search`, `cards`, `theme`, `focus`. These go through `createSync`, in the order `setGraph` → `setMode` → `setCards` → `setSearch` → `setFocus` → `setTheme`.
- `cards` is the one-line switch for point graph ⇄ cards; `theme` swaps palettes without remounting; `focus` is the controlled counterpart of clicking a node (`null` clears, `undefined` means "engine decides").
- **Callbacks** (`onSelect`, `onFocusChange`) are read through a ref, so passing an inline arrow function every render does not remount.
- Safe under `StrictMode`: `destroy()` is idempotent, and the second mount re-creates rather than reusing a dead handle.

### `<GardenGraph />`

| Prop | Type | Notes |
| --- | --- | --- |
| `graph` | `LooseGraph` | Required. |
| `mode` | `GraphMode` | Default `"force"`. |
| `search` | `string` | Default `""`; empty clears the highlight. |
| `cards` | `boolean` | Point graph ⇄ cards. `undefined` keeps whatever `shapes` said. |
| `theme` | `GraphTheme` | Swap at runtime; `undefined` restores the default light theme. |
| `focus` | `NodeId \| null` | Controlled focus; `null` clears, `undefined` leaves it to the engine. |
| `className` / `style` | — | The wrapper div defaults to `100% × 100%`. **The parent must have a height**, or the resize observer measures 0. |
| `onReady` | `(handle) => void` | Fires once with the handle, for toolbar buttons. |

## `@alexinea/garden-graph-vue`

Peer dependency `vue >= 3.4`. Same semantics as the React binding; only the mount timing (`onMounted`) and unwrapping differ.

```vue
<script setup lang="ts">
import { ref } from "vue";
import { GardenGraph } from "@alexinea/garden-graph-vue";
const graph = ref(loadGraph());
const mode = ref<"force" | "constellation" | "array">("force");
</script>

<template>
  <div style="height: 520px">
    <GardenGraph :graph="graph" :mode="mode" :seed="7" />
  </div>
</template>
```

### `useGardenGraph(container, source, options?)`

Returns `Readonly<Ref<GraphHandle | null>>`. `source` accepts plain values, refs, or getters — `{ graph: () => props.graph }` is the usual form inside a component. Must be called in `setup`: it waits for `onMounted` to have a real element.

`source` fields: `graph`, `mode`, `search`, `cards`, `theme`, `focus`. The last three are the same runtime switches as in the React binding; `theme` moved from mount-only to live in the same change.

### `<GardenGraph />`

Props `graph`, `mode`, `search`, `cards`, `theme`, `focus`, `seed`, `padding`, `onSelect`, `onFocusChange`, `onReady`; unknown attributes fall through to the wrapper div. A template ref exposes `{ handle }`, so a parent can call `fit()` or `focusNext()` without going through `onReady`.

---

## `@alexinea/garden-graph-core`

Pure math: no DOM, no host SDK. Safe in workers and on the server.

### Graph

```ts
import { normalizeGraph, forceLayout, layoutMetrics } from "@alexinea/garden-graph-core";

const g = normalizeGraph({ nodes, edges });   // dedup, degree, stable order
const layout = forceLayout(g.nodes, g.edges, {}, 7);
```

| Export | Signature | Notes |
| --- | --- | --- |
| `normalizeGraph` | `(input: LooseGraph, options?: { shapes?: ShapeOptions }) => NormalizedGraph` | Accepts tuples or objects, `edges` or `links`; drops dangling endpoints and self-loops; fills `degree`; with `shapes`, also fills `shape`/`w`/`h`. |
| `neighborhood` | `(graph, id) => Set<NodeId>` | The 1-hop set, node included — the hull input. |
| `structuralSignature` | `(nodes, edges) => string` | FNV-1a over the normalized structure; detects "same graph, different input order". |
| `compareIds` | `(a, b) => number` | Locale-stable id ordering; use it instead of `localeCompare`. |
| `fnv1a` | `(input: string) => string` | 8-hex-digit hash. |

### Layouts

Three layouts answer three questions. All three share the same ±0.86 normalized frame, so `fit()` works identically on each.

| Export | Signature | Notes |
| --- | --- | --- |
| `forceLayout` | `(nodes, edges, options?, seed?) => Layout` | Relationship structure. Deterministic for a given seed; 760-tick budget. |
| `assignLayout` | `(nodes, options?) => Layout` | Constellation: type → ring, closed form, no iteration. |
| `arrayLayout` | `(nodes, options?) => Layout` | Shelves grouped by type, ordered by degree, quantized. |

| Constant | Value | Meaning |
| --- | --- | --- |
| `WORLD_SCALE` | `300` | World units per normalized unit. |
| `FORCE_DEFAULTS` / `FORCE_LIMITS` | — | Repulsion, spring, damping and their clamps. |
| `FORCE_TICK_BUDGET` | — | Exact tick count — the reason force is gate-checked by band, not pointwise. |
| `radiusPx` / `radiusWorld` | `(node) => number` | Node radius from degree, in screen and world units. |
| `RINGS` / `TYPE_ORDER` | — | Built-in 《世界拼图》 vocabulary (`event`/`organization`/`person`/`keyword`). |
| `INDEPENDENT_RING` | `1.03` | Ring for nodes that belong to no type. |
| `ARRAY_HALF_EXTENT` | `0.86` | Half-width of the shelf grid. |
| `ARRAY_DEFAULTS` | — | Shelf gap, row gap, quantization step. |
| `DEFAULT_CARD_SIZE` / `FALLBACK_CARD_SIZE` | `Record<string, {w,h}>` | Card sizes per type, ported from 《世界拼图》. Override per type with `shapes.size`. |
| `CARD_PORT` | `{ radius: 3.2, stroke: 1.8 }` | Edge-endpoint ring on card borders, in screen px. |
| `CARD_READABLE_WIDTH` | `168` | Minimum legible card width in screen px: 0.86 × 196, ported from the plugin's `fitView` floor. |
| `cardSize` / `isCardShape` / `toShapeSize` | — | Type → size, "should this node be a card", size input normalization. |
| `cardHalfWorld` / `cardHalfDiagonal` | — | Pixel→world halves, shared by render, hit-test and packing. |
| `rectPort` | `(center, target, hw, hh) => Point` | Where a line from a card center exits its border. |
| `cardPack` | `(layout, nodes, options?) => Layout` | Card packing: area-derived footprint, AABB separation, no overlap. |
| `CARD_PACK_DEFAULTS` / `cardOverlaps` | — | Packing knobs (`gap`, `aspect`, `areaFactor`, rounds) and the overlap counter used by acceptance tests. |

#### Card graphs

Cards are a **layer on top of any layout**, not a fourth mode: pack after force / constellation / array, then all three keep working.

```ts
createGraph({
  container,
  graph,
  shapes: { card: true },                          // or per node: { id, shape: "rect" }
  card: { aspect: container.clientWidth / container.clientHeight },
});
```

`cardPack` exists because card size (fixed screen px, for legibility) and layout coordinates (fixed ±0.86, for fitting) are an order of magnitude apart — 196×68 cards need 15.6 world units² of footprint while ±0.86 offers 2.96. Repulsion alone cannot open that gap; see `docs/decisions.md` D11 for the arithmetic. Packed coordinates therefore deliberately **leave the ±0.86 frame**, and `fit()` computes bounds from card extents rather than centers.

#### Readable fits

Strict fitting a 105-card graph into an 820×596 pane yields 39px-wide cards: the layout is visible, no label is readable. Automatic fits therefore honour a floor:

```ts
createGraph({
  container,
  graph,
  shapes: { card: true },
  card: { aspect: container.clientWidth / container.clientHeight },
  readableCardWidth: 168,   // default CARD_READABLE_WIDTH; 0 disables the floor
});

graph.fit();                // strict: whole graph inside the viewport ("Fit" button)
graph.fit({ readable: true }); // floor: narrowest card >= readableCardWidth (automatic fits)
```

Mount, `setMode` and `setGraph({ refit: true })` already use the readable variant, so first paint never shows unreadable cards; a host's explicit "Fit" control keeps the strict behaviour. On the 105-node fixture this puts 20 of 105 cards on the first screen at 179px each, and panning reveals the rest — exactly what the Obsidian plugin does.

### Camera

| Export | Signature | Notes |
| --- | --- | --- |
| `IDENTITY_CAMERA` | `Camera` | `{ x: 0, y: 0, scale: 1 }` |
| `worldToScreen` / `screenToWorld` | `(camera, …) => Point` | Inverses of each other. |
| `panBy` | `(camera, dx, dy) => Camera` | Screen-space delta. |
| `zoomAt` | `(camera, x, y, factor, limits?) => Camera` | Keeps the point under `(x, y)` fixed. |
| `fitCamera` | `(bounds, viewport, padding?) => Camera` | Centers and scales to fit. |
| `scaleForCardWidth` | `(cardWidth, minScreenWidth) => number` | Camera scale that renders a card of `cardWidth` design px at `minScreenWidth` screen px. `0` when the floor is off. |
| `layoutBounds` | `(layout, extra?) => Bounds \| undefined` | `undefined` for an empty layout. Pass `extra` (half-width/height per id) so cards are not clipped by fit. |
| `stepInertia` | `(velocity, friction?) => Point` | One frame of decay; `friction` defaults to `0.92`. |
| `ZOOM_LIMITS` | `{ min, max }` | Hard clamps applied by `zoomAt`. |
| `INERTIA` | `{ friction, minSpeed }` | Shared constants for hosts that own their own loop. |

### Geometry and metrics

| Export | Signature | Notes |
| --- | --- | --- |
| `convexHull` | `(points) => Point[]` | Monotone chain, counter-clockwise. |
| `inflatePolygon` | `(points, pad) => Point[]` | Miter-offset outline for the hull stroke. |
| `pointInPolygon` | `(point, polygon) => boolean` | Ray casting. |
| `nearestIndex` | `(points, target, maxDistance?) => number` | `-1` when nothing is within range. |
| `layoutMetrics` | `(graph, layout, scale?) => LayoutMetrics` | Crossings, average/max/relative edge length, spread, overlaps — the gate vocabulary. |

### Types

```ts
type NodeId = string;
type LayoutPoint = readonly [x: number, y: number];
type Layout = Readonly<Record<NodeId, LayoutPoint>>;
type EdgeKind = "skeleton" | "attachment";   // attachment edges render by confidence
```

**Two point types, and they do not interchange.** A `Layout` stores tuples; camera and geometry functions take `{ x, y }`. Passing `layout[id]` straight into `worldToScreen` yields `NaN` with no error — it reads `point.x` off an array. Convert at the boundary:

```ts
const p = worldToScreen(camera, { x: layout[id][0], y: layout[id][1] });
```

`LooseGraph` is the loose input shape (`nodes`/`edges`, tuples allowed, `links` accepted as an alias). `GraphData` is the strict shape the canvas expects. Both are structural — no classes to construct.

---

## Compatibility

`0.x` follows semver-for-prerelease: minor bumps may change behaviour, patch bumps never do. Layout coordinates are part of the contract — `fixtures/` pins them, and `tests/` fails if they move.
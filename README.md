# garden-graph

A framework-agnostic Canvas 2D graph engine for knowledge gardens: deterministic force layout, always-on labels with collision culling, two-level hover boundaries, and an inertial camera.

> Status: **pre-alpha (M3)**. Layouts are pinned by fixtures; the interaction layer is feature-complete for the v0.1 checklist. The public API can still move — pin a commit if you build on it.

## Packages

| Package | Role | Status |
| --- | --- | --- |
| `@alexinea/garden-graph-core` | Model, layouts (force / constellation / array), normalization, metrics, signatures, camera, geometry. Zero DOM. | done |
| `@alexinea/garden-graph` | Canvas 2D renderer + DOM controller (`createGraph()`). | M3: pan/zoom/hover/focus/search/modes/keyboard |
| `@alexinea/garden-graph-react` | React binding. | planned |
| `@alexinea/garden-graph-vue` | Vue binding. | planned |

## Interaction (M3)

`createGraph()` owns the canvas, the camera and the input; it draws no chrome. Search boxes and mode switches belong to the host.

```ts
const graph = createGraph({
  container, graph, seed: 7,
  constellationRings,        // optional: type → ring radius, for vocabularies other than the default
  searchText: (node) => node.label ?? "",  // optional: add aliases / pinyin / English names
  onSelect, onFocusChange,
});

graph.setSearch("vue");      // → Set<NodeId>: matched nodes, ranked exact → prefix → contains
graph.focusNext(1);          // cycle through matches (or reading order when there is no search)
graph.setMode("array");      // "force" | "constellation" | "array"
graph.setFocus(id);          // hull around the 1-hop neighbourhood, everything else dimmed
graph.fit();
```

| Behaviour | Detail |
| --- | --- |
| Drag | `pointerdown/move/up`; on release the camera keeps moving and decays with `stepInertia` (`friction 0.92`, stop below `0.05 px/frame`) |
| Wheel / pinch | wheel zooms around the cursor (`zoomAt`); two-finger pinch pans by the midpoint shift and zooms by the finger-distance ratio (`pinchBetween`), then hands back to one-finger pan without firing a click |
| Click | selects and focuses; hit radius is `max(6, radius·zoom + 10)` |
| Keyboard | `↑`/`↓` walk the reading order (row by row, left to right feeding `nextId`), `Enter` focuses, `Esc` clears, `0` refits |
| Modes | `force` = relationship structure, `constellation` = type distribution, `array` = countable shelves (grouped by type, degree-ordered) — all three share the same ±0.86 frame and the same `fit()` |

## Design constraints

These four rules are what keep the future React and Vue bindings cheap. Please do not break them:

1. `core` imports no DOM API and no host SDK.
2. `canvas` imports no framework and no host SDK.
3. Host-specific concepts (Obsidian, Markdown parsing, caches) live in the host adapter, never in this repo.
4. Search is a `(node) => string` hook. Pinyin and other locale-specific ranking stay with the host.

`tests/architecture.test.ts` enforces rules 1 and 2 in CI.

## Layout spec and fixtures

`spec/layout.md` is the normative description of all three layouts — constants, clamping, tick order, normalization, quantization, and the cross-language acceptance rules. It is written so that a C# (or any other) implementation can be written from the spec alone, without reading the TypeScript.

- `fixtures/graph-garden-41.json` — 41 nodes / 71 edges of fictional data.
- `fixtures/layout-garden-41.seed7.json` — the reference layout for that graph: force coordinates, constellation coordinates, metrics, and declared tolerances.

Two tiers of equivalence, because they are not the same problem:

| Layout | Gate | Why |
| --- | --- | --- |
| Constellation | pointwise, `1e-6` | closed-form: one `cos`/`sin` per node, no iteration |
| Array | pointwise, `1e-4` (one quantization step) + order-independence | closed-form shelves; coordinates are quantized, so 1e-4 is the whole rounding budget |
| Force | metric band (`crossings ±3`, `relativeEdgeLength ±0.005`, `overlaps` equal) | 760 chaotic iterations amplify any last-bit difference into ~0.1 world units |

Regenerate the baseline with `UPDATE_FIXTURES=1 pnpm test` (PowerShell: set the variable on its own line, not on the same line as the command).

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Requires Node 20+ and pnpm 11+.

## Demo

`sample/index.html` is a self-contained visual prototype: no build step, no dependencies, no network. Double-click it or open it in any browser.

- 41 nodes / 71 edges from a fictional knowledge garden (layout algorithms, rendering, interaction, ecosystem).
- Seeded force layout, array layout, hover neighbourhood hull, click to focus, wheel zoom, inertial pan, `/` to search, `Esc` to clear.
- Drop your own `graph.json` onto the page to render it instead. `nodes` may be `[id, label, type]` tuples or `{ id, label, type }` objects; edges accept `edges` or `links`.

It is the reference for the target look and feel, not the library itself — the shipped implementation lives in `packages/`. Treat it as the visual baseline for E1 checks in `docs/assessment-and-plan.md`.

### Live preview (the real code)

`sample/live.html` loads `packages/canvas/dist/index.js` as an ES module — no bundler, always the latest build:

```bash
pnpm build
node tools/serve.mjs        # http://localhost:4173/sample/live.html
```

The server is a ~50 line zero-dependency static server (`tools/serve.mjs`). Reload after `pnpm build` to see changes. The page renders the fixture graph through `createGraph()` with the full M3 interaction set: search box, three mode switches, inertial pan, keyboard focus and `Esc` to clear.

One caveat worth knowing: the constellation layout's ring radii are vocabulary-dependent. The built-in `RINGS` table is the 《世界拼图》 vocabulary (`event / organization / person / keyword`); any other vocabulary must pass `constellationRings`, otherwise every type falls back to the single 0.7 ring and the result looks like one crowded necklace. `sample/live.html` derives the rings from the fixture's own types.

## License

MIT
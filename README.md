# garden-graph

[![CI](https://github.com/alexinea/garden-graph/actions/workflows/ci.yml/badge.svg)](https://github.com/alexinea/garden-graph/actions/workflows/ci.yml)

A framework-agnostic Canvas 2D graph engine for knowledge gardens: deterministic force layout, always-on labels with collision culling, two-level hover boundaries, and an inertial camera.

Cards are a layer, not a mode: `shapes: { card: true }` turns every node into a rectangle, packed so nothing overlaps, and all three layouts keep working underneath.

> Status: **0.1.0**. Layouts are pinned by fixtures; the M3 interaction set is complete and the React / Vue bindings have landed (M5). `0.x` follows semver-for-prerelease — minor bumps may change behaviour, patch bumps never do. Layout coordinates are part of the contract.

## Install

```bash
npm i @alexinea/garden-graph              # renderer + DOM controller (pulls core in)
npm i @alexinea/garden-graph-core         # layouts only, if you paint yourself
npm i @alexinea/garden-graph-react        # React binding
npm i @alexinea/garden-graph-vue          # Vue binding
```

```ts
import { createGraph } from "@alexinea/garden-graph";

const graph = createGraph({
  container: document.querySelector("#graph")!,
  graph: { nodes, edges },
  seed: 7,
});

graph.setMode("array");
graph.setGraph(nextGraph);   // swap the data, keep the camera
graph.fit();
```

Full reference: **[docs/api.md](docs/api.md)** · embedding recipes (bundler, plain ESM, Obsidian, React, Vue, core-only): **[docs/integration.md](docs/integration.md)** · what the Obsidian view does that this library does not yet: **[docs/port-backlog.md](docs/port-backlog.md)**.

## Packages

| Package | Role | Status |
| --- | --- | --- |
| `@alexinea/garden-graph-core` | Model, layouts (force / constellation / array), normalization, metrics, signatures, camera, geometry. Zero DOM. | 0.1.0 |
| `@alexinea/garden-graph` | Canvas 2D renderer + DOM controller (`createGraph()`), including `setGraph()` for live data. | 0.1.0 |
| `@alexinea/garden-graph-react` | React binding: `useGardenGraph()` + `<GardenGraph />`. | 0.1.0 |
| `@alexinea/garden-graph-vue` | Vue binding: `useGardenGraph()` + `<GardenGraph />`. | 0.1.0 |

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

Two samples, deliberately different in kind.

**`sample/live.html` — the current implementation.** Imports `packages/canvas/dist/index.js` as an ES module and drives it through `createGraph()`. Everything the library does is here: three layout modes, search, keyboard focus, inertial pan, `Esc`, pinch, and a card toggle.

```bash
pnpm build
node tools/serve.mjs        # http://localhost:4173/sample/live.html
                            # ?cards=1 card graph · &mode=array|constellation
```

**`sample/bindings/` — the two framework bindings.** `react.html` and `vue.html` are bundled from `react-demo.tsx` / `vue-demo.ts` by `pnpm demos`; each drives the same fixture through the binding, with mode buttons, search and a subset/restore swap. Append `?auto=1` and the page runs the sequence itself, asserting the node count after every step and setting `document.title` to `PASS` — that is how the screenshots were taken. The React one renders inside `StrictMode` on purpose, so the double-mount path is exercised every time.

**`sample/index.html` — the visual baseline.** A 972-line self-contained prototype: no build step, no dependencies, no network. Double-click it or open it in any browser.

- 41 nodes / 71 edges from a fictional knowledge garden (layout algorithms, rendering, interaction, ecosystem).
- Seeded force layout, array layout, hover neighbourhood hull, click to focus, wheel zoom, inertial pan, `/` to search, `Esc` to clear.
- Drop your own `graph.json` onto the page to render it instead. `nodes` may be `[id, label, type]` tuples or `{ id, label, type }` objects; edges accept `edges` or `links`.

It is the reference for the **target look and feel**, not the library itself — the shipped implementation lives in `packages/`, and this file is frozen at its M2 state on purpose. It has no constellation mode, no pinch and no arrow-key navigation; bringing it up to M3 would mean copying the library back into a single HTML file, which is exactly the duplication the split was meant to end. Treat it as the visual baseline for E1 checks in `docs/assessment-and-plan.md`; use `live.html` for behaviour.

One caveat worth knowing: the constellation layout's ring radii are vocabulary-dependent. The built-in `RINGS` table is the 《世界拼图》 vocabulary (`event / organization / person / keyword`); any other vocabulary must pass `constellationRings`, otherwise every type falls back to the single 0.7 ring and the result looks like one crowded necklace. `sample/live.html` derives the rings from the fixture's own types.

## License

MIT
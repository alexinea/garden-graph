# Integration guide

`createGraph()` owns the canvas, the camera and the input. Everything visible around it — search box, mode buttons, status line, theme toggle — is host code that talks to the returned handle. This guide covers the four ways people embed it.

## 1. Bundler (Vite, webpack, esbuild)

The normal path. No CSS file, no side-effect imports, no peer dependencies.

```ts
import { createGraph, lightTheme } from "@alexinea/garden-graph";

const container = document.getElementById("graph")!;
const graph = createGraph({
  container,
  graph: { nodes, edges },
  seed: 7,
  theme: lightTheme,
  onSelect: (id) => { status.textContent = id ? `选中：${id}` : "已取消选中"; },
});

modeForce.onclick = () => graph.setMode("force");
modeArray.onclick = () => graph.setMode("array");
reset.onclick = () => graph.fit();
search.oninput = () => graph.setSearch(search.value);

// 框架卸载时务必调用，否则监听器和 ResizeObserver 会留在容器上
window.addEventListener("beforeunload", () => graph.destroy());
```

The container must have a measurable size before `createGraph` runs. A `display:none` parent or a zero-height div gives a 0×0 canvas; size the parent first, then create the graph.

## 2. Plain ES modules, no build step

`dist` is plain ESM with no bundler-specific syntax. Serve the package folder and import it directly:

```html
<script type="module">
  import { createGraph } from "/node_modules/@alexinea/garden-graph/dist/index.js";
  // ...
</script>
```

`sample/live.html` in this repo does exactly this against `packages/canvas/dist/index.js`; `node tools/serve.mjs` gives you a local server on port 4173.

## 3. Obsidian plugin (or any host with its own theme and lifecycle)

The 《世界拼图》 case, and the reason this library exists. Four rules:

1. **Do not read the host theme inside the library.** Map the host's variables to a `GraphTheme` object in the adapter, then pass it as `theme`.
2. **Do not put host concepts in the graph data.** File paths, cache keys, Markdown parsing all stay in the adapter; `LooseGraph` carries `id`/`label`/`type`/`degree` only.
3. **Use `searchText` for host-specific ranking.** Pinyin, aliases and English names are concatenated there — the library only ranks the string it receives.
4. **Call `destroy()` in `onunload`.** Obsidian reuses panes across workspace switches; a leaked `ResizeObserver` keeps redrawing an orphaned canvas.

```ts
// host adapter — the whole integration surface
const handle = createGraph({
  container: view.contentEl.createDiv({ cls: "gg-canvas" }),
  graph: toLooseGraph(index),              // adapter's job
  theme: adaptTheme(document.body),        // adapter's job
  searchText: (n) => [n.label, aliasesOf(n.id), pinyinOf(n.label)].filter(Boolean).join(" "),
  constellationRings: RINGS_FOR_PLUGIN,    // vocabulary differs → must pass
});
```

`constellationRings` is the one field that silently degrades. Omit it with a non-default vocabulary and every type falls back to the single 0.7 ring, producing one crowded necklace instead of concentric rings.

### Swapping data in a mounted view

`createGraph` takes the graph once. `setGraph` re-points a live view:

```ts
handle.setGraph(toLooseGraph(reindexed));            // camera and selection survive
handle.setGraph(next, { refit: true });              // reframe instead
handle.setGraph(next, { layout: cachedLayout });     // skip the layout pass
```

`refit` defaults to `false` on purpose: the user is looking at the view while the vault changes underneath, and a camera jump is worse than an imperfect frame. Only an empty-to-populated swap refits on its own.

If a search is active, call `setSearch` **after** `setGraph` — matches are ranked against the current scene, and the old one is about to be discarded.

### Card graphs

Turning dots into cards is two mount-time options:

```ts
createGraph({
  container,
  graph,
  shapes: { card: true, size: { person: [240, 90] } }, // size is optional; defaults are per type
  card: { aspect: container.clientWidth / container.clientHeight, gap: 30 },
});
```

Four things to know before wiring it into a host:

1. **Packing changes the coordinate frame.** Packed layouts leave ±0.86 to make room for the cards, so a cached layout computed without cards cannot be reused. Key your cache on "mode + card on/off".
2. **Fit already accounts for card extents** — `layoutBounds` gets an `extra` callback internally, so the outermost cards are not clipped. If you call `layoutBounds` yourself for a minimap, pass the same `extra`.
3. **Do not mirror the card DOM yourself.** The engine draws a readable card (rounded rect, type-coloured border and rail, truncated title). A host that needs sub-titles, icons or badges should overlay its own DOM cards positioned from `worldToScreen(handle.camera, node)`; do not re-implement hit-testing — `hitTest` already tests the rectangle, not the circle.
4. **Decide what your "Fit" button means.** Automatic fits (mount, `setMode`, `setGraph({ refit: true })`) keep the narrowest card at `readableCardWidth` (default 168px) and let the graph overflow the viewport; a toolbar "Fit" should call `handle.fit()` to fill the viewport instead. If your host has its own zoom floor, pass `readableCardWidth: 0` and manage it yourself.

## 4. React

```tsx
import { GardenGraph, useGardenGraph } from "@alexinea/garden-graph-react";

// component form
<GardenGraph graph={graph} mode={mode} search={query} seed={7} />

// hook form, when you need the handle for a toolbar
const hostRef = useRef<HTMLDivElement>(null);
const handle = useGardenGraph(hostRef, graph, { seed: 7, mode });
return <div ref={hostRef} style={{ height: 520 }} />;
```

Two things bite people:

- **The parent needs a height.** The wrapper defaults to `100% × 100%`; inside a zero-height flex item the resize observer measures nothing.
- **Mount-only options.** `padding`, `seed`, `searchText`, `constellationRings` and the details of `shapes` / `card` are read once. Everything that changes at runtime — `graph`, `mode`, `search`, `cards`, `theme`, `focus` — goes through the diff, which is why an inline `onSelect` arrow does not cause a remount.

```tsx
// cards, theming and controlled focus are props, not handle calls
const [cards, setCards] = useState(false);
const [dark, setDark] = useState(false);

<GardenGraph
  graph={graph}
  cards={cards}
  theme={dark ? darkTheme : lightTheme}
  focus={selectedId}
/>
```

## 5. Vue

```vue
<script setup lang="ts">
import { ref } from "vue";
import { GardenGraph } from "@alexinea/garden-graph-vue";
import { darkTheme, lightTheme } from "@alexinea/garden-graph";

const graph = ref(loadGraph());
const mode = ref<"force" | "constellation" | "array">("force");
const cards = ref(false);
const dark = ref(false);
</script>

<template>
  <div style="height: 520px">
    <GardenGraph
      :graph="graph"
      :mode="mode"
      :cards="cards"
      :theme="dark ? darkTheme : lightTheme"
      :seed="7"
      @select="onSelect"
    />
  </div>
</template>
```

`useGardenGraph(container, source, options?)` is the composable form. `source` takes plain values, refs or getters — inside a component `{ graph: () => props.graph }` keeps it reactive without extra wiring. It must be called in `setup`; it waits for `onMounted` to have a real element.

Both demos live in `sample/bindings/` and are built with `pnpm demos`; `pnpm serve` then serves them at `/sample/bindings/react.html` and `/sample/bindings/vue.html`. Query params seed the initial state — `?cards=1&dark=1&mode=array` — which is how the screenshots are taken.

`pnpm smoke` drives both demos in headless Chrome over the DevTools protocol: it clicks 卡片 / 换肤 / 换子集 and reads `window.__garden.scene` back, so the assertion is about the engine, not about pixels. It needs `pnpm build && pnpm demos && pnpm serve` running first.

## 6. Draw it yourself (core only)

If you are painting to WebGL, SVG, or a native canvas from another language, take `core` and skip the renderer:

```ts
import { normalizeGraph, forceLayout, layoutMetrics, fitCamera } from "@alexinea/garden-graph-core";

const g = normalizeGraph({ nodes, edges });
const layout = forceLayout(g.nodes, g.edges, {}, 7);
const camera = fitCamera(layoutBounds(layout)!, { width: 800, height: 600 }, 56);

// then project with worldToScreen(camera, point) for every node
```

`spec/layout.md` is the normative description of all three layouts, written so another language can implement them without reading the TypeScript. The C# port (`garden-graph-dotnet`) was built from it and is verified against the same fixtures.

## Sizing and DPI

The library renders at device pixel ratio and converts pointer coordinates back to CSS pixels internally — hosts should not scale anything themselves. On a DPI change (window dragged between monitors), a `ResizeObserver` on the container is usually enough; call `render()` if the size in CSS pixels stayed identical.

## Cleanup checklist

| Symptom | Cause |
| --- | --- |
| Canvas stays blank | Container had zero size at creation time. |
| Every type on one ring | `constellationRings` not passed for a custom vocabulary. |
| Ghost redraws after closing a pane | `destroy()` not called. |
| Labels too small / too crowded | Theme font size, not a zoom problem — zoom preserves label size within the visible band. |
| Search finds nothing | `searchText` returns `undefined` for those nodes; it must return a string (empty string is fine). |
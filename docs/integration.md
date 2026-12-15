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

## 4. Draw it yourself (core only)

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
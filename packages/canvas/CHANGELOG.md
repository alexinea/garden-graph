# @alexinea/garden-graph

## 0.2.2

### Patch Changes

- Require `@alexinea/garden-graph-core` `^0.2.0`. 0.2.1 asked for `^0.1.0`, but 0.1.0 predates the card exports (`rectPort`, `scaleForCardWidth`, `cardPack`, the shape table), so installing 0.2.1 pulled a core that `dist/scene.js` cannot import. 0.2.0 is deprecated for the workspace-protocol range; 0.2.1 is deprecated for this one. No code changed.

## 0.2.1

### Patch Changes

- Fix the `@alexinea/garden-graph-core` dependency range. 0.2.0 was published straight from the package directory with npm, which does not rewrite the `workspace:` protocol, so the registry entry read `"@alexinea/garden-graph-core": "workspace:^"` and npm could not resolve it. 0.2.1 declares `^0.1.0`. No code changed.

## 0.2.0

### Minor Changes

- 0d4bdd0: Runtime switches on the handle, and the two bindings catch up with the engine.
  
  `setCards()`, `setShapes()` and `setTheme()` let a mounted view change shape and palette without being rebuilt. Before this, `shapes` and `theme` were creation-time constants, so the demos had to destroy the engine to toggle cards — which threw away the camera, the selection and the focus hull. The handle now keeps the original `LooseGraph`, re-normalizes from it when the shape rules change, and refits with the readable floor; the camera is left alone.
  
  `createSync` learned three more diffs — `cards`, `theme`, `focus` — and the order is now `setGraph` → `setMode` → `setCards` → `setSearch` → `setFocus` → `setTheme`. Cards before search because a shape change rebuilds the scene, and matches must be ranked against the new one. The three new target methods are optional, so a custom `SyncTarget` written against 0.1 keeps working.
  
  React and Vue expose all three as live inputs: `cards`, `theme` and `focus` props on `<GardenGraph />`, and the same fields in the Vue `source` object. Vue's `theme` moved from mount-only to live; `<GardenGraph />` also exposes `{ handle }` to a template ref. `theme: undefined` restores the default palette, `focus: null` clears.
  
  Verification, since "it renders" was never enough here: `tests/bindings.dom.test.ts` mounts both bindings in jsdom against a fake 2D context and asserts shape, palette and node swap; `pnpm smoke` drives the two demo pages in headless Chrome over CDP, clicks the real buttons and reads `window.__garden.scene` back. Both demos also accept `?cards=1&dark=1&mode=array` to seed their initial state.
- 1b46bb8: `setGraph()` on the handle, plus the React and Vue bindings.
  
  `createGraph` used to capture its graph in a const, so a mounted view could never be pointed at new data — the only way to update was to destroy and rebuild, which drops the camera and the selection. `setGraph(graph, { layout?, refit? })` swaps the data under a live view and keeps both. `refit` defaults to `false`: the user is looking at the view while the data changes.
  
  The swap itself is a pure function (`planSwap`), shared by mount, `setMode` and `setGraph`, so the three entry points cannot compute different coordinates for the same graph. What survives a swap is explicit: camera, focus, selection, and any active search filtered to ids that still exist.
  
  The two bindings are thin on purpose. `createSync` turns a props diff into `setGraph` / `setMode` / `setSearch` in that order, and both frameworks call the same implementation — the only thing that differs is how each one reports "mounted" and unwraps reactivity. Mount-only options (`theme`, `padding`, `seed`) are documented as such, because rebuilding for them would cost the camera.

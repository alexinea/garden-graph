---
"@alexinea/garden-graph": minor
"@alexinea/garden-graph-react": minor
"@alexinea/garden-graph-vue": minor
---

Runtime switches on the handle, and the two bindings catch up with the engine.

`setCards()`, `setShapes()` and `setTheme()` let a mounted view change shape and palette without being rebuilt. Before this, `shapes` and `theme` were creation-time constants, so the demos had to destroy the engine to toggle cards — which threw away the camera, the selection and the focus hull. The handle now keeps the original `LooseGraph`, re-normalizes from it when the shape rules change, and refits with the readable floor; the camera is left alone.

`createSync` learned three more diffs — `cards`, `theme`, `focus` — and the order is now `setGraph` → `setMode` → `setCards` → `setSearch` → `setFocus` → `setTheme`. Cards before search because a shape change rebuilds the scene, and matches must be ranked against the new one. The three new target methods are optional, so a custom `SyncTarget` written against 0.1 keeps working.

React and Vue expose all three as live inputs: `cards`, `theme` and `focus` props on `<GardenGraph />`, and the same fields in the Vue `source` object. Vue's `theme` moved from mount-only to live; `<GardenGraph />` also exposes `{ handle }` to a template ref. `theme: undefined` restores the default palette, `focus: null` clears.

Verification, since "it renders" was never enough here: `tests/bindings.dom.test.ts` mounts both bindings in jsdom against a fake 2D context and asserts shape, palette and node swap; `pnpm smoke` drives the two demo pages in headless Chrome over CDP, clicks the real buttons and reads `window.__garden.scene` back. Both demos also accept `?cards=1&dark=1&mode=array` to seed their initial state.
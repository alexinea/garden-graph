---
"@alexinea/garden-graph": minor
"@alexinea/garden-graph-react": minor
"@alexinea/garden-graph-vue": minor
---

`setGraph()` on the handle, plus the React and Vue bindings.

`createGraph` used to capture its graph in a const, so a mounted view could never be pointed at new data — the only way to update was to destroy and rebuild, which drops the camera and the selection. `setGraph(graph, { layout?, refit? })` swaps the data under a live view and keeps both. `refit` defaults to `false`: the user is looking at the view while the data changes.

The swap itself is a pure function (`planSwap`), shared by mount, `setMode` and `setGraph`, so the three entry points cannot compute different coordinates for the same graph. What survives a swap is explicit: camera, focus, selection, and any active search filtered to ids that still exist.

The two bindings are thin on purpose. `createSync` turns a props diff into `setGraph` / `setMode` / `setSearch` in that order, and both frameworks call the same implementation — the only thing that differs is how each one reports "mounted" and unwraps reactivity. Mount-only options (`theme`, `padding`, `seed`) are documented as such, because rebuilding for them would cost the camera.
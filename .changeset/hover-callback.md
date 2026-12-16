---
"@alexinea/garden-graph": minor
---

Hover callback for host-drawn tooltips (backlog #4, decision D16).

- `createGraph` accepts `onHover(id, point)`: fires when the pointer enters a node, again on every move while it stays on the same node (same id = still hovering, just moved), and `(null, null)` when it leaves the node or the canvas, when the pointer is pressed, or when the hovered node vanishes from `setGraph`. `point` is CSS pixels relative to the canvas's top-left. `setHover()` stays silent.
- `GraphHandle.hoverId` exposes the current hover target.
- A `pointerleave` listener now clears the hover and is removed on `destroy`; pressing the pointer on empty space clears the hover before a pan.
- `sample/live.html` shows a host-drawn `#tip` fed by `onHover`; `pnpm smoke:interaction` asserts it appears, hides on empty space, and hides on pointerdown.
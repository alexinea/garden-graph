/**
 * 节点拖拽与钉住的接线测试：沿用 pinch.test.ts 的假 DOM，
 * 把 pointer / dblclick 事件喂给控制器，断言节点真的跟着指针走、
 * 位置写进钉住表、重排时不被收回，而相机没有跟着乱动。
 */

import { beforeEach, describe, expect, it } from "vitest";
import { createGraph } from "@alexinea/garden-graph";
import type { GraphHandle, PinnedPositions } from "@alexinea/garden-graph";
import { worldToScreen } from "@alexinea/garden-graph-core";
import type { LooseGraph } from "@alexinea/garden-graph-core";

type Listener = (event: Record<string, unknown>) => void;

function fakeContext(): CanvasRenderingContext2D {
  const store: Record<string, unknown> = {};
  return new Proxy(store, {
    get(target, key) {
      if (key === "measureText") return () => ({ width: 8 });
      if (key in target) return target[key as string];
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

class FakeCanvas {
  readonly tagName = "CANVAS";
  readonly style: Record<string, string> = {};
  tabIndex = -1;
  width = 0;
  height = 0;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly ctx = fakeContext();

  getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  addEventListener(type: string, listener: Listener): void {
    const bucket = this.listeners.get(type) ?? new Set<Listener>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 } as DOMRect;
  }

  setPointerCapture(): void {}
  hasPointerCapture(): boolean {
    return false;
  }
  releasePointerCapture(): void {}
  focus(): void {}
  remove(): void {}
}

const frames: (() => void)[] = [];

function flush(): void {
  while (frames.length > 0) (frames.shift() as () => void)();
}

const graph: LooseGraph = {
  nodes: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
  ],
  edges: [["a", "b", "skeleton"]],
};

let canvas: FakeCanvas;
let handle: GraphHandle;
let selected: (string | null | undefined)[];
let pinEvents: PinnedPositions[];

beforeEach(() => {
  frames.length = 0;
  selected = [];
  pinEvents = [];

  (globalThis as unknown as { window: unknown }).window = {
    devicePixelRatio: 1,
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
    cancelAnimationFrame: () => undefined,
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => {
      canvas = new FakeCanvas();
      return canvas;
    },
  };
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe(): void {}
    disconnect(): void {}
  };

  const container = {
    appendChild: () => undefined,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };

  handle = createGraph({
    container: container as unknown as HTMLElement,
    graph,
    layout: { a: [0, 0.5], b: [0, -0.5] },
    padding: 40,
    onSelect: (id) => selected.push(id),
    onPinsChange: (pins) => pinEvents.push(pins),
  });
  flush();
});

function pointer(type: string, id: number, x: number, y: number): void {
  canvas.dispatch(type, { pointerId: id, clientX: x, clientY: y, button: 0 });
}

function nodeAt(id: string): { x: number; y: number } {
  const node = handle.scene.byId.get(id);
  if (!node) throw new Error(`missing node ${id}`);
  return { x: node.x, y: node.y };
}

function screenOf(id: string): { x: number; y: number } {
  return worldToScreen(handle.camera, nodeAt(id));
}

describe("node dragging and pinning", () => {
  it("moves the node with the pointer and pins it there", () => {
    const before = nodeAt("a");
    const cameraBefore = { ...handle.camera };
    const screen = screenOf("a");

    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointermove", 1, screen.x + 60, screen.y + 30);
    pointer("pointerup", 1, screen.x + 60, screen.y + 30);
    flush();

    const after = nodeAt("a");
    const scale = cameraBefore.scale;
    expect(after.x).toBeCloseTo(before.x + 60 / scale, 3);
    expect(after.y).toBeCloseTo(before.y + 30 / scale, 3);
    expect([...handle.pinned]).toEqual(["a"]);
    expect(pinEvents).toHaveLength(1);
    expect(pinEvents[0]?.a?.[0]).toBeCloseTo(after.x, 4);
    expect(pinEvents[0]?.a?.[1]).toBeCloseTo(after.y, 4);
    // 拖节点不是平移画布，也不该顺手触发点击选中
    expect(handle.camera).toEqual(cameraBefore);
    expect(selected).toEqual([]);
  });

  it("reroutes the edge endpoints to the dragged node", () => {
    const screen = screenOf("a");
    const edgeBefore = { ...(handle.scene.edges[0] as { x1: number; y1: number }) };

    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointermove", 1, screen.x + 40, screen.y);
    pointer("pointerup", 1, screen.x + 40, screen.y);
    flush();

    const after = nodeAt("a");
    const edge = handle.scene.edges[0];
    expect(edge?.x1).toBeCloseTo(after.x, 6);
    expect(edge?.y1).toBeCloseTo(after.y, 6);
    expect(edge?.x1).not.toBeCloseTo(edgeBefore.x1, 3);
  });

  it("treats a press without movement as a click, not a drag", () => {
    const screen = screenOf("a");
    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointerup", 1, screen.x, screen.y);
    flush();

    expect(handle.pinned.size).toBe(0);
    expect(pinEvents).toEqual([]);
    expect(selected).toEqual(["a"]);
    expect(handle.focusId).toBe("a");
  });

  it("ignores jitter below the click slop", () => {
    const before = nodeAt("a");
    const screen = screenOf("a");
    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointermove", 1, screen.x + 3, screen.y);
    pointer("pointerup", 1, screen.x + 3, screen.y);
    flush();

    expect(handle.pinned.size).toBe(0);
    expect(nodeAt("a")).toEqual(before);
  });

  it("converts screen movement through the current zoom", () => {
    canvas.dispatch("wheel", { deltaY: -500, clientX: 400, clientY: 300, preventDefault: () => undefined });
    flush();
    const before = nodeAt("a");
    const screen = screenOf("a");
    const scale = handle.camera.scale;

    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointermove", 1, screen.x + 50, screen.y - 20);
    pointer("pointerup", 1, screen.x + 50, screen.y - 20);
    flush();

    const after = nodeAt("a");
    expect(after.x).toBeCloseTo(before.x + 50 / scale, 3);
    expect(after.y).toBeCloseTo(before.y - 20 / scale, 3);
  });

  it("keeps the pinned node in place across relayouts", () => {
    const screen = screenOf("a");
    pointer("pointerdown", 1, screen.x, screen.y);
    pointer("pointermove", 1, screen.x + 70, screen.y - 40);
    pointer("pointerup", 1, screen.x + 70, screen.y - 40);
    flush();
    const pinned = nodeAt("a");

    handle.setMode("array");
    flush();
    expect(nodeAt("a").x).toBeCloseTo(pinned.x, 4);
    expect(nodeAt("a").y).toBeCloseTo(pinned.y, 4);
    expect([...handle.pinned]).toEqual(["a"]);

    handle.setCards(true);
    flush();
    expect(nodeAt("a").x).toBeCloseTo(pinned.x, 4);
    expect(nodeAt("a").y).toBeCloseTo(pinned.y, 4);
    expect(handle.pinned.has("a")).toBe(true);
  });

  it("double-click toggles the pin and restores the layout position on release", () => {
    const original = nodeAt("a");
    const screen = screenOf("a");

    canvas.dispatch("dblclick", { clientX: screen.x, clientY: screen.y });
    flush();
    expect(handle.pinned.has("a")).toBe(true);
    expect(pinEvents).toHaveLength(1);
    expect(nodeAt("a")).toEqual(original);

    canvas.dispatch("dblclick", { clientX: screen.x, clientY: screen.y });
    flush();
    expect(handle.pinned.size).toBe(0);
    expect(pinEvents).toHaveLength(2);
    expect(pinEvents[1]).toEqual({});
    expect(nodeAt("a")).toEqual(original);
  });

  it("double-click on empty space still fits the view", () => {
    const fitted = { ...handle.camera };
    // 先在空白处按下拖拽把相机挪走
    pointer("pointerdown", 1, 20, 20);
    pointer("pointermove", 1, 120, 100);
    pointer("pointerup", 1, 120, 100);
    flush();
    expect(handle.camera.x).not.toBeCloseTo(fitted.x, 3);

    canvas.dispatch("dblclick", { clientX: 20, clientY: 20 });
    flush();
    expect(handle.camera.x).toBeCloseTo(fitted.x, 3);
    expect(handle.camera.y).toBeCloseTo(fitted.y, 3);
    expect(handle.camera.scale).toBeCloseTo(fitted.scale, 3);
    expect(handle.pinned.size).toBe(0);
  });

  it("exposes pin / unpin on the handle and notifies the host", () => {
    expect(handle.pin("b", { x: 0.25, y: -0.35 })).toBe(true);
    expect(handle.pin("ghost")).toBe(false);
    flush();
    expect(nodeAt("b")).toEqual({ x: 0.25, y: -0.35 });
    expect([...handle.pinned]).toEqual(["b"]);
    expect(pinEvents).toHaveLength(1);

    expect(handle.unpin("b")).toBe(true);
    expect(handle.unpin("b")).toBe(false);
    flush();
    expect(nodeAt("b")).toEqual({ x: 0, y: -0.5 });
    expect(handle.pinned.size).toBe(0);
    expect(pinEvents).toHaveLength(2);
  });

  it("setPins replaces the table without echoing back to the host", () => {
    handle.setPins({ b: [0.1, -0.2], ghost: [0, 0] });
    flush();

    expect([...handle.pinned]).toEqual(["b"]);
    expect(nodeAt("b")).toEqual({ x: 0.1, y: -0.2 });
    expect(pinEvents).toEqual([]);
  });

  it("drops pins for nodes that vanish from setGraph", () => {
    handle.pin("a", { x: 0.2, y: 0.2 });
    flush();

    handle.setGraph({ nodes: [{ id: "b", label: "B" }], edges: [] });
    flush();

    expect(handle.pinned.size).toBe(0);
    expect(handle.pin("a")).toBe(false);
  });

  it("accepts initial pins and ignores unknown ids", () => {
    const container = {
      appendChild: () => undefined,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    };
    const seeded = createGraph({
      container: container as unknown as HTMLElement,
      graph,
      layout: { a: [0, 0.5], b: [0, -0.5] },
      pins: { a: [0.3, 0.1], ghost: [1, 1] },
    });
    flush();

    expect([...seeded.pinned]).toEqual(["a"]);
    expect(seeded.scene.byId.get("a")).toMatchObject({ x: 0.3, y: 0.1 });
    seeded.destroy();
  });
});
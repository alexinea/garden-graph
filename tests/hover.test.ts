/**
 * 悬停回调（回移清单 #4）的接线测试：沿用 pinch.test.ts 的假 DOM。
 * 宿主靠 onHover(id, point) 自己画悬停卡片（DOM 浮层不进引擎），
 * 所以这里断言的是：何时报 id、何时报坐标、何时报 null。
 */

import { beforeEach, describe, expect, it } from "vitest";
import { createGraph } from "@alexinea/garden-graph";
import type { GraphHandle } from "@alexinea/garden-graph";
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
let events: Array<[string | null, { x: number; y: number } | null]>;

beforeEach(() => {
  frames.length = 0;
  events = [];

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
    onHover: (id, point) => events.push([id, point]),
  });
  flush();
});

function move(x: number, y: number): void {
  canvas.dispatch("pointermove", { pointerId: 1, clientX: x, clientY: y, button: 0 });
}

function pointer(type: string, x: number, y: number): void {
  canvas.dispatch(type, { pointerId: 1, clientX: x, clientY: y, button: 0 });
}

function screenOf(id: string): { x: number; y: number } {
  const node = handle.scene.byId.get(id);
  if (!node) throw new Error(`missing node ${id}`);
  return worldToScreen(handle.camera, { x: node.x, y: node.y });
}

describe("onHover callback", () => {
  it("reports the node under the pointer with a canvas-local point", () => {
    const screen = screenOf("a");
    move(screen.x + 5, screen.y - 3);

    expect(events).toHaveLength(1);
    expect(events[0]?.[0]).toBe("a");
    expect(events[0]?.[1]?.x).toBeCloseTo(screen.x + 5, 6);
    expect(events[0]?.[1]?.y).toBeCloseTo(screen.y - 3, 6);
    expect(handle.hoverId).toBe("a");
  });

  it("keeps reporting the same id while the pointer moves over it", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    move(screen.x + 6, screen.y - 4);

    expect(events.map((event) => event[0])).toEqual(["a", "a"]);
    expect(events[1]?.[1]?.x).toBeCloseTo(screen.x + 6, 6);
    expect(events[1]?.[1]?.y).toBeCloseTo(screen.y - 4, 6);
  });

  it("reports null when the pointer leaves the node, then stays quiet on empty space", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    move(30, 30);
    move(40, 40);

    expect(events.map((event) => event[0])).toEqual(["a", null]);
    expect(events[1]?.[1]).toBeNull();
  });

  it("clears when the pointer leaves the canvas", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    canvas.dispatch("pointerleave", {});
    canvas.dispatch("pointerleave", {});

    expect(events.map((event) => event[0])).toEqual(["a", null]);
    expect(handle.hoverId).toBeNull();
  });

  it("hides on pointerdown and does not report while panning the camera", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    pointer("pointerdown", 30, 30);
    move(60, 50);

    expect(events.map((event) => event[0])).toEqual(["a", null]);
    expect(handle.hoverId).toBeNull();

    pointer("pointerup", 60, 50);
    // 相机被平移过，节点的屏幕位置跟着变了，重新算一次
    const after = screenOf("a");
    move(after.x, after.y);
    expect(events[events.length - 1]?.[0]).toBe("a");
  });

  it("does not report hover positions while dragging a node", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    pointer("pointerdown", screen.x, screen.y);
    move(screen.x + 20, screen.y + 10);
    move(screen.x + 40, screen.y + 20);
    pointer("pointerup", screen.x + 40, screen.y + 20);

    expect(events.map((event) => event[0])).toEqual(["a", null]);
    expect(handle.hoverId).toBe("a");

    // 松手后指针再动一下，同一个节点重新报出来，宿主可以重新弹卡片
    const after = screenOf("a");
    move(after.x, after.y);
    expect(events.map((event) => event[0])).toEqual(["a", null, "a"]);
  });

  it("does not echo programmatic setHover", () => {
    handle.setHover("b");
    expect(events).toEqual([]);
    expect(handle.hoverId).toBe("b");
    handle.setHover(null);
    expect(events).toEqual([]);
  });

  it("clears when the hovered node disappears from setGraph", () => {
    const screen = screenOf("a");
    move(screen.x, screen.y);
    handle.setGraph({ nodes: [{ id: "b", label: "B" }], edges: [] });

    expect(events.map((event) => event[0])).toEqual(["a", null]);
    expect(handle.hoverId).toBeNull();
  });
});
/**
 * 双指缩放的接线测试：不起浏览器，用最小 DOM 替身把 pointer 事件喂给控制器，
 * 断言相机真的按"两指距离比"缩了、单指拖拽没被捏合逻辑吃掉、抬指不误判点击。
 */

import { beforeEach, describe, expect, it } from "vitest";
import { createGraph } from "@alexinea/garden-graph";
import type { GraphHandle } from "@alexinea/garden-graph";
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
  edges: [],
};

let canvas: FakeCanvas;
let handle: GraphHandle;
let selected: (string | null | undefined)[];

beforeEach(() => {
  frames.length = 0;
  selected = [];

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
  });
  flush();
});

function pointer(type: string, id: number, x: number, y: number): void {
  canvas.dispatch(type, { pointerId: id, clientX: x, clientY: y });
}

describe("pinch wiring", () => {
  it("scales the camera by the finger-distance ratio", () => {
    const before = handle.camera.scale;

    pointer("pointerdown", 1, 300, 300);
    pointer("pointerdown", 2, 500, 300);
    pointer("pointermove", 2, 700, 300);
    flush();

    expect(handle.camera.scale / before).toBeCloseTo(2, 3);
    expect(selected).toEqual([]);
  });

  it("keeps the world point under the fingers", () => {
    const camera = handle.camera;
    const world = { x: (400 - camera.x) / camera.scale, y: (300 - camera.y) / camera.scale };

    pointer("pointerdown", 1, 300, 300);
    pointer("pointerdown", 2, 500, 300);
    pointer("pointermove", 1, 340, 300);
    pointer("pointermove", 2, 560, 300);
    flush();

    const after = handle.camera;
    expect(world.x * after.scale + after.x).toBeCloseTo(450, 3);
    expect(world.y * after.scale + after.y).toBeCloseTo(300, 3);
  });

  it("still pans with one finger", () => {
    const before = { ...handle.camera };

    pointer("pointerdown", 1, 100, 100);
    pointer("pointermove", 1, 150, 120);
    flush();

    expect(handle.camera.x - before.x).toBeCloseTo(50, 6);
    expect(handle.camera.y - before.y).toBeCloseTo(20, 6);
    expect(handle.camera.scale).toBeCloseTo(before.scale, 6);
  });

  it("does not treat the lifting finger as a click", () => {
    pointer("pointerdown", 1, 300, 300);
    pointer("pointerdown", 2, 500, 300);
    pointer("pointermove", 2, 520, 300);
    pointer("pointerup", 2, 520, 300);
    pointer("pointerup", 1, 300, 300);
    flush();

    expect(selected).toEqual([]);
  });

  it("resumes panning with the remaining finger after a pinch", () => {
    pointer("pointerdown", 1, 300, 300);
    pointer("pointerdown", 2, 500, 300);
    pointer("pointermove", 2, 600, 300);
    pointer("pointerup", 2, 600, 300);
    const before = { ...handle.camera };

    pointer("pointermove", 1, 340, 260);
    flush();

    expect(handle.camera.x - before.x).toBeCloseTo(40, 6);
    expect(handle.camera.y - before.y).toBeCloseTo(-40, 6);
    expect(handle.camera.scale).toBeCloseTo(before.scale, 6);
  });
});
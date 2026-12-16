/**
 * 小地图（回移 #2）：纯绘图部分用记录型上下文断言几何与配色，
 * DOM 壳用假 canvas 断言订阅节流、点击导航与销毁退订。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORLD_SCALE, assignLayout, normalizeGraph } from "@alexinea/garden-graph-core";
import type { Camera, LooseGraph } from "@alexinea/garden-graph-core";
import {
  MINIMAP_DEFAULTS,
  buildScene,
  createGraph,
  createMinimap,
  darkTheme,
  lightTheme,
  minimapMetrics,
  minimapPoint,
  minimapWorld,
  renderMinimap,
} from "@alexinea/garden-graph";
import type { GraphHandle, Minimap2D, MinimapSource } from "@alexinea/garden-graph";

interface Call {
  op: string;
  args: number[];
  alpha: number;
  fill?: unknown;
  stroke?: unknown;
  lineWidth?: number;
}

class Recorder implements Minimap2D {
  globalAlpha = 1;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth = 1;
  calls: Call[] = [];

  private push(op: string, args: number[] = []): void {
    const call: Call = { op, args, alpha: this.globalAlpha };
    if (op === "fill") call.fill = this.fillStyle;
    if (op === "stroke" || op === "strokeRect") {
      call.stroke = this.strokeStyle;
      call.lineWidth = this.lineWidth;
    }
    this.calls.push(call);
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.push("clearRect", [x, y, w, h]);
  }
  beginPath(): void {
    this.push("beginPath");
  }
  moveTo(x: number, y: number): void {
    this.push("moveTo", [x, y]);
  }
  lineTo(x: number, y: number): void {
    this.push("lineTo", [x, y]);
  }
  arc(x: number, y: number, radius: number, start: number, end: number): void {
    this.push("arc", [x, y, radius, start, end]);
  }
  fill(): void {
    this.push("fill");
  }
  stroke(): void {
    this.push("stroke");
  }
  strokeRect(x: number, y: number, w: number, h: number): void {
    this.push("strokeRect", [x, y, w, h]);
  }

  count(op: string): number {
    return this.calls.filter((call) => call.op === op).length;
  }
  of(op: string): Call[] {
    return this.calls.filter((call) => call.op === op);
  }
}

const graph: LooseGraph = {
  nodes: [
    { id: "a", label: "甲", type: "core" },
    { id: "b", label: "乙", type: "render" },
    { id: "c", label: "丙", type: "inter" },
    { id: "d", label: "丁", type: "eco" },
  ],
  edges: [
    ["a", "b", "skeleton"],
    ["b", "c", "attachment"],
  ],
};

/** 坐标固定的场景：a(0,0) b(1,0) c(0,1) d(2,2)，d 孤立。 */
function scene() {
  const normalized = normalizeGraph(graph);
  const layout = { a: [0, 0], b: [1, 0], c: [0, 1], d: [2, 2] } as Parameters<typeof buildScene>[1];
  return buildScene(normalized, layout);
}

const mainViewport = { width: 800, height: 600 };

describe("minimapMetrics", () => {
  it("fits the bounding box into the canvas with 7px padding, centred", () => {
    const metrics = minimapMetrics(scene(), 200, 100, 7);
    expect(metrics).not.toBeNull();
    // 包围盒 2×2；可用区 186×86 → 等比 43；X 方向居中后左边偏 50
    expect(metrics?.scale).toBeCloseTo(43, 10);
    expect(metrics?.offX).toBeCloseTo(57, 10);
    expect(metrics?.offY).toBeCloseTo(7, 10);
    expect(metrics?.nodes).toBe(4);
    // 最小/最大节点贴到留白边上
    expect(minimapPoint(metrics as NonNullable<typeof metrics>, 0, 0)).toEqual({ x: 57, y: 7 });
    expect(minimapPoint(metrics as NonNullable<typeof metrics>, 2, 2)).toEqual({ x: 143, y: 93 });
  });

  it("round-trips world ↔ minimap pixels", () => {
    const metrics = minimapMetrics(scene(), 220, 140, 7);
    if (!metrics) throw new Error("metrics missing");
    const p = minimapPoint(metrics, 0.7, -0.3);
    const w = minimapWorld(metrics, p.x, p.y);
    expect(w.x).toBeCloseTo(0.7, 10);
    expect(w.y).toBeCloseTo(-0.3, 10);
  });

  it("returns null for an empty scene or a canvas too small for the padding", () => {
    const empty = buildScene(normalizeGraph({ nodes: [], edges: [] }), {});
    expect(minimapMetrics(empty, 200, 100)).toBeNull();
    expect(minimapMetrics(scene(), 12, 100)).toBeNull();
    expect(minimapMetrics(scene(), 200, 14)).toBeNull();
  });

  it("shrinks the bounds to the visible subset", () => {
    const metrics = minimapMetrics(scene(), 200, 100, 7, (node) => node.id === "a");
    expect(metrics?.nodes).toBe(1);
  });
});

describe("renderMinimap", () => {
  it("clears first, draws one dot per node, one line per edge and one viewport rect", () => {
    const ctx = new Recorder();
    const built = scene();
    const camera: Camera = { x: 400, y: 300, scale: WORLD_SCALE };
    const metrics = renderMinimap(ctx, {
      scene: built,
      camera,
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    expect(metrics?.nodes).toBe(4);
    expect(ctx.calls[0]).toMatchObject({ op: "clearRect", args: [0, 0, 200, 100] });
    expect(ctx.count("arc")).toBe(4);
    expect(ctx.count("moveTo")).toBe(2); // 两条边（a-b, b-c）
    expect(ctx.count("lineTo")).toBe(2);
    expect(ctx.count("strokeRect")).toBe(1);
    // 两条边线合在一次 beginPath/stroke 里；视口矩形是 strokeRect，不算在内
    expect(ctx.count("stroke")).toBe(1);
  });

  it("marks connected nodes bigger and more opaque than isolated ones", () => {
    const ctx = new Recorder();
    renderMinimap(ctx, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: WORLD_SCALE },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    const arcs = ctx.of("arc");
    const radii = arcs.map((call) => call.args[2]);
    expect(radii.filter((r) => r === MINIMAP_DEFAULTS.nodeRadius)).toHaveLength(3);
    expect(radii.filter((r) => r === MINIMAP_DEFAULTS.leafRadius)).toHaveLength(1);
    const fills = ctx.of("fill");
    const alphas = fills.map((call) => call.alpha);
    expect(alphas.filter((a) => Math.abs(a - MINIMAP_DEFAULTS.nodeAlpha) < 1e-9)).toHaveLength(3);
    expect(alphas.filter((a) => Math.abs(a - MINIMAP_DEFAULTS.leafAlpha) < 1e-9)).toHaveLength(1);
  });

  it("colours dots by node type from the theme", () => {
    const ctx = new Recorder();
    renderMinimap(ctx, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: WORLD_SCALE },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    const fills = ctx.of("fill").map((call) => call.fill);
    expect(fills).toContain(lightTheme.types.core);
    expect(fills).toContain(lightTheme.types.render);
    expect(fills).toContain(lightTheme.types.eco);
  });

  it("filters dots and their edges through visible()", () => {
    const ctx = new Recorder();
    const metrics = renderMinimap(ctx, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: WORLD_SCALE },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
      visible: (node) => node.type === "core",
    });
    expect(metrics?.nodes).toBe(1);
    expect(ctx.count("arc")).toBe(1);
    expect(ctx.count("moveTo")).toBe(0);
  });

  it("maps the main viewport corners back to world space for the rect", () => {
    const ctx = new Recorder();
    const camera: Camera = { x: 300, y: 150, scale: 300 };
    const metrics = renderMinimap(ctx, {
      scene: scene(),
      camera,
      viewport: mainViewport, // 800×600 → 世界 x∈[-1, 1.667], y∈[-0.5, 1.5]
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    if (!metrics) throw new Error("metrics missing");
    const rect = ctx.of("strokeRect")[0];
    const left = minimapPoint(metrics, -1, 0).x;
    const right = minimapPoint(metrics, 800 / 300 - 1, 0).x;
    const top = minimapPoint(metrics, 0, -0.5).y;
    const bottom = minimapPoint(metrics, 0, 1.5).y;
    expect(rect?.args[0]).toBeCloseTo(left, 8);
    expect(rect?.args[1]).toBeCloseTo(top, 8);
    expect(rect?.args[2]).toBeCloseTo(right - left, 8);
    expect(rect?.args[3]).toBeCloseTo(bottom - top, 8);
    expect(rect?.stroke).toBe(lightTheme.accent);
  });

  it("never draws the viewport rect smaller than 4px", () => {
    const ctx = new Recorder();
    renderMinimap(ctx, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: 300 * 80 },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    const rect = ctx.of("strokeRect")[0];
    expect(rect?.args[2]).toBe(MINIMAP_DEFAULTS.viewportMin);
    expect(rect?.args[3]).toBe(MINIMAP_DEFAULTS.viewportMin);
  });

  it("uses the darker edge colour on dark themes", () => {
    const light = new Recorder();
    renderMinimap(light, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: WORLD_SCALE },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: lightTheme,
    });
    const dark = new Recorder();
    renderMinimap(dark, {
      scene: scene(),
      camera: { x: 400, y: 300, scale: WORLD_SCALE },
      viewport: mainViewport,
      width: 200,
      height: 100,
      theme: darkTheme,
    });
    expect(light.of("stroke")[0]?.stroke).toBe(MINIMAP_DEFAULTS.edgeLight);
    expect(dark.of("stroke")[0]?.stroke).toBe(MINIMAP_DEFAULTS.edgeDark);
  });

  it("returns null and still clears when there is nothing to draw", () => {
    const ctx = new Recorder();
    const empty = buildScene(normalizeGraph({ nodes: [], edges: [] }), {});
    const metrics = renderMinimap(ctx, {
      scene: empty,
      camera: { x: 0, y: 0, scale: 1 },
      viewport: mainViewport,
      width: 200,
      height: 100,
    });
    expect(metrics).toBeNull();
    expect(ctx.count("clearRect")).toBe(1);
    expect(ctx.count("arc")).toBe(0);
  });
});

/* ---------------- DOM 壳：假 canvas ---------------- */

type Listener = (event: Record<string, unknown>) => void;

function makeCtx(): CanvasRenderingContext2D & { ops: string[] } {
  const ops: string[] = [];
  const store: Record<string, unknown> = { ops };
  return new Proxy(store, {
    get(target, key) {
      if (key === "ops") return ops;
      if (key === "measureText") return () => ({ width: 8 });
      if (key in target) return target[key as string];
      return (..._args: unknown[]) => {
        ops.push(String(key));
      };
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D & { ops: string[] };
}

class FakeCanvas {
  readonly tagName = "CANVAS";
  readonly style: Record<string, string> = {};
  tabIndex = -1;
  width = 0;
  height = 0;
  clientWidth = 0;
  clientHeight = 0;
  removed = false;
  readonly ctx = makeCtx();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(cssW = 0, cssH = 0) {
    this.clientWidth = cssW;
    this.clientHeight = cssH;
  }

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
    const full = { preventDefault: () => undefined, stopPropagation: () => undefined, ...event };
    for (const listener of this.listeners.get(type) ?? []) listener(full);
  }
  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  getBoundingClientRect(): DOMRect {
    return { left: 10, top: 20, width: this.clientWidth, height: this.clientHeight } as DOMRect;
  }
  setTransform(): void {}
  setPointerCapture(): void {}
  hasPointerCapture(): boolean {
    return false;
  }
  releasePointerCapture(): void {}
  focus(): void {}
  remove(): void {
    this.removed = true;
  }
}

describe("createMinimap (DOM shell)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    (globalThis as unknown as { window: unknown }).window = {
      devicePixelRatio: 1,
      requestAnimationFrame: (fn: () => void) => fn(),
      cancelAnimationFrame: () => undefined,
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeSource(cssW = 200, cssH = 100): {
    source: MinimapSource;
    centers: { x: number; y: number }[];
    trigger: () => void;
    isSubscribed: () => boolean;
    setCamera: (camera: Camera) => void;
    mainCanvas: FakeCanvas;
  } {
    const built = scene();
    const mainCanvas = new FakeCanvas(800, 600);
    let camera: Camera = { x: 400, y: 300, scale: WORLD_SCALE };
    const centers: { x: number; y: number }[] = [];
    let subscriber: (() => void) | null = null;
    const source: MinimapSource = {
      scene: built,
      canvas: mainCanvas as unknown as HTMLCanvasElement,
      viewport: mainViewport,
      theme: lightTheme,
      get camera() {
        return camera;
      },
      subscribe(listener) {
        subscriber = listener;
        return () => {
          subscriber = null;
        };
      },
      centerOn(world) {
        centers.push(world);
      },
    };
    return {
      source,
      centers,
      mainCanvas,
      trigger: () => subscriber?.(),
      isSubscribed: () => subscriber !== null,
      setCamera: (next) => {
        camera = next;
      },
    };
  }

  it("creates a 100% canvas inside a container, sizes it for DPR and reports counts", () => {
    const env = makeSource();
    const created: FakeCanvas[] = [];
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => {
        const canvas = new FakeCanvas(200, 100);
        created.push(canvas);
        return canvas;
      },
    };
    const appended: unknown[] = [];
    const container = { appendChild: (el: unknown) => appended.push(el) };

    const updates: { nodes: number; zoom: number }[] = [];
    const minimap = createMinimap({
      container: container as unknown as HTMLElement,
      graph: env.source,
      onUpdate: (info) => updates.push(info),
    });
    const canvas = created[0] as FakeCanvas;
    expect(appended).toEqual([canvas]);
    expect(canvas.style.width).toBe("100%");
    expect(canvas.style.height).toBe("100%");
    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(100);
    expect(minimap.canvas).toBe(canvas as unknown as HTMLCanvasElement);
    expect(minimap.metrics?.nodes).toBe(4);
    expect(updates).toEqual([{ nodes: 4, zoom: 1 }]);
    expect(canvas.ctx.ops).toContain("strokeRect");
    minimap.destroy();
    expect(canvas.removed).toBe(true);
  });

  it("accepts an existing canvas and leaves it in the DOM on destroy", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    const minimap = createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
    });
    expect(minimap.canvas).toBe(existing as unknown as HTMLCanvasElement);
    expect(minimap.metrics?.nodes).toBe(4);
    minimap.destroy();
    expect(existing.removed).toBe(false);
  });

  it("re-subscribes on main frames, throttled to one repaint per interval with a trailing frame", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    let repaints = 0;
    const minimap = createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 120,
      onUpdate: () => {
        repaints += 1;
      },
    });
    expect(repaints).toBe(1);
    // 第一帧立刻画
    vi.advanceTimersByTime(200);
    env.trigger();
    expect(repaints).toBe(2);
    // 间隔内连续主图帧：只吃一次节流，尾部补画一帧
    vi.advanceTimersByTime(40);
    env.trigger();
    env.trigger();
    env.trigger();
    expect(repaints).toBe(2);
    vi.advanceTimersByTime(100);
    expect(repaints).toBe(3);
    // 尾部帧排过一次就不再重复
    vi.advanceTimersByTime(500);
    expect(repaints).toBe(3);
    minimap.destroy();
  });

  it("maps pointerdown and drag through minimap pixels to graph.centerOn(world)", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 0,
    });
    // 画布矩形 offset (10, 20)；小地图内 (57, 7) 是世界原点 (0, 0)
    existing.dispatch("pointerdown", { clientX: 10 + 57, clientY: 20 + 7, pointerId: 1 });
    expect(env.centers).toHaveLength(1);
    expect(env.centers[0]?.x).toBeCloseTo(0, 6);
    expect(env.centers[0]?.y).toBeCloseTo(0, 6);

    // 非拖拽中的 move 不导航
    existing.dispatch("pointermove", { clientX: 10 + 143, clientY: 20 + 93, pointerId: 1 });
    expect(env.centers).toHaveLength(2);
    expect(env.centers[1]?.x).toBeCloseTo(2, 6);
    expect(env.centers[1]?.y).toBeCloseTo(2, 6);

    existing.dispatch("pointerup", { pointerId: 1 });
    existing.dispatch("pointermove", { clientX: 10 + 57, clientY: 20 + 7, pointerId: 1 });
    expect(env.centers).toHaveLength(2);

    // 拖出画布即停
    existing.dispatch("pointerdown", { clientX: 10 + 57, clientY: 20 + 7, pointerId: 2 });
    existing.dispatch("pointerleave", { pointerId: 2 });
    existing.dispatch("pointermove", { clientX: 10 + 143, clientY: 20 + 93, pointerId: 2 });
    expect(env.centers).toHaveLength(3);
  });

  it("clamps pointer coordinates to the minimap box while dragging", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    createMinimap({ container: existing as unknown as HTMLCanvasElement, graph: env.source, throttle: 0 });
    existing.dispatch("pointerdown", { clientX: 10 + 9999, clientY: 20 - 9999, pointerId: 1 });
    // 被夹到右下角 (200, 0) → 世界 ((200-57)/43, (0-7)/43)
    expect(env.centers[0]?.x).toBeCloseTo((200 - 57) / 43, 6);
    expect(env.centers[0]?.y).toBeCloseTo(-7 / 43, 6);
  });

  it("can disable click navigation and skips it when the graph has no centerOn", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 0,
      navigate: false,
    });
    existing.dispatch("pointerdown", { clientX: 10 + 57, clientY: 20 + 7, pointerId: 1 });
    expect(env.centers).toHaveLength(0);

    const { centerOn: _drop, ...noCenter } = env.source;
    const existing2 = new FakeCanvas(200, 100);
    const minimap = createMinimap({
      container: existing2 as unknown as HTMLCanvasElement,
      graph: noCenter,
      throttle: 0,
    });
    expect(() => existing2.dispatch("pointerdown", { clientX: 10, clientY: 20, pointerId: 1 })).not.toThrow();
    minimap.destroy();
  });

  it("unsubscribes and removes every listener on destroy", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    const minimap = createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 0,
    });
    expect(env.isSubscribed()).toBe(true);
    expect(existing.listenerCount("pointerdown")).toBe(1);
    minimap.destroy();
    expect(env.isSubscribed()).toBe(false);
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave"]) {
      expect(existing.listenerCount(type)).toBe(0);
    }
  });

  it("reads the canvas size lazily: a zero-size canvas reports null metrics, a later render picks up real size", () => {
    const env = makeSource();
    const existing = new FakeCanvas(0, 0);
    const minimap = createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 0,
    });
    expect(minimap.metrics).toBeNull();
    existing.clientWidth = 200;
    existing.clientHeight = 100;
    minimap.render(true);
    expect(minimap.metrics?.nodes).toBe(4);
    minimap.destroy();
  });

  it("setTheme recolours without rebuilding", () => {
    const env = makeSource();
    const existing = new FakeCanvas(200, 100);
    const minimap = createMinimap({
      container: existing as unknown as HTMLCanvasElement,
      graph: env.source,
      throttle: 0,
    });
    existing.ctx.ops.length = 0;
    minimap.setTheme(darkTheme);
    expect(minimap.metrics?.nodes).toBe(4);
    expect(existing.ctx.ops).toContain("strokeRect");
    minimap.setTheme(undefined);
    expect(minimap.metrics?.nodes).toBe(4);
    minimap.destroy();
  });
});

/* ---------------- 与真 createGraph 的接线 ---------------- */

describe("graph handle: subscribe / centerOn / viewport / theme", () => {
  const frames: (() => void)[] = [];
  let canvas: FakeCanvas;
  let handle: GraphHandle;

  beforeEach(() => {
    frames.length = 0;
    (globalThis as unknown as { window: unknown }).window = {
      devicePixelRatio: 1,
      requestAnimationFrame: (fn: () => void) => frames.push(fn),
      cancelAnimationFrame: () => undefined,
    };
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => {
        canvas = new FakeCanvas(0, 0);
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
      layout: { a: [0, 0], b: [1, 0], c: [0, 1], d: [2, 2] },
      padding: 40,
    });
  });

  function flush(): void {
    while (frames.length > 0) (frames.shift() as () => void)();
  }

  it("exposes viewport and theme, and notifies subscribers after each paint", () => {
    expect(handle.viewport).toEqual({ width: 800, height: 600 });
    expect(handle.theme).toBe(lightTheme);
    let calls = 0;
    const off = handle.subscribe(() => {
      calls += 1;
    });
    handle.render();
    flush();
    expect(calls).toBe(1);
    handle.setTheme(darkTheme);
    expect(handle.theme).toBe(darkTheme);
    flush();
    expect(calls).toBe(2);
    off();
    handle.render();
    flush();
    expect(calls).toBe(2);
  });

  it("centerOn moves the world point to the viewport centre without touching zoom", () => {
    const before = { ...handle.camera };
    handle.centerOn({ x: 1, y: 0 });
    expect(handle.camera.scale).toBe(before.scale);
    expect(handle.camera.x + 1 * handle.camera.scale).toBeCloseTo(400, 8);
    expect(handle.camera.y + 0 * handle.camera.scale).toBeCloseTo(300, 8);
  });

  it("drives a minimap created from the handle: paints, follows frames, navigates", () => {
    const miniCanvas = new FakeCanvas(200, 100);
    const minimap = createMinimap({
      container: miniCanvas as unknown as HTMLCanvasElement,
      graph: handle,
      throttle: 0,
    });
    expect(minimap.metrics?.nodes).toBe(4);

    // 点小地图中心区域 → 主图相机应跟着动
    const before = { ...handle.camera };
    const m = minimap.metrics;
    if (!m) throw new Error("metrics missing");
    const center = minimapPoint(m, 0.2, 0.2);
    // 画布矩形有 (10, 20) 的偏移，事件坐标要加回去
    miniCanvas.dispatch("pointerdown", { clientX: 10 + center.x, clientY: 20 + center.y, pointerId: 1 });
    expect(handle.camera.x === before.x && handle.camera.y === before.y).toBe(false);
    const worldAfter = (400 - handle.camera.x) / handle.camera.scale;
    expect(worldAfter).toBeCloseTo(0.2, 6);

    // 主图画完一帧 → 小地图自动重画
    miniCanvas.ctx.ops.length = 0;
    handle.render();
    flush();
    expect(miniCanvas.ctx.ops).toContain("strokeRect");
    minimap.destroy();
  });
});
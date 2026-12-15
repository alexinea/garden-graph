// @vitest-environment jsdom

/**
 * 两个绑定的 DOM 级验收。
 *
 * 冒烟测试只证明导出面还在（`bindings.test.ts`）；这里真正把组件挂到 DOM 上，
 * 用一份假的 2D 上下文顶替 canvas，断言四件事：
 * 挂载后有 canvas、`cards` 能改形状、`theme` 能换底色、卸载后 canvas 消失。
 *
 * 假上下文的形状与 `renderer.test.ts` 里那个一致——渲染器只依赖结构化的
 * `Canvas2D`，所以不需要真的 canvas 也能验行为。
 */

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createApp, h, nextTick, ref } from "vue";
import { GardenGraph as ReactGardenGraph } from "@alexinea/garden-graph-react";
import { GardenGraph as VueGardenGraph } from "@alexinea/garden-graph-vue";
import { darkTheme, lightTheme } from "@alexinea/garden-graph";
import type { GraphHandle, GraphTheme, LooseGraph } from "@alexinea/garden-graph";

interface Paint {
  op: string;
  fill: unknown;
  stroke: unknown;
  text?: string;
}

/** 假 2D 上下文：记下每次绘制与当时的填充/描边色，足以判断「换了没」。 */
class Recorder {
  globalAlpha = 1;
  fillStyle: unknown = "";
  strokeStyle: unknown = "";
  lineWidth = 1;
  font = "";
  textAlign: unknown = "start";
  textBaseline: unknown = "alphabetic";
  paints: Paint[] = [];

  private push(op: string, text?: string): void {
    const paint: Paint = { op, fill: this.fillStyle, stroke: this.strokeStyle };
    if (text !== undefined) paint.text = text;
    this.paints.push(paint);
  }

  setTransform(): void {}
  clearRect(): void {}
  fillRect(): void {
    this.push("fillRect");
  }
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arcTo(): void {}
  arc(): void {
    this.push("arc");
  }
  fill(): void {
    this.push("fill");
  }
  stroke(): void {
    this.push("stroke");
  }
  fillText(text: string): void {
    this.push("fillText", text);
  }
  strokeText(text: string): void {
    this.push("strokeText", text);
  }
  measureText(text: string): { width: number } {
    return { width: text.length * 6 };
  }
  save(): void {}
  restore(): void {}
  setLineDash(): void {}

  /** 画背景那一下：整幅 `fillRect`，用主题的 background。 */
  backgrounds(): unknown[] {
    return this.paints.filter((paint) => paint.op === "fillRect").map((paint) => paint.fill);
  }
}

const RECT = { width: 800, height: 520 };

beforeAll(() => {
  // React 19 的 act 只有在宿主声明「这是测试环境」后才不再告警。
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  // jsdom 没有实现 canvas 2d。这里给每个 canvas 挂一个 Recorder，测试里再取回来查绘制记录。
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
    const canvas = this as HTMLCanvasElement & { __ctx?: Recorder };
    canvas.__ctx ??= new Recorder();
    return canvas.__ctx as unknown as CanvasRenderingContext2D;
  } as HTMLCanvasElement["getContext"];

  // 尺寸必须是真的：视口算成 0 会让 fit 得到 NaN。
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { ...RECT, x: 0, y: 0, top: 0, left: 0, right: RECT.width, bottom: RECT.height, toJSON: () => ({}) };
  } as HTMLElement["getBoundingClientRect"];

  // ResizeObserver 与 rAF 在 jsdom 里缺失或不可靠，一律替换。
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  window.requestAnimationFrame = ((callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 0)) as typeof window.requestAnimationFrame;
  window.cancelAnimationFrame = ((handle: number) => window.clearTimeout(handle)) as typeof window.cancelAnimationFrame;
});

const graph: LooseGraph = {
  nodes: [
    { id: "a", label: "甲", type: "core" },
    { id: "b", label: "乙", type: "render" },
    { id: "c", label: "丙", type: "inter" },
  ],
  edges: [
    ["a", "b"],
    ["b", "c"],
  ],
};

const hosts: HTMLElement[] = [];

function newHost(): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  hosts.push(host);
  return host;
}

function ctxOf(host: HTMLElement): Recorder {
  const canvas = host.querySelector("canvas") as (HTMLCanvasElement & { __ctx?: Recorder }) | null;
  if (!canvas) throw new Error("canvas 没挂上");
  if (!canvas.__ctx) throw new Error("canvas 没拿到 2d 上下文");
  return canvas.__ctx;
}

/** 等一帧：绘制是 rAF 驱动的，断言前必须让它跑完。 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

function shapesOf(handle: GraphHandle): string[] {
  return handle.scene.nodes.map((node) => String(node.shape ?? "circle"));
}

afterEach(() => {
  while (hosts.length > 0) hosts.pop()?.remove();
});

describe("React 绑定：挂载与运行期切换", () => {
  it("挂载出 canvas，cards 在运行期改形状，theme 在运行期换底色", async () => {
    const host = newHost();
    const root = createRoot(host);
    let handle: GraphHandle | null = null;

    const render = async (cards: boolean, theme: GraphTheme): Promise<void> => {
      await act(async () => {
        root.render(
          createElement(ReactGardenGraph, {
            graph,
            cards,
            theme,
            seed: 7,
            onReady: (instance: GraphHandle) => {
              handle = instance;
            },
          }),
        );
      });
      await settle();
    };

    await render(false, lightTheme);

    expect(host.querySelector("canvas")).toBeTruthy();
    expect(handle).not.toBeNull();
    const engine = handle as unknown as GraphHandle;
    // 点图态：没有一个节点是矩形。
    expect(shapesOf(engine).every((shape) => shape !== "rect")).toBe(true);

    const ctx = ctxOf(host);
    ctx.paints.length = 0;
    await render(true, lightTheme);

    // 卡片态：至少一个矩形，且带正尺寸。
    const rects = engine.scene.nodes.filter((node) => node.shape === "rect");
    expect(rects.length).toBeGreaterThan(0);
    expect(rects.every((node) => (node.w ?? 0) > 0 && (node.h ?? 0) > 0)).toBe(true);
    // 真的重画过，且底色用的是浅色主题。
    expect(ctx.paints.length).toBeGreaterThan(0);
    expect(ctx.backgrounds()).toContain(lightTheme.background);

    ctx.paints.length = 0;
    await render(true, darkTheme);
    expect(ctx.backgrounds()).toContain(darkTheme.background);
    expect(ctx.backgrounds()).not.toContain(lightTheme.background);

    // 关掉卡片要能回到点图，而不是卡在矩形上。
    await render(false, darkTheme);
    expect(shapesOf(engine).every((shape) => shape !== "rect")).toBe(true);

    await act(async () => {
      root.unmount();
    });
    expect(host.querySelector("canvas")).toBeNull();
  });

  it("换图走 setGraph：节点数跟着变，视口不被重置", async () => {
    const host = newHost();
    const root = createRoot(host);
    let handle: GraphHandle | null = null;
    const onReady = (instance: GraphHandle): void => {
      handle = instance;
    };

    await act(async () => {
      root.render(createElement(ReactGardenGraph, { graph, seed: 7, onReady }));
    });
    await settle();
    const engine = handle as unknown as GraphHandle;
    expect(engine.scene.nodes.length).toBe(3);
    const before = engine.camera;

    // 同一个引用不算变化；换引用才下发。
    const next: LooseGraph = { nodes: graph.nodes.slice(0, 2), edges: [["a", "b"]] };
    await act(async () => {
      root.render(createElement(ReactGardenGraph, { graph: next, seed: 7, onReady }));
    });
    await settle();

    expect(engine.scene.nodes.length).toBe(2);
    expect(engine.camera.x).toBeCloseTo(before.x, 6);
    expect(engine.camera.scale).toBeCloseTo(before.scale, 6);

    await act(async () => {
      root.unmount();
    });
  });
});

describe("Vue 绑定：挂载与运行期切换", () => {
  it("挂载出 canvas，cards 与 theme 的 ref 变化都生效，卸载后 canvas 消失", async () => {
    const host = newHost();
    const cards = ref(false);
    const theme = ref<GraphTheme | undefined>(lightTheme);
    let handle: GraphHandle | null = null;

    const app = createApp({
      setup() {
        return () =>
          h(VueGardenGraph, {
            graph,
            cards: cards.value,
            theme: theme.value,
            seed: 7,
            onReady: (instance: GraphHandle) => {
              handle = instance;
            },
          });
      },
    });
    app.mount(host);
    await nextTick();
    await settle();

    expect(host.querySelector("canvas")).toBeTruthy();
    const engine = handle as unknown as GraphHandle;
    expect(shapesOf(engine).every((shape) => shape !== "rect")).toBe(true);

    const ctx = ctxOf(host);
    ctx.paints.length = 0;
    cards.value = true;
    await nextTick();
    await settle();

    expect(engine.scene.nodes.filter((node) => node.shape === "rect").length).toBeGreaterThan(0);
    expect(ctx.paints.length).toBeGreaterThan(0);

    ctx.paints.length = 0;
    theme.value = darkTheme;
    await nextTick();
    await settle();
    expect(ctx.backgrounds()).toContain(darkTheme.background);
    expect(ctx.backgrounds()).not.toContain(lightTheme.background);

    cards.value = false;
    await nextTick();
    await settle();
    expect(shapesOf(engine).every((shape) => shape !== "rect")).toBe(true);

    app.unmount();
    expect(host.querySelector("canvas")).toBeNull();
  });

  it("focus 受控：ref 改到某个节点就聚焦，设回 null 就取消", async () => {
    const host = newHost();
    const focus = ref<string | null>(null);
    let handle: GraphHandle | null = null;

    const app = createApp({
      setup() {
        return () =>
          h(VueGardenGraph, {
            graph,
            focus: focus.value,
            seed: 7,
            onReady: (instance: GraphHandle) => {
              handle = instance;
            },
          });
      },
    });
    app.mount(host);
    await nextTick();
    await settle();

    const engine = handle as unknown as GraphHandle;
    expect(engine.focusId).toBeNull();

    focus.value = "b";
    await nextTick();
    await settle();
    expect(engine.focusId).toBe("b");

    focus.value = null;
    await nextTick();
    await settle();
    expect(engine.focusId).toBeNull();

    app.unmount();
  });
});
import { describe, expect, it } from "vitest";
import { WORLD_SCALE, assignLayout, normalizeGraph } from "@alexinea/garden-graph-core";
import type { Camera, LooseGraph } from "@alexinea/garden-graph-core";
import { buildScene, renderFrame, zoomFactor } from "@alexinea/garden-graph";
import type { Canvas2D } from "@alexinea/garden-graph";

interface Call {
  op: string;
  args: number[];
  alpha: number;
  text?: string;
}

/** 记录所有绘制调用。渲染器只依赖结构化的 Canvas2D，所以 Node 里能直接跑。 */
class Recorder implements Canvas2D {
  globalAlpha = 1;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth = 1;
  font = "";
  textAlign: unknown;
  textBaseline: unknown;
  calls: Call[] = [];

  private push(op: string, args: number[], text?: string): void {
    const call: Call = { op, args, alpha: this.globalAlpha };
    if (text !== undefined) call.text = text;
    this.calls.push(call);
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.push("clearRect", [x, y, w, h]);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.push("fillRect", [x, y, w, h]);
  }

  beginPath(): void {
    this.push("beginPath", []);
  }

  closePath(): void {
    this.push("closePath", []);
  }

  moveTo(x: number, y: number): void {
    this.push("moveTo", [x, y]);
  }

  lineTo(x: number, y: number): void {
    this.push("lineTo", [x, y]);
  }

  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.push("arcTo", [x1, y1, x2, y2, radius]);
  }

  arc(x: number, y: number, radius: number, start: number, end: number): void {
    this.push("arc", [x, y, radius, start, end]);
  }

  fill(): void {
    this.push("fill", []);
  }

  stroke(): void {
    this.push("stroke", []);
  }

  fillText(text: string, x: number, y: number): void {
    this.push("fillText", [x, y], text);
  }

  strokeText(text: string, x: number, y: number): void {
    this.push("strokeText", [x, y], text);
  }

  measureText(text: string): { width: number } {
    return { width: text.length * 6 };
  }

  save(): void {
    this.push("save", []);
  }

  restore(): void {
    this.push("restore", []);
  }

  setLineDash(segments: number[]): void {
    this.push("setLineDash", segments);
  }

  count(op: string): number {
    return this.calls.filter((call) => call.op === op).length;
  }
}

function scene(graph: LooseGraph) {
  const normalized = normalizeGraph(graph);
  const layout = assignLayout(normalized.nodes);
  return buildScene(normalized, layout);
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
    ["c", "d", "attachment"],
  ],
};

const viewport = { width: 800, height: 600 };
const near: Camera = { x: 400, y: 300, scale: WORLD_SCALE };
const far: Camera = { x: 400, y: 300, scale: WORLD_SCALE * 0.5 };

describe("renderFrame", () => {
  it("draws the background and a grid", () => {
    const ctx = new Recorder();
    renderFrame(ctx, scene(graph), near, viewport);
    expect(ctx.count("fillRect")).toBe(1);
    expect(ctx.count("arc")).toBeGreaterThan(10); // 网格点 + 节点
  });

  it("draws every edge when attachment edges are visible", () => {
    const ctx = new Recorder();
    renderFrame(ctx, scene(graph), near, viewport, { grid: false, labels: false });
    expect(ctx.count("moveTo")).toBe(3);
    expect(ctx.count("lineTo")).toBe(3);
  });

  it("hides attachment edges when zoomed out", () => {
    const ctx = new Recorder();
    renderFrame(ctx, scene(graph), far, viewport, { grid: false, labels: false });
    expect(ctx.count("moveTo")).toBe(1);
  });

  it("never emits NaN coordinates", () => {
    const ctx = new Recorder();
    renderFrame(ctx, scene(graph), near, viewport, { hoverId: "a" });
    for (const call of ctx.calls) {
      for (const value of call.args) {
        expect(Number.isFinite(value), `${call.op} got ${value}`).toBe(true);
      }
    }
  });

  it("dims nodes outside the hovered neighbourhood", () => {
    const ctx = new Recorder();
    renderFrame(ctx, scene(graph), near, viewport, { grid: false, labels: false, hoverId: "a" });

    // a 的邻域只有 b：c、d 应当被压到 0.12 的不透明度
    const dimmed = ctx.calls.filter((call) => call.op === "arc" && Math.abs(call.alpha - 0.12) < 1e-9);
    expect(dimmed.length).toBeGreaterThan(0);
  });

  it("drops labels that would overlap", () => {
    const sameSpot: LooseGraph = {
      nodes: [
        { id: "a", label: "重叠甲", type: "core" },
        { id: "b", label: "重叠乙", type: "core" },
        { id: "c", label: "远处", type: "eco" },
      ],
      // 两条边把 a、b 拉在一起，布局输出坐标相同
      edges: [
        ["a", "c", "skeleton"],
        ["b", "c", "skeleton"],
      ],
    };
    const built = scene(sameSpot);
    const first = built.byId.get("a");
    const second = built.byId.get("b");
    if (first && second) {
      second.x = first.x;
      second.y = first.y;
    }

    const ctx = new Recorder();
    renderFrame(ctx, built, near, viewport, { grid: false });
    expect(ctx.count("fillText")).toBeLessThan(3);
  });

  it("hides low-degree labels when zoomed far out", () => {
    const ctx = new Recorder();
    // k = 0.4 才越过 0.45 的标签阈值；0.5 仍然会画
    const distant: Camera = { x: 400, y: 300, scale: WORLD_SCALE * 0.4 };
    renderFrame(ctx, scene(graph), distant, viewport, { grid: false });
    // 四个节点的度都不足 4，缩到 0.4 倍时全部不画标签
    expect(ctx.count("fillText")).toBe(0);
  });

  it("draws a pin mark beside pinned nodes", () => {
    const built = scene(graph);
    const plain = new Recorder();
    renderFrame(plain, built, near, viewport, { grid: false, labels: false });
    const pinned = new Recorder();
    renderFrame(pinned, built, near, viewport, { grid: false, labels: false, pinned: new Set(["a"]) });

    // 一颗标记 = 光晕 + 实心点：两次 arc / 两次 fill，全是实心、不描边
    expect(pinned.count("arc")).toBe(plain.count("arc") + 2);
    expect(pinned.count("fill")).toBe(plain.count("fill") + 2);
    expect(pinned.count("stroke")).toBe(plain.count("stroke"));
  });

  it("draws a pin mark outside the corner of pinned cards", () => {
    const cards: LooseGraph = {
      nodes: [
        { id: "a", label: "甲", type: "person" },
        { id: "b", label: "乙", type: "event" },
      ],
      edges: [["a", "b", "skeleton"]],
    };
    const normalized = normalizeGraph(cards, { shapes: { card: true } });
    const built = buildScene(normalized, assignLayout(normalized.nodes));

    const plain = new Recorder();
    renderFrame(plain, built, near, viewport, { grid: false, labels: false });
    const pinned = new Recorder();
    renderFrame(pinned, built, near, viewport, { grid: false, labels: false, pinned: new Set(["a"]) });

    expect(pinned.count("arc")).toBe(plain.count("arc") + 2);
    expect(pinned.count("fill")).toBe(plain.count("fill") + 2);
  });
});

describe("zoomFactor", () => {
  it("maps camera scale onto the design multiplier", () => {
    expect(zoomFactor(near)).toBeCloseTo(1, 10);
    expect(zoomFactor(far)).toBeCloseTo(0.5, 10);
  });
});
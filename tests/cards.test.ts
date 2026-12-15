import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CARD_READABLE_WIDTH,
  DEFAULT_CARD_SIZE,
  WORLD_SCALE,
  cardOverlaps,
  cardPack,
  forceLayout,
  layoutMetrics,
  normalizeGraph,
  scaleForCardWidth,
} from "@alexinea/garden-graph-core";
import type { Canvas2D, LooseGraph } from "@alexinea/garden-graph";
import { buildScene, renderFrame } from "@alexinea/garden-graph";

const garden = JSON.parse(
  readFileSync(new URL("../fixtures/graph-garden-41.json", import.meta.url), "utf8"),
) as LooseGraph;

const cardGarden = (): LooseGraph => ({
  ...garden,
  nodes: garden.nodes.map((node) => ({ ...node, shape: "rect" as const })),
});

const pair: LooseGraph = {
  nodes: [
    { id: "p", type: "person", label: "甲" },
    { id: "q", type: "event", label: "乙" },
  ],
  edges: [["p", "q", "skeleton"]],
};

const viewport = { width: 800, height: 600 };
const near = { x: 400, y: 300, scale: WORLD_SCALE };

describe("cardPack", () => {
  it("图里没有卡片时原样返回，一个坐标都不动", () => {
    const graph = normalizeGraph(garden);
    const layout = forceLayout(graph.nodes, graph.edges, {}, 7);
    expect(cardPack(layout, graph.nodes)).toBe(layout);
  });

  it("41 张卡装箱后零重叠", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);
    const packed = cardPack(base, graph.nodes);

    expect(cardOverlaps(packed, graph.nodes)).toBe(0);
    expect(Object.keys(packed)).toHaveLength(41);
  });

  it("不装箱时一定重叠——这就是装箱存在的理由", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);

    // 力导向按"点"算间距，卡片却是 196×68 的实心块，41 张必然互相压住。
    expect(cardOverlaps(base, graph.nodes)).toBeGreaterThan(0);
  });

  it("同输入同输出：装箱是确定性的", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);
    expect(cardPack(base, graph.nodes)).toEqual(cardPack(base, graph.nodes));
  });

  it("与节点数组顺序无关", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);
    const shuffled = normalizeGraph({
      nodes: [...graph.nodes].reverse().map((node) => ({ ...node })),
      edges: [...graph.edges].reverse(),
    });

    expect(cardPack(base, shuffled.nodes)).toEqual(cardPack(base, graph.nodes));
  });

  it("地盘按卡片面积放开，比原布局大一个量级", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);
    const packed = cardPack(base, graph.nodes);

    const spanOf = (layout: Record<string, readonly [number, number]>): number => {
      const xs = Object.values(layout).map((point) => point[0]);
      const ys = Object.values(layout).map((point) => point[1]);
      return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    };

    // ±0.86 的归一化范围装不下 41 张 196px 的卡，装箱必须把它撑开。
    expect(spanOf(base)).toBeLessThan(1.8);
    expect(spanOf(packed)).toBeGreaterThan(3);
  });

  it("间隙参数生效：加宽间隙后卡片间距变大", () => {
    const graph = normalizeGraph(cardGarden());
    const base = forceLayout(graph.nodes, graph.edges, {}, 7);
    const tight = cardPack(base, graph.nodes, { gap: 0 });
    const loose = cardPack(base, graph.nodes, { gap: 80 });

    const width = (layout: Record<string, readonly [number, number]>): number => {
      const xs = Object.values(layout).map((point) => point[0]);
      return Math.max(...xs) - Math.min(...xs);
    };

    expect(width(loose)).toBeGreaterThan(width(tight));
    expect(cardOverlaps(loose, graph.nodes)).toBe(0);
  });
});

describe("layoutMetrics 按形状判重叠", () => {
  it("同一份坐标，卡片会报重叠而圆点不会", () => {
    const layout = { p: [-0.25, 0] as const, q: [0.25, 0] as const };

    const circles = normalizeGraph(pair);
    expect(layoutMetrics(circles, layout).overlaps).toBe(0);

    const cards = normalizeGraph(pair, { shapes: { card: true } });
    // 两张卡半宽各 98px，中心距只有 150px
    expect(layoutMetrics(cards, layout).overlaps).toBe(1);
  });
});

describe("卡片边的端点（D12）", () => {
  it("端点落在卡片边框上，而不是卡片中心", () => {
    const graph = normalizeGraph(pair, { shapes: { card: true } });
    const scene = buildScene(graph, { p: [0, 0], q: [0.5, 0.5] });
    const edge = scene.edges[0];

    expect(edge?.port1).toBe(true);
    expect(edge?.port2).toBe(true);

    const hw = DEFAULT_CARD_SIZE.person.w / 2 / WORLD_SCALE;
    const hh = DEFAULT_CARD_SIZE.person.h / 2 / WORLD_SCALE;
    const dx = Math.abs((edge?.x1 ?? 0) - 0);
    const dy = Math.abs((edge?.y1 ?? 0) - 0);

    // 45° 方向上先碰到的是上下边，所以 y 贴边、x 按比例缩短。
    expect(dy).toBeCloseTo(hh, 6);
    expect(dx).toBeCloseTo(hh, 6);
    expect(dx).toBeLessThan(hw);
  });

  it("圆节点的端点就是圆心，port 标记为 false", () => {
    const graph = normalizeGraph(pair);
    const scene = buildScene(graph, { p: [0, 0], q: [0.5, 0.5] });
    const edge = scene.edges[0];

    expect(edge).toMatchObject({ x1: 0, y1: 0, x2: 0.5, y2: 0.5, port1: false, port2: false });
  });

  it("一端卡片一端圆：只收卡片那一端", () => {
    const graph = normalizeGraph(
      { nodes: [{ id: "p", type: "person", shape: "rect" }, { id: "q", type: "person" }], edges: [["p", "q", "skeleton"]] },
    );
    const scene = buildScene(graph, { p: [0, 0], q: [0.5, 0] });

    expect(scene.edges[0]?.port1).toBe(true);
    expect(scene.edges[0]?.port2).toBe(false);
    // 水平方向：端点贴在左右边上
    expect(Math.abs(scene.edges[0]?.x1 ?? 0)).toBeCloseTo(98 / WORLD_SCALE, 6);
    expect(scene.edges[0]?.x2).toBe(0.5);
  });
});

interface Call {
  op: string;
  args: number[];
  alpha: number;
  text?: string;
}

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

describe("卡片渲染", () => {
  const cardScene = () => {
    const graph = normalizeGraph(pair, { shapes: { card: true } });
    return buildScene(graph, { p: [-0.1, 0], q: [0.1, 0] });
  };

  it("卡片画成圆角矩形，题字在卡内", () => {
    const ctx = new Recorder();
    renderFrame(ctx, cardScene(), near, viewport, { grid: false });

    expect(ctx.count("arcTo")).toBeGreaterThanOrEqual(8); // 两张卡，每张四条圆角
    const texts = ctx.calls.filter((call) => call.op === "fillText").map((call) => call.text);
    expect(texts).toEqual(expect.arrayContaining(["甲", "乙"]));
  });

  it("卡片不再在下面另起一行标签", () => {
    const ctx = new Recorder();
    renderFrame(ctx, cardScene(), near, viewport, { grid: false });
    // fillText 只有卡内标题这两次；画在卡下方的那一遍已经跳过
    expect(ctx.count("fillText")).toBe(2);
  });

  it("卡片图里仍然画圆角矩形而不是圆点", () => {
    const ctx = new Recorder();
    renderFrame(ctx, cardScene(), near, viewport, { grid: false, labels: false });
    // 没有网格、没有圆节点，arc 只可能来自端口小圆环
    const nodeArcs = ctx.calls.filter((call) => call.op === "arc" && call.args[2] > 5);
    expect(nodeArcs).toHaveLength(0);
  });

  it("端点收在卡边，端口小圆环按 k 缩放", () => {
    const ctx = new Recorder();
    renderFrame(ctx, cardScene(), near, viewport, { grid: false, labels: false });
    // 两张卡各一个端口 + 一条边，端口能画出来就说明 port 标记传到了渲染
    expect(ctx.count("arc")).toBeGreaterThanOrEqual(2);
  });

  it("缩到很小时卡片省掉文字，但仍画出矩形", () => {
    const ctx = new Recorder();
    const tiny = { x: 400, y: 300, scale: WORLD_SCALE * 0.1 };
    renderFrame(ctx, cardScene(), tiny, viewport, { grid: false });
    // 卡高 6.8px：还画得出来，但放不下 11px 的字
    expect(ctx.count("fillText")).toBe(0);
    expect(ctx.count("arcTo")).toBeGreaterThan(0);
  });

  it("缩到只剩几个像素时整张卡跳过，不再挤成一团", () => {
    const ctx = new Recorder();
    const atomic = { x: 400, y: 300, scale: WORLD_SCALE * 0.05 };
    renderFrame(ctx, cardScene(), atomic, viewport, { grid: false });
    expect(ctx.count("fillText")).toBe(0);
    expect(ctx.count("arcTo")).toBe(0);
  });

  it("卡片的绘制坐标没有 NaN", () => {
    const ctx = new Recorder();
    renderFrame(ctx, cardScene(), near, viewport, { grid: false });
    for (const call of ctx.calls) {
      for (const value of call.args) {
        expect(Number.isFinite(value), `${call.op} got ${value}`).toBe(true);
      }
    }
  });
});
describe("可读下限", () => {
  it("把最窄的卡撑到下限宽度所需的倍率", () => {
    // 168 / 184 × 300：keyword 卡（最窄）刚好 168px 时的相机缩放
    expect(scaleForCardWidth(184, CARD_READABLE_WIDTH)).toBeCloseTo((168 / 184) * WORLD_SCALE, 6);
  });

  it("下限关掉（0 或负数）时不设下限", () => {
    expect(scaleForCardWidth(184, 0)).toBe(0);
    expect(scaleForCardWidth(184, -10)).toBe(0);
  });

  it("下限取自原插件的可读倍率：196 × 0.86 ≈ 168", () => {
    const person = DEFAULT_CARD_SIZE.person as { w: number; h: number };
    expect(Math.abs(person.w * 0.86 - CARD_READABLE_WIDTH)).toBeLessThan(1.5);
  });

  it("下限倍率高于严格 fit 时才有意义（105 张卡的实测量级）", () => {
    // 105 张卡严格 fit 约 39px 宽 → 倍率 0.20；下限要到 0.86 量级
    expect(scaleForCardWidth(196, CARD_READABLE_WIDTH)).toBeGreaterThan(WORLD_SCALE * 0.8);
  });
});


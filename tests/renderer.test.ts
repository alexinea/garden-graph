import { describe, expect, it } from "vitest";
import { WORLD_SCALE, assignLayout, normalizeGraph } from "@alexinea/garden-graph-core";
import type { Camera, LooseGraph } from "@alexinea/garden-graph-core";
import { AVATAR_RADIUS, avatarRadius, buildScene, darkTheme, isDarkTheme, lightTheme, renderFrame, zoomFactor } from "@alexinea/garden-graph";
import type { Canvas2D, OverlayFrame } from "@alexinea/garden-graph";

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

  clip(): void {
    this.push("clip", []);
  }

  drawImage(
    _source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    this.push("drawImage", [sx, sy, sw, sh, dx, dy, dw, dh]);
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

describe("avatar & overlay（回移 #3）", () => {
  const fakeImage = { naturalWidth: 120, naturalHeight: 80 } as unknown as CanvasImageSource;

  it("clamps the avatar radius into 10–18 px", () => {
    expect(avatarRadius(1)).toBe(AVATAR_RADIUS.min);
    expect(avatarRadius(8)).toBeCloseTo(8 * 1.35 + 3, 10); // 13.8，落在区间内
    expect(avatarRadius(30)).toBe(AVATAR_RADIUS.max);
  });

  it("draws the avatar disc instead of the type-coloured dot", () => {
    const built = scene(graph);
    const plain = new Recorder();
    renderFrame(plain, built, near, viewport, { grid: false, labels: false });

    const withAvatar = new Recorder();
    renderFrame(withAvatar, built, near, viewport, {
      grid: false,
      labels: false,
      avatar: (node) => (node.id === "a" ? fakeImage : null),
    });

    expect(withAvatar.count("drawImage")).toBe(1);
    expect(withAvatar.count("clip")).toBe(1);
    // a 的实心圆点不画了：fill 少一次；头像盘的外环 + 发丝线是两次 stroke
    expect(withAvatar.count("fill")).toBe(plain.count("fill") - 1);
    expect(withAvatar.count("stroke")).toBe(plain.count("stroke") + 2);

    const clipAt = withAvatar.calls.findIndex((call) => call.op === "clip");
    const imageAt = withAvatar.calls.findIndex((call) => call.op === "drawImage");
    expect(clipAt).toBeGreaterThanOrEqual(0);
    expect(imageAt).toBeGreaterThan(clipAt);
  });

  it("center-crops a non-square image to the avatar box", () => {
    const built = scene(graph);
    const ctx = new Recorder();
    renderFrame(ctx, built, near, viewport, {
      grid: false,
      labels: false,
      avatar: (node) => (node.id === "a" ? fakeImage : null),
    });
    const draw = ctx.calls.find((call) => call.op === "drawImage");
    // 120×80 的图 → 取中间 80×80；目标框是正方形 2r × 2r
    expect(draw?.args.slice(0, 4)).toEqual([20, 0, 80, 80]);
    const [dw, dh] = draw?.args.slice(6) ?? [];
    expect(dw).toBeCloseTo(dh ?? -1, 10);
  });

  it("falls back to the dot when the host has no avatar (null / undefined)", () => {
    const built = scene(graph);
    const plain = new Recorder();
    renderFrame(plain, built, near, viewport, { grid: false, labels: false });
    const fallback = new Recorder();
    renderFrame(fallback, built, near, viewport, { grid: false, labels: false, avatar: () => null });
    expect(fallback.count("drawImage")).toBe(0);
    expect(fallback.count("fill")).toBe(plain.count("fill"));
  });

  it("rings hover / pin marks around the avatar disc, not the dot", () => {
    const built = scene(graph);
    const ctx = new Recorder();
    renderFrame(ctx, built, near, viewport, {
      grid: false,
      labels: false,
      hoverId: "a",
      pinned: new Set(["a"]),
      avatar: (node) => (node.id === "a" ? fakeImage : null),
    });
    const arcs = ctx.calls.filter((call) => call.op === "arc").map((call) => call.args[2] as number);
    const r = avatarRadius(Math.max(2.4, built.byId.get("a")?.radius ?? 0));
    // 悬停环：r + 5
    expect(arcs).toContain(r + 5);
    // 钉住点相对头像圆右上角：圆心 (x + r*0.78 + 4, y - r*0.78 - 4)，半径是 PIN_MARK.radius + halo = 4.8
    expect(arcs).toContain(3.2 + 1.6);
  });

  it("does not give avatars to cards", () => {
    const cards: LooseGraph = {
      nodes: [
        { id: "a", label: "甲", type: "person" },
        { id: "b", label: "乙", type: "event" },
      ],
      edges: [["a", "b", "skeleton"]],
    };
    const normalized = normalizeGraph(cards, { shapes: { card: true } });
    const built = buildScene(normalized, assignLayout(normalized.nodes));
    const ctx = new Recorder();
    renderFrame(ctx, built, near, viewport, { grid: false, labels: false, avatar: () => fakeImage });
    expect(ctx.count("drawImage")).toBe(0);
  });

  it("hands the overlay the same screen coordinates, alpha and avatar radius as the engine", () => {
    const built = scene(graph);
    let frame: OverlayFrame | null = null;
    const ctx = new Recorder();
    renderFrame(ctx, built, near, viewport, {
      grid: false,
      labels: false,
      hoverId: "a",
      avatar: (node) => (node.id === "a" ? fakeImage : null),
      drawOverlay: (_hostCtx, f) => {
        frame = f;
      },
    });
    expect(frame).not.toBeNull();
    const overlay = frame as unknown as OverlayFrame;
    expect(overlay.nodes).toHaveLength(4);
    expect(overlay.k).toBeCloseTo(1, 10);
    expect(overlay.hoverId).toBe("a");
    expect(overlay.active?.has("a")).toBe(true);

    const byId = new Map(overlay.nodes.map((item) => [item.id, item]));
    const a = byId.get("a");
    const c = byId.get("c");
    expect(a?.alpha).toBeCloseTo(1, 10);
    expect(c?.alpha).toBeCloseTo(0.12, 10); // 邻域外：与引擎画节点同一个压暗系数
    expect(a?.avatarRadius).toBeCloseTo(avatarRadius(a?.radius ?? 0), 10);
    expect(byId.get("c")?.avatarRadius).toBeCloseTo(avatarRadius(byId.get("c")?.radius ?? 0), 10);
    for (const item of overlay.nodes) {
      expect(Number.isFinite(item.screen.x)).toBe(true);
      expect(Number.isFinite(item.screen.y)).toBe(true);
    }
  });

  it("runs the overlay after nodes but before labels, and restores ctx state afterwards", () => {
    const built = scene(graph);
    const ctx = new Recorder();
    let callsAtOverlay = -1;
    renderFrame(ctx, built, near, viewport, {
      grid: false,
      drawOverlay: (hostCtx, _frame) => {
        callsAtOverlay = ctx.calls.length;
        // 宿主在 overlay 里乱改 alpha 不该污染后面的标签：引擎在前后 save / restore
        hostCtx.globalAlpha = 0.01;
      },
    });
    const totalLabels = ctx.count("fillText");
    const labelsBefore = ctx.calls.slice(0, callsAtOverlay).filter((call) => call.op === "fillText").length;
    expect(totalLabels).toBeGreaterThan(0);
    expect(labelsBefore).toBeLessThan(totalLabels);
    // overlay 前后各有一对 save/restore 夹着
    const ops = ctx.calls.map((call) => call.op);
    const saveBefore = ops.lastIndexOf("save", callsAtOverlay);
    expect(saveBefore).toBeGreaterThanOrEqual(0);
    expect(ops.slice(callsAtOverlay).includes("restore")).toBe(true);
  });

  it("tells light and dark themes apart from the background colour", () => {
    expect(isDarkTheme(lightTheme)).toBe(false);
    expect(isDarkTheme(darkTheme)).toBe(true);
    expect(isDarkTheme({ ...darkTheme, background: "#000" })).toBe(true);
    expect(isDarkTheme({ ...lightTheme, background: "rgb(20, 20, 22)" })).toBe(true);
    expect(isDarkTheme({ ...lightTheme, background: "rgba(250, 250, 245, 0.9)" })).toBe(false);
  });
});

describe("zoomFactor", () => {
  it("maps camera scale onto the design multiplier", () => {
    expect(zoomFactor(near)).toBeCloseTo(1, 10);
    expect(zoomFactor(far)).toBeCloseTo(0.5, 10);
  });
});
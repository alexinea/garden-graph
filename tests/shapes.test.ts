import { describe, expect, it } from "vitest";
import {
  CARD_PORT,
  DEFAULT_CARD_SIZE,
  FALLBACK_CARD_SIZE,
  WORLD_SCALE,
  cardHalfDiagonal,
  cardHalfWorld,
  cardSize,
  forceLayout,
  isCardShape,
  normalizeGraph,
} from "@alexinea/garden-graph-core";
import { buildScene } from "@alexinea/garden-graph";
import type { LooseGraph } from "@alexinea/garden-graph";

const garden: LooseGraph = {
  nodes: [
    { id: "a", type: "person", label: "甲" },
    { id: "b", type: "event", label: "乙" },
    { id: "c", type: "keyword", label: "丙" },
    { id: "d", type: "organization", label: "丁" },
    { id: "e", type: "something-else", label: "戊" },
  ],
  edges: [
    ["a", "b", "skeleton"],
    ["b", "c", "skeleton"],
    ["c", "d", "attachment"],
  ],
};

describe("shapes: 形状进图数据", () => {
  it("默认整张图是圆，输出与引入形状之前一致", () => {
    const graph = normalizeGraph(garden);
    for (const node of graph.nodes) {
      expect(node.shape).toBeUndefined();
      expect(node.w).toBeUndefined();
      expect(node.h).toBeUndefined();
    }
  });

  it("card: true 把每个节点变成矩形，尺寸按类型查表", () => {
    const graph = normalizeGraph(garden, { shapes: { card: true } });
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));

    expect(byId.get("a")).toMatchObject({ shape: "rect", w: 196, h: 68 });
    expect(byId.get("b")).toMatchObject({ shape: "rect", w: 212, h: 80 });
    expect(byId.get("c")).toMatchObject({ shape: "rect", w: 184, h: 58 });
    expect(byId.get("d")).toMatchObject({ shape: "rect", w: 200, h: 68 });
    // 未登记的类型落到 fallback
    expect(byId.get("e")).toMatchObject({ shape: "rect", w: FALLBACK_CARD_SIZE.w, h: FALLBACK_CARD_SIZE.h });
  });

  it("宿主按类型覆盖尺寸，整条替换而不是逐字段合并", () => {
    const graph = normalizeGraph(garden, {
      shapes: { card: true, size: { person: [240, 90] }, fallback: { w: 120, h: 40 } },
    });
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));

    expect(byId.get("a")).toMatchObject({ w: 240, h: 90 });
    expect(byId.get("b")).toMatchObject({ w: 212, h: 80 }); // 没覆盖的仍走内置
    expect(byId.get("e")).toMatchObject({ w: 120, h: 40 }); // fallback 也可覆盖
  });

  it("节点自己声明 circle 时不受全局 card 影响", () => {
    const mixed: LooseGraph = {
      nodes: [
        { id: "a", type: "person" },
        { id: "b", type: "person", shape: "circle" },
      ],
      edges: [["a", "b", "skeleton"]],
    };
    const graph = normalizeGraph(mixed, { shapes: { card: true } });
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));

    expect(byId.get("a")?.shape).toBe("rect");
    // 节点自己写的 circle 原样保留（宿主说了算），也不会被补上 w/h
    expect(byId.get("b")?.shape).toBe("circle");
    expect(byId.get("b")?.w).toBeUndefined();
  });

  it("节点单独写 shape: rect 时不传 options 也生效", () => {
    const graph = normalizeGraph({
      nodes: [{ id: "a", type: "event", shape: "rect" }],
      edges: [],
    });
    expect(graph.nodes[0]).toMatchObject({ shape: "rect", w: 212, h: 80 });
  });

  it("形状不影响结构签名——改尺寸不该触发重排", () => {
    const circle = normalizeGraph(garden);
    const card = normalizeGraph(garden, { shapes: { card: true } });
    expect(card.signature).toBe(circle.signature);
  });

  it("isCardShape 的优先级：节点声明 > 全局开关", () => {
    expect(isCardShape({ shape: "rect" }, {})).toBe(true);
    expect(isCardShape({ shape: "circle" }, { card: true })).toBe(false);
    expect(isCardShape({}, { card: true })).toBe(true);
    expect(isCardShape({}, {})).toBe(false);
  });

  it("cardSize 三级回落", () => {
    expect(cardSize("person")).toEqual(DEFAULT_CARD_SIZE.person);
    expect(cardSize("unknown")).toEqual(FALLBACK_CARD_SIZE);
    expect(cardSize("unknown", { fallback: [10, 20] })).toEqual({ w: 10, h: 20 });
    expect(cardSize("person", { size: { person: [1, 2] } })).toEqual({ w: 1, h: 2 });
    // 非法值逐项回落
    expect(cardSize("person", { size: { person: [0, -1] } })).toEqual(DEFAULT_CARD_SIZE.person);
  });

  it("半宽半高按 WORLD_SCALE 换算，半对角线等于等效圆半径", () => {
    const half = cardHalfWorld({ shape: "rect", type: "person" }, WORLD_SCALE);
    expect(half.hw).toBeCloseTo(98 / WORLD_SCALE, 10);
    expect(half.hh).toBeCloseTo(34 / WORLD_SCALE, 10);
    expect(cardHalfDiagonal(half.hw, half.hh)).toBeCloseTo(
      Math.sqrt(98 ** 2 + 34 ** 2) / WORLD_SCALE,
      10,
    );
  });

  it("卡片被画进场景时带 shape/w/h，圆节点不带", () => {
    const graph = normalizeGraph(garden, { shapes: { card: true } });
    const layout = forceLayout(graph.nodes, graph.edges, {}, 3);
    const scene = buildScene(graph, layout);

    for (const node of scene.nodes) {
      expect(node.shape).toBe("rect");
      expect(node.w).toBeGreaterThan(0);
      expect(node.h).toBeGreaterThan(0);
      // 视觉半径仍按度算：卡片尺寸不进 radius，避免布局把节点撑爆
      expect(node.radius).toBeGreaterThan(3);
    }

    const circles = buildScene(normalizeGraph(garden), layout);
    for (const node of circles.nodes) {
      expect(node.shape).toBeUndefined();
    }
  });

  it("卡片尺寸默认值取自《世界拼图》已验收的 CARD_SIZE", () => {
    expect(DEFAULT_CARD_SIZE).toEqual({
      person: { w: 196, h: 68 },
      event: { w: 212, h: 80 },
      keyword: { w: 184, h: 58 },
      organization: { w: 200, h: 68 },
    });
    expect(CARD_PORT).toEqual({ radius: 3.2, stroke: 1.8 });
  });
});
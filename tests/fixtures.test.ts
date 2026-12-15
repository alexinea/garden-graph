import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ARRAY_DEFAULTS,
  FORCE_DEFAULTS,
  WORLD_SCALE,
  arrayLayout,
  assignLayout,
  forceLayout,
  layoutMetrics,
  normalizeGraph,
} from "@alexinea/garden-graph-core";
import type { Layout, LayoutMetrics, LooseGraph, NodeId } from "@alexinea/garden-graph-core";

/**
 * 布局基线文件：跨语言的唯一裁判。
 * 生成：`UPDATE_FIXTURES=1 pnpm test`；比对：`pnpm test`。
 *
 * 两套精度口径：
 * - 星座布局是纯解析的，没有迭代，期望逐点一致（1e-6）；
 * - 力导向是 760 次混沌迭代，末位差异会被放大，只做宽容比对（1e-3）加指标带。
 */
const SEED = 7;
const TICKS = 760;
const QUANTIZATION = 1e-4;

const GRAPH_URL = new URL("../fixtures/graph-garden-41.json", import.meta.url);
const LAYOUT_URL = new URL("../fixtures/layout-garden-41.seed7.json", import.meta.url);

const update = process.env["UPDATE_FIXTURES"] === "1";

interface LayoutFixture {
  version: number;
  about: string;
  graph: string;
  signature: string;
  layout: {
    mode: "force";
    seed: number;
    ticks: number;
    params: Record<string, number>;
    scale: number;
    quantization: number;
  };
  tolerance: number;
  metrics: LayoutMetrics;
  nodes: Record<NodeId, [number, number]>;
  constellation: {
    mode: "constellation";
    epoch: number;
    tolerance: number;
    nodes: Record<NodeId, [number, number]>;
  };
  array: {
    mode: "array";
    tolerance: number;
    params: { aspect: number; gapX: number; gapY: number; groupGapRows: number; halfExtent: number };
    nodes: Record<NodeId, [number, number]>;
  };
}

function toRecord(layout: Layout): Record<NodeId, [number, number]> {
  const record: Record<NodeId, [number, number]> = {};
  for (const id of Object.keys(layout).sort()) {
    const point = layout[id];
    if (point) record[id] = [point[0], point[1]];
  }
  return record;
}

function worstDelta(a: Record<NodeId, [number, number]>, b: Record<NodeId, [number, number]>): number {
  let worst = 0;
  for (const [id, point] of Object.entries(a)) {
    const reference = b[id];
    expect(reference, `missing ${id}`).toBeDefined();
    if (!reference) continue;
    worst = Math.max(worst, Math.abs(point[0] - reference[0]), Math.abs(point[1] - reference[1]));
  }
  return worst;
}

describe("layout fixture: garden-41 @ seed 7", () => {
  const graph = normalizeGraph(JSON.parse(readFileSync(GRAPH_URL, "utf8")) as LooseGraph);
  const layout: Layout = forceLayout(graph.nodes, graph.edges, {}, SEED);
  const metrics = layoutMetrics(graph, layout);
  const constellation: Layout = assignLayout(graph.nodes, { epoch: 1, prevEpoch: 0 });
  const array: Layout = arrayLayout(graph.nodes);

  const nodes = toRecord(layout);
  const constellationNodes = toRecord(constellation);
  const arrayNodes = toRecord(array);

  const payload: LayoutFixture = {
    version: 2,
    about:
      "41 节点 / 71 边的布局基线。C# 侧按 spec/layout.md 复现：constellation 应近乎逐点一致，force 只要求宽容比对与指标带。",
    graph: "graph-garden-41.json",
    signature: graph.signature,
    layout: {
      mode: "force",
      seed: SEED,
      ticks: TICKS,
      params: { ...FORCE_DEFAULTS },
      scale: WORLD_SCALE,
      quantization: QUANTIZATION,
    },
    tolerance: 1e-3,
    metrics,
    nodes,
    constellation: {
      mode: "constellation",
      epoch: 1,
      tolerance: 1e-6,
      nodes: constellationNodes,
    },
    array: {
      mode: "array",
      tolerance: 1e-4,
      params: { ...ARRAY_DEFAULTS, halfExtent: 0.86 },
      nodes: arrayNodes,
    },
  };

  it(update ? "writes the baseline" : "matches the baseline", () => {
    if (update) {
      writeFileSync(LAYOUT_URL, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      // eslint-disable-next-line no-console
      console.log("[fixture] garden-41 metrics:", JSON.stringify(metrics));
      return;
    }

    expect(existsSync(LAYOUT_URL)).toBe(true);
    const expected = JSON.parse(readFileSync(LAYOUT_URL, "utf8")) as LayoutFixture;

    expect(expected.signature).toBe(graph.signature);
    expect(Object.keys(nodes)).toHaveLength(Object.keys(expected.nodes).length);
    expect(Object.keys(constellationNodes)).toHaveLength(Object.keys(expected.constellation.nodes).length);

    // 力导向：混沌迭代，只保证落在同一区间。
    expect(Math.abs(metrics.crossings - expected.metrics.crossings)).toBeLessThanOrEqual(3);
    expect(metrics.overlaps).toBe(expected.metrics.overlaps);
    expect(Math.abs(metrics.avgEdgeLength - expected.metrics.avgEdgeLength)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(metrics.relativeEdgeLength - expected.metrics.relativeEdgeLength)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(metrics.spread - expected.metrics.spread)).toBeLessThanOrEqual(0.5);
    expect(worstDelta(nodes, expected.nodes)).toBeLessThanOrEqual(expected.tolerance);

    // 星座布局：解析式，跨语言也应当对齐。
    expect(worstDelta(constellationNodes, expected.constellation.nodes)).toBeLessThanOrEqual(
      expected.constellation.tolerance,
    );

    // 列阵布局：同样是解析式，坐标先量化到 1e-4，跨语言按 1e-4 比。
    expect(worstDelta(arrayNodes, expected.array.nodes)).toBeLessThanOrEqual(expected.array.tolerance);
  });
});
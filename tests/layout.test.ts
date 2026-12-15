import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FORCE_DEFAULTS,
  WORLD_SCALE,
  forceLayout,
  layoutMetrics,
  normalizeGraph,
  structuralSignature,
} from "@alexinea/garden-graph-core";
import type { LooseGraph } from "@alexinea/garden-graph-core";

const graph = normalizeGraph(
  JSON.parse(readFileSync(new URL("../fixtures/graph-garden-41.json", import.meta.url), "utf8")) as LooseGraph,
);

describe("fixture: garden-41", () => {
  it("loads 41 nodes and 71 edges", () => {
    expect(graph.nodes).toHaveLength(41);
    expect(graph.edges).toHaveLength(71);
    expect(graph.droppedEdges).toBe(0);
  });

  it("gives every node a degree", () => {
    const orphans = graph.nodes.filter((n) => n.degree === 0);
    expect(orphans.map((n) => n.id)).toEqual([]);
  });

  it("signature only tracks structure, not labels", () => {
    const renamed = normalizeGraph({
      nodes: graph.nodes.map((n) => ({ ...n, label: `${n.label}!` })),
      edges: graph.edges,
    });
    expect(renamed.signature).toBe(graph.signature);

    const extraEdge = normalizeGraph({
      nodes: graph.nodes,
      edges: [...graph.edges, { source: "vue", target: "react", kind: "skeleton" }],
    });
    expect(structuralSignature(extraEdge.nodes, extraEdge.edges)).not.toBe(graph.signature);
  });

  it("produces a healthy layout for the fixture graph", () => {
    const layout = forceLayout(graph.nodes, graph.edges, {}, 7);
    const metrics = layoutMetrics(graph, layout);

    expect(metrics.overlaps).toBe(0);
    expect(metrics.crossings).toBeLessThanOrEqual(60);
    // 边长的 px 值会随节点数漂移（归一化把图缩放到固定 bbox），所以看比值：
    // 太小说明挤成一团，太大说明弹簧没拉住。41 节点实测 0.20。
    expect(metrics.relativeEdgeLength).toBeGreaterThanOrEqual(0.12);
    expect(metrics.relativeEdgeLength).toBeLessThanOrEqual(0.3);
    expect(layout).toBeTypeOf("object");
    expect(Object.keys(layout)).toHaveLength(41);

    for (const point of Object.values(layout)) {
      expect(Math.abs(point[0])).toBeLessThanOrEqual(0.86 + 1e-4);
      expect(Math.abs(point[1])).toBeLessThanOrEqual(0.86 + 1e-4);
    }

    // 量化到 1e-4，同语言内应逐点完全一致。
    const again = forceLayout(graph.nodes, graph.edges, {}, 7);
    expect(again).toEqual(layout);
  });

  it("does not depend on the order nodes appear in the input", () => {
    const shuffled = normalizeGraph({
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    });
    const a = forceLayout(graph.nodes, graph.edges, {}, 7);
    const b = forceLayout(shuffled.nodes, shuffled.edges, {}, 7);
    expect(b).toEqual(a);
  });

  it("is stable across seeds but not identical", () => {
    const a = forceLayout(graph.nodes, graph.edges, {}, 7);
    const b = forceLayout(graph.nodes, graph.edges, {}, 8);
    const moved = Object.keys(a).filter((id) => {
      const pa = a[id];
      const pb = b[id];
      return !pa || !pb || Math.abs(pa[0] - pb[0]) > 1e-3 || Math.abs(pa[1] - pb[1]) > 1e-3;
    });
    expect(moved.length).toBeGreaterThan(10);

    const metricsB = layoutMetrics(graph, b);
    expect(metricsB.overlaps).toBe(0);
    expect(metricsB.crossings).toBeLessThanOrEqual(90);
  });

  it("keeps 760 ticks well under a frame budget", () => {
    const started = performance.now();
    forceLayout(graph.nodes, graph.edges, {}, 7);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(200);
  });

  it("pins degree-0 nodes on the independent ring", () => {
    const tiny = normalizeGraph({
      nodes: [
        { id: "a", type: "person" },
        { id: "b", type: "person" },
        { id: "lonely", type: "keyword" },
      ],
      edges: [["a", "b", "skeleton"]],
    });
    const layout = forceLayout(tiny.nodes, tiny.edges, {}, 0);
    const lonely = layout["lonely"];
    expect(lonely).toBeDefined();
    const radius = Math.sqrt((lonely?.[0] ?? 0) ** 2 + (lonely?.[1] ?? 0) ** 2);
    expect(radius).toBeCloseTo(1.06, 3);
  });

  it("exposes the ported defaults verbatim", () => {
    expect(FORCE_DEFAULTS).toEqual({ repel: 0.0016, link: 0.28, linkK: 0.32, center: 0.018 });
    expect(WORLD_SCALE).toBe(300);
  });
});
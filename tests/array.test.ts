import { describe, expect, it } from "vitest";
import { ARRAY_HALF_EXTENT, arrayLayout } from "@alexinea/garden-graph-core";
import type { GraphNode } from "@alexinea/garden-graph-core";

const node = (id: string, type: string, degree = 0): GraphNode => ({ id, type, degree }) as GraphNode;

describe("arrayLayout", () => {
  const nodes = [node("a", "core", 5), node("b", "core", 1), node("c", "eco", 3), node("d", "eco", 2)];

  it("is deterministic and input-order independent", () => {
    const forward = arrayLayout(nodes);
    const reversed = arrayLayout([...nodes].reverse());
    expect(reversed).toEqual(forward);
    expect(arrayLayout(nodes)).toEqual(forward);
  });

  it("keeps groups on separate rows", () => {
    const layout = arrayLayout(nodes, { columns: 2 });
    const y = (id: string): number => (layout[id] as [number, number])[1];

    // core 一组独占第一行，eco 一组从第三行开始（中间空一行）。
    expect(y("a")).toBeCloseTo(y("b"), 6);
    expect(y("c")).toBeCloseTo(y("d"), 6);
    expect(y("c")).toBeGreaterThan(y("a"));
  });

  it("stays inside the shared ±0.86 frame", () => {
    for (const point of Object.values(arrayLayout(nodes))) {
      expect(Math.abs(point[0])).toBeLessThanOrEqual(ARRAY_HALF_EXTENT + 1e-9);
      expect(Math.abs(point[1])).toBeLessThanOrEqual(ARRAY_HALF_EXTENT + 1e-9);
    }
  });

  it("never puts two nodes on the same point", () => {
    const layout = arrayLayout(nodes);
    const seen = new Set(Object.values(layout).map((point) => `${point[0]}:${point[1]}`));
    expect(seen.size).toBe(nodes.length);
  });

  it("honours an explicit column count", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => node(id, "core"));
    const layout = arrayLayout(six, { columns: 3 });
    const rows = new Set(Object.values(layout).map((point) => point[1]));
    expect(rows.size).toBe(2);
  });

  it("puts the highest degree first in a row", () => {
    const layout = arrayLayout([node("low", "core", 1), node("high", "core", 9)], { columns: 2 });
    const high = layout["high"] as [number, number];
    const low = layout["low"] as [number, number];
    // 行内居中：两个节点时分别是 -gapX/2 与 +gapX/2。
    expect(high[0]).toBeLessThan(low[0]);
    expect(high[1]).toBeCloseTo(low[1], 6);
  });
});
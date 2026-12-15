import { describe, expect, it } from "vitest";
import { matchNodes, midpoint, nextId, pinchBetween, readingOrder, velocityFromSamples } from "@alexinea/garden-graph";
import type { SceneNode } from "@alexinea/garden-graph";

const node = (id: string, label: string, x: number, y: number, degree = 0): SceneNode => ({
  id,
  label,
  x,
  y,
  degree,
  radius: 4,
});

describe("matchNodes", () => {
  const nodes = [
    node("vue", "Vue", 0, 0, 8),
    node("vue-router", "Vue Router", 0, 0, 3),
    node("react", "React", 0, 0, 9),
    node("vite", "Vite", 0, 0, 5),
  ];

  it("returns nothing for an empty query", () => {
    expect(matchNodes(nodes, "   ")).toEqual([]);
  });

  it("ranks exact match before prefix before contains", () => {
    expect(matchNodes(nodes, "vue")).toEqual(["vue", "vue-router"]);
  });

  it("is case-insensitive and matches the id too", () => {
    expect(matchNodes(nodes, "VITE")).toEqual(["vite"]);
    expect(matchNodes(nodes, "router")).toEqual(["vue-router"]);
  });

  it("uses degree as the tie-breaker inside one rank", () => {
    const twins = [node("a", "node", 0, 0, 1), node("b", "node", 0, 0, 7)];
    expect(matchNodes(twins, "node")).toEqual(["b", "a"]);
  });

  it("accepts a custom text extractor", () => {
    const withAlias = [node("cn", "世界拼图", 0, 0, 1)];
    expect(matchNodes(withAlias, "puzzle", { text: () => "puzzle" })).toEqual(["cn"]);
  });
});

describe("readingOrder", () => {
  it("reads row by row, left to right, tolerating slightly different y", () => {
    const nodes = [
      node("c", "c", 300, 210),
      node("a", "a", 100, 200),
      node("b", "b", 200, 204),
      node("d", "d", 100, 400),
    ];
    expect(readingOrder(nodes)).toEqual(["a", "b", "c", "d"]);
  });

  it("handles an empty scene", () => {
    expect(readingOrder([])).toEqual([]);
  });
});

describe("nextId", () => {
  const ids = ["a", "b", "c"];

  it("wraps in both directions", () => {
    expect(nextId(ids, "c", 1)).toBe("a");
    expect(nextId(ids, "a", -1)).toBe("c");
  });

  it("starts from the ends when nothing is selected", () => {
    expect(nextId(ids, null, 1)).toBe("a");
    expect(nextId(ids, null, -1)).toBe("c");
  });

  it("returns null for an empty list", () => {
    expect(nextId([], "a", 1)).toBeNull();
  });

  it("falls back to the first entry when the current id vanished", () => {
    expect(nextId(ids, "gone", 1)).toBe("a");
  });
});

describe("velocityFromSamples", () => {
  it("is zero with fewer than two samples", () => {
    expect(velocityFromSamples([])).toEqual({ x: 0, y: 0 });
    expect(velocityFromSamples([{ x: 5, y: 5 }])).toEqual({ x: 0, y: 0 });
  });

  it("averages displacement across samples", () => {
    expect(velocityFromSamples([{ x: 0, y: 0 }, { x: 10, y: 20 }])).toEqual({ x: 10, y: 20 });
    expect(velocityFromSamples([{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 20, y: 40 }])).toEqual({ x: 10, y: 20 });
  });

  it("clamps runaway flicks", () => {
    expect(velocityFromSamples([{ x: 0, y: 0 }, { x: 1000, y: -1000 }])).toEqual({ x: 60, y: -60 });
  });
});

describe("pinchBetween", () => {
  const pair = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });

  it("turns the distance ratio into a zoom factor", () => {
    const step = pinchBetween(pair(0, 0, 100, 0), pair(0, 0, 150, 0));
    expect(step?.scale).toBeCloseTo(1.5, 6);
    expect(step?.cx).toBeCloseTo(75, 6);
    expect(step?.cy).toBeCloseTo(0, 6);
  });

  it("reports the midpoint shift as pan", () => {
    const step = pinchBetween(pair(0, 0, 100, 0), pair(20, 10, 120, 10));
    expect(step?.scale).toBeCloseTo(1, 6);
    expect(step?.dx).toBeCloseTo(20, 6);
    expect(step?.dy).toBeCloseTo(10, 6);
    expect(step?.cx).toBeCloseTo(70, 6);
  });

  it("clamps a jittery frame to a 2x step", () => {
    expect(pinchBetween(pair(0, 0, 100, 0), pair(0, 0, 900, 0))?.scale).toBe(2);
    expect(pinchBetween(pair(0, 0, 900, 0), pair(0, 0, 100, 0))?.scale).toBe(0.5);
  });

  it("gives up when the fingers are too close to measure", () => {
    expect(pinchBetween(pair(0, 0, 4, 0), pair(0, 0, 200, 0))).toBeNull();
    expect(pinchBetween(pair(0, 0, 200, 0), pair(0, 0, 3, 3))).toBeNull();
  });

  it("keeps the world point under the fingers fixed after pan+zoom", () => {
    // 屏幕点 = 世界点 * scale + cam；先平移再按新中点缩放，手指下的世界点应回到新中点。
    const camera = { x: 40, y: -25, scale: 1.4 };
    const prev = pair(120, 80, 220, 80);
    const next = pair(150, 60, 310, 60);
    const step = pinchBetween(prev, next);
    if (!step) throw new Error("expected a pinch step");

    const before = midpoint(prev);
    const world = { x: (before.x - camera.x) / camera.scale, y: (before.y - camera.y) / camera.scale };

    const moved = { x: camera.x + step.dx, y: camera.y + step.dy, scale: camera.scale };
    const zoomed = {
      x: step.cx - (step.cx - moved.x) * step.scale,
      y: step.cy - (step.cy - moved.y) * step.scale,
      scale: moved.scale * step.scale,
    };

    expect(world.x * zoomed.scale + zoomed.x).toBeCloseTo(step.cx, 6);
    expect(world.y * zoomed.scale + zoomed.y).toBeCloseTo(step.cy, 6);
  });
});
import { describe, expect, it } from "vitest";
import { convexHull, nearestIndex, pointInPolygon } from "@alexinea/garden-graph-core";
import type { Point } from "@alexinea/garden-graph-core";

const square: Point[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe("convexHull", () => {
  it("handles degenerate sets", () => {
    expect(convexHull([])).toEqual([]);
    expect(convexHull([{ x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }]);
    expect(convexHull([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toHaveLength(2);
  });

  it("drops interior points", () => {
    const hull = convexHull([...square, { x: 5, y: 5 }, { x: 2, y: 3 }]);
    expect(hull).toHaveLength(4);
    expect(hull).toEqual(expect.arrayContaining(square));
  });

  it("collapses collinear points to their endpoints", () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]);
    expect(hull).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
    ]);
  });

  it("does not depend on input order", () => {
    const points = [...square, { x: 5, y: 5 }];
    const forward = convexHull(points);
    const backward = convexHull([...points].reverse());
    expect(backward).toEqual(forward);
  });

  it("is counter-clockwise", () => {
    const hull = convexHull(square);
    let area = 0;
    for (let i = 0; i < hull.length; i += 1) {
      const a = hull[i] as Point;
      const b = hull[(i + 1) % hull.length] as Point;
      area += a.x * b.y - b.x * a.y;
    }
    expect(area).toBeGreaterThan(0);
  });
});

describe("pointInPolygon", () => {
  it("separates inside from outside", () => {
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
    expect(pointInPolygon({ x: 0, y: 0 }, square)).toBe(true);
  });

  it("handles a concave polygon", () => {
    // 一个"回"字缺口的凹多边形
    const concave: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygon({ x: 5, y: 2 }, concave)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 8 }, concave)).toBe(false);
  });

  it("rejects polygons with fewer than three points", () => {
    expect(pointInPolygon({ x: 0, y: 0 }, [])).toBe(false);
    expect(pointInPolygon({ x: 0, y: 0 }, [{ x: 0, y: 0 }])).toBe(false);
  });
});

describe("nearestIndex", () => {
  const points: Point[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 100, y: 100 },
  ];

  it("finds the closest point", () => {
    expect(nearestIndex(points, { x: 9, y: 1 })).toBe(1);
    expect(nearestIndex(points, { x: 0, y: -2 })).toBe(0);
  });

  it("respects maxDistance", () => {
    expect(nearestIndex(points, { x: 40, y: 40 }, 5)).toBe(-1);
    expect(nearestIndex(points, { x: 40, y: 40 }, 100)).toBe(1);
  });
});
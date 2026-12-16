import { describe, expect, it } from "vitest";
import { applyPins, quantizePin, readPins, snapshotPins } from "@alexinea/garden-graph";
import type { Layout, LayoutPoint, NodeId } from "@alexinea/garden-graph-core";

const layout: Layout = { a: [0, 0.5], b: [0, -0.5] };

describe("quantizePin", () => {
  it("rounds to the same four decimals as the layouts", () => {
    expect(quantizePin(0.123456, -0.000049)).toEqual([0.1235, -0]);
  });

  it("rejects non-finite coordinates instead of writing NaN into the layout", () => {
    expect(quantizePin(Number.NaN, 0)).toBeNull();
    expect(quantizePin(0, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("applyPins", () => {
  it("returns the layout untouched when there is nothing pinned", () => {
    const pins = new Map<NodeId, LayoutPoint>();
    expect(applyPins(layout, pins)).toBe(layout);
  });

  it("overlays pinned coordinates without mutating the input", () => {
    const pins = new Map<NodeId, LayoutPoint>([["a", [0.3, 0.3]]]);
    const next = applyPins(layout, pins);

    expect(next).not.toBe(layout);
    expect(next.a).toEqual([0.3, 0.3]);
    expect(next.b).toEqual([0, -0.5]);
    expect(layout.a).toEqual([0, 0.5]);
  });

  it("ignores ids that are not part of the layout", () => {
    const pins = new Map<NodeId, LayoutPoint>([["ghost", [1, 1]]]);
    expect(applyPins(layout, pins)).toBe(layout);
  });
});

describe("readPins / snapshotPins", () => {
  it("round-trips through a plain JSON-safe object", () => {
    const pins = new Map<NodeId, LayoutPoint>([
      ["a", [0.1, 0.2]],
      ["b", [-0.3, 0.4]],
    ]);
    const snapshot = snapshotPins(pins);
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);

    const restored = readPins(JSON.parse(JSON.stringify(snapshot)));
    expect([...restored]).toEqual([...pins]);
  });

  it("skips malformed entries and quantizes the rest", () => {
    const restored = readPins({
      a: [0.123456, 0.2] as LayoutPoint,
      broken: "nope" as unknown as LayoutPoint,
      nan: [Number.NaN, 0] as LayoutPoint,
    });
    expect([...restored]).toEqual([["a", [0.1235, 0.2]]]);
  });

  it("handles a missing table", () => {
    expect(readPins(undefined).size).toBe(0);
    expect(readPins(null).size).toBe(0);
  });
});
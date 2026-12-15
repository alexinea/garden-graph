import { describe, expect, it } from "vitest";
import { fnv1a } from "../packages/canvas/src/index";

describe("wiring: canvas re-exports core", () => {
  it("produces a stable 8-char hex hash", () => {
    const first = fnv1a("garden-graph");
    const second = fnv1a("garden-graph");

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    expect(fnv1a("garden-graph")).not.toBe(fnv1a("garden-graph-core"));
  });
});
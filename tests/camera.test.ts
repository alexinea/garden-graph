import { describe, expect, it } from "vitest";
import {
  IDENTITY_CAMERA,
  ZOOM_LIMITS,
  fitCamera,
  layoutBounds,
  panBy,
  screenToWorld,
  stepInertia,
  worldToScreen,
  zoomAt,
} from "@alexinea/garden-graph-core";
import type { Camera, Layout } from "@alexinea/garden-graph-core";

const camera: Camera = { x: 120, y: 80, scale: 300 };

describe("camera transforms", () => {
  it("round-trips world ↔ screen", () => {
    const screen = worldToScreen(camera, { x: 0.5, y: -0.25 });
    expect(screen).toEqual({ x: 0.5 * 300 + 120, y: -0.25 * 300 + 80 });
    const world = screenToWorld(camera, screen.x, screen.y);
    expect(world.x).toBeCloseTo(0.5, 10);
    expect(world.y).toBeCloseTo(-0.25, 10);
  });

  it("pans without touching scale", () => {
    expect(panBy(camera, 10, -5)).toEqual({ x: 130, y: 75, scale: 300 });
  });
});

describe("zoomAt", () => {
  it("keeps the world point under the cursor fixed", () => {
    const anchorX = 400;
    const anchorY = 260;
    const before = screenToWorld(camera, anchorX, anchorY);
    const zoomed = zoomAt(camera, anchorX, anchorY, 1.6);
    const after = screenToWorld(zoomed, anchorX, anchorY);

    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
    expect(zoomed.scale).toBeCloseTo(480, 10);
  });

  it("clamps to the zoom limits", () => {
    const tooBig = zoomAt(camera, 0, 0, 100);
    expect(tooBig.scale).toBe(ZOOM_LIMITS.max);

    const tooSmall = zoomAt(camera, 0, 0, 0.0001);
    expect(tooSmall.scale).toBe(ZOOM_LIMITS.min);
  });

  it("returns the same camera when already at the limit", () => {
    const atMax: Camera = { x: 0, y: 0, scale: ZOOM_LIMITS.max };
    expect(zoomAt(atMax, 10, 10, 2)).toBe(atMax);
  });
});

describe("fitCamera", () => {
  const layout: Layout = {
    a: [-0.5, -0.5],
    b: [0.5, 0.5],
    c: [0, 0],
  };

  it("computes bounds from a layout", () => {
    expect(layoutBounds(layout)).toEqual({ minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 });
    expect(layoutBounds({})).toBeUndefined();
  });

  it("centers the content and respects padding", () => {
    const viewport = { width: 800, height: 600 };
    const fitted = fitCamera({ minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 }, viewport, 60);
    const center = worldToScreen(fitted, { x: 0, y: 0 });
    expect(center.x).toBeCloseTo(400, 6);
    expect(center.y).toBeCloseTo(300, 6);

    // 1×1 的方图在高 600、padding 60 的视口里是"高度受限"：scale = 480，纵向正好撑满留白。
    const topLeft = worldToScreen(fitted, { x: -0.5, y: -0.5 });
    expect(fitted.scale).toBeCloseTo(480, 6);
    expect(topLeft.y).toBeCloseTo(60, 6);
    // 横向因此只有 480px 宽，居中后左右各留 (800-480)/2 = 160。
    expect(topLeft.x).toBeCloseTo(160, 6);
  });

  it("does not divide by zero on a single-point layout", () => {
    const fitted = fitCamera({ minX: 0, minY: 0, maxX: 0, maxY: 0 }, { width: 400, height: 400 });
    expect(Number.isFinite(fitted.scale)).toBe(true);
    expect(fitted.scale).toBeLessThanOrEqual(ZOOM_LIMITS.max);
  });
});

describe("stepInertia", () => {
  it("decays and eventually stops", () => {
    let velocity = { x: 100, y: -50 };
    for (let i = 0; i < 200; i += 1) velocity = stepInertia(velocity);
    expect(velocity).toEqual({ x: 0, y: 0 });
  });

  it("keeps direction while decaying", () => {
    const next = stepInertia({ x: 10, y: -20 }, 0.5);
    expect(next).toEqual({ x: 5, y: -10 });
  });
});

describe("camera defaults", () => {
  it("exposes an identity camera", () => {
    expect(IDENTITY_CAMERA).toEqual({ x: 0, y: 0, scale: 1 });
  });
});
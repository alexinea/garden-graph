/**
 * garden-graph core — 图模型、布局与模拟。
 *
 * 这一层只允许纯计算：不碰 DOM、不 import 宿主 SDK、不读设置。
 * 约束由 tests/architecture.test.ts 守着。
 */

export { fnv1a } from "./hash.js";

export { convexHull, inflatePolygon, nearestIndex, pointInPolygon, rectPort } from "./geometry.js";
export type { Point } from "./geometry.js";

export {
  IDENTITY_CAMERA,
  INERTIA,
  ZOOM_LIMITS,
  fitCamera,
  layoutBounds,
  panBy,
  scaleForCardWidth,
  screenToWorld,
  stepInertia,
  worldToScreen,
  zoomAt,
} from "./camera.js";
export type { Bounds, BoundsPadding, Camera, Viewport } from "./camera.js";

export { compareIds, neighborhood, normalizeGraph, structuralSignature } from "./graph.js";
export type { NormalizeOptions, NormalizedEdge, NormalizedGraph, NormalizedNode } from "./graph.js";

export {
  CARD_PORT,
  CARD_READABLE_WIDTH,
  DEFAULT_CARD_SIZE,
  FALLBACK_CARD_SIZE,
  cardHalfDiagonal,
  cardHalfWorld,
  cardSize,
  isCardShape,
  toShapeSize,
} from "./shapes.js";
export type { ShapeOptions, SizeInput } from "./shapes.js";

export {
  FORCE_DEFAULTS,
  FORCE_LIMITS,
  FORCE_TICK_BUDGET,
  WORLD_SCALE,
  forceLayout,
  radiusPx,
  radiusWorld,
} from "./layout/force.js";
export type { ForceOptions } from "./layout/force.js";

export { INDEPENDENT_RING, RINGS, TYPE_ORDER, assignLayout } from "./layout/constellation.js";
export type { ConstellationOptions } from "./layout/constellation.js";

export { ARRAY_DEFAULTS, ARRAY_HALF_EXTENT, arrayLayout } from "./layout/array.js";
export type { ArrayLayoutOptions } from "./layout/array.js";

export { CARD_PACK_DEFAULTS, cardOverlaps, cardPack } from "./layout/cardPack.js";
export type { CardPackOptions } from "./layout/cardPack.js";

export { layoutMetrics } from "./metrics.js";
export type { LayoutMetrics } from "./metrics.js";

export type {
  EdgeKind,
  GraphData,
  GraphEdge,
  GraphNode,
  Layout,
  LayoutPoint,
  LooseEdge,
  LooseGraph,
  NodeId,
  NodeShape,
  ShapeSize,
} from "./types.js";
/**
 * garden-graph — Canvas 2D 渲染器与 DOM 控制器。
 *
 * 分层：core 负责"图在哪"，canvas 负责"图长什么样"。
 * canvas 不 import 任何框架，也不认识宿主（Obsidian 等）。
 */

export { createGraph } from "./createGraph.js";
export type { CreateGraphOptions, FitOptions, GraphHandle, GraphMode, SetGraphOptions } from "./createGraph.js";

export { layoutForGraph } from "./modes.js";
export type { LayoutOptions } from "./modes.js";

export { planSwap, planSwapOn } from "./swap.js";
export type { SwapInput, SwapResult } from "./swap.js";

export { createSync } from "./sync.js";
export type { SyncController, SyncOptions, SyncProps, SyncResult, SyncTarget } from "./sync.js";

export { matchNodes, midpoint, nextId, pinchBetween, readingOrder, spanOf, velocityFromSamples } from "./interaction.js";
export type { MatchOptions, PinchPair, PinchStep, ScreenPoint } from "./interaction.js";

export { applyPins, quantizePin, readPins, snapshotPins } from "./pins.js";
export type { PinnedPositions } from "./pins.js";

export { activeSet, buildScene } from "./scene.js";
export type { Scene, SceneEdge, SceneNode } from "./scene.js";

export { AVATAR_RADIUS, avatarRadius, isDarkTheme, renderFrame, zoomFactor } from "./renderer.js";
export type { Canvas2D, OverlayFrame, OverlayNode, RenderOptions } from "./renderer.js";

export {
  MINIMAP_DEFAULTS,
  createMinimap,
  minimapMetrics,
  minimapPoint,
  minimapWorld,
  renderMinimap,
} from "./minimap.js";
export type {
  Minimap2D,
  MinimapHandle,
  MinimapMetrics,
  MinimapOptions,
  MinimapSource,
  MinimapView,
} from "./minimap.js";

export { GRID_STEP, LABEL_FONT, darkTheme, defaultTheme, lightTheme, themeFor } from "./theme.js";
export type { GraphTheme } from "./theme.js";

// 保留给 wiring 测试与宿主的透传。绑定包只依赖 canvas 这一个包，
// 所以图数据、布局与形状的类型也必须从这里出得去。
export {
  CARD_PORT,
  CARD_READABLE_WIDTH,
  DEFAULT_CARD_SIZE,
  FALLBACK_CARD_SIZE,
  cardHalfDiagonal,
  cardHalfWorld,
  cardSize,
  isCardShape,
  fnv1a,
} from "@alexinea/garden-graph-core";
export type {
  GraphData,
  GraphEdge,
  GraphNode,
  Layout,
  LooseGraph,
  NodeId,
  NodeShape,
  ShapeOptions,
  ShapeSize,
} from "@alexinea/garden-graph-core";
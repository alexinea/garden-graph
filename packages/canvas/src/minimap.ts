/**
 * 小地图（回移 #2）：独立 canvas 上的全图缩略 + 主图视口矩形。
 *
 * 读主图同一份 scene 与 camera，自己不持布局、不跑模拟器：
 * 点击 / 拖动只调用主图的 `centerOn()`，把点中的世界坐标移到主图视口中心。
 * 纯绘图部分 `renderMinimap()` 与 DOM 部分 `createMinimap()` 分开，前者任何 2D 上下文都能驱动。
 */

import type { Camera, Viewport } from "@alexinea/garden-graph-core";
import type { Scene, SceneNode } from "./scene.js";
import type { GraphTheme } from "./theme.js";
import { defaultTheme } from "./theme.js";
import { isDarkTheme, zoomFactor } from "./renderer.js";

/** 小地图默认参数（取自《世界拼图》的 `updateMinimap`）。 */
export const MINIMAP_DEFAULTS = {
  padding: 7,
  /** 主图重绘 → 小地图重绘的最小间隔（ms）。 */
  throttle: 120,
  edgeLight: "rgba(140,140,140,0.18)",
  edgeDark: "rgba(150,150,150,0.16)",
  edgeWidth: 0.6,
  /** 有边（degree > 0）的节点半径（小地图屏幕 px）。 */
  nodeRadius: 1.35,
  /** 孤立节点的半径。 */
  leafRadius: 0.9,
  nodeAlpha: 0.9,
  leafAlpha: 0.55,
  /** 视口矩形最小边长（px），太小看不见。 */
  viewportMin: 4,
  viewportWidth: 1,
  viewportAlpha: 0.85,
} as const;

/** 世界坐标 → 小地图像素的映射。 */
export interface MinimapMetrics {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  scale: number;
  offX: number;
  offY: number;
  pad: number;
  /** 小地图 CSS 宽高。 */
  width: number;
  height: number;
  /** 参与包围盒的可见节点数。 */
  nodes: number;
}

/** 小地图要用的最小 2D 接口；CanvasRenderingContext2D 天然满足。 */
export interface Minimap2D {
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
}

export interface MinimapView {
  scene: Scene;
  camera: Camera;
  /** 主图的视口（画布 CSS 像素），用来把主画布四角反算回世界坐标画视口矩形。 */
  viewport: Viewport;
  /** 小地图自身的 CSS 尺寸。 */
  width: number;
  height: number;
  theme?: GraphTheme;
  padding?: number;
  /** 可见性过滤；被过滤的节点不进包围盒，也不画点与边。 */
  visible?: (node: SceneNode) => boolean;
}

/**
 * 全图包围盒 + 等比居中映射。视口尺寸不够（宽或高不足留白两倍）或没有可见节点时返回 null。
 */
export function minimapMetrics(
  scene: Scene,
  width: number,
  height: number,
  padding: number = MINIMAP_DEFAULTS.padding,
  visible?: (node: SceneNode) => boolean,
): MinimapMetrics | null {
  if (!(width > padding * 2) || !(height > padding * 2)) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (const node of scene.nodes) {
    if (visible && !visible(node)) continue;
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
    minY = Math.min(minY, node.y);
    maxY = Math.max(maxY, node.y);
    count += 1;
  }
  if (count === 0 || !Number.isFinite(minX)) return null;

  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offX = padding + (width - padding * 2 - spanX * scale) / 2 - minX * scale;
  const offY = padding + (height - padding * 2 - spanY * scale) / 2 - minY * scale;
  return { minX, maxX, minY, maxY, scale, offX, offY, pad: padding, width, height, nodes: count };
}

/** 世界坐标 → 小地图 CSS 像素。 */
export function minimapPoint(metrics: MinimapMetrics, x: number, y: number): { x: number; y: number } {
  return { x: x * metrics.scale + metrics.offX, y: y * metrics.scale + metrics.offY };
}

/** 小地图 CSS 像素 → 世界坐标（`minimapPoint` 的逆）。 */
export function minimapWorld(metrics: MinimapMetrics, px: number, py: number): { x: number; y: number } {
  return { x: (px - metrics.offX) / metrics.scale, y: (py - metrics.offY) / metrics.scale };
}

/**
 * 画出整张小地图：连线 → 节点 → 主图视口矩形。返回本次映射（空图返回 null）。
 * 负责先清屏；不管 DPR 与 canvas 尺寸（那是 DOM 壳的事）。
 */
export function renderMinimap(ctx: Minimap2D, view: MinimapView): MinimapMetrics | null {
  const theme = view.theme ?? defaultTheme;
  const dark = isDarkTheme(theme);
  const width = Math.max(0, view.width);
  const height = Math.max(0, view.height);
  ctx.clearRect(0, 0, width, height);

  const metrics = minimapMetrics(view.scene, width, height, view.padding ?? MINIMAP_DEFAULTS.padding, view.visible);
  if (!metrics) return null;

  const mapX = (x: number): number => x * metrics.scale + metrics.offX;
  const mapY = (y: number): number => y * metrics.scale + metrics.offY;

  // 连线：两端都在可见集里才画。
  const shown = (id: string): boolean => {
    const node = view.scene.byId.get(id);
    if (!node) return false;
    return !view.visible || view.visible(node);
  };
  ctx.globalAlpha = 1;
  ctx.strokeStyle = dark ? MINIMAP_DEFAULTS.edgeDark : MINIMAP_DEFAULTS.edgeLight;
  ctx.lineWidth = MINIMAP_DEFAULTS.edgeWidth;
  ctx.beginPath();
  for (const edge of view.scene.edges) {
    if (!shown(edge.source) || !shown(edge.target)) continue;
    ctx.moveTo(mapX(edge.x1), mapY(edge.y1));
    ctx.lineTo(mapX(edge.x2), mapY(edge.y2));
  }
  ctx.stroke();

  // 节点：有边的 1.35px / 不透明 0.9，孤立点 0.9px / 0.55。
  for (const node of view.scene.nodes) {
    if (view.visible && !view.visible(node)) continue;
    const hasEdge = node.degree > 0;
    ctx.beginPath();
    ctx.arc(mapX(node.x), mapY(node.y), hasEdge ? MINIMAP_DEFAULTS.nodeRadius : MINIMAP_DEFAULTS.leafRadius, 0, Math.PI * 2);
    ctx.fillStyle = (node.type ? theme.types[node.type] : undefined) ?? theme.fallback;
    ctx.globalAlpha = hasEdge ? MINIMAP_DEFAULTS.nodeAlpha : MINIMAP_DEFAULTS.leafAlpha;
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 主图视口：把主画布四角按 camera 反算回世界坐标，再映射到小地图。
  const camera = view.camera;
  const worldLeft = (0 - camera.x) / camera.scale;
  const worldRight = (view.viewport.width - camera.x) / camera.scale;
  const worldTop = (0 - camera.y) / camera.scale;
  const worldBottom = (view.viewport.height - camera.y) / camera.scale;
  const rx0 = mapX(Math.min(worldLeft, worldRight));
  const rx1 = mapX(Math.max(worldLeft, worldRight));
  const ry0 = mapY(Math.min(worldTop, worldBottom));
  const ry1 = mapY(Math.max(worldTop, worldBottom));
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = MINIMAP_DEFAULTS.viewportWidth;
  ctx.globalAlpha = MINIMAP_DEFAULTS.viewportAlpha;
  ctx.strokeRect(
    rx0,
    ry0,
    Math.max(MINIMAP_DEFAULTS.viewportMin, rx1 - rx0),
    Math.max(MINIMAP_DEFAULTS.viewportMin, ry1 - ry0),
  );
  ctx.globalAlpha = 1;

  return metrics;
}

/**
 * 小地图要读的主图最小接口：`createGraph()` 的返回值天然满足。
 * `viewport` / `theme` / `subscribe` / `centerOn` 缺了也能跑：视口尺寸退回去量 canvas，
 * 主题回落默认浅色，不订阅就由宿主自己调 `render()`，没 `centerOn` 就没有点击导航。
 */
export interface MinimapSource {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly canvas: HTMLCanvasElement;
  readonly viewport?: Viewport;
  readonly theme?: GraphTheme;
  subscribe?(listener: () => void): () => void;
  centerOn?(world: { x: number; y: number }): void;
}

export interface MinimapOptions {
  /** 挂载容器，或直接传一块已有的 canvas（给 canvas 时不再新建、destroy 也不删它）。 */
  container: HTMLElement | HTMLCanvasElement;
  /** 主图句柄（`createGraph()` 的返回值或结构兼容对象）。 */
  graph: MinimapSource;
  theme?: GraphTheme;
  padding?: number;
  /** 主图重绘 → 小地图重绘的节流间隔（ms），默认 120；0 表示每次主图帧都重画。 */
  throttle?: number;
  /** 点击 / 拖动小地图导航（调用主图 `centerOn`）。默认 true；主图没有 `centerOn` 时自动失效。 */
  navigate?: boolean;
  /** 可见性过滤，默认全部可见。 */
  visible?: (node: SceneNode) => boolean;
  /** 每次重绘后回调：可见节点数与当前缩放倍率（`zoomFactor`，1 = 设计基准）。 */
  onUpdate?: (info: { nodes: number; zoom: number }) => void;
}

export interface MinimapHandle {
  readonly canvas: HTMLCanvasElement;
  /** 最近一次绘制的映射；空图或尺寸不足时为 null。 */
  readonly metrics: MinimapMetrics | null;
  /** 重画；`force` 跳过节流。 */
  render(force?: boolean): void;
  /** 换主题；传空回默认浅色。 */
  setTheme(theme?: GraphTheme): void;
  destroy(): void;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** 浏览器画布尺寸：优先读主图视口，其次 CSS 尺寸，最后退回像素尺寸 / DPR。 */
function sourceViewport(graph: MinimapSource): Viewport {
  if (graph.viewport && graph.viewport.width > 0 && graph.viewport.height > 0) return graph.viewport;
  const canvas = graph.canvas;
  const cssW = canvas.clientWidth || canvas.width || 0;
  const cssH = canvas.clientHeight || canvas.height || 0;
  return { width: cssW, height: cssH };
}

export function createMinimap(options: MinimapOptions): MinimapHandle {
  const { graph, container } = options;
  // 用 tagName 判 canvas 而不是 instanceof：jsdom / 假 DOM 里未必有 HTMLCanvasElement 构造器。
  const providedCanvas = (container as { tagName?: string }).tagName === "CANVAS";
  const canvas: HTMLCanvasElement = providedCanvas
    ? (container as HTMLCanvasElement)
    : document.createElement("canvas");
  if (!providedCanvas) {
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    (container as HTMLElement).appendChild(canvas);
  }
  const rawCtx = canvas.getContext("2d");
  if (!rawCtx) throw new Error("minimap: 2D context unavailable");
  const ctx: CanvasRenderingContext2D = rawCtx;

  let theme = options.theme ?? graph.theme ?? defaultTheme;
  let metrics: MinimapMetrics | null = null;
  let lastPaint = -Infinity;
  let pending: ReturnType<typeof setTimeout> | null = null;

  function paint(): void {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (!(cssW >= 2) || !(cssH >= 2)) {
      metrics = null;
      return;
    }
    const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
    const pixelW = Math.round(cssW * dpr);
    const pixelH = Math.round(cssH * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    metrics = renderMinimap(ctx, {
      scene: graph.scene,
      camera: graph.camera,
      viewport: sourceViewport(graph),
      width: cssW,
      height: cssH,
      theme,
      ...(options.padding !== undefined ? { padding: options.padding } : {}),
      ...(options.visible ? { visible: options.visible } : {}),
    });
    options.onUpdate?.({ nodes: metrics?.nodes ?? 0, zoom: zoomFactor(graph.camera) });
  }

  function render(force = false): void {
    const step = options.throttle ?? MINIMAP_DEFAULTS.throttle;
    const now = performance.now();
    if (!force && step > 0 && now - lastPaint < step) {
      // 被节流掉的那帧要补画：主图不会一直重绘，得自己排一个尾部定时器。
      if (pending === null) {
        pending = setTimeout(() => {
          pending = null;
          render(true);
        }, Math.max(1, step - (now - lastPaint)));
      }
      return;
    }
    if (pending !== null) {
      clearTimeout(pending);
      pending = null;
    }
    lastPaint = now;
    paint();
  }

  // 点击 / 拖动导航。
  const navigate = options.navigate !== false && typeof graph.centerOn === "function";
  let dragging = false;
  function navigateTo(event: PointerEvent): void {
    if (!metrics || !graph.centerOn) return;
    const rect = canvas.getBoundingClientRect();
    const px = clamp(event.clientX - rect.left, 0, metrics.width);
    const py = clamp(event.clientY - rect.top, 0, metrics.height);
    graph.centerOn(minimapWorld(metrics, px, py));
  }
  const onPointerDown = (event: PointerEvent): void => {
    if (!navigate) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // 假 DOM 或合成事件没有 pointer capture，忽略即可。
    }
    navigateTo(event);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!navigate || !dragging) return;
    event.preventDefault();
    navigateTo(event);
  };
  const stop = (event: PointerEvent): void => {
    dragging = false;
    try {
      if (event.pointerId != null && canvas.hasPointerCapture?.(event.pointerId)) {
        canvas.releasePointerCapture?.(event.pointerId);
      }
    } catch {
      // 同上。
    }
  };
  const onPointerUp = (event: PointerEvent): void => stop(event);
  const onPointerLeave = (event: PointerEvent): void => {
    if (dragging) stop(event);
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);

  const unsubscribe = graph.subscribe?.(() => render());
  render(true);

  return {
    canvas,
    get metrics() {
      return metrics;
    },
    render,
    setTheme(next?: GraphTheme) {
      theme = next ?? defaultTheme;
      render(true);
    },
    destroy() {
      unsubscribe?.();
      if (pending !== null) clearTimeout(pending);
      pending = null;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      if (!providedCanvas) canvas.remove();
    },
  };
}
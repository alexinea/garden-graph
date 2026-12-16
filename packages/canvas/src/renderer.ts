/**
 * Canvas 2D 渲染器。
 *
 * 只依赖 core 的纯数学与一个结构化的 2D 上下文接口，不碰 DOM 全局，
 * 所以能在 Node 里用假 ctx 跑单测（tests/renderer.test.ts）。
 *
 * 视觉参数全部来自 sample/index.html 里已经目视验收过的那一版：
 * 边分两级透明度、节点按度给光晕、标签常显但做矩形碰撞剔除。
 */

import {
  CARD_PORT,
  WORLD_SCALE,
  convexHull,
  inflatePolygon,
  worldToScreen,
} from "@alexinea/garden-graph-core";
import type { Camera, NodeId, Point, Viewport } from "@alexinea/garden-graph-core";
import { activeSet } from "./scene.js";
import type { Scene, SceneNode } from "./scene.js";
import { GRID_STEP, LABEL_FONT, defaultTheme } from "./theme.js";
import type { GraphTheme } from "./theme.js";

/** Canvas 2D 的最小子集。用 unknown 收样式属性，好让真 ctx 与假 ctx 都能传进来。 */
export interface Canvas2D {
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: unknown;
  textBaseline: unknown;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  drawImage(
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  measureText(text: string): { width: number };
  save(): void;
  restore(): void;
  setLineDash(segments: number[]): void;
}

export interface RenderOptions {
  theme?: GraphTheme;
  hoverId?: NodeId | null;
  focusId?: NodeId | null;
  /** 搜索结果，命中的节点画一圈强调色。 */
  matches?: ReadonlySet<NodeId>;
  /** 被钉住的节点：右上角画一颗强调色小圆点（卡片挂在卡外右上角），表示它不跟重排走。 */
  pinned?: ReadonlySet<NodeId>;
  /**
   * 宿主提供的头像（回移 #3）：返回已解码好的图片，没加载好或没有就返回 null（退回圆点）。
   * 图片的解码与缓存归宿主；裁剪成圆、半径换算、邻域压暗与隔离描边归引擎——
   * 五端各算一遍这些数字，头像就会在五端差几个像素。
   */
  avatar?: (node: SceneNode) => CanvasImageSource | null | undefined;
  /**
   * 宿主叠加层：在节点画完、标签画之前调用一次，用来画引擎不认识的东西
   * （头像气泡、角标、连线注记）。`frame` 里带着与引擎同一套算出来的节点屏幕坐标、
   * 透明度与头像圆半径，宿主不用自己重算邻域压暗。
   */
  drawOverlay?: (ctx: CanvasRenderingContext2D, frame: OverlayFrame) => void;
  /** 0→1 的入场进度，用于节点放大与连线淡入。 */
  intro?: number;
  grid?: boolean;
  labels?: boolean;
  /** 列阵模式：连线压到 40%，否则一堆平行线会抢注意力。 */
  arrayMode?: boolean;
}

/** 头像圆的屏幕半径钳制区间（px），取自《世界拼图》：`max(10, min(18, r * 1.35 + 3))`。 */
export const AVATAR_RADIUS = { min: 10, max: 18, scale: 1.35, pad: 3 } as const;

/** 节点此刻在屏幕上的半径 → 头像圆半径。宿主在 overlay 里画头像气泡时用同一个数。 */
export function avatarRadius(screenRadius: number): number {
  return Math.max(
    AVATAR_RADIUS.min,
    Math.min(AVATAR_RADIUS.max, screenRadius * AVATAR_RADIUS.scale + AVATAR_RADIUS.pad),
  );
}

/** 一帧里单个节点的可见状态，引擎画节点与宿主画 overlay 共用这一份。 */
export interface OverlayNode {
  id: NodeId;
  node: SceneNode;
  /** 节点中心的画布内坐标（CSS 像素）。 */
  screen: Point;
  /** 引擎画圆点用的屏幕半径（含 intro）；卡片与圆点都可能为 0 附近的小值，以 node.shape 为准。 */
  radius: number;
  /** 头像圆半径（屏幕 px）。宿主画气泡圆环时以它为基准。 */
  avatarRadius: number;
  /** 与引擎画节点时一致的透明度：邻域压暗与 intro 已折算在内。 */
  alpha: number;
  /** 被视口裁掉（画布外）。 */
  culled: boolean;
  hit: boolean;
  match: boolean;
}

export interface OverlayFrame {
  scene: Scene;
  camera: Camera;
  viewport: Viewport;
  theme: GraphTheme;
  /** 当前缩放倍率（camera.scale / WORLD_SCALE），与引擎画节点用的一致。 */
  k: number;
  hoverId: NodeId | null;
  focusId: NodeId | null;
  matches?: ReadonlySet<NodeId>;
  /** 亮集（hover / focus 的一度邻域，含自己）；null 表示全亮。 */
  active: ReadonlySet<NodeId> | null;
  /** 每个节点的屏幕位置、透明度与头像半径，顺序同 scene.nodes。 */
  nodes: readonly OverlayNode[];
}

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

/** 相机缩放换算成"设计倍率"，所有视觉阈值都按这个走，不按像素。 */
export function zoomFactor(camera: Camera): number {
  return camera.scale / WORLD_SCALE;
}

export function renderFrame(
  ctx: Canvas2D,
  scene: Scene,
  camera: Camera,
  viewport: Viewport,
  options: RenderOptions = {},
): void {
  const theme = options.theme ?? defaultTheme;
  const intro = options.intro === undefined ? 1 : clamp(options.intro, 0, 1);
  const easedIntro = intro < 1 ? easeOutCubic(intro) : 1;
  const k = zoomFactor(camera);
  const active = activeSet(scene, options.hoverId, options.focusId);
  const focusOnly = Boolean(options.focusId) && !options.hoverId;

  ctx.clearRect(0, 0, viewport.width, viewport.height);
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  if (options.grid !== false) drawGrid(ctx, camera, viewport, theme);

  drawEdges(ctx, scene, camera, theme, { k, active, focusOnly, intro: easedIntro, arrayMode: options.arrayMode });

  ctx.globalAlpha = 1;
  if (options.focusId && options.focusId !== options.hoverId) drawHull(ctx, scene, camera, theme, options.focusId, 1);
  if (options.hoverId) drawHull(ctx, scene, camera, theme, options.hoverId, 1);

  const pass: VisualPass = {
    k,
    active,
    intro: easedIntro,
    hoverId: options.hoverId ?? null,
    focusId: options.focusId ?? null,
    matches: options.matches,
    pinned: options.pinned,
    avatar: options.avatar,
  };
  const visuals = collectVisuals(scene, camera, viewport, pass);
  drawNodes(ctx, theme, visuals, k);

  // 宿主叠加层夹在节点与标签之间：头像气泡要盖住节点，标签还要压在气泡上面。
  if (options.drawOverlay) {
    const frame: OverlayFrame = {
      scene,
      camera,
      viewport,
      theme,
      k,
      hoverId: options.hoverId ?? null,
      focusId: options.focusId ?? null,
      ...(options.matches ? { matches: options.matches } : {}),
      active,
      nodes: visuals.map((visual) => ({
        id: visual.node.id,
        node: visual.node,
        screen: visual.screen,
        radius: visual.radius,
        avatarRadius: visual.avatarRadius,
        alpha: visual.alpha,
        culled: visual.culled,
        hit: visual.isHit,
        match: visual.isMatch,
      })),
    };
    ctx.save();
    options.drawOverlay(ctx as unknown as CanvasRenderingContext2D, frame);
    ctx.restore();
  }

  ctx.globalAlpha = 1;
  if (options.labels !== false) {
    drawLabels(ctx, scene, camera, theme, viewport, {
      k,
      active,
      hoverId: options.hoverId ?? null,
      focusId: options.focusId ?? null,
    });
  }

  ctx.globalAlpha = 1;
}

function drawGrid(ctx: Canvas2D, camera: Camera, viewport: Viewport, theme: GraphTheme): void {
  const step = GRID_STEP;
  const ox = ((camera.x % step) + step) % step;
  const oy = ((camera.y % step) + step) % step;
  ctx.fillStyle = theme.grid;
  ctx.globalAlpha = 1;
  for (let x = ox - step; x < viewport.width + step; x += step) {
    for (let y = oy - step; y < viewport.height + step; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

interface EdgePass {
  k: number;
  active: Set<NodeId> | null;
  focusOnly: boolean;
  intro: number;
  arrayMode?: boolean;
}

function drawEdges(ctx: Canvas2D, scene: Scene, camera: Camera, theme: GraphTheme, pass: EdgePass): void {
  const showAttachment = pass.k > 0.62 || pass.arrayMode === true;
  const showPorts = pass.k > 0.5;

  for (const edge of scene.edges) {
    if (!showAttachment && edge.kind === "attachment") continue;

    const from = worldToScreen(camera, { x: edge.x1, y: edge.y1 });
    const to = worldToScreen(camera, { x: edge.x2, y: edge.y2 });
    const inSet =
      !pass.active ||
      (pass.active.has(edge.source) && pass.active.has(edge.target));

    let alpha = edge.kind === "skeleton" ? 0.9 : 0.55 * clamp(pass.k, 0.5, 1.4);
    if (pass.active) alpha *= inSet ? 1 : 0.12;
    if (pass.focusOnly) alpha *= 0.85;
    if (pass.arrayMode) alpha *= 0.4;

    ctx.strokeStyle = edge.kind === "skeleton" ? theme.skeleton : theme.edge;
    ctx.globalAlpha = alpha * (0.4 + 0.6 * pass.intro);
    ctx.lineWidth = (edge.kind === "skeleton" ? 1.3 : 0.85) * clamp(pass.k, 0.7, 1.4);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    // 卡片端口：圆心落在边框交点上，缩放太小就省略，免得糊成一片。
    if (!showPorts || (!edge.port1 && !edge.port2)) continue;
    ctx.beginPath();
    const r = Math.max(1.4, CARD_PORT.radius * clamp(pass.k, 0.6, 1.6));
    if (edge.port1) ctx.moveTo(from.x + r, from.y);
    if (edge.port1) ctx.arc(from.x, from.y, r, 0, Math.PI * 2);
    if (edge.port2) ctx.moveTo(to.x + r, to.y);
    if (edge.port2) ctx.arc(to.x, to.y, r, 0, Math.PI * 2);
    ctx.fillStyle = theme.background;
    ctx.fill();
    ctx.strokeStyle = edge.kind === "skeleton" ? theme.skeleton : theme.edge;
    ctx.lineWidth = CARD_PORT.stroke * clamp(pass.k, 0.6, 1.6);
    ctx.stroke();
  }
}

function drawHull(
  ctx: Canvas2D,
  scene: Scene,
  camera: Camera,
  theme: GraphTheme,
  id: NodeId,
  mix: number,
): void {
  if (mix <= 0.01) return;
  const center = scene.byId.get(id);
  if (!center) return;

  const worldPoints: Point[] = [{ x: center.x, y: center.y }];
  for (const neighborId of scene.neighbors.get(id) ?? []) {
    const near = scene.byId.get(neighborId);
    if (near) worldPoints.push({ x: near.x, y: near.y });
  }
  if (worldPoints.length < 3) return;

  const screenPoints = worldPoints.map((point) => worldToScreen(camera, point));
  const hull = inflatePolygon(convexHull(screenPoints), 28);
  if (hull.length < 3) return;

  ctx.save();
  ctx.globalAlpha = 0.14 * mix;
  ctx.fillStyle = theme.accent;
  roundPath(ctx, hull, 18);
  ctx.fill();
  ctx.globalAlpha = 0.5 * mix;
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.25;
  ctx.stroke();
  ctx.restore();
}

function roundPath(ctx: Canvas2D, points: readonly Point[], radius: number): void {
  const n = points.length;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const prev = points[(i - 1 + n) % n] as Point;
    const cur = points[i] as Point;
    const next = points[(i + 1) % n] as Point;
    const startX = cur.x + ((prev.x - cur.x) / (Math.hypot(prev.x - cur.x, prev.y - cur.y) || 1)) * radius * 0.5;
    const startY = cur.y + ((prev.y - cur.y) / (Math.hypot(prev.x - cur.x, prev.y - cur.y) || 1)) * radius * 0.5;
    if (i === 0) ctx.moveTo(startX, startY);
    else ctx.lineTo(startX, startY);
    const endX = cur.x + ((next.x - cur.x) / (Math.hypot(next.x - cur.x, next.y - cur.y) || 1)) * radius * 0.5;
    const endY = cur.y + ((next.y - cur.y) / (Math.hypot(next.x - cur.x, next.y - cur.y) || 1)) * radius * 0.5;
    ctx.arcTo(cur.x, cur.y, endX, endY, radius);
  }
  ctx.closePath();
}

interface VisualPass {
  k: number;
  active: Set<NodeId> | null;
  intro: number;
  hoverId: NodeId | null;
  focusId: NodeId | null;
  matches?: ReadonlySet<NodeId>;
  pinned?: ReadonlySet<NodeId>;
  avatar?: (node: SceneNode) => CanvasImageSource | null | undefined;
}

interface NodeVisual {
  node: SceneNode;
  screen: Point;
  radius: number;
  avatarRadius: number;
  alpha: number;
  culled: boolean;
  isHit: boolean;
  isMatch: boolean;
  isPinned: boolean;
  avatar: CanvasImageSource | null;
}

/**
 * 每个节点的屏幕位置、半径、透明度与头像在这里一次算完；
 * drawNodes 与 OverlayFrame 都读这一份，宿主在 overlay 里画气泡时不会和引擎差半像素或用错压暗系数。
 */
function collectVisuals(scene: Scene, camera: Camera, viewport: Viewport, pass: VisualPass): NodeVisual[] {
  const visuals: NodeVisual[] = [];
  for (const node of scene.nodes) {
    const point = worldToScreen(camera, { x: node.x, y: node.y });
    const isCard = node.shape === "rect" && Boolean(node.w) && Boolean(node.h);

    let culled: boolean;
    if (isCard) {
      const halfW = ((node.w as number) * pass.k) / 2 + 8;
      const halfH = ((node.h as number) * pass.k) / 2 + 8;
      culled =
        point.x < -halfW ||
        point.y < -halfH ||
        point.x > viewport.width + halfW ||
        point.y > viewport.height + halfH;
    } else {
      culled = point.x < -80 || point.y < -80 || point.x > viewport.width + 80 || point.y > viewport.height + 80;
    }

    const inSet = !pass.active || pass.active.has(node.id);
    const isHit = node.id === pass.hoverId || node.id === pass.focusId;
    const isMatch = pass.matches?.has(node.id) ?? false;
    const isPinned = pass.pinned?.has(node.id) ?? false;
    const alpha = (inSet ? 1 : 0.12) * (0.35 + 0.65 * pass.intro);
    const radius = isCard ? 0 : Math.max(2.4, node.radius * pass.k * (0.7 + 0.3 * pass.intro));
    // 头像只挂在圆节点上：卡片里的头像归宿主的 DOM 卡片层，不走画布。
    const avatar = isCard ? null : (pass.avatar?.(node) ?? null);

    visuals.push({
      node,
      screen: point,
      radius,
      avatarRadius: avatarRadius(radius),
      alpha,
      culled,
      isHit,
      isMatch,
      isPinned,
      avatar,
    });
  }
  return visuals;
}

function drawNodes(ctx: Canvas2D, theme: GraphTheme, visuals: readonly NodeVisual[], k: number): void {
  for (const visual of visuals) {
    if (visual.culled) continue;
    const { node, screen: point, radius, alpha, isHit, isMatch, isPinned } = visual;
    const isCard = node.shape === "rect" && Boolean(node.w) && Boolean(node.h);

    if (isCard) {
      drawCard(ctx, node, point, k, theme, alpha, isHit, isMatch, isPinned);
      continue;
    }

    // 有头像的节点：圆点被头像盘替代，命中环、搜索环与钉住点围着头像圆画。
    if (visual.avatar) {
      const r = visual.avatarRadius;
      drawAvatarDisc(ctx, point, r, alpha, theme, visual.avatar);
      if (isMatch && !isHit) {
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(point.x, point.y, r + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (isHit) {
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(point.x, point.y, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      if (isPinned) {
        drawPinMark(ctx, point.x + r * 0.78 + 4, point.y - r * 0.78 - 4, theme, theme.background, alpha);
      }
      continue;
    }

    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = (node.type ? theme.types[node.type] : undefined) ?? theme.fallback;
    ctx.fill();

    if (node.degree >= 6) {
      ctx.globalAlpha *= 0.28;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius + 4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isMatch && !isHit) {
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    if (isHit) {
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    if (isPinned) {
      drawPinMark(ctx, point.x + radius * 0.78 + 4, point.y - radius * 0.78 - 4, theme, theme.background, alpha);
    }
  }
}

/**
 * 圆形头像：方形居中裁切后裁进圆里，外圈一道底色隔离环 + 一道发丝线。
 * 不套类型色圆环——彩色描边会让头像看起来像糖果；隔离环负责把头像从连线和邻居里"抠"出来。
 */
function drawAvatarDisc(
  ctx: Canvas2D,
  point: Point,
  r: number,
  alpha: number,
  theme: GraphTheme,
  image: CanvasImageSource,
): void {
  const size = imageSize(image);
  if (size.w > 0 && size.h > 0) {
    const side = Math.min(size.w, size.h);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(point.x, point.y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(image, (size.w - side) / 2, (size.h - side) / 2, side, side, point.x - r, point.y - r, r * 2, r * 2);
    ctx.restore();
  }

  ctx.globalAlpha = alpha * 0.92;
  ctx.beginPath();
  ctx.arc(point.x, point.y, r + 1.3, 0, Math.PI * 2);
  ctx.strokeStyle = theme.background;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(point.x, point.y, r + 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkTheme(theme) ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.13)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** 图片的像素尺寸：HTMLImageElement 用 naturalWidth，ImageBitmap / canvas 用 width。 */
function imageSize(image: CanvasImageSource): { w: number; h: number } {
  const source = image as {
    naturalWidth?: number;
    naturalHeight?: number;
    videoWidth?: number;
    videoHeight?: number;
    width?: number;
    height?: number;
  };
  const w = Number(source.naturalWidth || source.videoWidth || source.width || 0);
  const h = Number(source.naturalHeight || source.videoHeight || source.height || 0);
  return { w: Number.isFinite(w) ? w : 0, h: Number.isFinite(h) ? h : 0 };
}

/** 背景深不深：主题没有 dark 字段，按背景色相对亮度判（#rgb / #rrggbb / rgb() / rgba()）。 */
export function isDarkTheme(theme: GraphTheme): boolean {
  const color = theme.background.trim();
  let r = 255;
  let g = 255;
  let b = 255;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const digits = hex[1] as string;
    const full = digits.length === 3 ? digits.replace(/(.)/g, "$1$1") : digits;
    r = parseInt(full.slice(0, 2), 16);
    g = parseInt(full.slice(2, 4), 16);
    b = parseInt(full.slice(4, 6), 16);
  } else {
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(color);
    if (!rgb) return false;
    r = Number(rgb[1]);
    g = Number(rgb[2]);
    b = Number(rgb[3]);
  }
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** 钉住标记的半径：外圈是底色光晕，内圈是强调色实心点。任何缩放下都是同一颗。 */
const PIN_MARK = { radius: 3.2, halo: 1.6 } as const;

function drawPinMark(
  ctx: Canvas2D,
  x: number,
  y: number,
  theme: GraphTheme,
  halo: string,
  alpha: number,
): void {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, PIN_MARK.radius + PIN_MARK.halo, 0, Math.PI * 2);
  ctx.fillStyle = halo;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, PIN_MARK.radius, 0, Math.PI * 2);
  ctx.fillStyle = theme.accent;
  ctx.fill();
}

/**
 * 一张卡片：白底 + 类型色边框 + 左侧色条 + 卡内标题。
 * 不做多维内容（副标题、图标、徽章）——那是宿主用 DOM 卡片层叠上去的事，
 * 引擎只保证"位置、尺寸、朝向对了"，否则五端各画一套，永远对不齐。
 */
function drawCard(
  ctx: Canvas2D,
  node: SceneNode,
  point: { x: number; y: number },
  k: number,
  theme: GraphTheme,
  alpha: number,
  isHit: boolean,
  isMatch: boolean,
  isPinned: boolean,
): void {
  const w = (node.w as number) * k;
  const h = (node.h as number) * k;
  if (w < 6 || h < 6) return;

  const hw = w / 2;
  const hh = h / 2;
  const radius = Math.min(9 * k, hw, hh);
  const color = (node.type ? theme.types[node.type] : undefined) ?? theme.fallback;
  const rail = Math.min(3 * k, w * 0.08);

  ctx.globalAlpha = alpha;
  ctx.beginPath();
  roundedRect(ctx, point.x - hw, point.y - hh, w, h, radius);
  ctx.fillStyle = theme.card ?? theme.background;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.2 * k);
  ctx.stroke();

  ctx.globalAlpha = alpha * 0.9;
  ctx.fillStyle = color;
  ctx.fillRect(point.x - hw + 1, point.y - hh + radius * 0.6, rail, h - radius * 1.2);

  // 标题：卡内居中，超宽截断。放大到看不清的倍率时直接省掉文字。
  if (h >= 14) {
    ctx.font = LABEL_FONT;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const label = node.label ?? node.id;
    const room = w - rail - 10 * k;
    const text = room > 8 ? truncate(ctx, label, room) : "";
    if (text) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = theme.text;
      ctx.fillText(text, point.x - hw + rail + 5 * k, point.y);
    }
  }

  if (isMatch && !isHit) {
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    roundedRect(ctx, point.x - hw - 3, point.y - hh - 3, w + 6, h + 6, radius + 3);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  if (isHit) {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    roundedRect(ctx, point.x - hw - 3.5, point.y - hh - 3.5, w + 7, h + 7, radius + 3);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  if (isPinned) {
    drawPinMark(ctx, point.x + hw + 3, point.y - hh - 3, theme, theme.card ?? theme.background, alpha);
  }
}

function roundedRect(ctx: Canvas2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 按可用宽度截断，二分找最长前缀 + 省略号。 */
function truncate(ctx: Canvas2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo)}…` : "";
}

interface LabelPass {
  k: number;
  active: Set<NodeId> | null;
  hoverId: NodeId | null;
  focusId: NodeId | null;
}

interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function drawLabels(
  ctx: Canvas2D,
  scene: Scene,
  camera: Camera,
  theme: GraphTheme,
  viewport: Viewport,
  pass: LabelPass,
): void {
  ctx.font = LABEL_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  const placed: Rect[] = [];
  const ordered = [...scene.nodes].sort((a, b) => {
    const pa = a.id === pass.hoverId ? 3 : a.id === pass.focusId ? 2 : a.degree;
    const pb = b.id === pass.hoverId ? 3 : b.id === pass.focusId ? 2 : b.degree;
    return pb - pa;
  });

  for (const node of ordered) {
    // 卡片的标题画在卡里，不再在卡下面另起一行——否则一张卡带两行字，密集时糊成一团。
    if (node.shape === "rect") continue;
    const inSet = !pass.active || pass.active.has(node.id);
    if (!inSet) continue;
    if (pass.k < 0.45 && node.degree < 4 && node.id !== pass.hoverId) continue;

    const point = worldToScreen(camera, { x: node.x, y: node.y });
    const radius = Math.max(2.4, node.radius * pass.k);
    const x = point.x;
    const y = point.y + radius + 7;
    if (x < -100 || x > viewport.width + 100 || y < -20 || y > viewport.height + 20) continue;

    const label = node.label ?? node.id;
    const width = ctx.measureText(label).width;
    const rect: Rect = { x0: x - width / 2 - 3, x1: x + width / 2 + 3, y0: y - 1, y1: y + 14 };

    const strong = node.id === pass.hoverId || node.id === pass.focusId;
    const overlapped = placed.some((q) => rect.x0 < q.x1 && rect.x1 > q.x0 && rect.y0 < q.y1 && rect.y1 > q.y0);
    if (overlapped && !strong) continue;
    placed.push(rect);

    ctx.globalAlpha = strong ? 1 : 0.92;
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.background;
    ctx.strokeText(label, x, y);
    ctx.fillStyle = strong ? theme.accent : theme.text;
    ctx.fillText(label, x, y);
  }
}
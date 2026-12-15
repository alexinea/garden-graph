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
  WORLD_SCALE,
  convexHull,
  inflatePolygon,
  worldToScreen,
} from "@alexinea/garden-graph-core";
import type { Camera, NodeId, Point, Viewport } from "@alexinea/garden-graph-core";
import { activeSet } from "./scene.js";
import type { Scene } from "./scene.js";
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
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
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
  /** 0→1 的入场进度，用于节点放大与连线淡入。 */
  intro?: number;
  grid?: boolean;
  labels?: boolean;
  /** 列阵模式：连线压到 40%，否则一堆平行线会抢注意力。 */
  arrayMode?: boolean;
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

  drawNodes(ctx, scene, camera, theme, viewport, {
    k,
    active,
    intro: easedIntro,
    hoverId: options.hoverId ?? null,
    focusId: options.focusId ?? null,
    matches: options.matches,
  });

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

  for (const edge of scene.edges) {
    if (!showAttachment && edge.kind === "attachment") continue;
    const a = scene.byId.get(edge.source);
    const b = scene.byId.get(edge.target);
    if (!a || !b) continue;

    const from = worldToScreen(camera, { x: a.x, y: a.y });
    const to = worldToScreen(camera, { x: b.x, y: b.y });
    const inSet = !pass.active || (pass.active.has(a.id) && pass.active.has(b.id));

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

interface NodePass {
  k: number;
  active: Set<NodeId> | null;
  intro: number;
  hoverId: NodeId | null;
  focusId: NodeId | null;
  matches?: ReadonlySet<NodeId>;
}

function drawNodes(
  ctx: Canvas2D,
  scene: Scene,
  camera: Camera,
  theme: GraphTheme,
  viewport: Viewport,
  pass: NodePass,
): void {
  for (const node of scene.nodes) {
    const point = worldToScreen(camera, { x: node.x, y: node.y });
    if (point.x < -80 || point.y < -80 || point.x > viewport.width + 80 || point.y > viewport.height + 80) continue;

    const radius = Math.max(2.4, node.radius * pass.k * (0.7 + 0.3 * pass.intro));
    const inSet = !pass.active || pass.active.has(node.id);
    const isHit = node.id === pass.hoverId || node.id === pass.focusId;
    const isMatch = pass.matches?.has(node.id) ?? false;

    ctx.globalAlpha = (inSet ? 1 : 0.12) * (0.35 + 0.65 * pass.intro);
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
  }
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
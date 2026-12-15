/**
 * 相机：世界坐标 ↔ 屏幕坐标的唯一换算处。
 *
 * 约定：screen = world * scale + offset(camera.x, camera.y)。
 * 世界坐标由布局产出（约 ±0.86），所以 scale 的初始值在 300 上下，
 * 和《世界拼图》里 1 世界单位 = 300px 的口径一致。
 */

import type { Point } from "./geometry.js";
import { WORLD_SCALE } from "./layout/force.js";
import type { Layout, NodeId } from "./types.js";

export interface Camera {
  /** 屏幕平移量，px。 */
  readonly x: number;
  readonly y: number;
  /** 世界单位 → 像素。 */
  readonly scale: number;
}

export const IDENTITY_CAMERA: Camera = { x: 0, y: 0, scale: 1 };

/**
 * 缩放钳制，单位是 px / 世界单位（布局坐标 ±0.86，基准 WORLD_SCALE = 300）。
 * 低于 1/5 基准时节点缩成点，高于 8 倍时文字开始糊。
 */
export const ZOOM_LIMITS = { min: WORLD_SCALE / 5, max: WORLD_SCALE * 8 } as const;

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export function worldToScreen(camera: Camera, point: Point): Point {
  return { x: point.x * camera.scale + camera.x, y: point.y * camera.scale + camera.y };
}

export function screenToWorld(camera: Camera, x: number, y: number): Point {
  return { x: (x - camera.x) / camera.scale, y: (y - camera.y) / camera.scale };
}

export function panBy(camera: Camera, dx: number, dy: number): Camera {
  return { x: camera.x + dx, y: camera.y + dy, scale: camera.scale };
}

/**
 * 以屏幕点 (x, y) 为锚缩放：锚点下方的世界坐标保持不动。
 * 鼠标滚轮缩放靠的就是这条，否则光标下的内容会漂走。
 */
export function zoomAt(camera: Camera, x: number, y: number, factor: number, limits = ZOOM_LIMITS): Camera {
  const scale = Math.min(limits.max, Math.max(limits.min, camera.scale * factor));
  if (scale === camera.scale) return camera;
  const anchor = screenToWorld(camera, x, y);
  return { x: x - anchor.x * scale, y: y - anchor.y * scale, scale };
}

/** 节点额外占用的半宽半高（世界单位）。卡片图必须传，否则最外圈卡片会被裁掉。 */
export interface BoundsPadding {
  hw: number;
  hh: number;
}

/**
 * 布局坐标的包围盒。空布局返回 undefined，调用方要自己兜底。
 * 传 `extra` 就把节点自身的占位算进去——卡片不是点，fit 时不能只按中心算。
 */
export function layoutBounds(
  layout: Layout,
  extra?: (id: NodeId) => BoundsPadding | undefined,
): Bounds | undefined {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [id, point] of Object.entries(layout)) {
    const pad = extra?.(id);
    const hw = pad?.hw ?? 0;
    const hh = pad?.hh ?? 0;
    if (point[0] - hw < minX) minX = point[0] - hw;
    if (point[0] + hw > maxX) maxX = point[0] + hw;
    if (point[1] - hh < minY) minY = point[1] - hh;
    if (point[1] + hh > maxY) maxY = point[1] + hh;
  }
  if (!Number.isFinite(minX)) return undefined;
  return { minX, minY, maxX, maxY };
}

/** 把包围盒塞进视口，四周留 padding。内容退化成一条线时按最小缩放兜底，不除零。 */
export function fitCamera(bounds: Bounds, viewport: Viewport, padding = 48): Camera {
  const width = Math.max(1e-6, bounds.maxX - bounds.minX);
  const height = Math.max(1e-6, bounds.maxY - bounds.minY);
  const usableWidth = Math.max(1, viewport.width - padding * 2);
  const usableHeight = Math.max(1, viewport.height - padding * 2);
  const scale = Math.min(usableWidth / width, usableHeight / height);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    x: viewport.width / 2 - cx * scale,
    y: viewport.height / 2 - cy * scale,
    scale: Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, scale)),
  };
}

/**
 * 把最窄的卡片撑到 `minScreenWidth` 像素所需的相机缩放。
 *
 * 卡片尺寸是「scale = WORLD_SCALE 时的设计像素」，所以屏幕宽度 = 设计宽度 × scale / WORLD_SCALE。
 * 105 张卡片同时入镜时严格 fit 会把卡压到 40px 左右，文字全糊——原插件因此在
 * 自动适配时设了一个可读下限（0.86 × 196px ≈ 168px），宁可让人横向平移。
 *
 * @param cardWidth 最窄卡片的设计宽度（px）
 * @param minScreenWidth 希望的最小屏幕宽度（px），≤0 表示不设下限
 */
export function scaleForCardWidth(cardWidth: number, minScreenWidth: number): number {
  if (!(minScreenWidth > 0) || !(cardWidth > 0)) return 0;
  return (minScreenWidth / cardWidth) * WORLD_SCALE;
}

/** 惯性衰减：每帧乘 friction，速度低于阈值直接归零，避免无限抖动。 */
export const INERTIA = { friction: 0.92, minSpeed: 0.05 } as const;

export function stepInertia(velocity: Point, friction = INERTIA.friction): Point {
  const vx = velocity.x * friction;
  const vy = velocity.y * friction;
  if (Math.sqrt(vx * vx + vy * vy) < INERTIA.minSpeed) return { x: 0, y: 0 };
  return { x: vx, y: vy };
}
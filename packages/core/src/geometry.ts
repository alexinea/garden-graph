/**
 * 纯几何工具：凸包、内点判定、最近点。
 *
 * 全是纯函数，无 DOM、无状态——WPF / Avalonia / AwAUI 三个后端都要用同一份实现，
 * 所以放在 core 而不是 canvas。
 */

export interface Point {
  x: number;
  y: number;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Andrew 单调链求凸包，逆时针输出，不含共线点。
 * 排序键是 (x, y)，重复点先去重，所以结果只由点集决定，与输入顺序无关。
 */
export function convexHull(points: readonly Point[]): Point[] {
  if (points.length <= 1) return points.map((p) => ({ x: p.x, y: p.y }));

  const sorted = points
    .map((p) => ({ x: p.x, y: p.y }))
    .sort((a, b) => a.x - b.x || a.y - b.y);

  const unique: Point[] = [];
  for (const p of sorted) {
    const last = unique[unique.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    unique.push(p);
  }
  if (unique.length <= 2) return unique;

  const lower: Point[] = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2] as Point, lower[lower.length - 1] as Point, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point[] = [];
  for (let i = unique.length - 1; i >= 0; i -= 1) {
    const p = unique[i] as Point;
    while (upper.length >= 2 && cross(upper[upper.length - 2] as Point, upper[upper.length - 1] as Point, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** 射线法判点是否落在多边形内。边界上的点算在内。 */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  if (polygon.length < 3) return false;

  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i] as Point;
    const b = polygon[j] as Point;
    const onEdge =
      (a.x - point.x) * (b.y - point.y) === (b.x - point.x) * (a.y - point.y) &&
      point.x >= Math.min(a.x, b.x) &&
      point.x <= Math.max(a.x, b.x) &&
      point.y >= Math.min(a.y, b.y) &&
      point.y <= Math.max(a.y, b.y);
    if (onEdge) return true;

    const straddles = a.y > point.y !== b.y > point.y;
    if (straddles) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/**
 * 从矩形中心朝 target 射出，取与矩形边框的交点。
 * 卡片图用它把连线端点收在卡片边缘，而不是压在卡片中心。
 */
export function rectPort(center: Point, target: Point, hw: number, hh: number): Point {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (!dx && !dy) return { x: center.x, y: center.y };
  const tx = dx ? hw / Math.abs(dx) : Infinity;
  const ty = dy ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: center.x + dx * t, y: center.y + dy * t };
}

/**
 * 最近点下标，超过 maxDistance 返回 -1。
 * 命中测试用真实距离而不是包围盒，节点密集时手感差别很明显。
 */
export function nearestIndex(points: readonly Point[], target: Point, maxDistance = Infinity): number {
  let best = -1;
  let bestDistance = maxDistance;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i] as Point;
    const d = Math.sqrt((p.x - target.x) ** 2 + (p.y - target.y) ** 2);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * 从重心向外推每个顶点，得到"有呼吸感"的悬停边界。
 * 只做径向平移，不重算真偏移多边形——凸包本身是凸的，视觉效果足够且便宜。
 */
export function inflatePolygon(points: readonly Point[], pad: number): Point[] {
  if (points.length === 0) return [];

  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;

  return points.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: p.x + (dx / d) * pad, y: p.y + (dy / d) * pad };
  });
}
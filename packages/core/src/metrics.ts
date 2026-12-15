import type { NormalizedGraph, NormalizedNode } from "./graph.js";
import { WORLD_SCALE, radiusPx } from "./layout/force.js";
import type { Layout, NodeId } from "./types.js";

export interface LayoutMetrics {
  nodes: number;
  edges: number;
  /** 两条边（不共享端点）真正穿过彼此的次数。 */
  crossings: number;
  /** 平均边长，像素。 */
  avgEdgeLength: number;
  maxEdgeLength: number;
  /** avgEdgeLength 与 bbox 较短一边之比。px 阈值会随节点数漂移，这个比值不会。 */
  relativeEdgeLength: number;
  /** bbox 较短的一边，像素。 */
  spread: number;
  /** 圆心距小于两半径之和的节点对数。 */
  overlaps: number;
  bbox: { width: number; height: number };
}

interface Point {
  x: number;
  y: number;
}

interface Segment {
  source: NodeId;
  target: NodeId;
  a: Point;
  b: Point;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** 只判"真穿越"，共线重叠与端点相接不算，避免把汇聚在枢纽上的边全算成交叉。 */
function properIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

const round2 = (value: number): number => Number(value.toFixed(2));

/** 卡片在 px 口径下的半边。圆节点返回 null。 */
function halfPx(node: NormalizedNode): { hw: number; hh: number } | null {
  if (node.shape !== "rect" || !node.w || !node.h) return null;
  return { hw: node.w / 2, hh: node.h / 2 };
}

/**
 * 一对节点是否重叠。按形状分派：卡片用 AABB，圆用圆心距，混合用「圆心到矩形最近点」。
 * 一直按圆算会在卡片图上系统性低估重叠——卡片宽高比接近 3:1，圆判定几乎总说"没叠"。
 */
function overlapOf(a: NormalizedNode, pa: Point, b: NormalizedNode, pb: Point): boolean {
  const ha = halfPx(a);
  const hb = halfPx(b);

  if (ha && hb) {
    return Math.abs(pb.x - pa.x) < ha.hw + hb.hw && Math.abs(pb.y - pa.y) < ha.hh + hb.hh;
  }

  if (ha || hb) {
    const rect = ha ? { at: pa, half: ha } : { at: pb, half: hb as { hw: number; hh: number } };
    const circle = ha ? pb : pa;
    const radius = radiusPx(ha ? b : a);
    const dx = Math.max(0, Math.abs(circle.x - rect.at.x) - rect.half.hw);
    const dy = Math.max(0, Math.abs(circle.y - rect.at.y) - rect.half.hh);
    return Math.sqrt(dx * dx + dy * dy) < radius;
  }

  return Math.sqrt((pb.x - pa.x) ** 2 + (pb.y - pa.y) ** 2) < radiusPx(a) + radiusPx(b);
}

/**
 * 布局体检。scale 默认 300px/世界单位，与《世界拼图》的验收口径一致：
 * 交叉数、平均边长、重叠数三个指标决定 E3 是否达标。
 */
export function layoutMetrics(
  graph: NormalizedGraph,
  layout: Layout,
  scale = WORLD_SCALE,
): LayoutMetrics {
  const points = new Map<NodeId, Point>();
  for (const node of graph.nodes) {
    const point = layout[node.id];
    if (!point) continue;
    points.set(node.id, { x: point[0] * scale, y: point[1] * scale });
  }

  const segments: Segment[] = [];
  for (const edge of graph.edges) {
    const a = points.get(edge.source);
    const b = points.get(edge.target);
    if (a && b) segments.push({ source: edge.source, target: edge.target, a, b });
  }

  let crossings = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i] as Segment;
    for (let j = i + 1; j < segments.length; j += 1) {
      const t = segments[j] as Segment;
      const shared =
        s.source === t.source || s.source === t.target || s.target === t.source || s.target === t.target;
      if (shared) continue;
      if (properIntersect(s.a, s.b, t.a, t.b)) crossings += 1;
    }
  }

  let total = 0;
  let max = 0;
  for (const s of segments) {
    const length = Math.sqrt((s.b.x - s.a.x) ** 2 + (s.b.y - s.a.y) ** 2);
    total += length;
    if (length > max) max = length;
  }

  let overlaps = 0;
  const placed = graph.nodes.filter((n) => points.has(n.id));
  for (let i = 0; i < placed.length; i += 1) {
    const a = placed[i] as (typeof placed)[number];
    const pa = points.get(a.id) as Point;
    for (let j = i + 1; j < placed.length; j += 1) {
      const b = placed[j] as (typeof placed)[number];
      const pb = points.get(b.id) as Point;
      if (overlapOf(a, pa, b, pb)) overlaps += 1;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points.values()) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const empty = points.size === 0;
  const width = empty ? 0 : maxX - minX;
  const height = empty ? 0 : maxY - minY;
  const spread = Math.min(width, height);
  const avgEdgeLength = segments.length ? round2(total / segments.length) : 0;

  return {
    nodes: points.size,
    edges: segments.length,
    crossings,
    avgEdgeLength,
    maxEdgeLength: round2(max),
    relativeEdgeLength: spread > 0 ? Number((avgEdgeLength / spread).toFixed(4)) : 0,
    spread: round2(spread),
    overlaps,
    bbox: {
      width: round2(width),
      height: round2(height),
    },
  };
}
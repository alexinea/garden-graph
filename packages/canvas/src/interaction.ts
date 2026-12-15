/**
 * 交互用的纯函数：搜索匹配顺序、键盘循环、速度估计。
 *
 * 放在这里而不是塞进 createGraph，是因为这些行为全都能用数据断言：
 * "搜 'vue' 时 vue 排在 vue-router 前面"、"↓ 到末尾后回到第一个"——
 * 这类规则用 DOM 事件去测既慢又不稳。
 */

import type { NodeId } from "@alexinea/garden-graph-core";
import type { SceneNode } from "./scene.js";

export interface MatchOptions {
  /** 参与匹配的文本，默认 label。 */
  text?: (node: SceneNode) => string;
  /** 最多返回多少个，默认 200。 */
  limit?: number;
}

function scoreOf(text: string, id: string, query: string): number {
  if (text === query) return 0;
  if (id === query) return 1;
  if (text.startsWith(query)) return 2;
  if (id.startsWith(query)) return 3;
  if (text.includes(query)) return 4;
  if (id.includes(query)) return 5;
  return -1;
}

/**
 * 按相关度排序的命中列表。空查询返回空数组（不是"全命中"——
 * 空搜索框不该把整张图点亮）。
 */
export function matchNodes(nodes: readonly SceneNode[], query: string, options: MatchOptions = {}): NodeId[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const text = options.text;
  const scored: { id: NodeId; score: number; degree: number }[] = [];

  for (const node of nodes) {
    const label = (text ? text(node) : (node.label ?? "")).toLowerCase();
    const id = String(node.id).toLowerCase();
    const score = scoreOf(label, id, needle);
    if (score >= 0) scored.push({ id: node.id, score, degree: node.degree });
  }

  scored.sort((a, b) => a.score - b.score || b.degree - a.degree || (String(a.id) < String(b.id) ? -1 : 1));

  const limit = options.limit ?? 200;
  return scored.slice(0, limit).map((item) => item.id);
}

/**
 * 阅读顺序：按 y 分行、行内按 x。行高用"总高度的 5%"当容差，
 * 因为布局坐标是 ±0.86 的世界单位，写死 40 之类的像素阈值只会把所有节点并成一行。
 */
export function readingOrder(nodes: readonly SceneNode[]): NodeId[] {
  if (nodes.length === 0) return [];

  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    if (node.y < minY) minY = node.y;
    if (node.y > maxY) maxY = node.y;
  }

  const tolerance = Math.max(1e-9, (maxY - minY) * 0.05);
  const sorted = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x || (String(a.id) < String(b.id) ? -1 : 1));

  const ids: NodeId[] = [];
  let row: SceneNode[] = [];
  let rowStart = (sorted[0] as SceneNode).y;

  const flush = (): void => {
    row.sort((a, b) => a.x - b.x || (String(a.id) < String(b.id) ? -1 : 1));
    for (const node of row) ids.push(node.id);
    row = [];
  };

  for (const node of sorted) {
    if (node.y - rowStart > tolerance && row.length > 0) {
      flush();
      rowStart = node.y;
    }

    row.push(node);
  }

  flush();
  return ids;
}

/** 在环形列表里按 delta 步进；列表为空返回 null。 */
export function nextId(ids: readonly NodeId[], current: NodeId | null, delta: number): NodeId | null {
  if (ids.length === 0) return null;
  const first = ids[0] as NodeId;
  const last = ids[ids.length - 1] as NodeId;

  if (current === null) return delta >= 0 ? first : last;

  const index = ids.indexOf(current);
  if (index < 0) return delta >= 0 ? first : last;

  const length = ids.length;
  const next = (((index + delta) % length) + length) % length;
  return ids[next] as NodeId;
}

/**
 * 松手瞬间的速度（px/帧）：用首末采样的位移除以采样段数。
 * 采样率一般就是每帧一次，所以不用再除以时间戳。
 */
export const INERTIA_LIMITS = { maxSpeed: 60 } as const;

export interface ScreenPoint {
  x: number;
  y: number;
}

/** 双指手势的两指状态。顺序没有意义，只取两点距离与中点。 */
export interface PinchPair {
  a: ScreenPoint;
  b: ScreenPoint;
}

export const PINCH_LIMITS = {
  /** 两指距离小于这个值就当成"没张开"，放弃换算，避免除以近零。 */
  minSpan: 8,
  /** 单次事件最多缩放 2 倍，防止某一帧坐标抖动把画布甩飞。 */
  maxFactor: 2,
} as const;

export interface PinchStep {
  /** 本帧的缩放倍数。 */
  scale: number;
  /** 中点位移，先平移再缩放即可保持"手指下的内容跟着手指走"。 */
  dx: number;
  dy: number;
  /** 缩放中心（新的中点，屏幕坐标）。 */
  cx: number;
  cy: number;
}

export function midpoint(pair: PinchPair): ScreenPoint {
  return { x: (pair.a.x + pair.b.x) / 2, y: (pair.a.y + pair.b.y) / 2 };
}

export function spanOf(pair: PinchPair): number {
  return Math.hypot(pair.a.x - pair.b.x, pair.a.y - pair.b.y);
}

/**
 * 双指缩放的一帧增量：距离比给倍数、中点位移给平移、新中点给缩放中心。
 *
 * 先 `panBy(dx, dy)` 再 `zoomAt(cx, cy, scale)`，两指之间那个世界坐标点
 * 就仍然压在两指中间——这是捏合手感对不对的唯一判据。
 */
export function pinchBetween(prev: PinchPair, next: PinchPair): PinchStep | null {
  const prevSpan = spanOf(prev);
  const nextSpan = spanOf(next);
  if (prevSpan < PINCH_LIMITS.minSpan || nextSpan < PINCH_LIMITS.minSpan) return null;

  const raw = nextSpan / prevSpan;
  const scale = Math.max(1 / PINCH_LIMITS.maxFactor, Math.min(PINCH_LIMITS.maxFactor, raw));
  const before = midpoint(prev);
  const after = midpoint(next);

  return { scale, dx: after.x - before.x, dy: after.y - before.y, cx: after.x, cy: after.y };
}

export function velocityFromSamples(samples: readonly { x: number; y: number }[]): { x: number; y: number } {
  if (samples.length < 2) return { x: 0, y: 0 };

  const first = samples[0] as { x: number; y: number };
  const last = samples[samples.length - 1] as { x: number; y: number };
  const frames = Math.max(1, samples.length - 1);
  const clamp = (value: number): number =>
    Math.max(-INERTIA_LIMITS.maxSpeed, Math.min(INERTIA_LIMITS.maxSpeed, value));

  return { x: clamp((last.x - first.x) / frames), y: clamp((last.y - first.y) / frames) };
}
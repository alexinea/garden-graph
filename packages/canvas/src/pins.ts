/**
 * 钉住（pin）：用户把节点拖到某个位置之后，它不该被下一次重排收回布局里。
 *
 * 钉住不进 core 的布局算法——那边是纯函数、按 fixture 钉死；
 * 它是控制器叠在布局结果上的一层覆盖：id → 世界坐标。
 * 写进时量化到 4 位小数，与力导向输出同口径，存档与跨端比对都可读。
 */

import type { Layout, LayoutPoint, NodeId } from "@alexinea/garden-graph-core";

/** 钉住表：id → 归一化世界坐标。纯数据，可直接 JSON 序列化，宿主存档就存它。 */
export type PinnedPositions = Readonly<Record<NodeId, LayoutPoint>>;

/** 量化到 4 位小数；非有限数返回 null，让调用方拒收，而不是把 NaN 写进布局。 */
export function quantizePin(x: number, y: number): LayoutPoint | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [Number(x.toFixed(4)), Number(y.toFixed(4))];
}

/**
 * 把钉住坐标叠到布局上：返回新 Layout（不修改入参），只覆盖布局里存在的 id。
 * 没有可覆盖的项时原样返回，调用方可以靠 `===` 判断有没有变。
 */
export function applyPins(layout: Layout, pins: ReadonlyMap<NodeId, LayoutPoint>): Layout {
  if (pins.size === 0) return layout;
  const next: Record<NodeId, LayoutPoint> = { ...layout };
  let changed = false;
  for (const [id, point] of pins) {
    if (!(id in layout)) continue;
    next[id] = point;
    changed = true;
  }
  return changed ? next : layout;
}

/** 钉住表的纯数据快照，给 onPinsChange 与宿主存档用。 */
export function snapshotPins(pins: ReadonlyMap<NodeId, LayoutPoint>): PinnedPositions {
  const out: Record<NodeId, LayoutPoint> = {};
  for (const [id, point] of pins) out[id] = point;
  return out;
}

/** 把宿主的钉住表读回来：跳过格式不对的项，坐标量化。 */
export function readPins(input: PinnedPositions | undefined | null): Map<NodeId, LayoutPoint> {
  const out = new Map<NodeId, LayoutPoint>();
  if (!input) return out;
  for (const [id, point] of Object.entries(input)) {
    if (!Array.isArray(point)) continue;
    const quantized = quantizePin(Number(point[0]), Number(point[1]));
    if (quantized) out.set(id, quantized);
  }
  return out;
}
/**
 * 卡片装箱：把「点位置」变成「卡片位置」。
 *
 * 为什么必须单独一层：卡片的尺寸是固定的屏幕像素（要读得清），而布局坐标是固定的
 * 归一化范围（要能适配视口）——两个口径差一个量级。196×68 的卡片半对角 103.7px，
 * 按 WORLD_SCALE=300 折成 0.346 世界单位，两张卡最小中心距 0.706，而整张图直径只有
 * 1.72：直接用力导向的排斥力去撑，撑不开；用半对角线当半径进模拟，又会把图整体撑爆。
 * 详见 docs/decisions.md D11。
 *
 * 做法与《世界拼图》的 cardLayout() 一致，分四步：
 * 1. 沿用基础布局的拓扑形状，按卡片面积反推目标地盘（sqrt(area/aspect)），等比放大；
 * 2. 若干轮 AABB 分离，每轮带一点弱回锚，防止拓扑被推歪；
 * 3. 再跑一段纯分离，直到没有任何一对重叠；
 * 4. 坐标量化到 1e-4，跨语言可逐点比对。
 *
 * 纯函数、无 DOM、与宿主无关，所以 C# 侧可以照抄同一份算法。
 */

import { radiusPx } from "./force.js";
import type { GraphNode, Layout, LayoutPoint, NodeId } from "../types.js";

export const CARD_PACK_DEFAULTS = {
  /** 卡片之间的最小间隙，屏幕 px。 */
  gap: 30,
  /** 目标宽高比。宿主一般传视口比例，这里给一个横向偏宽的默认值。 */
  aspect: 1.6,
  /** 地盘膨胀系数：卡片外框面积之和 × 它 = 需要的地盘。 */
  areaFactor: 1.45,
  /** 带弱回锚的分离轮数。 */
  iterations: 200,
  /** 节点多时降到这个轮数。 */
  iterationsLarge: 140,
  largeThreshold: 80,
  /** 收尾纯分离的最大轮数；没有重叠时会提前退出。 */
  settleIterations: 420,
  /** 每轮回锚强度。太大会把分离顶回去，太小拓扑会被推歪。 */
  anchor: 0.008,
  /** 每次分离的推进比例（两侧各推一半，合计 1.04 倍重叠量）。 */
  push: 0.52,
  worldScale: 300,
} as const;

export interface CardPackOptions {
  gap?: number;
  aspect?: number;
  areaFactor?: number;
  iterations?: number;
  settleIterations?: number;
  anchor?: number;
  push?: number;
  worldScale?: number;
}

interface PackItem {
  id: NodeId;
  x: number;
  y: number;
  /** 回锚目标：放大之后的原始位置。 */
  ax: number;
  ay: number;
  hw: number;
  hh: number;
}

const q4 = (value: number): number => Number(value.toFixed(4));

const num = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** 节点占位的一半，含间隙。圆节点退化成一个小方块——它也得参与分离。 */
function halfOf(node: GraphNode, worldScale: number, gapWorld: number): { hw: number; hh: number } {
  if (node.shape === "rect" && node.w && node.h) {
    return { hw: node.w / 2 / worldScale + gapWorld, hh: node.h / 2 / worldScale + gapWorld };
  }
  const radius = radiusPx(node) / worldScale + gapWorld;
  return { hw: radius, hh: radius };
}

/**
 * 把布局坐标重新排成互不重叠的卡片位置。
 *
 * `layout` 是任意布局（力导向 / 星座 / 列阵）的输出，`nodes` 需带上 `shape` 与 `w/h`。
 * 图里没有矩形节点时原样返回——这一步不该改变圆点图的任何坐标。
 */
export function cardPack(
  layout: Layout,
  nodes: readonly GraphNode[],
  options: CardPackOptions = {},
): Layout {
  const cards = nodes.filter((node) => node.shape === "rect" && node.w && node.h);
  if (cards.length === 0) return layout;

  const worldScale = num(options.worldScale, CARD_PACK_DEFAULTS.worldScale);
  const gap = num(options.gap, CARD_PACK_DEFAULTS.gap);
  const gapWorld = gap / worldScale;
  const aspect = Math.min(2.1, Math.max(0.75, num(options.aspect, CARD_PACK_DEFAULTS.aspect)));
  const areaFactor = num(options.areaFactor, CARD_PACK_DEFAULTS.areaFactor);
  const anchor = num(options.anchor, CARD_PACK_DEFAULTS.anchor);
  const push = num(options.push, CARD_PACK_DEFAULTS.push);
  const settle = num(options.settleIterations, CARD_PACK_DEFAULTS.settleIterations);
  const iterations = num(
    options.iterations,
    nodes.length > CARD_PACK_DEFAULTS.largeThreshold
      ? CARD_PACK_DEFAULTS.iterationsLarge
      : CARD_PACK_DEFAULTS.iterations,
  );

  // 顺序只由 id 决定：分离是两两配对的顺序敏感过程，输入顺序一变结果就变。
  const ordered = [...nodes]
    .filter((node) => layout[node.id])
    .sort((a, b) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));

  // 先按目标宽高比拉伸横向：力导向的拓扑是接近正圆的，直接塞进宽屏视口，
  // 最后一定是"高度先撞边"，卡片被缩到看不清。插件里这一步叫 forceAspect。
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of ordered) {
    const point = layout[node.id] as LayoutPoint;
    const x = point[0] * aspect;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (point[1] < minY) minY = point[1];
    if (point[1] > maxY) maxY = point[1];
  }
  if (!Number.isFinite(minX)) return layout;

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const span = Math.max(1e-6, maxX - minX, maxY - minY);

  // 目标地盘：卡片面积之和 × 膨胀系数，按宽高比反推边长。
  let area = 0;
  for (const node of ordered) {
    const { hw, hh } = halfOf(node, worldScale, gapWorld);
    area += 2 * hw * 2 * hh * areaFactor;
  }
  const targetH = Math.sqrt(area / aspect);
  const scale = Math.max(targetH * aspect, targetH);

  const items: PackItem[] = ordered.map((node) => {
    const point = layout[node.id] as LayoutPoint;
    const { hw, hh } = halfOf(node, worldScale, gapWorld);
    const x = ((point[0] * aspect - centerX) / span) * scale;
    const y = ((point[1] - centerY) / span) * scale;
    return { id: node.id, x, y, ax: x, ay: y, hw, hh };
  });

  // 一轮分离：返回是否真的动过。
  const separate = (): boolean => {
    let moved = false;
    for (let i = 0; i < items.length; i += 1) {
      const a = items[i] as PackItem;
      for (let j = i + 1; j < items.length; j += 1) {
        const b = items[j] as PackItem;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minX2 = a.hw + b.hw;
        const minY2 = a.hh + b.hh;
        if (Math.abs(dx) >= minX2 || Math.abs(dy) >= minY2) continue;
        moved = true;
        const overlapX = minX2 - Math.abs(dx);
        const overlapY = minY2 - Math.abs(dy);
        // 沿穿透较浅的轴推开，位移最小、形状保持得最好。
        if (overlapX < overlapY) {
          const shift = (dx >= 0 ? 1 : -1) * overlapX * push;
          a.x -= shift;
          b.x += shift;
        } else {
          const shift = (dy >= 0 ? 1 : -1) * overlapY * push;
          a.y -= shift;
          b.y += shift;
        }
      }
    }
    return moved;
  };

  for (let it = 0; it < iterations; it += 1) {
    separate();
    // 极弱的回锚：纯分离会把整张图推成一团面，拓扑就没了。
    for (const item of items) {
      item.x += (item.ax - item.x) * anchor;
      item.y += (item.ay - item.y) * anchor;
    }
  }

  // 回锚会让少量卡片重新叠上，收尾这一段只做分离，保证最终没有压边。
  for (let it = 0; it < settle; it += 1) {
    if (!separate()) break;
  }

  const packed: Record<NodeId, LayoutPoint> = {};
  for (const item of items) packed[item.id] = [q4(item.x), q4(item.y)];
  // 没有坐标的节点（理论上不会有）保持原样，别凭空丢点。
  for (const node of nodes) {
    if (!packed[node.id] && layout[node.id]) packed[node.id] = layout[node.id] as LayoutPoint;
  }
  return packed;
}

/** 卡片之间的重叠对数。验收判据用它，避免"看着没叠"这种主观判断。 */
export function cardOverlaps(
  layout: Layout,
  nodes: readonly GraphNode[],
  options: CardPackOptions = {},
): number {
  const worldScale = num(options.worldScale, CARD_PACK_DEFAULTS.worldScale);
  const gapWorld = 0; // 判据不含间隙：边界相接不算重叠。
  const items = nodes
    .filter((node) => node.shape === "rect" && node.w && node.h && layout[node.id])
    .map((node) => {
      const point = layout[node.id] as LayoutPoint;
      const half = halfOf(node, worldScale, gapWorld);
      return { x: point[0], y: point[1], hw: half.hw, hh: half.hh };
    });

  let overlaps = 0;
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i] as { x: number; y: number; hw: number; hh: number };
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j] as { x: number; y: number; hw: number; hh: number };
      if (Math.abs(b.x - a.x) < a.hw + b.hw && Math.abs(b.y - a.y) < a.hh + b.hh) overlaps += 1;
    }
  }
  return overlaps;
}
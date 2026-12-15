import { compareIds } from "../graph.js";
import type { NormalizedEdge } from "../graph.js";
import type { GraphNode, Layout, NodeId } from "../types.js";

/** 归一化坐标与像素的换算基准：世界 ±1 对应 ±300px。 */
export const WORLD_SCALE = 300;

/** 与《世界拼图》`Core.FORCE_DEFAULTS` 一致。 */
export const FORCE_DEFAULTS = {
  repel: 0.0016,
  link: 0.28,
  linkK: 0.32,
  center: 0.018,
} as const;

/** 参数钳制区间，来自插件的 clamp 调用，超出范围会被静默拉回。 */
export const FORCE_LIMITS = {
  repel: [0.0006, 0.006] as const,
  link: [0.14, 0.46] as const,
  linkK: [0.04, 0.7] as const,
  center: [0.004, 0.08] as const,
};

/** 节点数超过 300 时自动降 tick，保持大图首屏时间可接受。 */
export const FORCE_TICK_BUDGET = { standard: 760, large: 380, largeThreshold: 300 } as const;

export interface ForceOptions {
  repel?: number;
  link?: number;
  linkK?: number;
  center?: number;
  ticks?: number;
}

interface SimItem {
  id: NodeId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  r: number;
}

/** 节点屏幕半径（px）。度 0 的独立节点用小圆点。 */
export function radiusPx(node: Pick<GraphNode, "degree">): number {
  const degree = Number(node.degree) || 0;
  return degree ? 4.6 + Math.sqrt(degree) * 2.6 : 3.6;
}

/** 节点世界半径。布局全部在世界坐标里做，渲染时再乘画布缩放。 */
export function radiusWorld(node: Pick<GraphNode, "degree">): number {
  return radiusPx(node) / WORLD_SCALE;
}

function clampNumber(value: unknown, lo: number, hi: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * 确定性力导向布局：斥力撑开、骨架弹簧收紧、向心力防散、碰撞防叠。
 * 返回归一化坐标（约 ±0.86），度 0 节点固定在外环 1.06，保留「独立星域」语义。
 *
 * 与插件实现的两处刻意差异，都写在 spec/layout.md：
 * 1. 用 Math.sqrt 代替 Math.hypot（各运行时 hypot 末位不一致，且 sqrt 更快）；
 * 2. 输出前统一 toFixed(4) 量化，跨语言比对时容差取 1e-4 即可。
 */
export function forceLayout(
  nodes: readonly GraphNode[],
  edges: readonly NormalizedEdge[],
  options: ForceOptions = {},
  seed = 0,
): Layout {
  const repel = clampNumber(options.repel, FORCE_LIMITS.repel[0], FORCE_LIMITS.repel[1], FORCE_DEFAULTS.repel);
  const link = clampNumber(options.link, FORCE_LIMITS.link[0], FORCE_LIMITS.link[1], FORCE_DEFAULTS.link);
  const linkK = clampNumber(options.linkK, FORCE_LIMITS.linkK[0], FORCE_LIMITS.linkK[1], FORCE_DEFAULTS.linkK);
  const center = clampNumber(options.center, FORCE_LIMITS.center[0], FORCE_LIMITS.center[1], FORCE_DEFAULTS.center);
  const ticks =
    options.ticks ||
    (nodes.length > FORCE_TICK_BUDGET.largeThreshold ? FORCE_TICK_BUDGET.large : FORCE_TICK_BUDGET.standard);

  const connected: GraphNode[] = [];
  const isolated: GraphNode[] = [];
  for (const node of nodes) {
    if ((Number(node.degree) || 0) > 0) connected.push(node);
    else isolated.push(node);
  }
  // 初始化螺旋按数组下标铺开，所以顺序必须只由 id 决定：
  // 同一张图换 JSON 键序不该换布局，跨语言移植也才好逐点对齐。
  connected.sort((a, b) => compareIds(String(a.id), String(b.id)));
  isolated.sort((a, b) => compareIds(String(a.id), String(b.id)));

  const sim: SimItem[] = [];
  const byId = new Map<NodeId, SimItem>();
  const count = Math.max(1, connected.length);

  connected.forEach((node, i) => {
    const angle = i * 2.39996 + (Number(seed) || 0) * 0.9;
    const radius = Math.sqrt((i + 1) / count) * 0.82;
    const item: SimItem = {
      id: node.id,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
      fx: 0,
      fy: 0,
      r: radiusWorld(node),
    };
    byId.set(item.id, item);
    sim.push(item);
  });

  // 预解析边端点，避免在 760 次 tick 里反复查 Map。
  const springs: Array<{ a: SimItem; b: SimItem; structural: boolean }> = [];
  for (const edge of edges) {
    const a = byId.get(edge.source);
    const b = byId.get(edge.target);
    if (a && b) springs.push({ a, b, structural: edge.kind === "skeleton" });
  }
  // 浮点加法不满足结合律，边的累加顺序会改变末位；760 次混沌迭代足以把末位差放大成可见差异。
  // 所以弹簧顺序也钉死成端点对排序，和输入顺序无关。
  springs.sort((p, q) => {
    const pLow = compareIds(String(p.a.id), String(p.b.id)) <= 0 ? `${p.a.id}>${p.b.id}` : `${p.b.id}>${p.a.id}`;
    const qLow = compareIds(String(q.a.id), String(q.b.id)) <= 0 ? `${q.a.id}>${q.b.id}` : `${q.b.id}>${q.a.id}`;
    return compareIds(`${pLow}:${p.structural}`, `${qLow}:${q.structural}`);
  });

  let alpha = 0.95;
  for (let tick = 0; tick < ticks; tick += 1) {
    for (const item of sim) {
      item.fx = 0;
      item.fy = 0;
    }

    for (let i = 0; i < sim.length; i += 1) {
      const a = sim[i] as SimItem;
      for (let j = i + 1; j < sim.length; j += 1) {
        const b = sim[j] as SimItem;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-8) {
          dx = (i - j) * 1e-3;
          dy = 1e-3;
          d2 = 1e-6;
        }
        const d = Math.sqrt(d2);
        const force = (repel * alpha) / (d2 + 0.0006);
        const ux = dx / d;
        const uy = dy / d;
        a.fx -= ux * force;
        a.fy -= uy * force;
        b.fx += ux * force;
        b.fy += uy * force;

        const minD = a.r + b.r + 0.014;
        if (d < minD) {
          const push = (minD - d) * 0.18 * alpha;
          a.fx -= ux * push;
          a.fy -= uy * push;
          b.fx += ux * push;
          b.fy += uy * push;
        }
      }
    }

    for (const { a, b, structural } of springs) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy));
      const ideal = link * (structural ? 0.62 : 1);
      const spring = linkK * (d - ideal) * alpha;
      const ux = dx / d;
      const uy = dy / d;
      a.fx += ux * spring;
      a.fy += uy * spring;
      b.fx -= ux * spring;
      b.fy -= uy * spring;
    }

    for (const item of sim) {
      item.fx -= item.x * center * alpha;
      item.fy -= item.y * center * alpha;
      item.vx = (item.vx + item.fx) * 0.86;
      item.vy = (item.vy + item.fy) * 0.86;
      item.x += item.vx;
      item.y += item.vy;
    }

    alpha *= 0.982;
  }

  const layout: Record<NodeId, readonly [number, number]> = {};

  if (sim.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const item of sim) {
      if (item.x < minX) minX = item.x;
      if (item.x > maxX) maxX = item.x;
      if (item.y < minY) minY = item.y;
      if (item.y > maxY) maxY = item.y;
    }
    const half = Math.max((maxX - minX) / 2, (maxY - minY) / 2, 0.01);
    const k = 0.86 / half;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    for (const item of sim) {
      layout[item.id] = [Number(((item.x - cx) * k).toFixed(4)), Number(((item.y - cy) * k).toFixed(4))];
    }
  }

  isolated.forEach((node, i) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * (i + 0.5)) / Math.max(1, isolated.length);
    layout[node.id] = [
      Number((Math.cos(angle) * 1.06).toFixed(4)),
      Number((Math.sin(angle) * 1.06).toFixed(4)),
    ];
  });

  return layout;
}
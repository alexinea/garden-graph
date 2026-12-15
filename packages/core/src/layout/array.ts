/**
 * 列阵布局：把节点排成"书架"，按类型分组、组内按度数从高到低。
 *
 * 它不是好看的图，而是**可数的图**——力导向和星座适合看关系，列阵适合看总量：
 * 同一类有多少个、哪些是同度数的邻居，一眼能数出来。三种模式各自回答不同问题，
 * 所以布局也要是三种，而不是同一个布局换配色。
 */

import { compareIds } from "../graph.js";
import type { GraphNode, Layout, LayoutPoint, NodeId } from "../types.js";

/** 布局坐标的目标半幅，与力导向归一化后的 ±0.86 一致，三种模式可以共用一套 fit。 */
export const ARRAY_HALF_EXTENT = 0.86;

export const ARRAY_DEFAULTS = {
  /** 网格宽高比，用来推默认列数。 */
  aspect: 1.6,
  gapX: 0.2,
  gapY: 0.16,
  /** 组与组之间空出几行。 */
  groupGapRows: 1,
} as const;

export interface ArrayLayoutOptions {
  columns?: number;
  gapX?: number;
  gapY?: number;
  groupGapRows?: number;
  /** 分组键，默认 `node.type`；宿主可换成任意维度（国家、状态……）。 */
  group?: (node: GraphNode) => string;
  /** 组内排序，默认度数降序 + id 升序。 */
  order?: (a: GraphNode, b: GraphNode) => number;
}

const q4 = (value: number): number => Number(value.toFixed(4));

const defaultOrder = (a: GraphNode, b: GraphNode): number =>
  (Number(b.degree) || 0) - (Number(a.degree) || 0) || compareIds(String(a.id), String(b.id));

/**
 * 确定性列阵：同样的输入永远给同样的坐标，且与输入顺序无关
 * （分组键排序、组内排序都显式指定了比较器）。
 */
export function arrayLayout(nodes: readonly GraphNode[], options: ArrayLayoutOptions = {}): Layout {
  const gapX = options.gapX ?? ARRAY_DEFAULTS.gapX;
  const gapY = options.gapY ?? ARRAY_DEFAULTS.gapY;
  const groupGapRows = options.groupGapRows ?? ARRAY_DEFAULTS.groupGapRows;
  const groupKey = options.group ?? ((node: GraphNode) => node.type ?? "");
  const order = options.order ?? defaultOrder;

  const groups = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const key = groupKey(node) ?? "";
    const list = groups.get(key);
    if (list) list.push(node);
    else groups.set(key, [node]);
  }

  const total = nodes.length || 1;
  const columns = Math.max(
    1,
    Math.min(options.columns ?? Math.ceil(Math.sqrt(total * ARRAY_DEFAULTS.aspect)), total),
  );

  // 先算每个节点落在第几行第几列；组之间隔开 groupGapRows 行。
  const cells: { node: GraphNode; column: number; row: number }[] = [];
  let rowOffset = 0;

  for (const key of [...groups.keys()].sort(compareIds)) {
    const list = groups.get(key) as GraphNode[];
    list.sort(order);
    list.forEach((node, index) => {
      cells.push({ node, column: index % columns, row: rowOffset + Math.floor(index / columns) });
    });
    rowOffset += Math.ceil(list.length / columns) + groupGapRows;
  }

  const rowCounts = new Map<number, number>();
  for (const cell of cells) {
    rowCounts.set(cell.row, (rowCounts.get(cell.row) ?? 0) + 1);
  }

  // 每一行自己居中：最后一列不满时不留半截空位，视觉上才是"一列一列的数"。
  const raw = cells.map((cell) => {
    const count = rowCounts.get(cell.row) ?? 1;
    return {
      id: cell.node.id,
      x: (cell.column - (count - 1) / 2) * gapX,
      y: cell.row * gapY,
    };
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of raw) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const halfWidth = (maxX - minX) / 2;
  const halfHeight = (maxY - minY) / 2;
  const halfExtent = Math.max(halfWidth, halfHeight);
  const scale = halfExtent > 1e-9 ? ARRAY_HALF_EXTENT / halfExtent : 1;

  const layout: Record<NodeId, LayoutPoint> = {};
  for (const point of raw) {
    layout[point.id] = [q4((point.x - centerX) * scale), q4((point.y - centerY) * scale)];
  }

  return layout;
}
/**
 * 场景：把「规范化图 + 布局」压成渲染器要的最小结构。
 * 与 DOM 无关，纯数据，方便测试与将来给 C# 侧做镜像。
 */

import { radiusPx } from "@alexinea/garden-graph-core";
import type { EdgeKind, Layout, NodeId, NodeShape, NormalizedGraph } from "@alexinea/garden-graph-core";

export interface SceneNode {
  id: NodeId;
  /** 世界坐标，渲染时乘相机。 */
  x: number;
  y: number;
  type?: string;
  label?: string;
  degree: number;
  /** 屏幕半径（px），已按度算好，不再随缩放二次计算。圆节点的视觉半径。 */
  radius: number;
  /** 形状。缺省圆——老宿主的场景对象里没有这两个字段。 */
  shape?: NodeShape;
  /** 卡片宽高（屏幕 px 口径），仅 rect 有值。 */
  w?: number;
  h?: number;
}

export interface SceneEdge {
  source: NodeId;
  target: NodeId;
  kind: EdgeKind;
}

export interface Scene {
  nodes: SceneNode[];
  edges: SceneEdge[];
  byId: Map<NodeId, SceneNode>;
  neighbors: Map<NodeId, Set<NodeId>>;
}

export function buildScene(graph: NormalizedGraph, layout: Layout): Scene {
  const nodes: SceneNode[] = [];
  const byId = new Map<NodeId, SceneNode>();

  for (const node of graph.nodes) {
    const point = layout[node.id];
    if (!point) continue;
    const item: SceneNode = {
      id: node.id,
      x: point[0],
      y: point[1],
      type: node.type,
      label: node.label ?? node.id,
      degree: node.degree,
      radius: radiusPx(node),
      ...(node.shape === "rect" && node.w && node.h
        ? { shape: node.shape, w: node.w, h: node.h }
        : {}),
    };
    nodes.push(item);
    byId.set(item.id, item);
  }

  const edges: SceneEdge[] = [];
  for (const edge of graph.edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    edges.push({ source: edge.source, target: edge.target, kind: edge.kind });
  }

  return { nodes, edges, byId, neighbors: graph.neighbors as Map<NodeId, Set<NodeId>> };
}

/** 当前 hover / focus 的一度邻域（含自己）。都没有时返回 null，表示"全亮"。 */
export function activeSet(scene: Scene, hoverId?: NodeId | null, focusId?: NodeId | null): Set<NodeId> | null {
  const id = hoverId ?? focusId;
  if (!id) return null;
  const set = new Set<NodeId>([id]);
  for (const neighbor of scene.neighbors.get(id) ?? []) set.add(neighbor);
  return set;
}
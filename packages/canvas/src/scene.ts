/**
 * 场景：把「规范化图 + 布局」压成渲染器要的最小结构。
 * 与 DOM 无关，纯数据，方便测试与将来给 C# 侧做镜像。
 *
 * 边的端点在这里就定下来（D12）：五端各算一遍"中心连线与卡片边框求交"，
 * 必然有端算错，而错的表现只是"线差几个像素"，极难发现。放在这里还有一个
 * 好处——`buildScene` 本来就每次布局后重跑，缓存失效问题天然不存在。
 */

import { WORLD_SCALE, radiusPx, rectPort } from "@alexinea/garden-graph-core";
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
  /** 世界坐标下的端点：圆节点是圆心，卡片是边框交点。 */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 端点是否落在卡片边框上（渲染时补一个小圆环）。 */
  port1: boolean;
  port2: boolean;
}

export interface Scene {
  nodes: SceneNode[];
  edges: SceneEdge[];
  byId: Map<NodeId, SceneNode>;
  neighbors: Map<NodeId, Set<NodeId>>;
}

/** 卡片的半宽半高，世界单位。圆节点返回 null。 */
export function nodeHalf(node: SceneNode): { hw: number; hh: number } | null {
  if (node.shape !== "rect" || !node.w || !node.h) return null;
  return { hw: node.w / 2 / WORLD_SCALE, hh: node.h / 2 / WORLD_SCALE };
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
    const a = byId.get(edge.source);
    const b = byId.get(edge.target);
    if (!a || !b) continue;

    // 每端朝对方中心射一条射线，交点落在自己的边框上——只有一端是卡片时也只收那一端。
    const halfA = nodeHalf(a);
    const halfB = nodeHalf(b);
    const from = halfA
      ? rectPort({ x: a.x, y: a.y }, { x: b.x, y: b.y }, halfA.hw, halfA.hh)
      : { x: a.x, y: a.y };
    const to = halfB
      ? rectPort({ x: b.x, y: b.y }, { x: a.x, y: a.y }, halfB.hw, halfB.hh)
      : { x: b.x, y: b.y };

    edges.push({
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      port1: halfA !== null,
      port2: halfB !== null,
    });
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
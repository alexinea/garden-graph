import { fnv1a } from "./hash.js";
import { cardSize, isCardShape } from "./shapes.js";
import type { ShapeOptions } from "./shapes.js";
import type { EdgeKind, GraphNode, LooseEdge, LooseEdgeInput, LooseGraph, NodeId } from "./types.js";

export interface NormalizeOptions {
  /**
   * 形状解析规则。省略时整张图都是圆——不传这个参数，输出与旧版本逐字段一致。
   */
  shapes?: ShapeOptions;
}

export interface NormalizedEdge {
  source: NodeId;
  target: NodeId;
  kind: EdgeKind;
}

export interface NormalizedNode extends GraphNode {
  degree: number;
}

export interface NormalizedGraph {
  nodes: NormalizedNode[];
  edges: NormalizedEdge[];
  byId: Map<NodeId, NormalizedNode>;
  neighbors: Map<NodeId, Set<NodeId>>;
  /** 结构签名：节点集合 + 边集合的稳定摘要，用于判断能否复用坐标。 */
  signature: string;
  /** 指向不存在节点、或两端相同而被丢弃的边数。 */
  droppedEdges: number;
}

// 宿主可能用 `from` / `to` 或 `layer: "structural"`；
// 这里统一成 `source` / `target` / `kind`，指向不存在节点的边被丢弃并计数。

function edgeEnds(edge: LooseEdgeInput): { source?: NodeId; target?: NodeId } {
  if (Array.isArray(edge)) return { source: edge[0], target: edge[1] };
  const loose = edge as LooseEdge;
  return { source: loose.source ?? loose.from, target: loose.target ?? loose.to };
}

function edgeKind(edge: LooseEdgeInput): EdgeKind {
  if (Array.isArray(edge)) return edge[2] === "skeleton" ? "skeleton" : "attachment";
  const loose = edge as LooseEdge;
  if (loose.kind === "skeleton" || loose.kind === "attachment") return loose.kind;
  if (loose.layer === "structural") return "skeleton";
  return "attachment";
}

/** 纯代码单元比较。不用 localeCompare，避免布局结果随系统区域设置漂移。 */
export function compareIds(a: NodeId, b: NodeId): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function normalizeGraph(input: LooseGraph, options: NormalizeOptions = {}): NormalizedGraph {
  const nodes: NormalizedNode[] = [];
  const byId = new Map<NodeId, NormalizedNode>();
  const shapes = options.shapes;

  for (const node of input.nodes) {
    const id = String(node.id);
    if (byId.has(id)) continue;
    const normalized: NormalizedNode = { ...node, id, degree: 0 };
    // 只有真的要画卡片时才写 shape/w/h：圆节点保持原样，
    // 这样默认路径的归一化结果与引入形状之前逐字段相同。
    // 节点自己写了 `shape: "rect"` 也算数，不需要额外传 options。
    if (isCardShape(node, shapes ?? {})) {
      const size = cardSize(node.type, shapes ?? {});
      normalized.shape = "rect";
      normalized.w = size.w;
      normalized.h = size.h;
    }
    byId.set(id, normalized);
    nodes.push(normalized);
  }

  const edges: NormalizedEdge[] = [];
  let droppedEdges = 0;
  const neighbors = new Map<NodeId, Set<NodeId>>(nodes.map((n) => [n.id, new Set<NodeId>()]));

  for (const edge of input.edges ?? input.links ?? []) {
    const { source, target } = edgeEnds(edge);
    if (source === undefined || target === undefined) {
      droppedEdges += 1;
      continue;
    }
    const from = String(source);
    const to = String(target);
    if (from === to) continue;
    const a = byId.get(from);
    const b = byId.get(to);
    if (!a || !b) continue;

    a.degree += 1;
    b.degree += 1;
    neighbors.get(from)?.add(to);
    neighbors.get(to)?.add(from);
    edges.push({ source: from, target: to, kind: edgeKind(edge) });
  }

  return { nodes, edges, byId, neighbors, signature: structuralSignature(nodes, edges), droppedEdges };
}

/**
 * 结构签名 = 节点(id:type) + 边(小端>大端:kind)，各自排序后拼成一行再取 FNV-1a。
 * 只关心"结构"，不关心坐标、标题、路径——标题改字不该触发重排。
 */
export function structuralSignature(
  nodes: readonly GraphNode[],
  edges: readonly NormalizedEdge[],
): string {
  const nodeLines = nodes
    .map((n) => `${n.id}:${n.type ?? ""}`)
    .sort(compareIds);
  const edgeLines = edges
    .map((e) => (compareIds(e.source, e.target) <= 0 ? `${e.source}>${e.target}:${e.kind}` : `${e.target}>${e.source}:${e.kind}`))
    .sort(compareIds);
  return fnv1a(`${nodeLines.join(",")}|${edgeLines.join(",")}`);
}

/** 一度邻域（不含自己）。 */
export function neighborhood(graph: NormalizedGraph, id: NodeId): Set<NodeId> {
  return new Set(graph.neighbors.get(id) ?? []);
}
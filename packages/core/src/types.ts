/**
 * 公共类型。core 只认识图本身，不认识任何宿主概念。
 */

export type NodeId = string;

/** skeleton 常画；attachment 随缩放淡出，弹簧也更软。 */
export type EdgeKind = "skeleton" | "attachment";

/** 节点形状。缺省 `circle`——不写形状的图与旧版本渲染完全一致。 */
export type NodeShape = "circle" | "rect";

/** 卡片尺寸，屏幕像素。与 radiusPx 同口径。 */
export interface ShapeSize {
  w: number;
  h: number;
}

export interface GraphNode {
  id: NodeId;
  /** 用于着色与分组的自由类型，如 "person" | "event" | "keyword"。 */
  type?: string;
  label?: string;
  /** 度数，缺省时由 normalizeGraph 补齐。 */
  degree?: number;
  /** 归一化布局坐标，由布局算法回填。 */
  x?: number;
  y?: number;
  /**
   * 画成圆形还是矩形卡片。缺省按 `ShapeOptions.card` 判定，都没有就是圆。
   * 形状决定节点的占位，所以它进图数据而不是渲染参数。
   */
  shape?: NodeShape;
  /** 卡片宽高（屏幕像素）。由 normalizeGraph 按类型尺寸表回填，宿主不必手写。 */
  w?: number;
  h?: number;
  /** 宿主自定义载荷，core 不解释其内容。 */
  data?: Record<string, unknown>;
}

export interface GraphEdge {
  source: NodeId;
  target: NodeId;
  kind?: EdgeKind;
  data?: Record<string, unknown>;
}

export interface GraphData {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
}

/** 归一化坐标，值域约 ±0.86（独立节点在外环 1.03–1.06）。 */
export type LayoutPoint = readonly [x: number, y: number];

/** 布局结果：id → 坐标。逐个节点独立，方便存档与跨语言比对。 */
export type Layout = Readonly<Record<NodeId, LayoutPoint>>;

/**
 * 宽松的边输入：除了 garden-graph 自己的 `source` / `target`，
 * 也接受《世界拼图》graph.json 里的 `from` / `to` 与 `layer`。
 */
export interface LooseEdge {
  source?: NodeId;
  target?: NodeId;
  from?: NodeId;
  to?: NodeId;
  kind?: EdgeKind;
  layer?: "structural" | "attachment" | string;
  data?: Record<string, unknown>;
}

/** 三元组写法，写测试数据时比对象省事：`[source, target, kind?]`。 */
export type EdgeTuple = readonly [source: NodeId, target: NodeId, kind?: EdgeKind];

export type LooseEdgeInput = LooseEdge | EdgeTuple;

export interface LooseGraph {
  nodes: readonly GraphNode[];
  edges?: readonly LooseEdgeInput[] | undefined;
  /** 别名：有些宿主把边叫 links。 */
  links?: readonly LooseEdgeInput[] | undefined;
}
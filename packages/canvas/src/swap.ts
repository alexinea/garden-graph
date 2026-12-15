/**
 * 换图：把「换一张图」拆成纯计算，DOM 只负责应用结果。
 *
 * 这样三种入口——初始挂载、`setMode`、`setGraph`——共用一条收敛路径：
 * 规范化 → 算布局 → 建场景 → 把仍然存在的焦点与选中带过去。
 * 纯函数的好处是「换图后谁该被清掉」这种规则可以在 Node 里直接测。
 */

import { normalizeGraph } from "@alexinea/garden-graph-core";
import type {
  CardPackOptions,
  Layout,
  LooseGraph,
  NodeId,
  NormalizedGraph,
  ShapeOptions,
} from "@alexinea/garden-graph-core";
import { layoutForGraph } from "./modes.js";
import type { GraphMode } from "./modes.js";
import { buildScene } from "./scene.js";
import type { Scene } from "./scene.js";

export interface SwapInput {
  /** 宿主已算好布局就传进来，省一次重算。 */
  layout?: Layout;
  mode: GraphMode;
  seed?: number;
  constellationRings?: Readonly<Record<string, number>>;
  /** 形状规则：哪些节点画成卡片、卡片多大。省略则整张图都是圆。 */
  shapes?: ShapeOptions;
  /** 卡片装箱参数；`false` 关掉装箱（卡片会重叠，只在调试时用）。 */
  card?: CardPackOptions | false | undefined;
  /** 换图前的焦点与选中，用来判断哪些还能留下。 */
  focusId?: NodeId | null;
  selectedId?: NodeId | null;
}

export interface SwapResult {
  graph: NormalizedGraph;
  layout: Layout;
  scene: Scene;
  focusId: NodeId | null;
  selectedId: NodeId | null;
}

function planOn(graph: NormalizedGraph, input: SwapInput): SwapResult {
  const layout =
    input.layout ??
    layoutForGraph(graph, input.mode, {
      seed: input.seed,
      constellationRings: input.constellationRings,
      card: input.card,
    });
  const scene = buildScene(graph, layout);

  return {
    graph,
    layout,
    scene,
    focusId: keepIfPresent(scene, input.focusId),
    selectedId: keepIfPresent(scene, input.selectedId),
  };
}

/** 换一张图的计算结果。`graph` 是宽松输入，形状不对也能进来。 */
export function planSwap(graph: LooseGraph, input: SwapInput): SwapResult {
  return planOn(normalizeGraph(graph, input.shapes ? { shapes: input.shapes } : {}), input);
}

/**
 * 同一张图换布局的计算结果。避免为切模式再规范化一遍——
 * 节点与边没变，变的只是坐标。
 */
export function planSwapOn(graph: NormalizedGraph, input: SwapInput): SwapResult {
  return planOn(graph, input);
}

function keepIfPresent(scene: Scene, id: NodeId | null | undefined): NodeId | null {
  if (!id) return null;
  return scene.byId.has(id) ? id : null;
}
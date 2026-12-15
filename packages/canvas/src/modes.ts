/**
 * 布局模式与模式分派。
 *
 * 三种布局各自回答一个问题：关系结构（force）、类型分布（constellation）、
 * 总量清点（array）。分派放在独立模块里，是因为「初始挂载」「切模式」「换图」
 * 三条路径都必须落到同一份计算上，否则同一张图会因为入口不同而算出不同坐标。
 *
 * 卡片模式不是第四种布局，而是**叠在任意布局之上的一层**：先按原模式算出拓扑，
 * 再按卡片尺寸装箱（D11）。所以切布局模式时卡片图也跟着换形状，而不是退回点图。
 */

import { arrayLayout, assignLayout, cardPack, forceLayout } from "@alexinea/garden-graph-core";
import type { CardPackOptions, Layout, NormalizedGraph } from "@alexinea/garden-graph-core";

export type GraphMode = "force" | "constellation" | "array";

export interface LayoutOptions {
  /** 力导向的随机种子。同一个种子 + 同一张图 = 同一份坐标。 */
  seed?: number;
  /**
   * 星座模式的类型环半径。默认用 core 里那套《世界拼图》词汇
   * （event/organization/person/keyword），别的词汇表必须自己传，
   * 否则所有类型都会落到兜底环 0.7 上，挤成一根项链。
   */
  constellationRings?: Readonly<Record<string, number>>;
  /**
   * 卡片装箱参数。图里有卡片节点时才会生效；传 `false` 明确关掉装箱
   * （坐标直接来自基础布局，卡片会重叠，只在调试时有用）。
   */
  card?: CardPackOptions | false | undefined;
}

/** 图里有没有卡片节点。有就必须装箱，否则一百多张卡会叠成一坨。 */
function hasCards(graph: NormalizedGraph): boolean {
  return graph.nodes.some((node) => node.shape === "rect" && node.w && node.h);
}

export function layoutForGraph(
  graph: NormalizedGraph,
  mode: GraphMode,
  options: LayoutOptions = {},
): Layout {
  let base: Layout;

  if (mode === "constellation") {
    base = assignLayout(graph.nodes, options.constellationRings ? { rings: options.constellationRings } : {});
  } else if (mode === "array") {
    base = arrayLayout(graph.nodes);
  } else {
    base = forceLayout(graph.nodes, graph.edges, {}, options.seed ?? 0);
  }

  if (options.card === false || !hasCards(graph)) return base;

  // 宽高比交给宿主按视口传；没传就用 core 的默认值，保证同数据同坐标。
  return cardPack(base, graph.nodes, options.card ?? {});
}
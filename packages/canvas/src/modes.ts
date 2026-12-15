/**
 * 布局模式与模式分派。
 *
 * 三种布局各自回答一个问题：关系结构（force）、类型分布（constellation）、
 * 总量清点（array）。分派放在独立模块里，是因为「初始挂载」「切模式」「换图」
 * 三条路径都必须落到同一份计算上，否则同一张图会因为入口不同而算出不同坐标。
 */

import { arrayLayout, assignLayout, forceLayout } from "@alexinea/garden-graph-core";
import type { Layout, NormalizedGraph } from "@alexinea/garden-graph-core";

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
}

export function layoutForGraph(
  graph: NormalizedGraph,
  mode: GraphMode,
  options: LayoutOptions = {},
): Layout {
  if (mode === "constellation") {
    return assignLayout(
      graph.nodes,
      options.constellationRings ? { rings: options.constellationRings } : {},
    );
  }

  if (mode === "array") return arrayLayout(graph.nodes);

  return forceLayout(graph.nodes, graph.edges, {}, options.seed ?? 0);
}
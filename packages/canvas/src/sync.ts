/**
 * 绑定层的共用部分：把「属性变了什么」翻译成引擎命令。
 *
 * React 与 Vue 的差别只在生命周期钩子与拿 ref 的方式，真正的差异计算不该各写一份——
 * 两份实现漂移之后，同一个 props 变化会在两端产生不同的重绘行为。所以差异计算放在这里，
 * 框架绑定只负责：创建、调用 sync、销毁。
 *
 * 这个模块不认识 DOM，也不认识框架，可以在 Node 里用假 handle 测。
 */

import type { LooseGraph, NodeId } from "@alexinea/garden-graph-core";
import type { GraphMode } from "./modes.js";
import type { GraphTheme } from "./theme.js";

/** 绑定层落到引擎上的最小命令集。`GraphHandle` 结构化满足它。 */
export interface SyncTarget {
  setGraph(graph: LooseGraph, options?: { refit?: boolean }): void;
  setMode(mode: GraphMode): void;
  setSearch(query: string): ReadonlySet<NodeId>;
  /** 老实现（M5 及以前的自定义 target）可以没有这三项，缺了就跳过对应差异。 */
  setCards?(cards: boolean): void;
  setTheme?(theme: GraphTheme | undefined): void;
  setFocus?(id: NodeId | null): void;
}

export interface SyncProps {
  graph: LooseGraph;
  mode: GraphMode;
  search?: string;
  /** 卡片态。改动会重排布局，所以要排在 graph/mode 之后、search 之前。 */
  cards?: boolean;
  /** 配色。`undefined` 表示回默认主题。 */
  theme?: GraphTheme;
  /** 受控聚焦。宿主想跟着选中项走时传它，不传就不管。 */
  focus?: NodeId | null;
}

export interface SyncResult {
  graphChanged: boolean;
  modeChanged: boolean;
  searchChanged: boolean;
  cardsChanged: boolean;
  themeChanged: boolean;
  focusChanged: boolean;
}

export interface SyncOptions {
  /**
   * 换图后是否重新适配视口。默认 `false`：用户正看着的时候换数据，
   * 视口不该跳；只有首次挂载与显式 `fit()` 才复位。
   */
  refitOnGraphChange?: boolean;
}

export interface SyncController {
  readonly current: SyncProps | null;
  sync(target: SyncTarget, next: SyncProps): SyncResult;
}

/**
 * 建一个差异计算器。`initial` 必须是创建引擎时实际用的那组 props——
 * 有了它，挂载后的第一次 sync 不会把同样的值再下发一遍。
 */
export function createSync(initial?: SyncProps, options: SyncOptions = {}): SyncController {
  let last: SyncProps | null = initial ?? null;

  return {
    get current() {
      return last;
    },

    sync(target: SyncTarget, next: SyncProps): SyncResult {
      const prev = last;
      last = next;

      const result: SyncResult = {
        graphChanged: false,
        modeChanged: false,
        searchChanged: false,
        cardsChanged: false,
        themeChanged: false,
        focusChanged: false,
      };

      // 还没有基准：说明这是第一帧，引擎已经拿着这组 props 建好了，不必再发命令。
      if (!prev) return result;

      if (prev.graph !== next.graph) {
        target.setGraph(next.graph, { refit: options.refitOnGraphChange === true });
        result.graphChanged = true;
      }

      if (prev.mode !== next.mode) {
        target.setMode(next.mode);
        result.modeChanged = true;
      }

      // 卡片要在搜索之前：换形状会重排并重建场景，命中集得在新场景上算。
      const cardsBefore = prev.cards === true;
      const cardsAfter = next.cards === true;
      if (cardsBefore !== cardsAfter) {
        target.setCards?.(cardsAfter);
        result.cardsChanged = true;
      }

      // 先换图再搜索：搜索要跑在新场景上，否则命中的是已经不存在的老节点。
      const before = prev.search ?? "";
      const after = next.search ?? "";
      if (before !== after) {
        target.setSearch(after);
        result.searchChanged = true;
      }

      // 聚焦放在最后：它要中心到新场景里存在的节点上。
      const focusBefore = prev.focus ?? null;
      const focusAfter = next.focus ?? null;
      if (focusBefore !== focusAfter) {
        target.setFocus?.(focusAfter);
        result.focusChanged = true;
      }

      // 配色不影响几何，放哪都行，摆最后省得和上面抢重绘。
      if (prev.theme !== next.theme) {
        target.setTheme?.(next.theme);
        result.themeChanged = true;
      }

      return result;
    },
  };
}
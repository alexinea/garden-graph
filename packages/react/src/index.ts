/**
 * React 绑定：一个 hook、一个组件，别无其他。
 *
 * 状态所有权归引擎：相机、惯性、选中、悬停都活在 `GraphHandle` 里，React 只提供
 * 「何时创建、何时销毁、props 变了发什么命令」。这样 StrictMode 的双调用、
 * 路由切换、数据刷新都不会把用户的观察位置打乱。
 *
 * 挂载期配置（padding、seed、searchText、constellationRings、shapes 的细节）只在创建时生效；
 * 运行期变化的 graph、mode、search、cards、theme、focus 走 `createSync` 的差异计算。
 */

import { createElement, useEffect, useRef } from "react";
import type { CSSProperties, ReactElement, RefObject } from "react";
import { createGraph, createSync } from "@alexinea/garden-graph";
import type {
  CreateGraphOptions,
  GraphHandle,
  GraphMode,
  GraphTheme,
  LooseGraph,
  NodeId,
  SyncController,
} from "@alexinea/garden-graph";

export interface GardenGraphOptions extends Omit<CreateGraphOptions, "container" | "graph" | "mode"> {
  mode?: GraphMode;
  /** 搜索词。变化时重新计算命中集；空串等于撤销高亮。 */
  search?: string;
  /**
   * 卡片态开关。给了它就由 prop 说了算（`true` 覆盖 `shapes` 为整图卡片）；
   * 不给则沿用 `shapes`，即保持挂载时的形状规则。
   */
  cards?: boolean;
  /** 配色。运行期可换，传 `undefined` 回默认主题。 */
  theme?: GraphTheme;
  /** 受控聚焦。传 `null` 表示取消聚焦；不传则引擎自己管。 */
  focus?: NodeId | null;
}

/**
 * 挂一个图谱到 `container` 上，返回引擎句柄。
 *
 * 句柄是 `null` 的时机只有两个：还没挂载、已经卸载。其余时候可以当它一直在。
 */
export function useGardenGraph(
  container: RefObject<HTMLElement | null>,
  graph: LooseGraph,
  options: GardenGraphOptions = {},
): RefObject<GraphHandle | null> {
  const handleRef = useRef<GraphHandle | null>(null);
  const syncRef = useRef<SyncController | null>(null);

  // 回调每次渲染都可能是新闭包，用 ref 兜住，免得引擎一直拿着第一帧的那个。
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const { mode = "force", search = "", cards, theme, focus, ...rest } = options;

  // 只在挂载时建一次。重建会丢掉相机与选中，那是用户能看见的损失。
  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const handle = createGraph({
      ...rest,
      // `cards` 是运行期开关，挂载时也要落到形状规则上，否则第一帧是点图、第二帧才跳。
      ...(cards === undefined ? {} : { shapes: cards ? { card: true } : undefined }),
      theme,
      container: element,
      graph,
      mode,
      onSelect: (id: NodeId | null) => latest.current.onSelect?.(id),
      onFocusChange: (id: NodeId | null) => latest.current.onFocusChange?.(id),
    });

    if (search) handle.setSearch(search);
    handleRef.current = handle;
    // 基准值必须和创建时实际用的一致，否则首帧会把同样的值再下发一遍。
    syncRef.current = createSync({ graph, mode, search, cards, theme, focus });

    return () => {
      handle.destroy();
      handleRef.current = null;
      syncRef.current = null;
    };
    // 挂载期配置不参与依赖：它们本来就不该触发重建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 数据、模式、搜索、卡片、配色、聚焦的变化都从这里出去，顺序由 createSync 保证。
  useEffect(() => {
    const handle = handleRef.current;
    const sync = syncRef.current;
    if (!handle || !sync) return;
    sync.sync(handle, { graph, mode, search, cards, theme, focus });
  }, [graph, mode, search, cards, theme, focus]);

  return handleRef;
}

export interface GardenGraphProps extends GardenGraphOptions {
  graph: LooseGraph;
  className?: string;
  style?: CSSProperties;
  /**
   * 引擎建好之后回调一次。拿到的句柄可以喂给外面的工具栏：
   * `fit()`、`setMode()`、`focusNext()` 都在它上面。
   */
  onReady?: (handle: GraphHandle) => void;
}

/**
 * 最小组件：负责画一个占满父容器的 `div`，其余交给 hook。
 * 父容器必须有确定高度，否则 `ResizeObserver` 只能量到 0。
 */
export function GardenGraph(props: GardenGraphProps): ReactElement {
  const { graph, className, style, onReady, ...options } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useGardenGraph(hostRef, graph, options);

  useEffect(() => {
    const handle = handleRef.current;
    if (handle) onReady?.(handle);
  }, [handleRef, onReady]);

  return createElement("div", {
    ref: hostRef,
    className,
    style: style ?? { width: "100%", height: "100%" },
  });
}
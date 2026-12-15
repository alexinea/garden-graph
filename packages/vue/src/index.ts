/**
 * Vue 绑定：一个 composable、一个组件。
 *
 * 与 React 版的语义完全一致——差异计算都在 `createSync` 里，这里只负责
 * Vue 的挂载时机（`onMounted` 之后才有真实 DOM）与响应式拆包（`unref`）。
 *
 * 挂载期配置（padding、seed、searchText、constellationRings）只在创建时生效；运行期变化的
 * graph、mode、search、cards、theme、focus 由 `watch` 送进 `sync`。
 */

import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  unref,
  watch,
} from "vue";
import type { PropType, Ref } from "vue";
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
}

/** 值、ref、getter 三种写法都收：组件里用 getter（`() => props.graph`），外面用 ref。 */
export type MaybeSource<T> = T | Ref<T> | (() => T);

export interface GardenGraphSource {
  graph: MaybeSource<LooseGraph>;
  mode?: MaybeSource<GraphMode>;
  /** 搜索词。变化时重新计算命中集；空串等于撤销高亮。 */
  search?: MaybeSource<string>;
  /**
   * 卡片态开关。给了它就由它说了算（`true` 覆盖 `shapes` 为整图卡片）；
   * 不给则沿用 `shapes`，即保持挂载时的形状规则。
   */
  cards?: MaybeSource<boolean | undefined>;
  /** 配色。运行期可换，传 `undefined` 回默认主题。 */
  theme?: MaybeSource<GraphTheme | undefined>;
  /** 受控聚焦。传 `null` 表示取消聚焦；不传则引擎自己管。 */
  focus?: MaybeSource<NodeId | null | undefined>;
}

function read<T>(source: MaybeSource<T> | undefined): T | undefined {
  if (source === undefined) return undefined;
  return typeof source === "function" ? (source as () => T)() : unref(source);
}

/**
 * 挂一个图谱到 `container` 上，返回引擎句柄。
 *
 * 必须在 `setup` 里调用——它依赖 `onMounted` 拿到真实元素，元素尺寸为 0 时
 * 初帧会算错，靠 `ResizeObserver` 在下一帧纠正。
 */
export function useGardenGraph(
  container: Ref<HTMLElement | null>,
  source: GardenGraphSource,
  options: GardenGraphOptions = {},
): Readonly<Ref<GraphHandle | null>> {
  const handle = shallowRef<GraphHandle | null>(null);
  let sync: SyncController | null = null;

  const modeOf = (): GraphMode => read(source.mode) ?? "force";
  const searchOf = (): string => read(source.search) ?? "";
  const cardsOf = (): boolean | undefined => read(source.cards);
  const themeOf = (): GraphTheme | undefined => read(source.theme);
  const focusOf = (): NodeId | null | undefined => read(source.focus);

  onMounted(() => {
    const element = container.value;
    if (!element) return;

    const graph = read(source.graph)!;
    const cards = cardsOf();
    const instance = createGraph({
      ...options,
      // `cards` 是运行期开关，挂载时也要落到形状规则上，否则第一帧是点图、第二帧才跳。
      ...(cards === undefined ? {} : { shapes: cards ? { card: true } : undefined }),
      theme: themeOf(),
      container: element,
      graph,
      mode: modeOf(),
    });

    const initialSearch = searchOf();
    if (initialSearch) instance.setSearch(initialSearch);

    handle.value = instance;
    // 基准值必须和创建时实际用的一致，否则首帧会把同样的值再下发一遍。
    sync = createSync({
      graph,
      mode: modeOf(),
      search: initialSearch,
      cards,
      theme: themeOf(),
      focus: focusOf(),
    });
  });

  watch(
    [() => read(source.graph), modeOf, searchOf, cardsOf, themeOf, focusOf],
    () => {
      if (!handle.value || !sync) return;
      sync.sync(handle.value, {
        graph: read(source.graph)!,
        mode: modeOf(),
        search: searchOf(),
        cards: cardsOf(),
        theme: themeOf(),
        focus: focusOf(),
      });
    },
    { flush: "post" },
  );

  onBeforeUnmount(() => {
    handle.value?.destroy();
    handle.value = null;
    sync = null;
  });

  return handle;
}

/**
 * 最小组件：画一个占满父容器的 `div`，其余交给 composable。
 * 父容器必须有确定高度，否则 `ResizeObserver` 只能量到 0。
 */
export const GardenGraph = defineComponent({
  name: "GardenGraph",
  props: {
    graph: { type: Object as PropType<LooseGraph>, required: true },
    mode: { type: String as PropType<GraphMode>, default: "force" },
    search: { type: String, default: "" },
    /** 卡片态开关；`undefined` 表示沿用 `shapes`。 */
    cards: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    theme: { type: Object as PropType<GraphTheme | undefined>, default: undefined },
    focus: { type: String as PropType<NodeId | null | undefined>, default: undefined },
    seed: { type: Number, default: undefined },
    padding: { type: Number, default: undefined },
    onSelect: {
      type: Function as PropType<(id: NodeId | null) => void>,
      default: undefined,
    },
    onFocusChange: {
      type: Function as PropType<(id: NodeId | null) => void>,
      default: undefined,
    },
    /** 引擎建好后回调一次，拿到的句柄可以喂给外面的工具栏。 */
    onReady: {
      type: Function as PropType<(handle: GraphHandle) => void>,
      default: undefined,
    },
  },
  setup(props, { attrs, expose }) {
    const host = ref<HTMLElement | null>(null);

    const handle = useGardenGraph(
      host,
      {
        graph: () => props.graph,
        mode: () => props.mode,
        search: () => props.search,
        cards: () => props.cards,
        theme: () => props.theme,
        focus: () => props.focus,
      },
      {
        seed: props.seed,
        padding: props.padding,
        onSelect: (id) => props.onSelect?.(id),
        onFocusChange: (id) => props.onFocusChange?.(id),
      },
    );

    // 模板 ref 拿到组件时也能直接摸到引擎句柄。
    expose({ handle });

    // useGardenGraph 的 onMounted 先注册，这里拿到的已经是建好的句柄。
    onMounted(() => {
      if (handle.value) props.onReady?.(handle.value);
    });

    return () =>
      h("div", {
        ...attrs,
        ref: host,
        style: (attrs as { style?: unknown }).style ?? { width: "100%", height: "100%" },
      });
  },
});
/**
 * Vue 绑定：一个 composable、一个组件。
 *
 * 与 React 版的语义完全一致——差异计算都在 `createSync` 里，这里只负责
 * Vue 的挂载时机（`onMounted` 之后才有真实 DOM）与响应式拆包（`unref`）。
 *
 * 挂载期配置（theme、padding、seed）只在创建时生效；运行期变化的
 * graph、mode、search 由 `watch` 送进 `sync`。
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
}

function read<T>(source: MaybeSource<T>): T {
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

  onMounted(() => {
    const element = container.value;
    if (!element) return;

    const graph = read(source.graph);
    const instance = createGraph({ ...options, container: element, graph, mode: modeOf() });

    const initialSearch = searchOf();
    if (initialSearch) instance.setSearch(initialSearch);

    handle.value = instance;
    sync = createSync({ graph, mode: modeOf(), search: initialSearch });
  });

  watch(
    [() => read(source.graph), modeOf, searchOf],
    () => {
      if (!handle.value || !sync) return;
      sync.sync(handle.value, {
        graph: read(source.graph),
        mode: modeOf(),
        search: searchOf(),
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
    theme: { type: Object as PropType<GraphTheme>, default: undefined },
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
  setup(props, { attrs }) {
    const host = ref<HTMLElement | null>(null);

    const handle = useGardenGraph(
      host,
      {
        graph: () => props.graph,
        mode: () => props.mode,
        search: () => props.search,
      },
      {
        seed: props.seed,
        padding: props.padding,
        theme: props.theme,
        onSelect: (id) => props.onSelect?.(id),
        onFocusChange: (id) => props.onFocusChange?.(id),
      },
    );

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
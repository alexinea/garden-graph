/**
 * Vue 绑定 demo。与 React 版同一份语义：相机、选中、惯性都在引擎里，
 * 这里只做挂载与 props 到命令的转发。
 */

import { createApp, defineComponent, h, onMounted, ref, shallowRef } from "vue";
import { GardenGraph } from "@alexinea/garden-graph-vue";
import { darkTheme, lightTheme } from "@alexinea/garden-graph";
import type { GraphHandle, GraphMode, LooseGraph } from "@alexinea/garden-graph";

const MODES: GraphMode[] = ["force", "constellation", "array"];
const LABEL: Record<GraphMode, string> = {
  force: "力导向",
  constellation: "星座",
  array: "列阵",
};

function subsetOf(graph: LooseGraph, limit: number): LooseGraph {
  const nodes = (graph.nodes ?? []).slice(0, limit);
  const keep = new Set(nodes.map((node) => node.id));
  const edges = (graph.edges ?? []).filter((edge) => {
    const [from, to] = Array.isArray(edge) ? edge : [edge.source, edge.target];
    return keep.has(from as string) && keep.has(to as string);
  });
  return { nodes, edges };
}

const buttonStyle = (active: boolean): Record<string, string> => ({
  padding: "4px 10px",
  borderRadius: "999px",
  border: "1px solid " + (active ? "#7c5cff" : "#ccc"),
  background: active ? "#7c5cff" : "#fff",
  color: active ? "#fff" : "#333",
  cursor: "pointer",
});

const App = defineComponent({
  name: "DemoApp",
  setup() {
    const graph = shallowRef<LooseGraph | null>(null);
    const full = shallowRef<LooseGraph | null>(null);
    // 初始状态可以从地址栏来：`?cards=1&dark=1&mode=array`。
    const params = new URLSearchParams(window.location.search);
    const startMode = params.get("mode");
    const mode = ref<GraphMode>(
      startMode === "constellation" || startMode === "array" ? startMode : "force",
    );
    const search = ref("");
    const cards = ref(params.has("cards"));
    const dark = ref(params.has("dark"));
    const status = ref("loading…");
    const handle = shallowRef<GraphHandle | null>(null);

    onMounted(() => {
      void fetch("/fixtures/graph-garden-41.json")
        .then((response) => response.json())
        .then((data: LooseGraph) => {
          full.value = data;
          graph.value = data;
        })
        .catch((error: unknown) => {
          status.value = `load failed: ${String(error)}`;
        });
    });

    const note = (): void => {
      if (!handle.value) return;
      status.value = `${handle.value.scene.nodes.length} 节点 · ${LABEL[mode.value]} · ${
        cards.value ? "卡片" : "点图"
      }${dark.value ? " · 深色" : ""}${search.value ? ` · 搜「${search.value}」` : ""}`;
    };

    // 子组件的 watcher 在自己的更新周期里才把新图推进引擎，
    // 所以在当前微任务里读到的还是上一帧。等一拍再读。
    const noteSoon = (): void => {
      window.setTimeout(note, 80);
    };

    const onReady = (instance: GraphHandle): void => {
      handle.value = instance;
      // 供 headless 烟测读取引擎状态；与 live.html 的 `window.__garden` 一个口径。
      (window as unknown as { __garden?: GraphHandle }).__garden = instance;
      note();
    };

    return () =>
      h("div", { style: { padding: "12px" } }, [
        h(
          "div",
          {
            style: {
              display: "flex",
              gap: "6px",
              alignItems: "center",
              marginBottom: "8px",
            },
          },
          [
            h("strong", { style: { marginRight: "8px" } }, "Vue 绑定"),
            ...MODES.map((item) =>
              h(
                "button",
                {
                  key: item,
                  style: buttonStyle(mode.value === item),
                  onClick: () => {
                    mode.value = item;
                    // mode 变了要等下一帧引擎才切完，note 放到微任务里读。
                    noteSoon();
                  },
                },
                LABEL[item],
              ),
            ),
            h("input", {
              value: search.value,
              placeholder: "搜索",
              style: {
                marginLeft: "8px",
                padding: "4px 8px",
                border: "1px solid #ccc",
                borderRadius: "6px",
              },
              onInput: (event: Event) => {
                search.value = (event.target as HTMLInputElement).value;
              },
            }),
            h(
              "button",
              {
                style: {
                  padding: "4px 10px",
                  borderRadius: "6px",
                  border: "1px solid #ccc",
                  cursor: "pointer",
                },
                onClick: () => {
                  graph.value = full.value ? subsetOf(full.value, 20) : null;
                  noteSoon();
                },
              },
              "换子集",
            ),
            h(
              "button",
              {
                style: {
                  padding: "4px 10px",
                  borderRadius: "6px",
                  border: "1px solid #ccc",
                  cursor: "pointer",
                },
                onClick: () => {
                  graph.value = full.value;
                  noteSoon();
                },
              },
              "复原",
            ),
            h(
              "button",
              {
                id: "cards",
                "aria-pressed": String(cards.value),
                style: buttonStyle(cards.value),
                onClick: () => {
                  cards.value = !cards.value;
                  noteSoon();
                },
              },
              "卡片",
            ),
            h(
              "button",
              {
                id: "theme",
                style: {
                  padding: "4px 10px",
                  borderRadius: "6px",
                  border: "1px solid #ccc",
                  cursor: "pointer",
                },
                onClick: () => {
                  dark.value = !dark.value;
                  noteSoon();
                },
              },
              dark.value ? "浅色" : "深色",
            ),
            h("span", { id: "status", style: { marginLeft: "auto", color: "#666" } }, status.value),
          ],
        ),
        h(
          "div",
          {
            style: {
              width: "100%",
              height: "520px",
              border: "1px solid #e4e0d8",
              borderRadius: "8px",
            },
          },
          graph.value
            ? [
                h(GardenGraph, {
                  graph: graph.value,
                  mode: mode.value,
                  search: search.value,
                  cards: cards.value,
                  theme: dark.value ? darkTheme : lightTheme,
                  seed: 7,
                  onReady,
                }),
              ]
            : [],
        ),
      ]);
  },
});

const host = document.getElementById("app");
if (!host) throw new Error("missing #app");
createApp(App).mount(host);
/**
 * React 绑定 demo。
 *
 * 用 StrictMode 包起来是故意的：它会把 effect 挂载两次，正是「引擎是否幂等、
 * 换图是否丢视口」最容易翻车的地方。自动烟测序列跑完后把结果写到状态行，
 * 截图即可判断。
 */

import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GardenGraph } from "@alexinea/garden-graph-react";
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

function App(): React.ReactElement {
  // 初始状态可以从地址栏来：`?cards=1&dark=1&mode=array`。
  // 截图与自动化烟测不用去点按钮，也让「打开就是这个视角」能复现。
  const params = new URLSearchParams(window.location.search);
  const [graph, setGraph] = useState<LooseGraph | null>(null);
  const [full, setFull] = useState<LooseGraph | null>(null);
  const [mode, setMode] = useState<GraphMode>(() => {
    const value = params.get("mode");
    return value === "constellation" || value === "array" ? value : "force";
  });
  const [search, setSearch] = useState("");
  const [cards, setCards] = useState(() => params.has("cards"));
  const [dark, setDark] = useState(() => params.has("dark"));
  const [status, setStatus] = useState("loading…");
  const [engineNodes, setEngineNodes] = useState(0);
  const handleRef = useRef<GraphHandle | null>(null);

  useEffect(() => {
    void fetch("/fixtures/graph-garden-41.json")
      .then((response) => response.json())
      .then((data: LooseGraph) => {
        setFull(data);
        setGraph(data);
      })
      .catch((error: unknown) => setStatus(`load failed: ${String(error)}`));
  }, []);

  // 这个 effect 声明在 useGardenGraph 之后，所以它读到的是 sync 已经把新图推进引擎之后的状态。
  // 提前读会拿到上一帧的场景，状态行就会永远慢一拍。
  useEffect(() => {
    const handle = handleRef.current;
    if (handle) setEngineNodes(handle.scene.nodes.length);
  }, [graph, mode, search, cards]);

  useEffect(() => {
    if (!graph) return;
    const shape = cards ? "卡片" : "点图";
    setStatus(
      `${engineNodes} 节点 · ${LABEL[mode]} · ${shape}${dark ? " · 深色" : ""}${search ? ` · 搜「${search}」` : ""}`,
    );
  }, [graph, mode, search, cards, dark, engineNodes]);

  return (
    <div style={{ padding: 12 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 8 }}>
        <strong style={{ marginRight: 8 }}>React 绑定</strong>
        {MODES.map((item) => (
          <button
            key={item}
            onClick={() => setMode(item)}
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              border: "1px solid " + (mode === item ? "#7c5cff" : "#ccc"),
              background: mode === item ? "#7c5cff" : "#fff",
              color: mode === item ? "#fff" : "#333",
              cursor: "pointer",
            }}
          >
            {LABEL[item]}
          </button>
        ))}
        <input
          value={search}
          placeholder="搜索"
          onChange={(event) => setSearch(event.target.value)}
          style={{ marginLeft: 8, padding: "4px 8px", border: "1px solid #ccc", borderRadius: 6 }}
        />
        <button
          onClick={() => setGraph(full ? subsetOf(full, 20) : null)}
          style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #ccc", cursor: "pointer" }}
        >
          换子集
        </button>
        <button
          onClick={() => setGraph(full)}
          style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #ccc", cursor: "pointer" }}
        >
          复原
        </button>
        <button
          id="cards"
          aria-pressed={cards}
          onClick={() => setCards((value) => !value)}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid " + (cards ? "#7c5cff" : "#ccc"),
            background: cards ? "#7c5cff" : "#fff",
            color: cards ? "#fff" : "#333",
            cursor: "pointer",
          }}
        >
          卡片
        </button>
        <button
          id="theme"
          onClick={() => setDark((value) => !value)}
          style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #ccc", cursor: "pointer" }}
        >
          {dark ? "浅色" : "深色"}
        </button>
        <span id="status" style={{ marginLeft: "auto", color: "#666" }}>
          {status}
        </span>
      </div>

      <div style={{ width: "100%", height: 520, border: "1px solid #e4e0d8", borderRadius: 8 }}>
        {graph ? (
          <GardenGraph
            graph={graph}
            mode={mode}
            search={search}
            cards={cards}
            theme={dark ? darkTheme : lightTheme}
            seed={7}
            onReady={(handle) => {
              handleRef.current = handle;
              // 供 headless 烟测读取引擎状态；与 live.html 的 `window.__garden` 一个口径。
              (window as unknown as { __garden?: GraphHandle }).__garden = handle;
              // 状态文案不在这里写：onReady 每次渲染都是新闭包，写它会把上面那个
              // 依赖 [graph, mode, search, cards, dark] 的 effect 覆盖成旧文案。
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

const host = document.getElementById("app");
if (!host) throw new Error("missing #app");
createRoot(host).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
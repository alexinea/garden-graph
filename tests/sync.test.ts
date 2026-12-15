import { describe, expect, it } from "vitest";
import type { LooseGraph, NodeId } from "@alexinea/garden-graph-core";
import { createSync } from "@alexinea/garden-graph";
import type { GraphMode, SyncProps, SyncTarget } from "@alexinea/garden-graph";

type Call =
  | { op: "setGraph"; refit: boolean }
  | { op: "setMode"; mode: GraphMode }
  | { op: "setSearch"; query: string };

/** 只记录命令，不关心引擎内部——差异计算本来就不该依赖 DOM。 */
class Recorder implements SyncTarget {
  calls: Call[] = [];

  setGraph(_graph: LooseGraph, options?: { refit?: boolean }): void {
    this.calls.push({ op: "setGraph", refit: options?.refit === true });
  }

  setMode(mode: GraphMode): void {
    this.calls.push({ op: "setMode", mode });
  }

  setSearch(query: string): ReadonlySet<NodeId> {
    this.calls.push({ op: "setSearch", query });
    return new Set<NodeId>();
  }
}

const graphA: LooseGraph = { nodes: [{ id: "a" }], edges: [] };
const graphB: LooseGraph = { nodes: [{ id: "a" }, { id: "b" }], edges: [] };

function props(overrides: Partial<SyncProps> = {}): SyncProps {
  return { graph: graphA, mode: "force", search: "", ...overrides };
}

describe("createSync: props 差异翻译成命令", () => {
  it("绑定到创建时的同一组 props，第一次 sync 不下发命令", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    const result = sync.sync(recorder, props());

    expect(recorder.calls).toEqual([]);
    expect(result).toEqual({ graphChanged: false, modeChanged: false, searchChanged: false });
  });

  it("没有基准时只记录，不下发", () => {
    const recorder = new Recorder();
    const sync = createSync();

    sync.sync(recorder, props());

    expect(recorder.calls).toEqual([]);
    expect(sync.current?.graph).toBe(graphA);
  });

  it("graph 换了引用就 setGraph，默认不 refit", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    sync.sync(recorder, props({ graph: graphB }));

    expect(recorder.calls).toEqual([{ op: "setGraph", refit: false }]);
  });

  it("同一个 graph 引用不算变化", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    sync.sync(recorder, props());

    expect(recorder.calls).toEqual([]);
  });

  it("refitOnGraphChange 打开后换图会要求复位视口", () => {
    const recorder = new Recorder();
    const sync = createSync(props(), { refitOnGraphChange: true });

    sync.sync(recorder, props({ graph: graphB }));

    expect(recorder.calls).toEqual([{ op: "setGraph", refit: true }]);
  });

  it("mode 与 search 各自独立触发", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    sync.sync(recorder, props({ mode: "array" }));
    sync.sync(recorder, props({ mode: "array", search: "trump" }));

    expect(recorder.calls).toEqual([
      { op: "setMode", mode: "array" },
      { op: "setSearch", query: "trump" },
    ]);
  });

  it("search 从有到空也会下发（清空是高亮撤销，不是无操作）", () => {
    const recorder = new Recorder();
    const sync = createSync(props({ search: "trump" }));

    sync.sync(recorder, props({ search: "" }));

    expect(recorder.calls).toEqual([{ op: "setSearch", query: "" }]);
  });

  it("三样一起变时按 graph → mode → search 的顺序下发", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    const result = sync.sync(recorder, { graph: graphB, mode: "constellation", search: "a" });

    expect(recorder.calls).toEqual([
      { op: "setGraph", refit: false },
      { op: "setMode", mode: "constellation" },
      { op: "setSearch", query: "a" },
    ]);
    expect(result).toEqual({ graphChanged: true, modeChanged: true, searchChanged: true });
  });
});
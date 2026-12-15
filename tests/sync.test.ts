import { describe, expect, it } from "vitest";
import type { LooseGraph, NodeId } from "@alexinea/garden-graph-core";
import { darkTheme, createSync } from "@alexinea/garden-graph";
import type { GraphMode, SyncProps, SyncTarget } from "@alexinea/garden-graph";

type Call =
  | { op: "setGraph"; refit: boolean }
  | { op: "setMode"; mode: GraphMode }
  | { op: "setSearch"; query: string }
  | { op: "setCards"; cards: boolean }
  | { op: "setTheme"; dark: boolean }
  | { op: "setFocus"; id: NodeId | null };

const IDLE = {
  graphChanged: false,
  modeChanged: false,
  searchChanged: false,
  cardsChanged: false,
  themeChanged: false,
  focusChanged: false,
};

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

  setCards(cards: boolean): void {
    this.calls.push({ op: "setCards", cards });
  }

  setTheme(theme: unknown): void {
    this.calls.push({ op: "setTheme", dark: theme === darkTheme });
  }

  setFocus(id: NodeId | null): void {
    this.calls.push({ op: "setFocus", id });
  }
}

/** M5 时代的自定义 target：只实现三项也能被 sync 接受。 */
class LegacyRecorder implements SyncTarget {
  calls: string[] = [];

  setGraph(): void {
    this.calls.push("setGraph");
  }

  setMode(): void {
    this.calls.push("setMode");
  }

  setSearch(): ReadonlySet<NodeId> {
    this.calls.push("setSearch");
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
    expect(result).toEqual(IDLE);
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
    expect(result).toEqual({ ...IDLE, graphChanged: true, modeChanged: true, searchChanged: true });
  });

  it("cards 只认 true/false，undefined 与 false 等价", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    const off = sync.sync(recorder, props({ cards: undefined }));
    const on = sync.sync(recorder, props({ cards: true }));
    // 已经是卡片，再给一次 true 不该重复重排。
    const again = sync.sync(recorder, props({ cards: true }));

    expect(recorder.calls).toEqual([{ op: "setCards", cards: true }]);
    expect(off.cardsChanged).toBe(false);
    expect(on.cardsChanged).toBe(true);
    expect(again.cardsChanged).toBe(false);
  });

  it("theme 换引用就下发，undefined 表示回默认主题", () => {
    const recorder = new Recorder();
    const sync = createSync(props({ theme: darkTheme }));

    sync.sync(recorder, props({ theme: undefined }));

    expect(recorder.calls).toEqual([{ op: "setTheme", dark: false }]);
  });

  it("focus 从 undefined 到 null 不算变化，到具体节点才下发", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    const cleared = sync.sync(recorder, props({ focus: null }));
    const focused = sync.sync(recorder, props({ focus: "a" }));
    const refocused = sync.sync(recorder, props({ focus: "a" }));

    expect(recorder.calls).toEqual([{ op: "setFocus", id: "a" }]);
    expect(cleared.focusChanged).toBe(false);
    expect(focused.focusChanged).toBe(true);
    expect(refocused.focusChanged).toBe(false);
  });

  it("全部一起变时顺序是 graph → mode → cards → search → focus → theme", () => {
    const recorder = new Recorder();
    const sync = createSync(props());

    const result = sync.sync(recorder, {
      graph: graphB,
      mode: "array",
      cards: true,
      search: "b",
      focus: "b",
      theme: darkTheme,
    });

    expect(recorder.calls).toEqual([
      { op: "setGraph", refit: false },
      { op: "setMode", mode: "array" },
      { op: "setCards", cards: true },
      { op: "setSearch", query: "b" },
      { op: "setFocus", id: "b" },
      { op: "setTheme", dark: true },
    ]);
    expect(result).toEqual({
      graphChanged: true,
      modeChanged: true,
      searchChanged: true,
      cardsChanged: true,
      themeChanged: true,
      focusChanged: true,
    });
  });

  it("target 没实现三个新命令时静默跳过，不抛错", () => {
    const recorder = new LegacyRecorder();
    const sync = createSync(props());

    const result = sync.sync(recorder, props({ cards: true, focus: "a", theme: darkTheme }));

    expect(recorder.calls).toEqual([]);
    expect(result).toEqual({ ...IDLE, cardsChanged: true, themeChanged: true, focusChanged: true });
  });
});
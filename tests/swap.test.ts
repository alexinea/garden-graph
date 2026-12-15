import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { LooseGraph } from "@alexinea/garden-graph-core";
import { planSwap, planSwapOn } from "@alexinea/garden-graph";

const graph = JSON.parse(
  readFileSync(new URL("../fixtures/graph-garden-41.json", import.meta.url), "utf8"),
) as LooseGraph;

const SEED = 7;

describe("planSwap: 换图的纯计算部分", () => {
  it("规范化后建出完整场景", () => {
    const planned = planSwap(graph, { mode: "force", seed: SEED });

    expect(planned.scene.nodes).toHaveLength(41);
    expect(planned.scene.edges).toHaveLength(71);
    expect(planned.scene.byId.size).toBe(41);
  });

  it("同一份输入两次得到逐点相同的坐标", () => {
    const first = planSwap(graph, { mode: "force", seed: SEED });
    const second = planSwap(graph, { mode: "force", seed: SEED });

    for (const node of first.scene.nodes) {
      const other = second.scene.byId.get(node.id);
      expect(other).toBeDefined();
      expect(other?.x).toBe(node.x);
      expect(other?.y).toBe(node.y);
    }
  });

  it("宿主给了布局就不再重算", () => {
    const base = planSwap(graph, { mode: "force", seed: SEED });
    const sample = base.scene.nodes[0];

    const planned = planSwap(graph, { mode: "array", layout: base.layout });

    // 模式写的是 array，但布局是外部给的，所以坐标必须原样保留。
    const same = planned.scene.byId.get(sample.id);
    expect(same?.x).toBe(sample.x);
    expect(same?.y).toBe(sample.y);
  });

  it("焦点与选中：节点还在就留，没了就清", () => {
    const kept = planSwap(graph, {
      mode: "force",
      seed: SEED,
      focusId: "force",
      selectedId: "force",
    });

    expect(kept.focusId).toBe("force");
    expect(kept.selectedId).toBe("force");

    const dropped = planSwap(graph, {
      mode: "force",
      seed: SEED,
      focusId: "no-such-node",
      selectedId: "no-such-node",
    });

    expect(dropped.focusId).toBeNull();
    expect(dropped.selectedId).toBeNull();
  });

  it("空图不炸，场景为空且焦点清空", () => {
    const planned = planSwap({ nodes: [], edges: [] }, {
      mode: "force",
      seed: SEED,
      focusId: "force",
    });

    expect(planned.scene.nodes).toHaveLength(0);
    expect(planned.scene.edges).toHaveLength(0);
    expect(planned.focusId).toBeNull();
  });

  it("planSwapOn 只换布局，节点集合不变", () => {
    const force = planSwap(graph, { mode: "force", seed: SEED });
    const constellation = planSwapOn(force.graph, { mode: "constellation", seed: SEED });

    expect(constellation.scene.nodes).toHaveLength(force.scene.nodes.length);
    expect([...constellation.scene.byId.keys()].sort()).toEqual([...force.scene.byId.keys()].sort());

    const before = force.scene.nodes[0];
    const after = constellation.scene.byId.get(before.id);
    expect(after?.x).not.toBe(before.x);
  });
});
/**
 * 生成卡片布局基线：fixtures/card-layout-garden-41.seed7.json
 *
 * 用途：C# 侧（garden-graph-dotnet）要把 cardPack 移植一遍，靠这份基线逐点对拍——
 * 没有基线的话"看起来都对"，坐标其实早就飘了。
 *
 * 口径与 TS 运行时完全一致：同 normalizeGraph、同三种布局、同 cardPack 默认参数（aspect 1.6）。
 * 坐标由 cardPack 量化到 1e-4，所以两边可以直接按 1e-4 容差比对。
 *
 * 用法：node tools/gen-card-fixture.mjs
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  arrayLayout,
  assignLayout,
  cardOverlaps,
  cardPack,
  forceLayout,
  normalizeGraph,
  structuralSignature,
} from "../packages/core/dist/index.js";

const root = resolve(import.meta.dirname, "..");
const graphPath = resolve(root, "fixtures/graph-garden-41.json");
const outPath = resolve(root, "fixtures/card-layout-garden-41.seed7.json");
const seed = 7;

const input = JSON.parse(readFileSync(graphPath, "utf8"));
const graph = normalizeGraph(input, { shapes: { card: true } });

const round = (value) => Number(value.toFixed(4));
const toObject = (layout, quantize = true) => {
  const out = {};
  for (const id of Object.keys(layout).sort()) {
    const point = layout[id];
    out[id] = quantize ? [round(point[0]), round(point[1])] : [point[0], point[1]];
  }
  return out;
};

const base = {
  force: forceLayout(graph.nodes, graph.edges, {}, seed),
  constellation: assignLayout(graph.nodes),
  array: arrayLayout(graph.nodes),
};

const modes = {};
for (const [mode, layout] of Object.entries(base)) {
  const packed = cardPack(layout, graph.nodes);
  modes[mode] = {
    /* base 保留全精度：C# 侧要拿它当装箱的同一份输入，
     * 这样"装箱有没有移植对"就与"力导向是否逐点一致"彻底解耦。 */
    base: toObject(layout, false),
    nodes: toObject(packed),
    overlaps: cardOverlaps(packed, graph.nodes),
    tolerance: 1e-4,
  };
}

const fixture = {
  version: 1,
  about:
    "41 节点 / 71 边的卡片布局基线。TS 的 cardPack（docs/decisions.md D11）产出，量化到 1e-4；" +
    "C# 侧 CardPack.Apply 必须逐点落在容差内，且卡片重叠数为 0。",
  graph: "graph-garden-41.json",
  signature: structuralSignature(graph.nodes, graph.edges),
  shapes: { card: true },
  card: { gap: 30, aspect: 1.6, areaFactor: 1.45, worldScale: 300 },
  seed,
  modes,
};

writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");

console.log(`signature ${fixture.signature}`);
for (const [mode, block] of Object.entries(modes)) {
  console.log(`${mode}: ${Object.keys(block.nodes).length} nodes, overlaps ${block.overlaps}`);
}
console.log(`wrote ${outPath}`);
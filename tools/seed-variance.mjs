// 同一张图换 seed，指标的自然波动有多大；顺便把分布写成跨语言验收带。
//
// 结论（seed 0–9）：crossings 24–51、avgEdgeLength 78.6–92.5、spread 362–515。
// 所以"跨语言逐指标对单 seed 基线"是无效判据——单 seed 的数值只是这个分布里的一个抽样。
//
// 跑法：node tools/seed-variance.mjs [--write]

import { readFileSync, writeFileSync } from "node:fs";
import { forceLayout, layoutMetrics, normalizeGraph } from "../packages/core/dist/index.js";

const SEEDS = 10;
const TICKS = 760;

const graph = normalizeGraph(
  JSON.parse(readFileSync(new URL("../fixtures/graph-garden-41.json", import.meta.url), "utf8")),
);

const runs = [];
for (let seed = 0; seed < SEEDS; seed += 1) {
  const metrics = layoutMetrics(graph, forceLayout(graph.nodes, graph.edges, {}, seed));
  runs.push({ seed, metrics });
  console.log(
    `seed ${seed}  crossings ${String(metrics.crossings).padStart(3)}  ` +
      `avg ${metrics.avgEdgeLength.toFixed(2).padStart(6)}  ` +
      `relative ${metrics.relativeEdgeLength.toFixed(4)}  ` +
      `spread ${metrics.spread.toFixed(2).padStart(6)}  bbox ${metrics.bbox.width}x${metrics.bbox.height}`,
  );
}

const range = (key) => {
  const values = runs.map((run) => run.metrics[key]);
  return { min: Math.min(...values), max: Math.max(...values) };
};

const ranges = {
  crossings: range("crossings"),
  avgEdgeLength: range("avgEdgeLength"),
  relativeEdgeLength: range("relativeEdgeLength"),
  spread: range("spread"),
};

console.log("\nrange across seeds:");
for (const [key, { min, max }] of Object.entries(ranges)) {
  console.log(`  ${key.padEnd(20)} ${min} .. ${max}  (span ${(max - min).toFixed(4)})`);
}

if (process.argv.includes("--write")) {
  const payload = {
    about:
      "力导向布局在 seed 0–9 上的指标分布。跨语言实现无法逐点对齐，验收看是否落在同一分布带内，见 spec/layout.md 第八节。",
    graph: "graph-garden-41.json",
    ticks: TICKS,
    seeds: SEEDS,
    runs,
    ranges,
  };
  const target = new URL("../fixtures/metrics-seeds.json", import.meta.url);
  writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`\nwritten: ${target.pathname}`);
}
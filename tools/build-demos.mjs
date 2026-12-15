/**
 * 把两个绑定 demo 打成单文件 bundle。
 *
 * 跑法：node tools/build-demos.mjs（或 pnpm demos）
 * 产物：sample/bindings/react-demo.js、vue-demo.js
 *
 * 之所以要 alias：pnpm 的依赖是隔离的，从 sample/ 找不到各包的 node_modules，
 * 直接指到源码反而更稳——顺带保证 demo 跑的是当前工作区，而不是上次发布的 tarball。
 */

import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: ["sample/bindings/react-demo.tsx", "sample/bindings/vue-demo.ts"],
  outdir: "sample/bindings",
  bundle: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  // pnpm 不做扁平提升，root 里找不到 react / vue，得指到各自包下的 node_modules。
  nodePaths: ["packages/react/node_modules", "packages/vue/node_modules"],
  alias: {
    "@alexinea/garden-graph-core": "./packages/core/src/index.ts",
    "@alexinea/garden-graph": "./packages/canvas/src/index.ts",
    "@alexinea/garden-graph-react": "./packages/react/src/index.ts",
    "@alexinea/garden-graph-vue": "./packages/vue/src/index.ts",
  },
  logLevel: "info",
});
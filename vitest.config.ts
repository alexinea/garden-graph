import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // 开发期直接指向源码，避免必须先 pnpm build 才能跑测试。
    alias: [
      {
        find: /^@alexinea\/garden-graph-core$/,
        replacement: fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      },
      {
        find: /^@alexinea\/garden-graph$/,
        replacement: fileURLToPath(new URL("./packages/canvas/src/index.ts", import.meta.url)),
      },
      {
        find: /^@alexinea\/garden-graph-react$/,
        replacement: fileURLToPath(new URL("./packages/react/src/index.ts", import.meta.url)),
      },
      {
        find: /^@alexinea\/garden-graph-vue$/,
        replacement: fileURLToPath(new URL("./packages/vue/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
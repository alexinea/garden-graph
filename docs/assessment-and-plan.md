# garden-graph · 评估报告与实施方案

> 日期：2026-12-14
> 源模块：《世界拼图》`alexinea-world-pluzzle` v0.9.12，`D:\Development\obsidian-61\alexinea-world-pluzzle`
> 目标仓库：`D:\development\alexinea\garden-graph`

## 一、结论

**可行，且比预想的更容易：真正值钱的那部分代码（布局、模拟、渲染、相机）几乎没有绑定 Obsidian，绑死的是交互出口和数据入口。**

三句话概括判断：

1. **算法层可直接搬。** `forceLayout()` 是带 seed 的纯函数，`assignLayout()` 是纯几何，两者都不碰 DOM 和 `app`，今天就能在 Node 里跑单测——这决定了"等价实现"不是重写，而是移植 + 换壳。
2. **渲染层 450 行的 `draw()` 是可切分的。** 它只依赖 canvas 2D 上下文、一组颜色值、一张头像图片和一个标签数组；把这四样改成注入，`draw()` 可以整段搬过去。
3. **交互层必须重写。** 约 1,300 行里散落着 `plugin.app.workspace`、`Modal`、库视图跳转、`settings` 读写，这部分无法搬运，只能按"事件 + 宿主回调"重新组织，再由 Obsidian 侧 adapter 还原既有行为。

一句话风险：**如果《世界拼图》继续自己维护一份图谱实现，一年内必然与开源版分叉。** 要么插件切过去，要么别开这个仓。

---

## 二、现状盘点：可剥离资产清单

`src/main.ts` 约 6,800 行、`src/core.ts` 约 1,400 行。图谱代码集中在 `WorldPuzzleView`（3404–6175 行，约 2,770 行），其中图谱专属部分从 `buildTopbar`(3724) 到 `updateMetrics`(6122)，约 **2,400 行**。

| 资产 | 位置 | 规模 | 外部依赖 | 可移植度 |
| --- | --- | --- | --- | --- |
| 确定性力导向布局 `forceLayout` | `core.ts:1126` | ~150 行 | 无（纯函数 + seed） | **95%** 直接搬 |
| 星座环布局 `assignLayout` | `core.ts:1032` | ~61 行 | 无 | **95%** 直接搬 |
| 节点半径公式 `radiusWorld` | `core.ts:1114` | ~12 行 | 无 | **100%** |
| 交互式模拟 `simStep` / `stepSimulation` | `main.ts:4666–4755` | ~90 行 | `this.positions`、`settings` | 85%，换状态容器 |
| 渲染 `draw` | `main.ts:5258–5710` | **~452 行** | canvas、颜色、头像、标签 | 80%，需注入主题与图片 |
| 相机与适配 `fitView` / `setZoomAt` / `transform` | `main.ts:4845–4926` | ~120 行 | 无 | 90% |
| 惯性动画 `advanceAnimation` | `main.ts:5084–5199` | ~115 行 | 无（缓动表） | 90% |
| 悬停凸包 `convexHull` / `inflateHull` / `traceRoundedPolygon` | `main.ts:94–194` | ~100 行 | 无 | **100%** |
| 命中测试 `hitTest` / `nodeVisible` / `neighborhood` | `main.ts:5843`、4942 | ~60 行 | 无 | 95% |
| 指针交互 `setupPointer` | `main.ts:5710–5843` | ~133 行 | `plugin.openNode` 等 | 55%，重写 |
| 渲染管理台 `buildRenderPanel` | `main.ts:3876–4087` | ~211 行 | `settings`、`saveSettings` | 30%，重写为可选内置 UI |
| 图谱工作台 `buildRail` | `main.ts:4296–4486` | ~190 行 | `settings` | 30%，同上 |
| 搜索 `applySearch` / `searchScore` / `nodeSearchText` | `main.ts:5960–6100` | ~140 行 | 拼音 loader、settings | 60%，留 `searchText` 钩子 |
| 头像加载 `avatarFor` | `main.ts:5235` | ~23 行 | `app.vault.adapter.getResourcePath` | 0%，改为 `host.loadImage()` |
| 图谱样式 | `styles.css` `wsm-canvas-*` / `wsm-toolbar` / `wsm-rail` / `wsm-legend` 段 | 约 40% 的 285 处 `.wsm-` 选择器 | Obsidian CSS 变量 | 70%，改主题 token |

**结论：约 1,100 行是可直接移植的"硬资产"，约 700 行需要改造，约 600 行需要重写。** 这个比例足够支撑"等价实现"，也足够诚实地说清楚它不会是一次 `git mv`。

---

## 三、可行性判断

### 3.1 四层可移植度

| 层 | 内容 | 判断 |
| --- | --- | --- |
| 算法层 | 三套布局、模拟器、相机、命中 | **可直接复用**，已有 seed 确定性，黄金测试可逐点断言 |
| 渲染层 | Canvas 2D 绘制、DPR、LOD、标签碰撞 | **可移植**，需把颜色/字体/图片改为注入 |
| 交互层 | 指针、悬停、聚焦、搜索、面板 | **必须重写**，依赖 Obsidian 的 Modal / 视图 / 设置 |
| 数据层 | MetadataCache、人物库、关键词库、基础数据缓存 | **不移植**，留在插件侧 |

### 3.2 等价性定义（这一条决定工作量）

"等价"必须分层验收，否则永远做不完：

- **E1 视觉等价**：同一份 `graph.json`（78 节点 / 101 边）、同一画布尺寸，节点坐标、半径、标签、边层级、凸包边界逐像素接近（差异 ≤2%）。
- **E2 行为等价**：平移、滚轮缩放、惯性、悬停 1 跳邻域、点击聚焦、搜索高亮与循环、三模式切换、适配视图、重排——12 项交互逐项通过。
- **E3 指标等价**：连线交叉 ≤60、平均边长 ≤60px、节点重叠 ≤1、78 节点 60fps、1000 节点 ≥30fps。
- **E4 集成等价**：《世界拼图》换上开源包后，真实 vault 打开星图无回归。

开源仓库只对 **E1–E3** 负责；E4 是插件侧 adapter 的事。这个边界必须在 README 里写死，否则会把 Obsidian 的 issue 引到框架仓库来。

---

## 四、架构方案

### 4.1 包结构

```
garden-graph/
├─ packages/
│  ├─ core/     @garden-graph/core     图模型、三套布局、模拟器、相机、命中、事件总线（零 DOM）
│  ├─ canvas/   @garden-graph/canvas   Canvas2D 渲染器 + DOM 控制器 createGraph()
│  ├─ react/    @garden-graph/react    二期：<GardenGraph />
│  └─ vue/      @garden-graph/vue      二期：<GardenGraph />
├─ examples/    vanilla / react / vue
├─ docs/
└─ pnpm-workspace.yaml
```

镜像关系：`core` 对 `forceLayout/assignLayout`，`canvas` 对 `draw/setupPointer/相机/动画`，`react|vue` 只是生命周期桥接。

### 4.2 公共 API

```ts
const graph = createGraph(container, {
  nodes, edges,                      // 与 world-puzzle/graph.json 同构
  layout: { mode: 'force', ...FORCE_DEFAULTS },
  theme: { background, text, muted, accent, nodeColors },
  host: {
    loadImage(url) {},               // 头像/封面，返回 HTMLImageElement | null
    renderHover(node) {},            // 宿主渲染悬停卡（Obsidian 侧就是 hoverTip）
    openNode(id) {},                 // 点击出口
  },
  search: (node) => string,          // 预计算检索串，拼音留在宿主
});

graph.setData(next); graph.focus(id); graph.fit(); graph.setMode('constellation'); graph.destroy();
```

事件：`node:click`、`node:hover`、`selection:change`、`layout:settled`、`viewport:change`。

**四条硬约束**（写进 CONTRIBUTING，后续 React/Vue 版本全靠它们才便宜）：

1. `core` 不 import 任何 DOM API，也不 import `canvas`。
2. `canvas` 不 import 任何框架，也不 import `obsidian`。
3. 所有 Obsidian 概念只出现在插件的 adapter 里。
4. 拼音、Markdown 解析、缓存调度**永远不进框架**——它们是宿主职责。

### 4.3 框架绑定原则（给二期定的规矩）

- **受控 + 订阅，不做命令式转手。** `<GardenGraph nodes edges selectedId onSelect />`，内部 `useEffect` 只创建一次实例，props 变化走 `setData()` 增量更新。
- **绝不在 props 变化时重建实例。** 重建会丢掉相机状态、触发重排抖动，这是所有 canvas 封装库的头号 bug 来源。
- 命令式能力通过 `ref` 暴露：`ref.current.focus(id)`、`fit()`、`zoomTo(scale)`。
- Vue 侧同构：`onMounted` 建实例、`watch` 推增量、`defineExpose` 暴露句柄。

### 4.4 命名

`garden-graph` 这个名字在 GitHub 上已被一个 Python 项目占用（Shagshag/garden-graph，把 GitHub 贡献图渲染成太阳能花园）。仓库名可以保留，但 **npm 包一律走 scope**：`@garden-graph/core`、`@garden-graph/canvas`。scope 独立注册，不受同名包影响，发布前仍需在 npm 上确认 scope 可用。

---

## 五、实施计划

| 里程碑 | 内容 | 交付物 | 预估 |
| --- | --- | --- | --- |
| M0 骨架 | pnpm workspace、tsup/vite lib 构建、vitest、changesets、MIT、CI | 可 `pnpm build && pnpm test` 的空仓库 | 0.5–1 天 |
| M1 core | 移植 `forceLayout` / `assignLayout` / `radiusWorld`，新增模拟器、相机、命中、事件 | 黄金测试：同 seed 同数据坐标逐点一致；78 节点布局指标对齐 | 2–3 天 |
| M2 canvas | 拆 `draw()` 为 bg / edges / nodes / labels / hulls 五层，实现 DPR、LOD、标签碰撞剔除 | `examples/vanilla` 能开图，E1 截图对比通过 | 3–4 天 |
| M3 交互 | 指针、惯性、悬停邻域、聚焦、搜索钩子、三模式、适配、重排 | E2 十二项全通过 | 3–4 天 |
| M4 文档与发布 | API 文档、迁移指南、0.1.0 发布 | npm 上可安装 | 1–2 天 |
| M5 框架绑定（二期） | React / Vue 薄壳 + 示例 | 两个示例站 | 各 1–2 天 |

**v0.1 合计约 10–14 人日**，不含 Obsidian 插件侧的回接改造（约 2–3 天）。

---

## 六、验收标准

- **E1**：78/101 的真实缓存渲染，与现有插件并排截图，节点位置偏差 <2px、标签不重排、边界形状一致。
- **E2**：12 项交互清单逐条勾选，含键盘（↑/↓/Enter/Esc）与移动端触摸（pan / pinch / tap）。
- **E3**：交叉 ≤60、平均边长 ≤60px、重叠 ≤1、78 节点 60fps、1000 节点 ≥30fps（benchmark 页面固化在 CI 里跑）。
- **E4**：插件接入后冷启动构图 <200ms，缓存命中 <5ms，无视图回归。

---

## 七、风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| **双源漂移**（最大） | 一年后两套代码分叉，开源版沦为死代码 | 定死迁移路径：开源版达到 E1–E3 后，《世界拼图》直接改依赖，删除本地实现；不接受"并行维护" |
| 交互层重写低估 | M3 超期 50% | 面板类 UI 不进核心，先做无面板版（只有画布 + 搜索钩子），面板留给宿主 |
| Canvas 2D 天花板 | >3000 节点卡顿 | 现在就把渲染器抽成接口；WebGL 作为二期新包 `@garden-graph/webgl`，不动 core |
| 框架绑定陷阱 | React 版每次 props 变化重建，玩家看到图抖动 | 4.3 的两条规矩写进模板代码与 code review checklist |
| 赛道已有同类 | `@riebeckite/graph` 已提供 canvas 力导向 + Barnes-Hut + 局部图 + 拖拽缩放 | 差异化只押三样：**双层悬停边界（焦点弱化常驻 + 悬停高亮在上）、惯性相机、Obsidian 级标签可读性**；其余功能对齐即可 |
| 拼音/中文检索外溢 | 框架被中文需求绑死 | `search` 只收 `(node) => string`，拼音打包成可选的 `@garden-graph/search-pinyin` |
| 许可 | 上游含 pinyin-pro 等第三方 | 框架零运行时依赖；`draw` 等代码为自有实现，MIT 无冲突；发布前跑一遍 license 扫描 |

---

## 八、需要拍板的三件事

1. **首发范围**：只发 `core + canvas`（推荐），还是连带 React/Vue 一起发？——建议先发前两个，框架 API 稳定后再做绑定，否则三个包同时改 API 成本翻三倍。
2. **迁移承诺**：开源版达标后，《世界拼图》是否切过去并删除本地图谱实现？——不切就别开这个仓（见风险 1）。
3. **包名**：`@garden-graph/*`（推荐）还是 `@alexinea/*`？前者像个独立产品，后者像个个人项目。

---

## 附：与《世界拼图》的边界

garden-graph **不做**这些事，它们留在插件里：

- Markdown 解析、YAML frontmatter、`MetadataCache`
- 人物库 / 事件库 / 关键词库 / 每日简报四张视图
- 《基础数据》的缓存调度与 `graph.json` 落盘
- 拼音词典与中文排序
- Obsidian 的设置页、命令、视图注册

garden-graph **只做**一件事：**吃一份 `{nodes, edges}`，把它画成一张可读、可下钻、可调参的图，并把交互作为事件吐出来。**
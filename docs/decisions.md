# 决策记录

按时间顺序，只记"定了什么、为什么"，方案细节在 `assessment-and-plan.md`，布局细节在 `../spec/layout.md`。

## D1 React / Vue：独立包，同一个仓库

**决定**：`@alexinea/garden-graph-react` 与 `@alexinea/garden-graph-vue` 各是一个包，但都留在 `garden-graph` 这个 pnpm workspace 里，**不另开仓库**。

理由：

1. **版本必须同步。** 绑定层是薄壳（200–400 行），它的价值完全建立在"和 canvas/core 的某个版本严丝合缝"。0.x 阶段破坏性变更是常态，分成多个仓库后每次改 core 都要手工对齐三个仓库的版本，必然出现"react 用的是旧 canvas"这种问题。
2. **消费者不受影响。** 仓库数量是维护者的事，用户装的仍然是 `@alexinea/garden-graph-react` 这几个独立包。
3. **changesets 已经能处理多包发布。** 一个仓库里发 4 个包、版本联动，是标准做法；拆开反而要维护 4 套 CI 和 4 条发布流水线。

**拆仓的唯一正当理由**是维护者团队不同、发布节奏不同。这里都不成立。

包边界仍然是必要的：不要做成"一个包 + 子路径导出"，否则 Vue 用户会被迫安装 React 的 peer 依赖。

## D2 AwAUI：只做 spike，不进首发

**决定**：首发只有 `@alexinea/*`（TS）与 `Alexinea.GardenGraph` + Avalonia / WPF 两个后端。AwAUI 单独排一个 spike。

理由：AwAUI 0.2.x、一周内连发 13 个版本、官方自述 Windows/macOS 未达生产可用。但它的 `AwAUI.Headless`（无窗口截图 + 黄金图回归）对一致性测试价值极高，所以值得花 1 人日验证，而不是直接排除。

已建好的 `garden-graph-awaui` 目录留着，等 spike 阶段再填。

## D3 .NET 侧：引擎一个仓库，三个后端共用

**决定**：`garden-graph-wpf` / `garden-graph-avalonia` / `garden-graph-awaui` 三个目录**不能各写一份引擎**。共享引擎单独成 `garden-graph-dotnet`，一个 solution 里放引擎 + 三个后端 + 一致性测试：

```
garden-graph-dotnet/
  src/Alexinea.GardenGraph/                  # 模型、布局、几何、相机、指标（无 UI 依赖）
  src/Alexinea.GardenGraph.Wpf/              # IPainter 的 WPF 实现
  src/Alexinea.GardenGraph.Avalonia/
  src/Alexinea.GardenGraph.Awaui/
  tests/Alexinea.GardenGraph.Conformance/    # 读 ../garden-graph/fixtures/*.json
  samples/                                   # 可指向另外三个目录
```

理由：布局是 760 次浮点迭代的混沌系统（见 `desktop-ports-feasibility.md` 第六节）。三份实现必然漂移，而且漂移之后没有任何办法判断"哪个是对的"——只有一份引擎 + 同一份 fixture 才有唯一答案。后端只负责把 `IPainter` 的 10 个原语画出来，每个 150–250 行。

三个已建目录的定位改为**示例宿主**（各自一个最小可跑窗口），或者等 spike 结束再决定留不留。

引擎仓名已定：`garden-graph-dotnet`（2026-12-15 建仓，solution `GardenGraph.slnx`）。

## D4 fixture 的跨语言来源

**决定**：`fixtures/*.json` 以 TS 仓库为准，C# 侧以**版本号引用**同一份文件，不手工复制。

可选做法：git submodule、发布成 NuGet 内容包、或 CI 里按 tag 拉取。倾向 NuGet 内容包——dotnet 侧还原依赖时顺带拿到基线，不需要开发者记得 `submodule update`。

**2026-12-15 落地（过渡方案）**：C# 仓库先复制一份快照到 `garden-graph-dotnet/fixtures/`，并在 `tools/sync-fixtures.ps1` 里放同步脚本；定位顺序是「显式参数 → 本仓快照 → 同级 TS 仓库」，代码在 `tests/Alexinea.GardenGraph.RenderProbe/Fixtures.cs`。

为什么先复制而不是直接做内容包：副本只用改三行路径解析，一次就能让单仓 clone 与 CI 跑起来；内容包要先定包名、版本策略、`contentFiles` / `PackageCopyToOutput` 的写法，并且每改一次 fixture 都要发一次包。等规范进 1.0、准备正式发 NuGet 时再换，换的时候只动解析逻辑，测试代码不动。

约束：快照目录不手改，改 fixture 一律回 TS 仓库改、再跑同步脚本（脚本会打印 SHA-256 前 12 位）。

## D5 跨语言验收看分布，不看单 seed 数值

**决定**：力导向布局的跨语言验收只判"落在 seed 分布带内 + 同运行时确定性"，不判与 TS 单 seed 基线的差值。

触发原因：C# 引擎首轮实现对不上 TS 的 seed 7 指标（avg 82.01 vs 90.79），一开始被判为移植 bug。随后用 `tools/seed-variance.mjs` 采样 TS 自己在 seed 0–9 的波动，发现 crossings 就在 24–51 之间跳、`spread` 从 362 到 515。C# 的数值落在分布中间——**没有 bug，是判据错了**。

教训：给混沌系统设阈值，必须先量它自己的方差。否则阈值只是在测运气。分布带落在 `fixtures/metrics-seeds.json`，由 `node tools/seed-variance.mjs --write` 生成。
## D6 IPainter 抽象由 Avalonia 后端验证

**决定**：`IPainter`（八个原语）作为 C# 侧唯一的渲染契约保留，不再扩展。Avalonia 12.2.1 后端在 260 行内完成，且与 WPF 后端共用同一份 `PixelProbe` 判据、同三态（浅色 / 深色 / 聚焦）全部通过。

实测对照（1000×700，seed 7，garden-41）：

| 指标 | WPF | Avalonia |
| --- | --- | --- |
| 内容像素（浅色） | 51,340 | 52,002 |
| core / render / inter / eco | 4992 / 5772 / 5246 / 9400 | 5015 / 5763 / 5253 / 9407 |
| 凸包内部像素（聚焦） | 101,313 | 101,050 |

差异全部落在抗锯齿与字体度量上。这说明"平台无关绘制逻辑 + 八个原语"足够表达当前视觉，**不需要**为了某个平台往契约里加路径/渐变原语——凸包的圆角是在引擎里用二次贝塞尔摊平成多边形的。

**附带修正**：两个后端的配色属性都叫 `Palette`，不叫 `Theme`——Avalonia 的 `StyledElement.Theme` 已占用这个名字，继续用会引入有歧义的隐藏。

**未验证**：AwAUI 仍只做 spike（D2）。它的 `AwAUI.Headless` 截图能力值得 1 人日验证，但不应影响首发范围。

## D7 AwAUI spike：技术上通过，仍然不进首发

**决定**：spike 的结论是"能画、画得像"，但 D2 的结论不变——首发不包含 AwAUI 后端，代码留在 `garden-graph-dotnet/spike/AwAuiProbe`，不进发布路径。

实测（`garden-graph-dotnet/docs/awaui-spike.md` 有完整清单）：

| 指标 | WPF | Avalonia | AwAUI |
| --- | --- | --- | --- |
| 内容像素（浅色） | 45,889 | 46,398 | 47,283 |
| 内容像素（列阵） | 51,104 | 51,724 | 52,465 |
| 凸包内部像素（聚焦） | 86,058 | 85,772 | 86,058 |
| 与 WPF 的整帧逐像素差异 | — | — | 0.79%（focus）/ 1.98%（light）/ 1.89%（array） |

`IPainter` 的实现是 148 行，零平台适配，`SoftwareRenderBackend` 是纯托管光栅器——不需要窗口也不需要 GPU 就能出图，比 WPF（要 STA 线程）和 Avalonia（要 headless 包）都更适合放进 CI 做黄金图回归。

不进首发的理由：仍是 0.2.x，API 会漂；但漂移的代价已经被这次 spike 量化了——**最多重写这 148 行**。原来列的两条前置门槛（补窗口宿主、量滚轮单位）已经清掉，见下。

窗口宿主也跑通了（`spike/AwAuiHost`）：真窗口 + `GPU (Direct3D 11)` 后端，1000×700，指针、滚轮、焦点、惯性全部工作。两个真实坑被量出来并回灌到共用常量与三端视图：

- **滚轮单位**：一格 = `DeltaY ±100`、`DeltaMode = Line`、`IsPrecise = False`。按 DOM 的 Line(×16px) 换算会一格跳 11 倍。按"数值等价像素"处理，一格 ≈ 1.16×，与 WPF 的 ±120/格折算后同值。
- **画布尺寸**：根节点 measure 预算里高度是 `Infinity`，兜底成固定值会在窗口底部留空白带；要拿 `UIHost.Root.ViewportSize` 撑满并 `InvalidateLayout()`。

未验证：DPI 缩放、多显示器、IME、无障碍、NativeAOT。三项前置门槛已清两项，"能不能画、能不能交互"不再存疑，剩下的是"能不能维护"与"值不值得"。

## D8 AwAUI 转正（2026-12-15）

**决定**：AwAUI 从 spike 转为正式后端，与 WPF、Avalonia 同级。D2 与 D7 的"不进首发"到此失效，但保留原文作为决策历史。

落地方式（`garden-graph-dotnet`）：

- 新增 `src/Alexinea.GardenGraph.Awaui`（`AwAuiPainter` + `AwAuiGraphView`），只依赖 `AwAUI.Graphics / Platform / Text / UI` 四件套，不碰 `AwAUI.Desktop.Windows`——平台与窗口后端的选型留给宿主。
- `spike/AwAuiHost` 与 `spike/AwAuiProbe` 保留：前者是最小活样例，后者是 CI 里的离屏体检。两者都改为引用新项目，不再各自持有一份 painter（此前是两份副本，改一处漏一处）。
- 库里的视图用 `Log` 回调输出诊断，不再直接写文件（`HostLog` 是宿主的事）。

转正的门槛判断：`IPainter` 的实现只有 ~150 行，漂移成本可控；窗口、输入、滚轮单位这三件最容易翻车的事已经实测过；剩下 DPI、多显示器、IME、无障碍属于"用起来之后补"的项，不阻断发布。

风险声明照旧：AwAUI 仍是 0.2.x，锁 `0.2.16`，升级当小版本变更处理（要重跑三态离屏体检）。

## D9 三个框架示例宿主：保留，不删除

**决定**：`D:\Development\alexinea\garden-graph-wpf` / `-avalonia` / `-awaui` 三个目录保留，定位为**外部使用者视角的示例宿主**，各自独立成仓，用 `PackageReference` 消费 NuGet 包。

理由：库内 `samples/` 下的 demo 走 `ProjectReference`，验证不了"打包之后别人能不能用"——缺依赖、少 contentFiles、只带 Debug 资产这类问题，只有独立仓 `dotnet add package` 才会暴露。三个目录现在是空的，各有一份 README 写明定位与计划，不删。

## D10 卡片尺寸：引擎给默认值，宿主可按类型覆盖

**决定**：卡片尺寸表进 core（`DEFAULT_CARD_SIZE`），宿主可传 `shapes.size` 按类型整条覆盖，未登记类型回落 `fallback`。**是否画卡片由宿主开关**（`shapes.card` 或节点自己写 `shape: "rect"`），引擎绝不自动推断。

候选方案与代价：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 把插件 `CARD_SIZE` 原样硬编码进 core，全部节点默认卡片 | 引擎被《世界拼图》的视觉决策绑死；更严重的是默认值一变，`layout-garden-41.seed7.json` 与 `metrics-seeds.json` 两套基线全部失效 |
| B | 引擎完全不认尺寸，只收 `w/h` | 五个前端各写一套默认值，必然漂移——卡片尺寸分叉正是当前"只有插件会画卡片"的根因 |
| **C（采用）** | 引擎内置默认值 + 宿主按类型覆盖 + 形状由宿主开关 | 多一个可选参数；需要写清"形状归宿主、尺寸归引擎"的分工 |

落地契约（`packages/core/src/shapes.ts`）：

- `normalizeGraph(input, { shapes })` 把 `shape/w/h` 写进节点，圆节点不写——默认路径的归一化输出与引入形状之前**逐字段相同**；
- 形状不进 `structuralSignature`：改尺寸不该触发重排，签名只认结构与 type；
- `radiusPx` 保持"按度算的视觉半径"，**不吃卡片尺寸**，原因见 D11。

判据：正式版插件删掉本地 `CARD_SIZE`、改为 `import { DEFAULT_CARD_SIZE }` 后，卡片图谱像素输出不变。

## D11 矩形进引擎：靠"装箱后处理"，不靠外接圆半径

**决定**：不在 `forceLayout` 里用矩形尺寸做分离，而是保留力导向（圆半径）产出拓扑形状，再用一层独立的**卡片装箱**（`cardPack`）把节点按卡片实际尺寸摊开、做 AABB 分离。

这条修正推翻了原提议的"外接圆半径"（原方案 C）。算一下就明白：

- 196×68 卡片，半对角 103.7px；`WORLD_SCALE = 300` → 等效半径 0.346 世界单位；
- 两张卡最小中心距 = 0.346×2 + 0.014 ≈ 0.706；
- `forceLayout` 把图归一化到 ±0.86，直径 1.72 → **一排最多放 2.4 张卡**；
- 105 张卡不重叠需要约 15.6 世界单位²，而 ±0.86 只有 2.96 —— 差 5.3 倍。

也就是说，尺寸口径（卡片是固定的屏幕像素）与坐标口径（布局是固定的 ±0.86）根本不同量级：**要么卡片缩到读不清，要么布局必须允许超出归一化范围**。外接圆只是把重叠从"没算到"变成"算错"，改变不了结论。

插件已经踩过这条路，做法正是装箱（`cardLayout()`，约 130 行）：按卡片面积反推目标 bbox（`sqrt(area/aspect)`）、按比例放大坐标、跑 200 轮矩形分离 + 0.008 弱回锚、再跑 420 轮纯分离到无重叠。这套算法与力导向解耦，可原样移植，且不触碰现有数值基线。

代价与后续：

- 卡片模式下布局坐标不再落在 ±0.86，`fitCamera` 必须按**卡片外沿**算 bbox（插件里对应 `fitView` 的 `hw/hh` 处理），否则最外圈卡片被裁；
- `layoutMetrics().overlaps` 需要按形状分派，矩形用 AABB 判重叠，否则指标继续按圆算、骗人；
- `cardPack` 的输出同样要做 `toFixed(4)` 量化，跨语言才能逐点比。

判据：105 张卡零重叠；同 seed 下与 WPF / Avalonia / AwAUI 的装箱结果一致（新增 fixture）。

## D12 卡片端口：坐标在 `buildScene` 生成，由五端共用

**决定**：边的端点坐标（`x1/y1/x2/y2`）在 `buildScene` 里算，写进 `SceneEdge`；端口几何（`rectPort`）进 core 的几何模块，成为 `portPoint(node, toward)`。

为什么不在渲染时算：五端各算一遍"中心连线与矩形求交"，矩形 + 圆角 + 端口偏移很容易某端算错，而错的表现只是"线差了几个像素"，极难发现。

为什么不在 `layoutForGraph` 里算：布局阶段拿不到最终坐标（节点还在动）。`buildScene` 本来就是每帧把 `Layout` 翻成 `Scene` 的地方，缓存失效问题天然不存在。

为什么不让端口参与力导向：端口位置随边变化、边又随端口变化，会把 760 次混沌迭代推向震荡。

判据：卡片图谱连线全部止于卡片边缘、端口圆点位置正确；`screenToWorld` 往返无偏移。

## D13 卡片可读下限：自动适配守 168px，显式「适配」才铺满

**决定**：`createGraph` 新增 `readableCardWidth`（默认 `CARD_READABLE_WIDTH = 168`）；自动适配（挂载、切模式、换图复位）走 `fit({ readable: true })`，把最窄的卡片兜到 168px 宽；显式「适配」按钮、双击复位、`0` 键仍走严格 fit，把整张图铺满视口。

问题从真实数据来：105 节点 / 150 边切成卡片后，820×596 的窗格里严格 fit 只给 39px 卡宽——看得见排布，读不出任何一个字。原插件早就遇到过，做法是在 `fitView` 里加了一条 `readable && cardMode ? Math.max(next, 0.86) : next`，即 0.86 × 196px ≈ 168px 的下限，宁可首屏只放 20 张让人平移。

候选方案：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 引擎不管，宿主每次自己算相机 | 五个前端各写一遍下限公式，必然漂移；`fit()` 的语义在宿主侧被绕开 |
| B | 全局把相机最小倍率抬到可读音 | 圆点图也被抬高，缩不出去；`ZOOM_LIMITS.min` 是交互钳制，不该承载卡片语义 |
| **C（采用）** | `fit(options)` 加 `readable` 开关 + `readableCardWidth`，只在自动适配时生效 | 多一个参数；要写清「引擎自动适配 vs 宿主显式适配」的区别 |

落地契约：

- 下限按**最窄的卡片**算（`scaleForCardWidth(narrowest, floor)`），这样 keyword 卡不低于 168px、其他卡自然更宽；
- 只作用于 rect 节点；图里没有卡片时 `fit({ readable: true })` 与 `fit()` 完全等价；
- 宿主可传 `readableCardWidth: 0` 关掉下限，或按自己的视觉规范给别的数。

判据：105 张卡自动适配后卡宽 ≥ 168px；严格 fit 后全部卡片外沿落在视口内；两者都不产生重叠。


## D14 运行期开关放句柄上，不重建实例

**决定**：`GraphHandle` 增加 `setCards(cards)` / `setShapes(shapes)` / `setTheme(theme)`；`createGraph` 保留原始 `LooseGraph`，改形状时从它重新归一化，改配色只重绘。

问题从两个绑定来：M5 时 `shapes` 与 `theme` 都是建立期参数，demo 想切卡片只能 `destroy()` 再 `createGraph()`。重建的代价不只是性能——相机、选中、焦点凸包全丢，用户正看的那块会跳回全图。宿主换个配色就把视角洗掉，这是不能接受的交互。

候选：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 宿主自己存相机和选中，重建后回灌 | 五个前端各写一遍回灌逻辑；回灌本身就是易错代码 |
| **B（采用）** | 引擎持原始图 + 三个运行期方法，内部走同一条 `planSwap` 路径 | 引擎多存一份原始图引用；`setShapes` 要比 `setMode` 多做一次归一化 |
| C | 只给 `setTheme`，形状仍要求重建 | 卡片开关是最高频的开关，最需要留视口的那一项反而没解决 |

落地契约：

- `setCards(true)` 等价 `setShapes({ card: true })`，共用一份常量对象，反复开关能命中 `===` 短路；
- 改形状后按 `fit({ readable: true })` 重算，只有可读下限能改倍率，相机中心不动；
- `setTheme(undefined)` 回默认主题，宿主把 prop 撤掉不会停在旧配色上；
- `createSync` 的差异顺序固定为 `setGraph → setMode → setCards → setSearch → setFocus → setTheme`：先换数据、再换形状、再算命中（命中要跑在新场景上）、再定位、最后换色；新增的三个 target 方法都是可选的，0.1 写下的自定义 target 不会崩。

验收：`tests/sync.test.ts` 逐条钉住顺序与短路；`tests/bindings.dom.test.ts` 在 jsdom 里挂真组件断言形状与底色；`tools/bindings-smoke.mjs` 在 headless Chrome 里点真按钮、读 `window.__garden.scene`（41 节点全变矩形、三模式都保持卡片、换子集 20 张、关掉回点图）。

## D15 拖动即钉住：钉住表是叠在布局上的覆盖层，不进布局算法

**决定**：`canvas` 控制器持一张钉住表（`id → 世界坐标`，4 位小数），每次落布局、换形状、换模式、换图之后都把它叠回去；`GraphHandle` 增加 `pinned` / `pin` / `unpin` / `setPins`，`createGraph` 增加 `pins` 与 `onPinsChange`；`renderFrame` 增加 `options.pinned` 画标记。回移清单第 5 项（拖拽节点 / 双击钉住）按此落地。

问题从插件来：《世界拼图》的图谱自带 760 tick 的活体模拟，拖节点是改 `fixed = true`、松手改回 `false` 并给它一个冲量，邻居被弹簧拽着走。garden-graph 的布局是纯函数 + fixture 钉死的（core 不许有状态），没有可改的 `fixed`。硬在引擎里再养一份模拟器，会把"同 seed 同坐标"的跨语言契约弄脏。

候选：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 拖拽只改 `scene` 坐标，不落盘 | 一切重排（切模式、开关卡片、`setGraph`）都把拖过的位置收回布局；换形状必然复原 |
| **B（采用）** | 钉住表叠在 planner 布局之上，落盘走 `onPinsChange` | 拖动时整份重建场景（105 节点约零点几毫秒）；不做活体模拟，邻居不跟手 |
| C | 在 core 加带状态的力模拟器，支持 fixed | core 的纯函数契约与跨语言对拍全部要重写；.NET 五端跟着背一份模拟器 |

落地契约：

- 主键按在节点上：按下记下抓取偏移（指针世界坐标 → 节点中心），位移过了 `CLICK_SLOP`（4px）才算拖动；没过的仍当点击（选中 + 聚焦），手抖不会把节点钉死。右键（`button !== 0`）不进入节点拖拽；
- 拖动中每一步把节点位置写进钉住表并重建场景，连线端点与卡片端口随节点走；拖动的节点同时成为 `hoverId`，邻域高亮与凸包跟着它——这是静态引擎里"带出邻域"的等价表达，不做邻居位移；
- 双击节点：已钉住就解除（回到布局坐标），没钉住就钉在当前位置；双击空白仍是 `fit()`（旧行为保留，并补上 `destroy` 里的监听器摘除）；
- 钉住在 `setMode` / `setCards` / `setShapes` / `setGraph` 里原样保留，节点从 `setGraph` 消失时它的钉住一起丢掉；
- `onPinsChange` 只在用户动作（拖动松手、双击、`pin`/`unpin`）时发一份可 JSON 化的 `{ id: [x, y] }` 快照；`setPins` 是宿主下发，不回声；
- 钉住坐标量化到 4 位小数，与布局输出同口径；钉到 ±0.86 框外不拒收，`fit()` 的包围盒自然把它算进去；
- 标记画在节点右上角（圆点是半径外 45°，卡片是卡外角上），与悬停 / 聚焦的强调色描边不冲突（实心点 vs 描边环）。

验收：`tests/drag.test.ts` 12 例（拖动落位与钉住、连线端点跟随、点击与手抖不误钉、缩放后按 `screenToWorld` 折算、跨 `setMode`/`setCards` 保持、双击开关、空白双击复位、`pin`/`unpin`/`setPins`/初始 `pins`/节点消失清钉）；`tests/pins.test.ts` 8 例（量化、拒收非有限数、不修改入参、快照往返）；`tests/renderer.test.ts` 增两例断言点图与卡片各多两颗标记 arc。

未做：邻居不跟手（方案 C 的模拟器），以及绑定层（React / Vue）对 `pins` 的 props 透传——两项都留给后续。

## D16 悬停卡片不进引擎：只报 `onHover(id, point)`，浮层归宿主

**决定**：`createGraph` 增加 `onHover(id, point)` 回调，句柄增加只读的 `hoverId`；引擎不画任何浮层 DOM（回移清单 #4）。

插件的悬停卡片（`src/ui/hover-tip.ts`）是一张 376px 的 DOM 浮层：圆头像、中英文名、胶囊标签、简介七行截断，靠 `schedule(card, x, y)` 延迟 120ms 出现、`move(x, y)` 跟手、`hide()` 收起。它的内容全来自宿主的档案库（人物头衔、事件摘要、关键词定义），引擎手里只有 `id / label / type / degree`——放进引擎既画不对，也违反"引擎不认识宿主"的边界。

候选：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 引擎带一套内置 tooltip（label + degree） | 与宿主浮层两套视觉；真要用还得换成宿主的，白写 |
| **B（采用）** | 引擎只报 `onHover(id, point)`；浮层由宿主画 | 宿主多写几十行定位与显隐；换来引擎零 DOM、五端同一份事件语义 |
| C | 只报 `onHover(id)`，坐标宿主自己从 `pointermove` 听 | 宿主得在画布上再挂一个监听器，和引擎的命中判定各算一遍，边缘处两边不一致 |

落地契约：

- `point` 是相对画布左上角的 CSS 像素（`pointOf(event)` 同口径）；宿主加 `canvas.getBoundingClientRect()` 即视口坐标；
- 进入节点：回调 `(id, point)`；**在同一个节点上继续挪**：继续回调 `(id, 新 point)`——同一个 id 连续出现就是"还悬着，只是动了"，宿主据此区分插件的 `schedule` 与 `move`；离开节点或离开画布：`(null, null)`；
- 指针一按下就回调 `(null, null)`（与插件 `pointerdown` 里 `hoverTip?.hide()` 一致）：拖画布时顺带清掉 hover，拖节点时保留 `hoverId` 供邻域高亮，但拖动过程中不再报悬停位置；松手后指针再动一下，同一个 id 会重新报出；
- 悬停的节点从 `setGraph` 消失：清空并回调 `(null, null)`；
- `setHover(id)` 是宿主自己下发的程序状态，不触发 `onHover`（不回声），与 `setFocus` 语义一致；
- 新增 `pointerleave` 监听并在 `destroy` 里摘除。

验收：`tests/hover.test.ts` 8 例（进入报 id 与画布内坐标、同节点移动继续报新坐标、离开节点报 null 且空白处不再报、pointerleave 清空、按下收起且拖画布期间不报、拖节点期间不报而松手后再动重新报、`setHover` 不回声、`setGraph` 换走节点时报 null）；`sample/live.html` 加了一张宿主自绘的 `#tip` 浮层；`tools/interaction-smoke.mjs` 在真浏览器里断言悬停出现、移到空白收起、按下收起（从 7 项增到 10 项）。

未做：绑定层（React / Vue）的 `onHover` props 透传，以及复制插件里把 `#tip` 换成真正的 `HoverTip` 卡片——都留给正式版插件切换依赖时一起做。

## D17 头像与叠加层：引擎画头像盘，宿主画气泡；两者共用一份每帧节点表

**决定**：`createGraph` 增加 `avatar(node)` 与 `drawOverlay(ctx, frame)` 两个钩子（回移清单 #3）；`renderFrame` 的 `RenderOptions` 同步；新增导出 `avatarRadius(screenRadius)`、`AVATAR_RADIUS`、`isDarkTheme(theme)` 与 `OverlayFrame` / `OverlayNode` 类型。头像图片的解码与缓存归宿主；裁圆、半径换算、邻域压暗、隔离环归引擎；扩散气泡等引擎不认识的东西由宿主在 overlay 里画。

《世界拼图》的头像气泡有三块语义：头像图片按 vault 路径解码缓存（`avatarFor`）、头像圆替代类型色圆点（`drawRadius = max(10, min(18, r*1.35 + 3))`）、开头像时给该类型节点放一圈 0.9s 的扩散气泡（`bubbleStart`）。前两块与引擎现有的节点绘制绑定在一起，第三块是纯附加。

候选：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 只开通用 `drawOverlay(ctx, frame)`，头像也由宿主画 | 头像圆的半径、压暗、隔离环要在五端各写一遍，必有像素级漂移；底层圆点被头像盖不干净（高 degree 节点头像圈比圆点小） |
| B | 只开 `avatar(node)` 钩子，气泡也塞进引擎 | 气泡是宿主按类型开关的瞬态动画，引擎多背一份时间状态；其它角标、注记还得再开口子 |
| **C（采用）** | `avatar(node)` 进节点绘制（替代圆点、接管环与钉住点），`drawOverlay(ctx, frame)` 作通用后出口子，二者共用 `collectVisuals` 算出的每帧节点表 | 引擎多一次每帧节点遍历（41 节点微不足道）；`Canvas2D` 接口增补 `clip` / `drawImage` 两个方法（0.x 类型面小改） |

落地契约：

- `avatar(node)`：返回已解码的图片（`CanvasImageSource`）；返回 `null` / `undefined` 或未提供时该节点照旧画类型色圆点。引擎不发起加载，不催重绘；图片到位后宿主自己调 `handle.render()`；
- 头像圆半径 `avatarRadius(radius) = clamp(r × 1.35 + 3, 10, 18)`，输入是引擎画圆点的屏幕半径（`node.radius × k`，含 intro）；方形居中裁切（取 `min(w, h)` 的中点方块）后圆形 `clip`；外圈 `r + 1.3` 的底色隔离环（宽 2.2、不透明度 `alpha × 0.92`）+ `r + 0.4` 的发丝线（深底 `rgba(255,255,255,.16)`、浅底 `rgba(0,0,0,.13)`，由 `isDarkTheme` 按背景亮度判）；不套类型色圆环；
- 有头像的节点：搜索环 / 悬停环 / 钉住点围着头像圆算（`r + 4.5`、`r + 5`、右上 45° 外），`degree ≥ 6` 的光晕不画（隔离环已经做了同样的事）；卡片节点不吃 `avatar` 钩子——卡片里的头像归宿主的 DOM 卡片层；
- `drawOverlay(ctx, frame)`：每帧在节点画完、标签画之前调用一次；引擎在回调前后 `save` / `restore`，宿主乱改 `globalAlpha` 之类不会污染后面的标签；`frame` 带 `scene / camera / viewport / theme / k / hoverId / focusId / matches / active` 与 `nodes: OverlayNode[]`（顺序同 `scene.nodes`，含 `screen`、`radius`、`avatarRadius`、`alpha`、`culled`、`hit`、`match`）；`alpha` 已含邻域压暗与 intro，宿主直接拿去乘自己的系数；
- 扩散气泡（宿主侧配方）：开关切换时记 `bubbleStart = performance.now()`；`age = (now - start) / 1000`，`0 ≤ age ≤ 0.9` 时对开启类型的圆节点画 `arc(screen.x, screen.y, avatarRadius + 4 + (age/0.9) × 24)`，`lineWidth 1.8`，`globalAlpha = item.alpha × (1 - p)² × 0.5`，颜色取类型色；宿主自己 rAF 调 `handle.render()` 直到 0.9s 结束，引擎不跑定时器；
- 头像钩子每帧逐节点询问（`avatarPolls` 每帧 +节点数）；宿主想关头像只需让钩子返回 `null`，无需重建引擎。

验收：`tests/renderer.test.ts` 新增 9 例（半径 10–18 钳制、头像盘替代圆点且先 `clip` 后 `drawImage`、120×80 图中心裁成 80×80 正方形、`null` 回落圆点、悬停环与钉住点围着头像圆、卡片不吃头像钩子、overlay 拿到的 `screen / alpha / avatarRadius` 与引擎一致、overlay 夹在节点与标签之间且前后 `save` / `restore`、`isDarkTheme` 按背景亮度判）；`sample/live.html` 加「头像」开关（8 个 core 节点现做 64×64 头像，点开播 0.9s 气泡）；`tools/interaction-smoke.mjs` 增 5 项（开关按下、`avatar` 钩子逐节点被询问、`drawOverlay` 画出气泡环、0.9s 后宿主停止重绘）并留截图 `artifacts/live-avatars.png`。

未做：`filter: grayscale(1)`（讣告人物遗像去色）——`Canvas2D` 最小子集没有 `filter`，需要时宿主可在解码阶段或 overlay 里自行处理；React / Vue 绑定的 `avatar` / `drawOverlay` props 透传；副本 / 正式版插件接入。

## D18 小地图是可选模块，不是引擎内置面板：读同一份 scene 与 camera，导航只调 `centerOn`

**决定**：新增独立模块 `packages/canvas/src/minimap.ts`（回移清单 #2）：`createMinimap({ container, graph, ... })` 在宿主给的容器里建一块独立 canvas（或直接用宿主已有 canvas），读主图句柄的 `scene` 与 `camera` 画全图缩略与视口矩形；纯绘图部分 `renderMinimap(ctx, view)` 与 `minimapMetrics / minimapPoint / minimapWorld` 单独导出，任何 2D 上下文都能驱动。为此 `GraphHandle` 增加 `viewport`、`theme` 两个只读 getter、`subscribe(listener)`（主画布每画完一帧回调，返回退订函数）与 `centerOn(world)`（把世界坐标点移到视口中心，倍率不变）。

插件的小地图（`buildMinimap / updateMinimap / navigateFromMinimap`）是 5250 行主循环里的三段方法，依赖主循环的 `positions()` 与内部 pane 公式。回移时要么把整个主循环搬进引擎，要么把「读什么、怎么画、点了做什么」拆成接口。

候选：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| A | 引擎内置小地图面板（自带 DOM 壳、标题栏、固定左下角） | 违反「引擎不画 chrome」；五端各有各的布局，宿主想换位置就得改引擎 |
| B | 宿主自己按 `scene` / `camera` 画小地图，引擎只给数据 | 包围盒留白、节点半径、视口反算五端各写一遍，必有像素漂移（与 #1 卡片同因） |
| **C（采用）** | 可选模块 `createMinimap`：canvas 画什么归引擎，壳、位置、标题归宿主；主图加 `subscribe` + `centerOn` 两个通用口子 | 引擎多一个导出模块与两个句柄方法；宿主多写几行 `<div>` 与标题 |

落地契约：

- `minimapMetrics(scene, width, height, padding=7, visible?)`：只统计可见节点；包围盒等比塞进 `width × height`（四周留 7px 白边）并居中；空图或画布一边不到 `2×padding` 返回 null；
- `renderMinimap(ctx, view)`：先 `clearRect` 再画；边线用 `rgba(140,140,140,.18)`（深底 `rgba(150,150,150,.16)`、宽 0.6），一条路径一次 stroke；节点有边半径 1.35 / 不透明度 0.9，孤立点 0.9 / 0.55，颜色取 `theme.types[type] ?? fallback`；两端任一被 `visible` 过滤的边不画；视口矩形由主图视口四角 `(0..width, 0..height)` 按 camera 反算世界坐标再映射，`theme.accent` 描边、宽 1、不透明度 0.85，最小 4×4 px；返回本次 `MinimapMetrics`（含可见节点数）；
- `createMinimap({ container, graph, theme?, padding?, throttle?, navigate?, visible?, onUpdate? })`：容器不是 `<canvas>`（按 `tagName` 判，不靠 `instanceof`）就新建一块 `100% × 100%` 的 canvas 挂进去，destroy 时只有自建的才删；按 `min(window.devicePixelRatio, 2)` 配像素尺寸并 `setTransform`；尺寸取 `canvas.clientWidth/clientHeight`（< 2 就置 metrics=null 等下次）；默认订阅 `graph.subscribe`，节流 120ms，被节流掉的那帧用尾部定时器补画（主图不会一直重绘）；`render(true)` 跳过节流；
- 点击 / 拖动导航：`pointerdown` 即 `preventDefault + stopPropagation`，坐标减 canvas 矩形后夹在 `[0, metrics.width/height]`，经 `minimapWorld` 反算世界坐标交给 `graph.centerOn`；`pointermove` 仅在拖拽中导航，`pointerup / pointercancel / pointerleave` 停止；`navigate: false` 或主图没有 `centerOn` 时整段失效；
- `onUpdate({ nodes, zoom })`：`nodes` 是本次可见节点数，`zoom` 是 `zoomFactor(camera)`（1 = 设计基准）；「41 节点 · 143%」这类文案由宿主拼；
- `GraphHandle.subscribe`：每次 `draw()` 之后通知，遍历监听器拷贝，回调里退订安全；`GraphHandle.centerOn({ x, y })`：`camera.x = viewport.width/2 - x*scale`、`camera.y = viewport.height/2 - y*scale`，不碰 scale，`schedule()` 重绘；`GraphHandle.viewport` / `theme` 暴露当前视口与主题；
- `MinimapSource` 只要求 `scene / camera / canvas`，`viewport / theme / subscribe / centerOn` 皆可选：宿主拿自己的渲染循环也能驱动 `renderMinimap`，没有 `centerOn` 就自动失去导航。

验收：`tests/minimap.test.ts` 24 例（映射与往返、空图与小尺寸返回 null、可见过滤缩包围盒；绘制顺序、连/孤点半径与透明度、类型配色、边过滤、视口矩形坐标与最小 4px、深浅主题边色、空图仍清屏；假 canvas 断言自建/已有 canvas、DPR 尺寸、订阅节流与尾部补帧、点按/拖拽/越界夹取/离开停止、禁用导航与无 centerOn、销毁退订与摘监听、零尺寸后补画、setTheme；与真 `createGraph` 接线断言 viewport/theme/subscribe/centerOn 以及小地图整链路）；`sample/live.html` 左下角加「鸟瞰」面板（读数 + 120px canvas）；`tools/interaction-smoke.mjs` 增 6 项并留截图 `artifacts/live-minimap.png`。

未做：React / Vue 绑定的 `minimap` 封装、双向同步的「拖动小地图上的视口矩形」以外的交互（如滚轮缩放小地图）、离线导出图片。复制 / 正式版插件把现有 `buildMinimap` 换成这个模块留给插件迁移时一起做。

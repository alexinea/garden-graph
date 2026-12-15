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

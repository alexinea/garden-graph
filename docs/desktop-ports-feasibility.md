# garden-graph · 桌面端三框架对等实现可行性评估

> 日期：2026-12-15
> 参照物：`sample/index.html`（41 节点 / 71 边视觉原型）、`docs/assessment-and-plan.md`（E1–E4 等价性定义）
> 评估对象：WPF、Avalonia、AwAUI（[awaui.com](https://awaui.com/)，MIT，`github.com/AwAUI/AwAUI`）

## 一、结论

**三者都能做到"对等"，而且共享同一个 C# 引擎；真正需要写三遍的只有十来个绘制原语。差别不在可行性，在成本、成熟度和分发形态。**

三句话：

1. **技术上都通。** 三个框架都提供立即模式的 `DrawingContext`（画线、画圆、填路径、画文本、推裁剪/变换），都是 DIP 坐标 + 平台缩放的模型，我们的相机、命中、标签剔除全是自己的数学，不依赖框架的布局与命中系统。这把移植的难度压到了"换画笔"级别。
2. **但架构必须是"一个引擎 + 一个 painter 抽象 + 三个薄后端"。** 如果按字面理解成"分别实现三个版本"，就是三份渲染逻辑、三套 bug、三条视觉漂移曲线。后端的合理体量是 150–250 行，不是 5000 行。
3. **现在还不是动工的时候。** TS 侧 `packages/core` 目前只有类型和 `fnv1a`（48 行），`canvas` 只是 re-export。此刻开 C# 线，等于第三次从插件 `src/core.ts` / `src/main.ts` 重写同一套算法——三份实现、三套偏差、没有共同基线。

## 二、先决条件：现在还不能"从 garden-graph 移植"

这一点必须先说清楚，否则工作量估算会整体错位。

| 事实 | 证据 |
| --- | --- |
| TS core 尚无布局实现 | `packages/core/src/index.ts` 只有 `GraphNode` / `GraphEdge` / `GraphData` 类型与 `fnv1a()` |
| TS canvas 尚无渲染器 | `packages/canvas/src/index.ts` 仅 `export { fnv1a }` 与类型转出 |
| 唯一的可执行参照是 demo | `sample/index.html`，41 节点 / 71 边，视觉与交互已跑通 |
| 真算法仍在插件里 | `src/core.ts:1126 forceLayout`、`src/main.ts:5258 draw`、`5710 setupPointer` |

**推论**：C# 移植的正确参照系是 **TS M1 完成后的 `core`**，不是今天的仓库，也不是插件源码。先把 `forceLayout` + 黄金数据落到 TS core，再用同一份 fixture 去校 C#，三条线才收敛到一条主线上。

## 三、架构：一个引擎 + 一个 painter + 三个薄后端

```
Alexinea.GardenGraph              模型、布局、模拟、相机、命中、标签布局（零 UI 依赖）
Alexinea.GardenGraph.Painting     IPainter / ITextMetrics / IGraphHost 抽象
Alexinea.GardenGraph.Avalonia     后端：DrawingContext 原语 + 输入 + 帧循环
Alexinea.GardenGraph.Wpf          后端：同上（与 Avalonia 版本 90% 同形）
Alexinea.GardenGraph.Awaui        后端：同上
```

引擎只输出"要画什么"，不碰任何框架类型：

```csharp
public interface IPainter
{
    void PushTransform(double scale, double tx, double ty);
    void Pop();
    void PushClip(Rect rect);
    void PopClip();

    void DrawLine(Point a, Point b, Rgba color, double width);
    void FillCircle(Point c, double r, Rgba color);
    void StrokeCircle(Point c, double r, Rgba color, double width);
    void FillRoundedPath(ReadOnlySpan<Point> hull, double radius, Rgba fill, Rgba? stroke);

    void DrawText(string text, Point origin, TextStyle style);
    Size MeasureText(string text, TextStyle style);   // 唯一必须由后端实现且结果不一致的原语
}
```

`IGraphHost` 只负责三件事：一帧的时钟（`RequestFrame`）、把指针事件翻译成世界坐标、把设备缩放比告诉引擎。

这样切分之后，`draw()` 里的绘制顺序、LOD、标签矩形碰撞、凸包推导全部只写一遍——**视觉等价由架构保证，而不是靠三边对齐**。

### 为什么不走"SkiaSharp 统一渲染器"

听起来更省事（一份渲染代码，WPF/Avalonia 都有 `SKElement`），但代价是：AwAUI 的立身之本是"零 Skia、7.12 MiB NativeAOT 单文件"，塞进 SkiaSharp 就把它变成一个普通框架；WPF 下 `SKElement` 还有 airspace 与合成层问题（叠在你的其他 WPF 控件上会打架）。**这条路线收益不抵成本，明确排除。**

## 四、三框架逐项对照

| 维度 | WPF | Avalonia | AwAUI |
| --- | --- | --- | --- |
| 绘制入口 | `Control.OnRender(DrawingContext)` + `InvalidateVisual()` | `Control.Render(DrawingContext)` + `InvalidateVisual()` | `DrawingContext` 录制到 DisplayList（官方把"canvas 式可视化"列为适用场景） |
| 帧循环 | `CompositionTarget.Rendering`（UI 线程，跟显示器刷新） | `TopLevel.RequestAnimationFrame`（官方称等价于 WPF 的 `CompositionTarget.Rendering`） | 未在文档中给出公开名称，有 `[Motion]` 源生成器与 60–120Hz 动效 → **spike 项** |
| 文本 | `FormattedText`（DirectWrite），**必须缓存** | `FormattedText`（Skia 光栅），同样需要缓存 | CPU 字形光栅 + glyph atlas，标签多时反而更省 |
| 文本测量一致性 | DirectWrite | Skia / HarfBuzz | 自研 shaping（与两者都不同） |
| 滚轮语义 | `MouseWheel.Delta` = ±120/格 | `PointerWheelChanged.Delta.Y` ≈ ±1/格 | **未知 → spike 项** |
| 指针捕获 | `CaptureMouse` / `LostMouseCapture` | `PointerCaptureLost`（易漏，漏了就是拖拽卡死） | 自有 input 路由，需核对 |
| 触控/触控板 | `ManipulationDelta` | `GestureRecognizers`（Pinch/Pull） | 文档称已落地全平台触控板手势 |
| DPI | DIP，per-monitor v2 需 app.manifest | `RenderScaling` + `ScalingChanged` | CSS px + scale |
| NativeAOT | **不支持** | 支持（有裁剪坑） | 支持，官方数据 7.12 MiB 单文件 |
| 自包含体积 | 约 70–100 MB | 约 60 MB（裁剪后更小） | 数 MB 级 |
| 跨平台 | Windows only | Win/macOS/Linux | 7 端（含 WASM、鸿蒙） |
| 成熟度 | 20 年，事实标准 | 10 年+，11/12 稳定 | **0.2.x，一周 13 个版本**，193 star / 25 fork / 257 commit |
| 官方自述风险 | — | — | 文档明写"不要因为示例能运行，就声称 Windows 已经完整生产可用" |
| 无窗口截图（做 E1 基线） | `RenderTargetBitmap` | `RenderTargetBitmap` | `AwAUI.Headless` + `tests/TestFiles/Golden/` 黄金图 |
| 后端预估工作量 | 2–3 人日 | 3–4 人日 | spike 1 人日 + 2–3 人日 |

三条判断：

- **Avalonia 是性价比最高的一个。** API 形态几乎就是 WPF 的现代版（`Render` 而非 `OnRender`，`RequestAnimationFrame` 而非 `CompositionTarget.Rendering`），跨平台，支持 AOT；而且你手上已经有真实消费者（Avalonia 桌面应用），不是为练手而写。
- **WPF 是最稳的一个，但天花板最低。** 无 AOT、Windows only；如果目标只是"给 Windows 桌面用户一个星图窗口"，它反而是最省心的——没有裁剪坑，没有跨平台字体差异。
- **AwAUI 是最有想象力、也最不该现在承诺的一个。** 它的差异化是真的（7 端 + 7 MiB + 内建 DevTools + headless 黄金图），但 0.2.x 的 API 会漂，社区只有一个人级别的带宽。

## 五、AwAUI 单独说

**它为什么值得试：**

- `AwAUI.Graphics` 直接把 `DrawingContext` + `DisplayList` + `VectorPath` + 画刷 + 位图做成公开层，正是我们需要的抽象层级；`AwAUI.Render` 是纯 C# 软件光栅器（解析式抗锯齿、描边、渐变、裁剪、图层、混合），意味着**没有 GPU 也能确定性出图**——这对 E1 的像素基线是天然利好。
- `AwAUI.Headless` 能无窗口渲染并截图，仓库自带黄金图回归（`AWAUI_UPDATE_GOLDEN=1 dotnet test`）。我们想做的"三后端快照对比"，在它这里几乎是白送。
- 分发形态最诱人：NativeAOT 单文件，几 MB，还能编到 WASM——等于把 garden-graph 送进浏览器和鸿蒙，而不需要 WebView。

**它为什么不能现在承诺：**

- 版本节奏是 0.2.x，12 月 7 日到 14 日发了 13 个版（v0.1.2 → v0.2.10）。这种节奏下，任何"发布一个 NuGet 依赖 AwAUI"的行为都是在给自己排维护班。
- 官方文档自己把 Windows/macOS 标为"需要真实硬件覆盖验证缩放、IME、无障碍、多显示器"，并明确提醒 fallback 不等于性能一致。
- 单点依赖：193 star、25 fork。作者一旦停更，这条后端就废了。

**所以：只做 spike，不做首发承诺。** spike 的验收清单（1 人日），2026-12-15 全部跑完：

| # | 验收项 | 结果 |
| --- | --- | --- |
| 1 | `DrawingContext` 是否提供：线段、圆/椭圆、任意路径（带圆角）、文本（含基线/对齐）、裁剪、变换矩阵、全局透明度 | ✅ 八原语齐全，`IPainter` 148 行实现；**没有 `strokeText`**，用 `TextLayout.AppendOutlines` + `StrokePath` 补 |
| 2 | 文本测量 API、CJK 稳定性 | ✅ `DefaultTextEngine.CreateLayout` → `TextLayout.Width`；中文标签正常，三态与 WPF 差异 0.79%–1.98% |
| 3 | 帧调度：请求下一帧、`deltaTime` | ✅ `UIHost.RequestFrame()` + `UIHost.Dispatcher.Post`，不必自己起帧循环；惯性用 `System.Timers.Timer` 16ms |
| 4 | 滚轮与指针的坐标语义、捕获语义 | ✅ 真窗口验证。滚轮一格 = `DeltaY ±100 / DeltaMode=Line`，`DeltaMode` 不可信，按像素等价；指针 `PointerId=0 / PointerType=Mouse`，`Element.SetPointerCapture` 可用 |
| 5 | `AwAUI.Headless` 渲静态帧与 `sample/index.html` 比对 | ✅ 三态出图 PASS；与 WPF 整帧逐像素差 ≤2%，凸包内部像素完全相同 |

五项全过。另有两个只靠窗口才能发现的坑：根节点 measure 给的高度是 `Infinity`（兜底成固定值会留空白带，要拿 `UIHost.Root.ViewportSize`），以及 `DrawingSurface.Ref` 默认 `null`（不自己 new 就永远拿不到焦点）。细节与复跑命令见 `garden-graph-dotnet/docs/awaui-spike.md`，三端对齐表见 `garden-graph-dotnet/docs/port-parity.md`。

## 六、E1 的修正：跨框架怎么算"对等"

原报告的 E1 是"像素差 ≤2%"，那只在同后端跨版本时成立。跨框架必须拆开，否则永远验收不完：

| 层级 | 判据 | 可达性 |
| --- | --- | --- |
| **E1a 同后端跨版本** | 同一 fixture，像素差 ≤2% | 可达，作为回归门槛 |
| **E1b-i 解析布局**（星座、列阵） | 节点坐标逐点一致（容差 1e-6）、边集合一致 | 可达，TS 侧已锁进 fixture |
| **E1b-ii 迭代布局**（力导向） | 落在 seed 分布带内（`fixtures/metrics-seeds.json`，带外留 10% 余量）+ 同运行时确定性；逐点差异只存档 | 可达；"逐点一致"与"对单 seed 设阈值"均已被实测证伪 |
| **E1c 跨后端文本** | 标签集合差异 ≤2%（绝对数 ≤1 个）、字形位置差 ≤1.5px | 只能"接近"，不可"相同" |

三个必须提前知道的坑：

1. **浮点不是 bit-exact，且迭代会把它放大成灾难。** 原先我写"差 1 ULP，放大到 1e-3 量级"，M1 实测把这个估计打穿了：仅仅把输入 JSON 的节点数组倒序，同一节点的坐标就从 `0.2859` 变成 `0.3906`——**0.1 个世界单位，放大约 15 个数量级**。C# 引擎按规范实现后，与 TS 的逐点最大偏差是 **1.35**。真正要钉死的是**求和顺序**：节点排序、弹簧排序、tick 内四步的先后，缺一条就换个结果。
2. **连"指标带"也不能对着单 seed 定。** 同一张图换 seed 0–9，TS 自己的 crossings 就在 24–51 之间跳，`spread` 从 362 到 515。所以跨语言验收只能看分布带（C# 实测四项指标全部 inside），把单 seed 数值当门槛会把正常抽样误判成 bug——C# 首轮就是这么被误判的。
2. **能逐点对齐的只有解析式布局。** 星座布局每个节点只做一次 `cos`/`sin` 加一次乘法，末位误差远小于 1e-4 的量化步长，所以它跨语言可以做到 1e-6。这也是为什么 fixture 里要单独存一份 `constellation`——它是 C# 端口唯一能当硬门槛的靶子。
2. **文本度量天然不一致。** DirectWrite、Skia、AwAUI 自研 shaping 对同一串中文的 advance width 会差 1–3%。标签碰撞是"先到先得"的贪心算法，1% 的宽度差就足以让某个标签从"放得下"变成"放不下"。E1c 的 ≤2% 就是为这个留的口子。
3. **半径公式里的 `sqrt(degree)` 必须用同一个实现。** 这类"看起来无害"的数学函数是跨语言移植最常见的偏差源，统一成 `Math.Sqrt` 并写进 fixture 契约。

顺带一句：`awaui` 的 headless 黄金图能力，让 E1b/E1c 可以在 CI 里跑，不需要起窗口——这是它相对 WPF/Avalonia 的一个真实工程优势。

## 七、工作量与里程碑

以"引擎 + 一个后端 + 一致性测试"为一条完整交付线：

| 工作项 | 内容 | 人日 |
| --- | --- | --- |
| C# 引擎 | 模型、force/array 布局、凸包、相机、命中、标签布局、`fnv1a`（从 TS 逐函数翻） | 4–5 |
| fixture 与一致性测试 | JSON 输入/期望坐标/指标 + 三后端契约测试 | 2–3 |
| Avalonia 后端 | `IPainter` 实现 + 输入 + 帧循环 + `FormattedText` 缓存 | 3–4 |
| WPF 后端 | 同形改造，差异仅在帧循环与滚轮常量 | 2–3 |
| AwAUI | spike 1 + 后端 2–3 | 1–4 |
| 打包与示例 | 3 个 NuGet + 3 个 sample 应用 | 1–2 |

- **Avalonia 首发（引擎 + 后端 + 测试 + 打包）：10–12 人日。**
- **加 WPF：+3 人日**（复用 Avalonia 的 painter，只换 host 与文本缓存策略）。
- **加 AwAUI：+1 人日 spike，通过后再 +3 人日。**

对照原报告"v0.1 约 10–14 人日"——两个数字不是相加关系：C# 引擎和 TS core 是同一套算法的两次落地，**先做 TS 再做 C#，第二次会快 30–40%**；反过来并行开工，两边都会慢。

## 八、建议路线

1. **先补 TS M1。** `forceLayout` + `assignLayout` + 黄金数据（78 节点 / 101 边真实缓存）落到 `packages/core`，产出 `fixtures/*.json`。这是三条线共同的锚。
2. **C# 独立仓，不塞进 TS 仓。** `D:\development\alexinea\garden-graph-dotnet`：`Alexinea.GardenGraph`（`netstandard2.0` + `net8.0`，零依赖）+ 三个后端包。理由：工具链（dotnet vs pnpm）、发布节奏（NuGet vs npm）、CI 都不同；同一个仓会被迫做双栈 CI。
3. **Avalonia 先做**，因为它是唯一有真实消费者的后端。
4. **WPF 跟随**，同一周内完成，成本是换 host。
5. **AwAUI 只做 spike**，用 `AwAUI.Headless` 出图比对；过了再谈发布，不过就归档结论。
6. **fixture 共享方式**：TS 仓的 `fixtures/` 为准，C# 仓以 submodule 或"拷贝 + 版本号字段"同步，CI 校验版本号与文件哈希一致。

**明确不做：** 三套独立渲染逻辑；SkiaSharp 统一渲染器；为 AwAUI 承诺发布时间。

## 九、风险表

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| TS M1 未完成就开 C# 线 | 三份实现三套偏差，永远对不齐 | 先 M1，后 C#；fixture 为唯一裁判 |
| 浮点求和顺序不一致 | 坐标差一个分支，E1b 永远不过 | 逐函数对照 + 容差断言 + 固定求和顺序 |
| 文本度量差异 | 标签集合不稳定，快照测试红一片 | E1c 允许 ≤2% 差异；快照按后端分别存基线 |
| `FormattedText` 每帧构造 | 1000 标签时帧率崩到个位数 | 按 (text, size, weight) 缓存，头像 `Freeze()` |
| AwAUI API 漂移 | 后端随时要改 | 只 spike；painter 抽象隔离，换框架成本 = 重写 200 行 |
| WPF 软件渲染（RDP/虚拟机） | 帧率骤降 | E3 的 30fps 目标只在 GPU 路径承诺，文档写明 |
| 无障碍缺失 | 读屏软件读不到图 | 暴露一个"节点列表"自动化对等物，作为最低义务 |
| 双仓版本漂移 | TS 与 C# 行为分叉 | fixture 版本号 + 哈希校验进 CI |

## 十、待拍板

1. **第一个真实消费者是谁？** 决定先做哪个后端（我按"已有 Avalonia 应用"推测是 Avalonia，需你确认）。
2. **AwAUI 是否接受"仅 spike、不进首发"？**
3. **C# 独立仓 + fixture 以 TS 为准，是否同意？** 还是希望单仓双栈。
# 回移清单：Obsidian 视图里多出来的能力

> 判断依据：`D:\Development\alexinea\garden-graph-obsidian`（《世界拼图》的 garden-graph 试验副本）
> 现状：garden-graph 0.1.0 + M5 绑定；试验视图跑在同一份真实数据（105 节点 / 150 边）上

## 为什么会有这份清单

《世界拼图》的图谱视图比 garden-graph 早，也做得更细。重构的方向不是让插件退回
garden-graph 的能力，而是把插件里已经验证过的能力**回移**到 garden-graph，
再让插件变成一层薄适配。所以先列清楚"差什么"，再决定顺序。

## 清单

| # | 能力 | 现在的实现位置 | 回移形态 | 优先级 |
| --- | --- | --- | --- | --- |
| 1 | 卡片图谱：每类节点一套卡片尺寸（`person 196×68` / `event 212×80` / `keyword 184×58` / `organization 200×68`）、端口圆环画在卡片边框线上、DOM 卡片层与 canvas 双视图切换 | 插件 `main.ts`：`CARD_SIZE`、`cardHalf()`、`rectPort()`、`rebuildCards()`、`createCardEl()`、`syncCards()` | 引擎侧新增"第二层"：矩形节点 + 端口几何 + 矩形命中；DOM 卡片层由宿主渲染，引擎只给屏幕坐标 | **P0 · 已回移**（见下） |
| 2 | 小地图（视口矩形 + 全图缩略） | `buildMinimap()` / `updateMinimap()` | 引擎可选模块：独立 canvas，读同一份 scene 与 camera | P1 |
| 3 | 头像气泡（人物/组织头像，按类型扩散动画） | `resolveGraphAvatar()`、`avatarFor()`、`bubbleStart` | 引擎开 overlay 钩子：`drawOverlay(ctx, frame)`，头像由宿主解码与缓存 | P1 |
| 4 | 悬停卡片（DOM 浮层，含简介、头衔、关系数） | `src/ui/hover-tip.ts` | 不进引擎；引擎只需 `onHover(id, screenPoint)` 回调 | **P1 · 已回移**（见下） |
| 5 | 拖拽节点带出邻域、双击钉住 | `setupPointer()` | 引擎内：指针拖动改变固定位，双击解除 | **P1 · 已回移**（见下） |
| 6 | 进场动画（1.15s 从中心展开）、`simAlpha` 收敛 | `advanceAnimation()` | 引擎内：`intro` 与 `simAlpha` 两个时序量进 renderer | P2 |
| 7 | 力学四参数滑杆实时调参 | `forceInputs` + `forceConfig()` | 引擎暴露 `setOptions(ForceOptions)` + 重排 | P2 |
| 8 | 类型/国家过滤 chip、深度 1–3 下钻 | `isTypeVisible()`、`relatedGraphNodes()` | 引擎内：子图视图（`setFilter` + 深度邻域） | P2 |
| 9 | 焦点环可视化、键盘可达性、无障碍标签 | **两边都没有** | 横切需求，跟 P1 一起做 | P2 |

## 已知的数值分叉（不影响回移，但要记住）

同一份数据、同一算法，两条实现的坐标**不会逐点一致**，因为：

1. 半径公式不同——插件 `3.4 + √degree×2.1`（上限 20），引擎 `4.6 + √degree×2.6`（无上限）；
   半径进入模拟（`r = radius/300`），碰撞项直接改变几何；
2. 累加顺序不同——引擎把节点按 id 排序、弹簧按端点对排序（为了跨语言可复现），
   插件跟随 payload 顺序；浮点加法不满足结合律，760 tick 会把末位差放大成不同极小值。

验收口径因此是**分布带**而不是单 seed：真实数据 seed 1–7，引擎交叉数 855–1106（中位 983），
插件 1299–1470（中位 1350）。回移时若改半径策略，这条基线要重测。

## 顺序建议

先做 #1（卡片图谱）：它是宿主独有的核心差异，而且一旦引擎能表达"矩形节点"，
#2 小地图、#3 头像、#4 悬停卡片都只是"在同一个坐标上多画一样东西"，
后面几项会顺很多。反过来先做 #6/#7 这类时序与参数，回移完成后仍看不到收益。

## #1 回移现状（2026-12-15）

引擎侧已落地，副本插件已切到卡片并跑通真实数据（105 节点 / 150 边）；正式版换依赖仍待验收：

| 插件能力 | 引擎里的落点 | 差异 |
| --- | --- | --- |
| `CARD_SIZE` 尺寸表 | `DEFAULT_CARD_SIZE` + `shapes.size` 按类型覆盖（D10） | 引擎允许覆盖，插件不需要 |
| `cardHalf()` | `cardHalfWorld(node, WORLD_SCALE)` | 口径一致，都是"px / 300" |
| `rectPort()` | `rectPort(center, target, hw, hh)`（core 几何） | 逐行等价 |
| 连线端点收口 | `buildScene` 写 `SceneEdge.x1..y2` + `port1/port2`（D12） | 五端共用，不再各算一遍 |
| 卡片排布（`cardLayout()`） | `cardPack()`（D11） | 同名同算法：按面积反推地盘、AABB 分离、弱回锚、收尾纯分离；新增 `aspect` 先拉伸（对应插件 `forceAspect()`） |
| 矩形命中 | `hitTest()` 按 shape 分派 AABB | 卡片优先于圆点 |
| 卡片绘制 | `drawCard()`：白底、类型色边框与左色条、卡内截断标题 | **不等价**：插件用 DOM 卡片（图标、副标题、徽章），引擎只画"能读的矩形"；细内容由宿主 overlay |
| 可读音下限（`fitView` 的 `0.86` 倍率） | `fit({ readable: true })` + `readableCardWidth`（D13） | 引擎按"最窄的卡不低于 168px"表达，显式 `fit()` 仍是严格铺满 |

还没回移的（仍是插件独有）：DOM 卡片层的同步、双视图切换、卡片内多维内容、拖拽卡片改写缓存坐标。
引擎只保证坐标、尺寸、命中与端口正确——这三件事一旦五端各写一份，必然对不齐。
## #5 回移现状（2026-12-16）

引擎侧已落地（D15），`tests/drag.test.ts` 12 例 + `tests/pins.test.ts` 8 例覆盖：

| 插件能力 | 引擎里的落点 | 差异 |
| --- | --- | --- |
| 按节点拖拽（`dragMode = "node"`） | 主键命中节点即进入节点拖拽，抓取偏移固定，位移过 `CLICK_SLOP` 才开始 | 口径一致；卡片与圆点走同一套（插件卡片模式拖的是 DOM 卡片，引擎直接拖场景坐标） |
| `item.fixed = true` | 钉住表 `id → 世界坐标` 叠在布局之上（`applyPins`） | 插件是模拟器里的临时固定，松手即清；引擎是持久的钉住，跨 `setMode` / `setCards` / `setGraph` 保留，靠 `onPinsChange` 交给宿主存档 |
| 拖拽带出邻域（弹簧拽着邻居） | 拖动节点成为 `hoverId`，邻域高亮与凸包跟着走；连线端点、卡片端口实时重算 | **不等价**：静态引擎不跑模拟器，邻居不位移。要做真正的跟手需要方案 C 的活体模拟器，未立项 |
| 松手给冲量、双击打开节点 | 松手不再判点击、不再给惯性；双击节点改为钉住 / 解除 | 双击打开笔记是宿主的事：插件里 `dblclick` 已有 `openNode`，引擎把双击让给钉住后，宿主需要用 `onSelect` 或单击事件接管打开 |

还没回移的：与 #1 一起挂在插件侧的「DOM 卡片层同步、双视图切换」；#5 自身的尾项是绑定层（React / Vue）的 `pins` / `onPinsChange` props 透传，.NET 三端视图的同类交互也要等各自 `GardenGraphView` 跟进。

## #4 回移现状（2026-12-16）

引擎侧已落地（D16），`tests/hover.test.ts` 8 例覆盖；浮层本身按原计划留在宿主：

| 插件能力 | 引擎里的落点 | 差异 |
| --- | --- | --- |
| `updateHover()` 改变 `hoverId` 时 `schedule(card, clientX, clientY)` | `onHover(id, point)`：进入节点回调一次，`point` 为画布内 CSS 像素 | 浮层仍由宿主画（引擎零 DOM）；坐标由视口坐标改成画布内坐标，宿主加 `canvas.getBoundingClientRect()` 即回视口坐标 |
| 同一目标上继续移动时 `move(clientX, clientY)` | 同一个 id 连续回调、`point` 更新 | 口径一致：宿主按「id 变没变」分派 schedule / move |
| `pointerdown` 时 `hoverTip?.hide()` | 指针按下即回调 `(null, null)`；拖画布顺带清空 `hoverId`，拖节点保留 `hoverId` 供邻域高亮但不再报位置 | 拖节点期间插件也不弹卡片，一致 |
| `pointerleave` / `focusNode` 时 `hide()` | 新增 `pointerleave` 监听清空并回调 `(null, null)`；`setGraph` 换走悬停节点同样回调 | `focusNode` 后是否收起由宿主在 `onFocusChange` / `onSelect` 里决定 |
| 卡片模式下不弹卡片（`viewMode === "card"`） | 引擎不判断——`onHover` 照常报 id | 宿主的判断：卡片态下忽略 `onHover` 即可 |

还没回移的（仍是插件独有）：`HoverTip` 的版式与内容拼装（头像、头衔、关系数、简介七行截断）——这是《世界拼图》的档案知识，永远留在插件，副本插件与正式版切换依赖时把 `onHover` 接到现有的 `hoverTip.schedule/move/hide` 上即可。绑定层（React / Vue）的 `onHover` props 透传也未做。

剩下 P1：#3 头像气泡 overlay 钩子、#2 小地图。

/**
 * DOM 控制器：挂载画布、维持相机、把指针与键盘事件翻译成相机变化、命中与聚焦。
 *
 * M3 的交互范围：平移（带惯性）、滚轮缩放、悬停高亮、点击聚焦、搜索命中、
 * 三种布局模式切换、方向键循环、Esc 取消、双击复位。
 * 面板类 UI 不进这里——搜索框、模式按钮都由宿主画，控制器只收状态。
 */

import {
  CARD_READABLE_WIDTH,
  WORLD_SCALE,
  ZOOM_LIMITS,
  fitCamera,
  layoutBounds,
  nearestIndex,
  panBy,
  scaleForCardWidth,
  screenToWorld,
  stepInertia,
  worldToScreen,
  zoomAt,
} from "@alexinea/garden-graph-core";
import type {
  Bounds,
  Camera,
  CardPackOptions,
  Layout,
  LooseGraph,
  NodeId,
  ShapeOptions,
  Viewport,
} from "@alexinea/garden-graph-core";
import type { Scene, SceneNode } from "./scene.js";
import { buildScene } from "./scene.js";
import { applyPins, quantizePin, readPins, snapshotPins } from "./pins.js";
import type { PinnedPositions } from "./pins.js";
import { renderFrame } from "./renderer.js";
import type { OverlayFrame } from "./renderer.js";
import type { GraphTheme } from "./theme.js";
import { defaultTheme } from "./theme.js";
import { matchNodes, nextId, pinchBetween, readingOrder, velocityFromSamples } from "./interaction.js";
import type { ScreenPoint } from "./interaction.js";
import type { GraphMode } from "./modes.js";
import { planSwap, planSwapOn } from "./swap.js";

export type { GraphMode };

export interface CreateGraphOptions {
  container: HTMLElement;
  graph: LooseGraph;
  /** 外部已有的布局（例如宿主缓存），给了就不重算——切模式时仍会重算。 */
  layout?: Layout;
  mode?: GraphMode;
  seed?: number;
  theme?: GraphTheme;
  padding?: number;
  onSelect?: (id: NodeId | null) => void;
  onFocusChange?: (id: NodeId | null) => void;
  /**
   * 悬停回调（回移 #4）：指针移到某个节点上、在同一个节点上继续挪、或离开节点时触发。
   *
   * - `point` 是相对画布左上角的 CSS 像素坐标；宿主加 `canvas.getBoundingClientRect()` 即视口坐标，
   *   用来放 DOM 浮层（悬停卡片不进引擎，引擎只报位置）。
   * - 同一个 id 连续回调表示「还悬着，只是指针动了」——对应插件的 `schedule` / `move` 两段式：
   *   换 id 才重新计时，同 id 只挪浮层。
   * - 离开节点、离开画布、或按下指针开始拖拽时回调 `(null, null)`，宿主据此隐藏浮层。
   * - 程序调用 `setHover()` 不触发本回调（宿主自己下发的状态，不回声）。
   */
  onHover?: (id: NodeId | null, point: ScreenPoint | null) => void;
  /** 搜索匹配文本，默认 label。宿主可在这里拼上别名、拼音、英文名。 */
  searchText?: (node: { id: NodeId; label?: string; type?: string }) => string;
  /**
   * 星座模式的类型环半径。默认用 core 里那套《世界拼图》词汇（event/organization/person/keyword），
   * 别的词汇表必须自己传，否则所有类型都会落到兜底环 0.7 上，挤成一根项链。
   */
  constellationRings?: Readonly<Record<string, number>>;
  /**
   * 形状规则。`{ card: true }` 把整张图画成卡片，尺寸默认取 core 的
   * DEFAULT_CARD_SIZE（按 type 查），宿主可以用 `size` 按类型覆盖。
   * 省略时整张图都是圆点，视觉与旧版本一致。
   */
  shapes?: ShapeOptions;
  /**
   * 卡片装箱参数。图里有卡片节点时，装箱默认开启（不装箱卡片必然重叠）；
   * 这里只调间隙、宽高比和轮数，传 `false` 关掉。
   */
  card?: CardPackOptions | false;
  /**
   * 自动适配时的最小可读卡宽（屏幕 px），默认 `CARD_READABLE_WIDTH`（168）。
   * 卡片多到一屏塞不下时，自动 fit 会把倍率兜在这个下限上——宁可铺不满让人平移，
   * 也不给一屏读不出字的卡片。传 0 关闭下限，回到严格 fit。
   * 显式调用 `fit({ readable: false })`（如宿主的「适配」按钮）时仍按真实范围铺满。
   */
  readableCardWidth?: number;
  /**
   * 初始钉住表：id → 世界坐标（同 Layout 的坐标口径）。宿主把上次存档的钉住读回来用，
   * 坐标会量化到 4 位小数，布局里不存在的 id 直接丢掉。
   */
  pins?: PinnedPositions;
  /**
   * 用户拖动、双击、或调用 pin/unpin 改变了钉住表时通知宿主（纯数据快照，可 JSON 化）；
   * `setPins` 是宿主自己下发的，不回调。
   */
  onPinsChange?: (pins: PinnedPositions) => void;
  /**
   * 宿主头像（回移 #3）：返回已解码好的图片；没加载好、没有头像或该类型没开头像时返回 null，
   * 该节点照旧画圆点。解码与缓存归宿主（`new Image()` + `onload → handle.render()`）；
   * 裁成圆、头像圆半径换算（屏幕半径 ×1.35+3，夹在 10–18px）、邻域压暗、底色隔离环归引擎。
   * 卡片节点不吃这个钩子——卡片里的人物头像由宿主的 DOM 卡片层负责。
   */
  avatar?: (node: SceneNode) => CanvasImageSource | null | undefined;
  /**
   * 宿主叠加层（回移 #3）：每帧在节点画完、标签画之前调用一次，用来画引擎不认识的东西
   * （头像扩散气泡、角标、注记）。`frame.nodes` 带着与引擎一致的屏幕坐标、透明度与头像圆半径，
   * 宿主不用自己重算压暗。动画（气泡环扩散 0.9s）由宿主驱动重绘：循环里调 `handle.render()`。
   */
  drawOverlay?: (ctx: CanvasRenderingContext2D, frame: OverlayFrame) => void;
}

export interface FitOptions {
  /**
   * 是否遵守最小可读卡宽。自动适配（挂载、切模式、换图复位）传 `true`；
   * 默认 `false` = 严格 fit，把整张图铺满视口。
   */
  readable?: boolean;
}

export interface SetGraphOptions {
  /** 宿主已经算好布局就传进来，省一次重算。 */
  layout?: Layout;
  /**
   * 换图后是否重新适配视口。默认 `false`：用户正看着的时候换数据，
   * 视口不该跳。只有从空图变成有图时才会自动复位。
   */
  refit?: boolean;
}

export interface GraphHandle {
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly camera: Camera;
  /** 当前视口（画布 CSS 像素尺寸）。给小地图等附属模块换算视口矩形用。 */
  readonly viewport: Viewport;
  /** 当前主题。`setTheme` 换过之后这里跟着变。 */
  readonly theme: GraphTheme;
  readonly mode: GraphMode;
  readonly matches: ReadonlySet<NodeId>;
  /** 当前悬停命中的节点（指针或 `setHover` 给的），没有就是 null。 */
  readonly hoverId: NodeId | null;
  readonly focusId: NodeId | null;
  /** 当前被钉住的节点 id。钉住的节点在重排（切模式、换形状、换图）里保持自己的位置。 */
  readonly pinned: ReadonlySet<NodeId>;
  /**
   * 把节点钉在 `at`（世界坐标）；不传就钉在它当前的位置。
   * 节点不在图里时返回 false。会触发 `onPinsChange`。
   */
  pin(id: NodeId, at?: { x: number; y: number }): boolean;
  /** 解除钉住，节点回到布局给它的位置。返回之前是否真的钉着。会触发 `onPinsChange`。 */
  unpin(id: NodeId): boolean;
  /** 整表替换钉住表（例如异步读档后恢复）；不存在的 id 丢掉，不触发 `onPinsChange`。 */
  setPins(pins: PinnedPositions): void;
  render(): void;
  /**
   * 适配视口。默认严格 fit（整张图铺满）；
   * `readable: true` 时给卡片留最小可读宽度，宁可铺不满。
   */
  fit(options?: FitOptions): void;
  /**
   * 换一张图。焦点、选中、视口默认都保留，只清掉已经不存在的节点——
   * 这是增量更新（增删几个节点）与整图替换共用的入口。
   */
  setGraph(graph: LooseGraph, options?: SetGraphOptions): void;
  setHover(id: NodeId | null): void;
  setFocus(id: NodeId | null): void;
  setSearch(query: string): ReadonlySet<NodeId>;
  setMode(mode: GraphMode): void;
  /**
   * 换配色。与 `theme` 选项不同，这个在挂载之后也能用——
   * 宿主换肤（浅色 / 深色按钮）不该重启引擎，重启会把相机和选中都清掉。
   */
  setTheme(theme: GraphTheme | undefined): void;
  /**
   * 点图 ↔ 卡片。形状是归一化期选项，所以这里会从原始数据重新归一化并重排，
   * 焦点与选中保留（节点还在就留），随后按可读下限重新适配。
   */
  setCards(cards: boolean): void;
  /** 自己给一套形状规则。`setCards` 只是它的语法糖。 */
  setShapes(shapes: ShapeOptions | undefined): void;
  /** 按阅读顺序（或当前命中顺序）前后跳一个节点。 */
  focusNext(delta: number): NodeId | null;
  /**
   * 把世界坐标点移到视口中心，倍率不变，触发重绘（小地图导航 / 「定位到节点」用）。
   */
  centerOn(world: { x: number; y: number }): void;
  /**
   * 订阅「主画布又画了一帧」：每次 `draw()` 之后调用，返回取消订阅函数。
   * 小地图之外的附属模块（鹰眼、状态栏读数）也走这个口子；回调里别同步调用主图重绘。
   */
  subscribe(listener: () => void): () => void;
  destroy(): void;
}

const HIT_SLOP = 4;
const CLICK_SLOP = 4;
const INERTIA_START = 0.2;

/**
 * fit 时在 padding 之外再留的余量。布局 bbox 只算节点中心，实际画出来的是
 * "半径 + 下方标签"；列阵会把这个 bbox 顶满，不留余量标签就贴到画布边上。
 */
const FIT_ALLOWANCE = 24;

/** `setCards(true)` 用的形状规则。共用一份常量，反复开关才会命中 `===` 短路。 */
const CARD_SHAPES: ShapeOptions = { card: true };

export function createGraph(options: CreateGraphOptions): GraphHandle {
  const { container, graph } = options;
  let theme = options.theme ?? defaultTheme;
  const padding = options.padding ?? 56;
  const seed = options.seed ?? 0;

  let mode: GraphMode = options.mode ?? "force";

  /**
   * 原始图必须留住：改形状（点图 ↔ 卡片）要重新归一化，
   * 拿已经归一化过的结果再套一次会把 shape / w / h 叠在上面，越改越脏。
   */
  let source = graph;
  let shapes = options.shapes;

  // 初始挂载也走 planSwap：三条入口共用同一条收敛路径，坐标不会因为入口不同而变。
  const initial = planSwap(graph, {
    mode,
    layout: options.layout,
    seed,
    constellationRings: options.constellationRings,
    shapes,
    card: options.card,
  });
  let normalized = initial.graph;
  /** 规划器给出的布局，不含钉住——重排时以它为准，钉住是每次叠上去的。 */
  let baseLayout = initial.layout;
  /** 钉住表：用户拖过、双击过或宿主显式钉住的节点。 */
  const pins = readPins(options.pins);
  for (const id of [...pins.keys()]) if (!initial.scene.byId.has(id)) pins.delete(id);
  let layout = applyPins(baseLayout, pins);
  let scene = pins.size > 0 ? buildScene(normalized, layout) : initial.scene;
  let pinnedSet: ReadonlySet<NodeId> = new Set(pins.keys());

  const canvas = document.createElement("canvas");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.touchAction = "none";
  canvas.style.outline = "none";
  canvas.tabIndex = 0;
  container.appendChild(canvas);

  const context = canvas.getContext("2d");
  if (!context) throw new Error("garden-graph: 2d context unavailable");
  // 收窄后另存一个常量：闭包里不会再被当成 null。
  const ctx2d = context;

  let viewport: Viewport = { width: 0, height: 0 };
  let camera: Camera = { x: 0, y: 0, scale: 1 };
  let hoverId: NodeId | null = null;
  let focusId: NodeId | null = null;
  let selectedId: NodeId | null = null;
  let matches: ReadonlySet<NodeId> = new Set<NodeId>();
  let matchOrder: readonly NodeId[] = [];
  let frameHandle = 0;

  {
    const bounds = boundsOf(layout, scene);
    if (bounds) {
      const rect = container.getBoundingClientRect();
      viewport = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      camera = withReadableFloor(fitCamera(bounds, viewport, padding + FIT_ALLOWANCE));
    }
  }

  /**
   * 布局的包围盒，卡片按外沿算。
   * 只按中心算的话，装箱之后最外圈卡片会被画布裁掉——卡片不是点。
   */
  function boundsOf(current: Layout, currentScene: Scene): Bounds | undefined {
    return layoutBounds(current, (id) => {
      const node = currentScene.byId.get(id);
      if (!node?.w || !node.h) return undefined;
      return { hw: node.w / 2 / WORLD_SCALE, hh: node.h / 2 / WORLD_SCALE };
    });
  }

  /**
   * 把钉住表落到布局、场景与对外的只读集合上。
   * 场景整份重算（105 个节点约零点几毫秒），连线的端口与端点随之跟着节点走——
   * 只挪节点坐标不重算场景的话，卡片端口会留在旧边框上。
   */
  function refreshPins(): void {
    layout = applyPins(baseLayout, pins);
    scene = buildScene(normalized, layout);
    pinnedSet = new Set(pins.keys());
  }

  function emitPins(): void {
    options.onPinsChange?.(snapshotPins(pins));
  }

  /** 把节点钉到世界坐标 x/y；非有限数拒收。返回是否写入成功。 */
  function setPinAt(id: NodeId, x: number, y: number): boolean {
    if (!scene.byId.has(id)) return false;
    const point = quantizePin(x, y);
    if (!point) return false;
    pins.set(id, point);
    refreshPins();
    return true;
  }

  /** 双击节点：已钉住就解除（回到布局位置），没钉住就钉在当前位置。 */
  function togglePin(id: NodeId): void {
    if (pins.has(id)) {
      pins.delete(id);
      refreshPins();
      emitPins();
      schedule();
      return;
    }
    const point = layout[id];
    if (!point) return;
    pins.set(id, point);
    refreshPins();
    emitPins();
    schedule();
  }

  /**
   * 把一次换图/换布局的计算结果落到闭包状态上。
   *
   * 焦点与选中的存亡由 `planSwap` 判定（节点还在就留），这里只负责在变化时通知宿主——
   * 不通知的话，宿主侧的高亮面板会指着一个已经消失的节点。
   * 钉住也在这一步重新叠上去：消失的节点把钉住一起带走，留着的节点保持钉住坐标。
   */
  function applyPlanned(planned: ReturnType<typeof planSwap>, notify: boolean): void {
    normalized = planned.graph;
    baseLayout = planned.layout;
    for (const id of [...pins.keys()]) if (!planned.scene.byId.has(id)) pins.delete(id);
    layout = applyPins(baseLayout, pins);
    scene = pins.size > 0 ? buildScene(normalized, layout) : planned.scene;
    pinnedSet = new Set(pins.keys());

    if (hoverId && !scene.byId.has(hoverId)) {
      // 悬停的节点被换走了：告诉宿主把浮层收起来，别指着一个不存在的 id。
      hoverId = null;
      options.onHover?.(null, null);
    }

    const focusChanged = planned.focusId !== focusId;
    const selectionChanged = planned.selectedId !== selectedId;
    focusId = planned.focusId;
    selectedId = planned.selectedId;

    // 命中集合按新场景过滤：留着的继续高亮，消失的自动掉出。
    matchOrder = matchOrder.filter((id) => scene.byId.has(id));
    matches = new Set(matchOrder);

    if (!notify) return;
    if (focusChanged) options.onFocusChange?.(focusId);
    if (selectionChanged) options.onSelect?.(selectedId);
  }

  function resize(): void {
    const rect = container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const ratio = window.devicePixelRatio || 1;
    viewport = { width, height };
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx2d.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** 主画布每画完一帧通知订阅者（小地图等附属模块）。遍历拷贝，回调里退订不会漏人。 */
  const listeners = new Set<() => void>();

  function draw(): void {
    renderFrame(ctx2d as unknown as Parameters<typeof renderFrame>[0], scene, camera, viewport, {
      theme,
      hoverId,
      focusId,
      matches,
      pinned: pinnedSet,
      arrayMode: mode === "array",
      ...(options.avatar ? { avatar: options.avatar } : {}),
      ...(options.drawOverlay ? { drawOverlay: options.drawOverlay } : {}),
    });
    for (const listener of [...listeners]) listener();
  }

  function schedule(): void {
    if (frameHandle !== 0) return;
    frameHandle = window.requestAnimationFrame(() => {
      frameHandle = 0;
      draw();
    });
  }

  function fit(fitOptions?: FitOptions): void {
    const current = boundsOf(layout, scene);
    if (!current) return;
    const next = fitCamera(current, viewport, padding + FIT_ALLOWANCE);
    camera = fitOptions?.readable === true ? withReadableFloor(next) : next;
    schedule();
  }

  /**
   * 自动适配用的可读下限：把最窄的卡片撑到 `readableCardWidth` 像素。
   * 图里全是圆点、或宿主把下限关了时原样返回。
   */
  function withReadableFloor(base: Camera): Camera {
    const floor = options.readableCardWidth ?? CARD_READABLE_WIDTH;
    let narrowest = Infinity;
    for (const node of scene.nodes) {
      if (node.shape !== "rect" || !node.w) continue;
      if (node.w < narrowest) narrowest = node.w;
    }
    if (!Number.isFinite(narrowest)) return base;
    const minScale = scaleForCardWidth(narrowest, floor);
    if (!(minScale > base.scale)) return base;
    return { ...base, scale: Math.min(ZOOM_LIMITS.max, minScale) };
  }

  /**
   * 换形状规则：从原始图重新归一化再重排。焦点与选中按 id 保留（节点还在就留），
   * 相机不复位——只按可读下限重算倍率，用户原来盯着的那块还在原处。
   */
  function setShapes(next: ShapeOptions | undefined): void {
    if (next === shapes) return;
    shapes = next;
    applyPlanned(
      planSwap(source, {
        mode,
        seed,
        constellationRings: options.constellationRings,
        shapes,
        card: options.card,
        focusId,
        selectedId,
      }),
      false,
    );
    fit({ readable: true });
    draw();
  }

  function pointOf(event: MouseEvent | PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  /**
   * 命中测试。圆节点按半径 + 容差判距离，卡片按 AABB 判——卡片宽高比接近 3:1，
   * 用圆去套会在卡片四角留下"看起来在卡上、其实点不中"的死区。
   * 卡片优先：一张卡盖住小圆点时，点到的是卡。
   */
  function hitTest(point: { x: number; y: number }): NodeId | null {
    const k = camera.scale / WORLD_SCALE;

    let cardHit: NodeId | null = null;
    let cardDepth = -Infinity;
    for (const node of scene.nodes) {
      if (node.shape !== "rect" || !node.w || !node.h) continue;
      const screen = worldToScreen(camera, { x: node.x, y: node.y });
      const hw = (node.w * k) / 2 + HIT_SLOP;
      const hh = (node.h * k) / 2 + HIT_SLOP;
      if (Math.abs(screen.x - point.x) > hw || Math.abs(screen.y - point.y) > hh) continue;
      // 多张卡叠在一起时（理论上装箱后不会）取最近的。
      const depth = Math.hypot(screen.x - point.x, screen.y - point.y);
      if (depth > cardDepth) {
        cardDepth = depth;
        cardHit = node.id;
      }
    }
    if (cardHit) return cardHit;

    const candidates = scene.nodes.filter((node) => node.shape !== "rect");
    const points = candidates.map((node) => worldToScreen(camera, { x: node.x, y: node.y }));
    const index = nearestIndex(points, point);
    if (index < 0) return null;
    const node = candidates[index];
    if (!node) return null;
    const screen = points[index] as { x: number; y: number };
    const distance = Math.hypot(screen.x - point.x, screen.y - point.y);
    const radius = Math.max(6, node.radius * k + HIT_SLOP + 6);
    return distance <= radius ? node.id : null;
  }

  /** 把某个节点平移到视口中央，缩放不动——键盘导航时最不晕。 */
  function centerOn(id: NodeId): void {
    const node = scene.byId.get(id);
    if (!node) return;
    camera = {
      x: viewport.width / 2 - node.x * camera.scale,
      y: viewport.height / 2 - node.y * camera.scale,
      scale: camera.scale,
    };
  }

  function setFocus(id: NodeId | null): void {
    if (focusId === id) return;
    focusId = id;
    options.onFocusChange?.(id);
    schedule();
  }

  // ---- 惯性 ----

  let inertia = { x: 0, y: 0 };
  let inertiaHandle = 0;

  function stopInertia(): void {
    if (inertiaHandle !== 0) {
      window.cancelAnimationFrame(inertiaHandle);
      inertiaHandle = 0;
    }
    inertia = { x: 0, y: 0 };
  }

  function startInertia(velocity: { x: number; y: number }): void {
    if (Math.hypot(velocity.x, velocity.y) < INERTIA_START) return;
    inertia = velocity;
    if (inertiaHandle !== 0) return;

    const tick = (): void => {
      camera = panBy(camera, inertia.x, inertia.y);
      inertia = stepInertia(inertia);
      schedule();
      if (inertia.x === 0 && inertia.y === 0) {
        inertiaHandle = 0;
        return;
      }
      inertiaHandle = window.requestAnimationFrame(tick);
    };

    inertiaHandle = window.requestAnimationFrame(tick);
  }

  // ---- 指针 ----

  let dragging = false;
  let moved = 0;
  let last = { x: 0, y: 0 };
  let samples: { x: number; y: number }[] = [];

  /**
   * 节点拖拽：按在主键命中的节点上。位移越过 CLICK_SLOP 才算真的开始拖——
   * 没越过的仍是点击，不能因为手抖把一个节点钉在原处。
   * dx/dy 是按下时指针世界坐标到节点中心的世界偏移，拖动期间保持不变，节点才不会跳一下。
   */
  let nodeDrag: { id: NodeId; dx: number; dy: number; moved: number; active: boolean } | null = null;

  /** 收尾一次节点拖拽：已经挪动过就把位置通知宿主落盘；没挪动的留给 pointerup 当点击处理。 */
  function finishNodeDrag(): void {
    if (!nodeDrag) return;
    const wasActive = nodeDrag.active;
    nodeDrag = null;
    if (wasActive) emitPins();
  }

  /** 按下的指针（触点/鼠标），多指手势要靠它算两指状态。 */
  const pointers = new Map<number, { x: number; y: number }>();
  /** 非空表示当前处于双指缩放中；值是上一帧的两指状态。 */
  let pinch: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;

  /** 取最早按下的两根指针；id 排序保证同一组手指每次拿到的是同一对。 */
  function pinchPair(): { a: { x: number; y: number }; b: { x: number; y: number } } | null {
    if (pointers.size < 2) return null;
    const ids = [...pointers.keys()].sort((left, right) => left - right);
    const a = pointers.get(ids[0] as number);
    const b = pointers.get(ids[1] as number);
    return a && b ? { a, b } : null;
  }

  function onPointerDown(event: PointerEvent): void {
    stopInertia();
    const point = pointOf(event);
    pointers.set(event.pointerId, point);
    // 合成事件（自动化测试、某些 IME/绘图板）没有真实活跃指针，捕获会抛 NotFoundError。
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* 没有指针可捕获就算了，拖拽照样能用 */
    }
    canvas.focus({ preventScroll: true });

    // 指针一按下就收起悬停浮层（宿主据此隐藏悬停卡片）；拖节点期间靠 hoverId 维持邻域高亮，
    // 但不再报悬停位置，松手后指针再动一下又会重新报出同一个 id。
    if (hoverId !== null) options.onHover?.(null, null);

    const pair = pinchPair();
    if (pair) {
      // 第二根手指落下：从平移切成捏合，别再把单指位移当成拖拽。
      finishNodeDrag();
      dragging = false;
      moved = 0;
      pinch = pair;
      canvas.style.cursor = "grabbing";
      return;
    }

    // 主键按在节点上：这一下拖的是节点，不是画布。右键留给宿主的菜单。
    if ((event.button ?? 0) === 0) {
      const hit = hitTest(point);
      const node = hit ? scene.byId.get(hit) : undefined;
      if (hit && node) {
        const world = screenToWorld(camera, point.x, point.y);
        nodeDrag = { id: hit, dx: node.x - world.x, dy: node.y - world.y, moved: 0, active: false };
        hoverId = hit;
        dragging = false;
        moved = 0;
        last = point;
        samples = [point];
        return;
      }
    }

    hoverId = null;
    dragging = true;
    moved = 0;
    last = point;
    samples = [point];
  }

  function onPointerMove(event: PointerEvent): void {
    const point = pointOf(event);
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, point);

    if (pinch) {
      const pair = pinchPair();
      if (!pair) {
        pinch = null;
      } else {
        const step = pinchBetween(pinch, pair);
        pinch = pair;
        if (step) {
          camera = zoomAt(panBy(camera, step.dx, step.dy), step.cx, step.cy, step.scale);
          moved += Math.abs(step.dx) + Math.abs(step.dy);
          schedule();
        }
        return;
      }
    }

    if (nodeDrag) {
      const dx = point.x - last.x;
      const dy = point.y - last.y;
      nodeDrag.moved += Math.abs(dx) + Math.abs(dy);
      last = point;
      if (!nodeDrag.active && nodeDrag.moved > CLICK_SLOP) {
        nodeDrag.active = true;
        canvas.style.cursor = "grabbing";
      }
      if (nodeDrag.active) {
        // 指针挪到哪，节点中心就在哪（保持按下时的抓取偏移），相机不动。
        const world = screenToWorld(camera, point.x, point.y);
        if (setPinAt(nodeDrag.id, world.x + nodeDrag.dx, world.y + nodeDrag.dy)) {
          // 正在拖的节点算作悬停目标：邻域高亮、凸包都跟着它走。
          if (hoverId !== nodeDrag.id) hoverId = nodeDrag.id;
          schedule();
        }
      }
      return;
    }

    if (dragging) {
      const dx = point.x - last.x;
      const dy = point.y - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      last = point;
      samples.push(point);
      if (samples.length > 4) samples.shift();
      camera = panBy(camera, dx, dy);
      schedule();
      return;
    }

    const hit = hitTest(point);
    if (hit !== hoverId) {
      hoverId = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
      schedule();
      options.onHover?.(hit, hit ? point : null);
    } else if (hit) {
      // 还悬在同一个节点上，只是指针挪了：宿主用同一个 id 继续回调来让浮层跟手。
      options.onHover?.(hit, point);
    }
  }

  /** 指针离开画布：悬停清空、浮层收起。拖拽中离开不算——指针捕获期间的事件仍属于这次拖拽。 */
  function onPointerLeave(): void {
    if (dragging || nodeDrag || pinch) return;
    if (hoverId === null) return;
    hoverId = null;
    canvas.style.cursor = "grab";
    schedule();
    options.onHover?.(null, null);
  }

  function onPointerUp(event: PointerEvent): void {
    pointers.delete(event.pointerId);
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);

    if (pinch || pointers.size > 0) {
      finishNodeDrag();
      pinch = null;
      const pair = pinchPair();
      if (pair) {
        // 还有两根以上手指按着：换一组继续捏合。
        pinch = pair;
        dragging = false;
      } else {
        const remain = pointers.values().next().value;
        if (remain) {
          // 抬起一根还有一根：直接续成平移，但别再判成点击。
          dragging = true;
          moved = CLICK_SLOP + 1;
          last = remain;
          samples = [remain];
        } else {
          dragging = false;
        }
      }
      canvas.style.cursor = "grab";
      return;
    }

    if (nodeDrag) {
      const drag = nodeDrag;
      nodeDrag = null;
      if (drag.active) {
        // 位置在 pointermove 里已经写进钉住表了；松手只负责通知宿主，不再判点击。
        emitPins();
        hoverId = drag.id;
        canvas.style.cursor = "pointer";
        schedule();
      } else {
        // 按在节点上但没拖动：与点在节点上同义，选中并聚焦。
        selectedId = drag.id;
        setFocus(drag.id);
        options.onSelect?.(drag.id);
      }
      return;
    }

    const wasDragging = dragging;
    dragging = false;
    if (!wasDragging) return;

    if (moved <= CLICK_SLOP) {
      const hit = hitTest(pointOf(event));
      selectedId = hit;
      setFocus(hit);
      options.onSelect?.(hit);
      return;
    }

    startInertia(velocityFromSamples(samples));
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    stopInertia();
    const point = pointOf(event);
    const factor = Math.exp(-event.deltaY * 0.0015);
    camera = zoomAt(camera, point.x, point.y, factor);
    schedule();
  }

  // ---- 键盘 ----

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      focusNext(1);
      return;
    }

    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      focusNext(-1);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target = selectedId ?? hoverId ?? matchOrder[0] ?? null;
      if (target) {
        selectedId = target;
        setFocus(target);
        centerOn(target);
        schedule();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      selectedId = null;
      matches = new Set<NodeId>();
      matchOrder = [];
      setFocus(null);
      options.onSelect?.(null);
      schedule();
      return;
    }

    if (event.key === "0") {
      event.preventDefault();
      fit();
    }
  }

  function focusNext(delta: number): NodeId | null {
    const order = matchOrder.length > 0 ? matchOrder : readingOrder(scene.nodes);
    const target = nextId(order, focusId ?? selectedId, delta);
    if (!target) return null;
    selectedId = target;
    setFocus(target);
    centerOn(target);
    options.onSelect?.(target);
    schedule();
    return target;
  }

  /** 双击节点：钉住 / 解除（togglePin）；双击空白：适配视口（旧行为）。 */
  function onDblClick(event: MouseEvent): void {
    const hit = hitTest(pointOf(event));
    if (hit) {
      togglePin(hit);
      return;
    }
    fit();
  }

  // ---- 事件装配 ----

  const observer = new ResizeObserver(() => {
    resize();
    schedule();
  });
  observer.observe(container);

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("dblclick", onDblClick);

  resize();
  draw();

  return {
    canvas,
    get scene() {
      return scene;
    },
    get camera() {
      return camera;
    },
    get viewport() {
      return viewport;
    },
    get theme() {
      return theme;
    },
    get mode() {
      return mode;
    },
    get matches() {
      return matches;
    },
    get focusId() {
      return focusId;
    },
    get hoverId() {
      return hoverId;
    },
    get pinned() {
      return pinnedSet;
    },
    pin(id: NodeId, at?: { x: number; y: number }): boolean {
      if (!scene.byId.has(id)) return false;
      let target = at;
      if (!target) {
        const point = layout[id];
        if (!point) return false;
        target = { x: point[0], y: point[1] };
      }
      if (!setPinAt(id, target.x, target.y)) return false;
      schedule();
      emitPins();
      return true;
    },
    unpin(id: NodeId): boolean {
      if (!pins.has(id)) return false;
      pins.delete(id);
      refreshPins();
      schedule();
      emitPins();
      return true;
    },
    setPins(next: PinnedPositions) {
      pins.clear();
      for (const [id, point] of readPins(next)) if (scene.byId.has(id)) pins.set(id, point);
      refreshPins();
      schedule();
    },
    render: schedule,
    fit,
    setHover(id: NodeId | null) {
      hoverId = id;
      schedule();
    },
    setFocus,
    setSearch(query: string) {
      matchOrder = matchNodes(scene.nodes, query, {
        text: options.searchText
          ? (node) => options.searchText?.({ id: node.id, label: node.label, type: node.type }) ?? node.label ?? ""
          : undefined,
      });
      matches = new Set(matchOrder);
      schedule();
      return matches;
    },
    setTheme(next?: GraphTheme) {
      // 没给就回默认主题，而不是保留旧值：宿主把 prop 撤掉得能回到出厂配色。
      theme = next ?? defaultTheme;
      schedule();
    },
    setCards(cards: boolean) {
      setShapes(cards ? CARD_SHAPES : undefined);
    },
    setShapes,
    setMode(next: GraphMode) {
      if (next === mode) return;
      mode = next;
      applyPlanned(
        planSwapOn(normalized, {
          mode,
          seed,
          constellationRings: options.constellationRings,
          shapes,
          card: options.card,
          focusId,
          selectedId,
        }),
        false,
      );
      fit({ readable: true });
      draw();
    },
    setGraph(next: LooseGraph, setOptions?: SetGraphOptions) {
      const hadNodes = scene.nodes.length > 0;
      source = next;
      applyPlanned(
        planSwap(next, {
          mode,
          layout: setOptions?.layout,
          seed,
          constellationRings: options.constellationRings,
          shapes,
          card: options.card,
          focusId,
          selectedId,
        }),
        true,
      );

      // 从空图换到有图才自动复位；其余情况保持用户的观察位置。
      if (setOptions?.refit === true || !hadNodes) fit({ readable: true });
      schedule();
    },
    focusNext,
    centerOn(world: { x: number; y: number }) {
      camera = {
        x: viewport.width / 2 - world.x * camera.scale,
        y: viewport.height / 2 - world.y * camera.scale,
        scale: camera.scale,
      };
      schedule();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      stopInertia();
      pointers.clear();
      pinch = null;
      if (frameHandle !== 0) window.cancelAnimationFrame(frameHandle);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("dblclick", onDblClick);
      canvas.remove();
    },
  };
}
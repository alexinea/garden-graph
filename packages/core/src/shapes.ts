/**
 * 节点形状：圆形（默认）与矩形（卡片图）。
 *
 * 为什么形状属于 core：卡片尺寸决定节点的占位，占位决定布局能不能把两张卡排开。
 * 尺寸表只放在宿主里（《世界拼图》的 CARD_SIZE），是这一层缺失的直接后果——
 * 引擎不知道卡片多大，就永远只能画圆点。
 *
 * 约定：
 * - 形状由宿主指定（`node.shape` 或 `shapes.card`），引擎不猜；
 * - 尺寸默认值由引擎给（DEFAULT_CARD_SIZE），宿主可按类型覆盖；
 * - 尺寸单位是「屏幕像素」，与 radiusPx 同口径，换算成世界坐标时统一除 WORLD_SCALE。
 */

import type { GraphNode, NodeShape, ShapeSize } from "./types.js";

/** 按类型登记的卡片尺寸，取自《世界拼图》已验收的 CARD_SIZE。 */
export const DEFAULT_CARD_SIZE: Readonly<Record<string, ShapeSize>> = {
  person: { w: 196, h: 68 },
  event: { w: 212, h: 80 },
  keyword: { w: 184, h: 58 },
  organization: { w: 200, h: 68 },
};

/** 类型没登记时的兜底尺寸。缺省用 person——它是最常见的卡片形状。 */
export const FALLBACK_CARD_SIZE: ShapeSize = { w: 196, h: 68 };

/** 卡片端口：连线端点落在卡片边缘上的小圆环，半径与描边都按屏幕像素。 */
export const CARD_PORT = { radius: 3.2, stroke: 1.8 } as const;

/**
 * 自动适配时的最小可读卡宽（屏幕像素）。
 *
 * 取自原插件 fitView 的卡片下限：0.86 倍率 × 196px 人卡 ≈ 168px。
 * 卡片多了以后严格 fit 会把卡压到四五十像素，标签全糊——宁可铺不满让人横向平移，
 * 也不给一屏"看得见但读不出"的卡片。显式点「适配」时仍按真实范围铺满。
 */
export const CARD_READABLE_WIDTH = 168;

/** 尺寸输入：对象写法，或省事的 `[w, h]`。 */
export type SizeInput = ShapeSize | readonly [number, number];

export interface ShapeOptions {
  /** 把全部节点都当卡片。缺省只看节点自己的 `shape` 字段。 */
  card?: boolean;
  /** 按类型覆盖尺寸，优先于 DEFAULT_CARD_SIZE。 */
  size?: Readonly<Record<string, SizeInput>>;
  /** 连 DEFAULT_CARD_SIZE 都没登记时用的尺寸。 */
  fallback?: SizeInput;
}

const positive = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** 把 `[w, h]` 或 `{ w, h }` 统一成 `{ w, h }`，非法值逐项回落。 */
export function toShapeSize(input: SizeInput | undefined, fallback: ShapeSize): ShapeSize {
  if (!input) return fallback;
  if (Array.isArray(input)) {
    const [w, h] = input as readonly [number, number];
    return { w: positive(w, fallback.w), h: positive(h, fallback.h) };
  }
  const size = input as ShapeSize;
  return { w: positive(size.w, fallback.w), h: positive(size.h, fallback.h) };
}

/**
 * 某个类型的卡片尺寸。优先级：宿主覆盖 → 引擎内置 → fallback。
 * 覆盖表按类型整条替换，不做逐字段合并——「event 改高一点但宽度沿用默认」
 * 这种半覆盖会让尺寸来源难以追查，宁可让宿主写全。
 */
export function cardSize(type: string | undefined, options: ShapeOptions = {}): ShapeSize {
  if (type) {
    const override = options.size?.[type];
    if (override) return toShapeSize(override, FALLBACK_CARD_SIZE);
    const builtin = DEFAULT_CARD_SIZE[type];
    if (builtin) return builtin;
  }
  return toShapeSize(options.fallback, FALLBACK_CARD_SIZE);
}

/**
 * 这个节点该不该画成卡片。
 * 节点自己的 `shape` 优先于全局开关——宿主可以只让一部分节点变卡片。
 */
export function isCardShape(node: Pick<GraphNode, "shape">, options: ShapeOptions = {}): boolean {
  if (node.shape === "rect") return true;
  if (node.shape === "circle") return false;
  return options.card === true;
}

/**
 * 卡片在世界坐标里的半宽半高。渲染、命中与装箱共用这一处换算。
 * worldScale 由调用方传 WORLD_SCALE——shapes 不 import layout，避免环形依赖。
 */
export function cardHalfWorld(
  node: Pick<GraphNode, "shape" | "type" | "w" | "h">,
  worldScale: number,
  options: ShapeOptions = {},
): { hw: number; hh: number } {
  const size = node.w && node.h ? { w: node.w, h: node.h } : cardSize(node.type, options);
  return { hw: size.w / 2 / worldScale, hh: size.h / 2 / worldScale };
}

/** 卡片半对角线：命中测试与凸包需要的「等效圆半径」。 */
export function cardHalfDiagonal(hw: number, hh: number): number {
  return Math.sqrt(hw * hw + hh * hh);
}

export type { NodeShape, ShapeSize };
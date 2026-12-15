import { compareIds } from "../graph.js";
import type { GraphNode, Layout, LayoutPoint, NodeId } from "../types.js";

/** 类型分环半径，沿自《世界拼图》`Core.RINGS`。 */
export const RINGS: Readonly<Record<string, number>> = {
  event: 0.34,
  organization: 0.54,
  person: 0.74,
  keyword: 0.92,
};

/** 独立节点外环的聚类顺序。 */
export const TYPE_ORDER: Readonly<Record<string, number>> = {
  event: 0,
  organization: 1,
  person: 2,
  keyword: 3,
};

/** 度 0 节点的外环半径。 */
export const INDEPENDENT_RING = 1.03;

export interface ConstellationOptions {
  /** 上一次布局。epoch 未变时直接复用，避免刷新页面时节点跳动。 */
  prev?: Layout;
  epoch?: number;
  prevEpoch?: number;
  /** 扇区分组键，默认读 `data.country`；宿主可换成任意维度。 */
  sector?: (node: GraphNode) => string;
  rings?: Readonly<Record<string, number>>;
}

/**
 * 量化到 1e-4。星座布局是纯解析的，量化后跨语言可以做到逐点一致，
 * 不像力导向那样只能比指标。
 */
const q4 = (value: number): number => Number(value.toFixed(4));

function jitter(id: string): number {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 2000) / 2000 - 0.5;
}

function defaultSector(node: GraphNode): string {
  const country = node.data?.["country"];
  if (typeof country === "string" && country) return country;
  const countries = node.data?.["countries"];
  if (Array.isArray(countries) && typeof countries[0] === "string" && countries[0]) return countries[0];
  return "其他";
}

/**
 * 确定性星座布局：类型分环，扇区分组，组内按 id 均匀铺开。
 * 度 0 的独立节点不参与扇区，单独排在外环——这是「独立星域」的语义。
 */
export function assignLayout(nodes: readonly GraphNode[], options: ConstellationOptions = {}): Layout {
  const sector = options.sector ?? defaultSector;
  const rings = options.rings ?? RINGS;
  const prev = options.prev;
  const keep =
    options.epoch !== undefined && options.prevEpoch !== undefined && options.epoch === options.prevEpoch;

  const layout: Record<NodeId, LayoutPoint> = {};

  const connected = nodes.filter((n) => (Number(n.degree) || 0) > 0);
  const independent = nodes.filter((n) => !(Number(n.degree) || 0));

  const byType = new Map<string, GraphNode[]>();
  for (const node of connected) {
    const type = node.type ?? "";
    const list = byType.get(type);
    if (list) list.push(node);
    else byType.set(type, [node]);
  }

  for (const [type, list] of byType) {
    const groups = new Map<string, GraphNode[]>();
    for (const node of list) {
      const key = sector(node);
      const arr = groups.get(key);
      if (arr) arr.push(node);
      else groups.set(key, [node]);
    }

    const ordered = [...groups.entries()].sort(
      (a, b) => b[1].length - a[1].length || compareIds(String(a[0]), String(b[0])),
    );
    const total = list.length || 1;
    let angle = -Math.PI / 2;

    for (const [, arr] of ordered) {
      const span = (Math.PI * 2 * arr.length) / total;
      arr.sort((a, b) => compareIds(String(a.id), String(b.id)));
      arr.forEach((node, i) => {
        const reused = keep ? prev?.[node.id] : undefined;
        if (reused) {
          layout[node.id] = reused;
          return;
        }
        const a = angle + span * ((i + 0.5) / arr.length);
        const r = (rings[type] ?? 0.7) + jitter(node.id) * 0.014;
        layout[node.id] = [q4(Math.cos(a) * r), q4(Math.sin(a) * r)];
      });
      angle += span;
    }
  }

  if (independent.length > 0) {
    independent.sort((a, b) => {
      const ta = TYPE_ORDER[a.type ?? ""] ?? 9;
      const tb = TYPE_ORDER[b.type ?? ""] ?? 9;
      return ta - tb || compareIds(String(a.id), String(b.id));
    });
    independent.forEach((node, i) => {
      const a = -Math.PI / 2 + (Math.PI * 2 * (i + 0.5)) / independent.length + jitter(node.id) * 0.01;
      const r = INDEPENDENT_RING + jitter(`${node.id}:r`) * 0.02;
      layout[node.id] = [q4(Math.cos(a) * r), q4(Math.sin(a) * r)];
    });
  }

  return layout;
}
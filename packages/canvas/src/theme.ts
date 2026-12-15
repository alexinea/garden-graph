/**
 * 配色与尺寸。取自 sample/index.html 里已经目视验收过的那一套，
 * 改这里之前先想想 demo 为什么好看。
 */

export interface GraphTheme {
  background: string;
  grid: string;
  text: string;
  muted: string;
  /** attachment 边 */
  edge: string;
  /** skeleton 边 */
  skeleton: string;
  accent: string;
  /** 卡片底色。缺省用 background，但那样卡片只剩一圈边框，所以给了更亮的值。 */
  card?: string;
  /** 节点类型色，未登记的类型回落到 fallback。 */
  types: Readonly<Record<string, string>>;
  /** 类型色缺失时的兜底颜色。 */
  fallback: string;
}

export const lightTheme: GraphTheme = {
  background: "#fbfaf7",
  grid: "rgba(35,33,30,.055)",
  text: "#23211e",
  muted: "#8b857c",
  edge: "rgba(60,55,48,.26)",
  skeleton: "rgba(60,55,48,.44)",
  accent: "#c96342",
  card: "#ffffff",
  types: { core: "#3f6fd8", render: "#2f8f66", inter: "#b8702a", eco: "#7c5bd6" },
  fallback: "#7c5bd6",
};

export const darkTheme: GraphTheme = {
  background: "#151517",
  grid: "rgba(240,235,225,.05)",
  text: "#e8e5df",
  muted: "#8d8880",
  edge: "rgba(230,225,215,.2)",
  skeleton: "rgba(230,225,215,.34)",
  accent: "#e08462",
  card: "#1e1e21",
  types: { core: "#6f9dff", render: "#4fc394", inter: "#e5a058", eco: "#a98bf0" },
  fallback: "#a98bf0",
};

export const defaultTheme = lightTheme;

export function themeFor(scheme: "light" | "dark"): GraphTheme {
  return scheme === "dark" ? darkTheme : lightTheme;
}

/** 标签字体。用系统中文字体，不引 webfont——图要能在离线插件里跑。 */
export const LABEL_FONT =
  "11px -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";

/** 网格点阵间距（屏幕 px）。 */
export const GRID_STEP = 28;
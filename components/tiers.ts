import {
  resolvePyramidVisuals,
  type GuessTriangleBenchmark,
  type NormativeTier,
  type PyramidMetrics,
  type SpreadNormativeTier,
  type SquishMetricKey,
} from "@/lib/geometry";

// `stroke` is the ink used on the white stage: the brief's seven hues, deepened
// so thin engraved lines stay legible. `hex` keeps the original luminous ramp.
export const TIER_STYLE: Record<
  NormativeTier,
  {
    label: string;
    hex: number;
    stroke: string;
    textClass: string;
    dotClass: string;
  }
> = {
  "spot-on": {
    label: "Spot on",
    hex: 0x10b981,
    stroke: "#059669",
    textClass: "text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  great: {
    label: "Great",
    hex: 0x22d3ee,
    stroke: "#0891b2",
    textClass: "text-cyan-300",
    dotClass: "bg-cyan-400",
  },
  good: {
    label: "Good",
    hex: 0x84cc16,
    stroke: "#65a30d",
    textClass: "text-lime-300",
    dotClass: "bg-lime-400",
  },
  okay: {
    label: "Okay",
    hex: 0xf59e0b,
    stroke: "#d97706",
    textClass: "text-amber-300",
    dotClass: "bg-amber-400",
  },
  weak: {
    label: "Weak",
    hex: 0xf97316,
    stroke: "#ea580c",
    textClass: "text-orange-400",
    dotClass: "bg-orange-400",
  },
  far: {
    label: "Far",
    hex: 0xfb7185,
    stroke: "#f43f5e",
    textClass: "text-rose-300",
    dotClass: "bg-rose-400",
  },
  "way-off": {
    label: "Way off",
    hex: 0xe11d48,
    stroke: "#be123c",
    textClass: "text-rose-500",
    dotClass: "bg-rose-600",
  },
};

export function getPyramidTierStyle(
  pyr: PyramidMetrics | null | undefined,
  squishMetric: SquishMetricKey = "centroidMaxBlend",
) {
  const tier: NormativeTier = pyr
    ? resolvePyramidVisuals(pyr, squishMetric).tier
    : "good";
  return TIER_STYLE[tier];
}

export const SPREAD_TIER_STYLE: Record<
  SpreadNormativeTier,
  {
    label: string;
    hex: number;
    stroke: string;
    glowRgba: string;
    textClass: string;
    barClass: string;
    dotClass: string;
  }
> = {
  expansive: {
    label: "Expansive",
    hex: 0x10b981,
    stroke: "#059669",
    glowRgba: "rgba(16, 185, 129, 0.13)",
    textClass: "text-emerald-300",
    barClass: "bg-emerald-400",
    dotClass: "bg-emerald-400",
  },
  wide: {
    label: "Wide",
    hex: 0x22d3ee,
    stroke: "#0891b2",
    glowRgba: "rgba(34, 211, 238, 0.12)",
    textClass: "text-cyan-300",
    barClass: "bg-cyan-400",
    dotClass: "bg-cyan-400",
  },
  good: {
    label: "Good",
    hex: 0x84cc16,
    stroke: "#65a30d",
    glowRgba: "rgba(132, 204, 22, 0.11)",
    textClass: "text-lime-300",
    barClass: "bg-lime-400",
    dotClass: "bg-lime-400",
  },
  okay: {
    label: "Okay",
    hex: 0xf59e0b,
    stroke: "#d97706",
    glowRgba: "rgba(245, 158, 11, 0.11)",
    textClass: "text-amber-300",
    barClass: "bg-amber-400",
    dotClass: "bg-amber-400",
  },
  tight: {
    label: "Tight",
    hex: 0xf97316,
    stroke: "#ea580c",
    glowRgba: "rgba(249, 115, 22, 0.11)",
    textClass: "text-orange-400",
    barClass: "bg-orange-400",
    dotClass: "bg-orange-400",
  },
  cramped: {
    label: "Cramped",
    hex: 0xfb7185,
    stroke: "#f43f5e",
    glowRgba: "rgba(251, 113, 133, 0.12)",
    textClass: "text-rose-300",
    barClass: "bg-rose-400",
    dotClass: "bg-rose-400",
  },
  collapsed: {
    label: "Collapsed",
    hex: 0xe11d48,
    stroke: "#be123c",
    glowRgba: "rgba(225, 29, 72, 0.14)",
    textClass: "text-rose-500",
    barClass: "bg-rose-600",
    dotClass: "bg-rose-600",
  },
};

export function getSpreadTierStyle(
  benchmark: GuessTriangleBenchmark | null | undefined,
) {
  const tier: SpreadNormativeTier = benchmark?.tier ?? "okay";
  return SPREAD_TIER_STYLE[tier];
}

/** The ramp color for a 0-100 score that has no tier of its own. */
export function scoreStroke(score: number): string {
  const steps: [number, NormativeTier][] = [
    [85, "spot-on"], [70, "great"], [55, "good"], [40, "okay"], [25, "weak"], [10, "far"],
  ];
  return TIER_STYLE[steps.find(([min]) => score >= min)?.[1] ?? "way-off"].stroke;
}

// Spoiler-free share marks, best to worst.
const SHARE_ORDER: NormativeTier[] = ["spot-on", "great", "good", "okay", "weak", "far", "way-off"];
const SPREAD_ORDER: SpreadNormativeTier[] = ["expansive", "wide", "good", "okay", "tight", "cramped", "collapsed"];
export const shareSquare = (tier: NormativeTier) =>
  ["🟩", "🟦", "🟨", "🟧", "🟫", "🟥", "⬛"][SHARE_ORDER.indexOf(tier)];
export const shareDot = (tier: SpreadNormativeTier) =>
  ["🟢", "🔵", "🟡", "🟠", "🟤", "🔴", "⚫"][SPREAD_ORDER.indexOf(tier)];

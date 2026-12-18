import {
  proximity,
  readPyramidMetricValue,
  type PyramidMetrics,
  type RoundGeometry,
  type SquishMetricKey,
} from "./geometry";

export type SquishMetric = SquishMetricKey;

export type DispersionMetric =
  | "meanPairwiseDistance"
  | "minPairwiseDistance"
  | "triangleArea";

export type CombinationMode = "product" | "geometric" | "ratio" | "weightedSum";

export interface ScoringConfig {
  squishMetric: SquishMetric;
  dispersionMetric: DispersionMetric;
  combinationMode: CombinationMode;
  absoluteWeight: number;
  squishWeight: number;
  dispersionWeight: number;
  roundMultipliers: [number, number, number];
}

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  squishMetric: "centroidMaxBlend",
  dispersionMetric: "triangleArea",
  combinationMode: "product",
  absoluteWeight: 0.6,
  squishWeight: 1.0,
  dispersionWeight: 1.0,
  roundMultipliers: [1.0, 1.0, 1.0],
};

export interface ScoringPreset {
  id: string;
  label: string;
  description: string;
  config: ScoringConfig;
}

export const SCORING_PRESETS: ScoringPreset[] = [
  {
    id: "hybrid-blend",
    label: "50% Centroid + 50% Max",
    description:
      "Multiplies 50/50 squish by triangle area — you must do well on both (random words score near 0).",
    config: DEFAULT_SCORING_CONFIG,
  },
  {
    id: "centroid-area",
    label: "Pure Centroid × Area",
    description:
      "Multiplies centroid closeness by guess triangle area — clean, forgiving center-pull.",
    config: {
      squishMetric: "centroidDistance",
      dispersionMetric: "triangleArea",
      combinationMode: "product",
      absoluteWeight: 0.6,
      squishWeight: 1.0,
      dispersionWeight: 1.0,
      roundMultipliers: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "weakest-link",
    label: "Pure Weakest Link (Max)",
    description:
      "Multiplies weakest-link squish by triangle area — strictest 3-way bridge test.",
    config: {
      squishMetric: "maxPromptDistance",
      dispersionMetric: "triangleArea",
      combinationMode: "product",
      absoluteWeight: 0.6,
      squishWeight: 1.0,
      dispersionWeight: 1.0,
      roundMultipliers: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "anti-cluster",
    label: "Strict Spread (No Synonyms)",
    description:
      "50/50 squish multiplied by closest guess pair so two near-synonyms tank dispersion.",
    config: {
      squishMetric: "centroidMaxBlend",
      dispersionMetric: "minPairwiseDistance",
      combinationMode: "product",
      absoluteWeight: 0.6,
      squishWeight: 1.0,
      dispersionWeight: 1.2,
      roundMultipliers: [1.0, 1.15, 1.3],
    },
  },
];

export const SQUISH_METRIC_INFO: Record<
  SquishMetric,
  {
    label: string;
    shortLabel: string;
    description: string;
    best: number;
    worst: number;
  }
> = {
  centroidMaxBlend: {
    label: "50% Centroid + 50% Max",
    shortLabel: "50/50 Blend",
    description:
      "Equal blend of center-pull and weakest-link so true 3-way bridges shine without over-punishing 2-of-3 plays.",
    best: 0.87,
    worst: 1.32,
  },
  centroidDistance: {
    label: "Distance to Centroid",
    shortLabel: "Centroid Dist",
    description:
      "Distance from each guess to the geometric midpoint of the 3 prompt words.",
    best: 0.68,
    worst: 1.2,
  },
  maxPromptDistance: {
    label: "Max Prompt Distance (Weakest Link)",
    shortLabel: "Max Prompt Dist",
    description:
      "Distance to the farthest of the 3 prompt words — you cannot ignore any prompt word.",
    best: 1.05,
    worst: 1.44,
  },
  meanPromptDistance: {
    label: "Mean Distance to 3 Prompts",
    shortLabel: "Avg Prompt Dist",
    description:
      "Average Euclidean distance from each guess to all 3 prompt words.",
    best: 0.92,
    worst: 1.38,
  },
  triangleDistance: {
    label: "Distance to Base Triangle",
    shortLabel: "Triangle Dist",
    description:
      "Exact 3D distance from each guess to the closest point on the filled base triangle.",
    best: 0.68,
    worst: 1.2,
  },
  perpendicularHeight: {
    label: "Pyramid Altitude (h⊥)",
    shortLabel: "Altitude h⊥",
    description:
      "Pure perpendicular height off the infinite 2D plane spanned by the 3 prompt words.",
    best: 0.62,
    worst: 1.18,
  },
};

export const DISPERSION_METRIC_INFO: Record<
  DispersionMetric,
  {
    label: string;
    shortLabel: string;
    description: string;
    worst: number;
    best: number;
  }
> = {
  meanPairwiseDistance: {
    label: "Mean Pairwise Spread",
    shortLabel: "Avg Spread",
    description:
      "Average Euclidean distance between all 3 pairs of your guesses.",
    worst: 0.65,
    best: 1.42,
  },
  minPairwiseDistance: {
    label: "Closest Guess Pair (Min Edge)",
    shortLabel: "Min Pair",
    description:
      "Shortest edge of your guess triangle — strongly penalizes submitting two similar words.",
    worst: 0.55,
    best: 1.38,
  },
  triangleArea: {
    label: "Guess Triangle Area",
    shortLabel: "Guess Area",
    description:
      "Exact area of the triangle formed by your 3 guesses — rewards wide, non-collinear spread.",
    worst: 0.16,
    best: 0.86,
  },
};

export interface RoundScoreBreakdown {
  /** Raw average squish distance (lower = flatter pyramid) */
  rawSquish: number;
  /** Raw dispersion measure (higher = wider guess triangle) */
  rawDispersion: number;
  /** Normalized 0–100 squish closeness score (higher = better) */
  squishScore: number;
  /** Normalized 0–100 dispersion score (higher = better) */
  dispersionScore: number;
  /** Per-pyramid normalized squish scores (0–100) */
  perPyramidSquish: [number, number, number];
  /** Unweighted round score before round multiplier */
  baseRoundScore: number;
  /** Multiplier applied for this round (1-indexed) */
  roundMultiplier: number;
  /** Final round score */
  totalScore: number;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function normalizePyramidSquish(
  pyramid: PyramidMetrics,
  raw: number,
  metric: SquishMetric,
  absoluteWeight = DEFAULT_SCORING_CONFIG.absoluteWeight,
): number {
  const {best, worst} = SQUISH_METRIC_INFO[metric];
  const absolute = pyramid.benchmark?.metricBounds?.[metric] ?? {best, randomMedian: worst};
  const board = pyramid.benchmark?.boardBounds?.[metric] ?? absolute;
  const weight = clamp01(absoluteWeight);
  return weight * proximity(raw, absolute) + (1 - weight) * proximity(raw, board);
}

function normalizeDispersion(
  geometry: RoundGeometry,
  raw: number,
  metric: DispersionMetric,
): number {
  if (metric === "triangleArea" && geometry.guessBenchmark) {
    const lowAnchor = geometry.guessBenchmark.localP10Area;
    const highAnchor = geometry.guessBenchmark.localP90Area * 1.06;
    const linear = clamp01(
      (raw - lowAnchor) / Math.max(0.05, highAnchor - lowAnchor),
    );
    return Math.pow(linear, 1.25);
  }
  const { worst, best } = DISPERSION_METRIC_INFO[metric];
  return Math.pow(clamp01((raw - worst) / (best - worst)), 1.25);
}

/** The live match meter uses the very same normalization as the round. */
export function scoreGuess(
  pyramid: PyramidMetrics,
  metric: SquishMetric,
  absoluteWeight = DEFAULT_SCORING_CONFIG.absoluteWeight,
): number {
  const raw = readPyramidMetricValue(pyramid, metric);
  return Math.round(100 * normalizePyramidSquish(pyramid, raw, metric, absoluteWeight));
}

function readDispersion(
  geometry: RoundGeometry,
  metric: DispersionMetric,
): number {
  switch (metric) {
    case "meanPairwiseDistance":
      return geometry.guessTriangle.meanPairwiseDistance;
    case "minPairwiseDistance":
      return geometry.guessTriangle.minPairwiseDistance;
    case "triangleArea":
      return geometry.guessTriangle.area;
  }
}

/** Keep the unrounded inputs available for explaining the points to players. */
export function getRoundRatings(
  geometry: RoundGeometry,
  config: ScoringConfig,
) {
  const p0 = readPyramidMetricValue(geometry.pyramids[0], config.squishMetric);
  const p1 = readPyramidMetricValue(geometry.pyramids[1], config.squishMetric);
  const p2 = readPyramidMetricValue(geometry.pyramids[2], config.squishMetric);
  const rawSquish = (p0 + p1 + p2) / 3;
  const rawDispersion = readDispersion(geometry, config.dispersionMetric);

  const n0 = normalizePyramidSquish(
    geometry.pyramids[0],
    p0,
    config.squishMetric,
    config.absoluteWeight,
  );
  const n1 = normalizePyramidSquish(
    geometry.pyramids[1],
    p1,
    config.squishMetric,
    config.absoluteWeight,
  );
  const n2 = normalizePyramidSquish(
    geometry.pyramids[2],
    p2,
    config.squishMetric,
    config.absoluteWeight,
  );
  // Geometric mean across the 3 pyramids prevents sneaking 1 garbage word in for free dispersion
  const squishNorm = Math.cbrt(n0 * n1 * n2);
  const dispersionNorm = normalizeDispersion(
    geometry,
    rawDispersion,
    config.dispersionMetric,
  );

  const perPyramidSquish: [number, number, number] = [
    Math.round(n0 * 100),
    Math.round(n1 * 100),
    Math.round(n2 * 100),
  ];

  return {
    rawSquish,
    rawDispersion,
    squishNorm,
    dispersionNorm,
    perPyramidSquish,
  };
}

export function scoreRound(
  geometry: RoundGeometry,
  roundNumber: 1 | 2 | 3,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): RoundScoreBreakdown {
  const {
    rawSquish,
    rawDispersion,
    squishNorm,
    dispersionNorm,
    perPyramidSquish,
  } = getRoundRatings(geometry, config);

  const ws = Math.max(0.1, config.squishWeight);
  const wd = Math.max(0.1, config.dispersionWeight);
  const totalWeight = ws + wd;

  let baseFloat = 0;
  if (config.combinationMode === "product") {
    // Direct product: 100 * (squish ^ ws) * (dispersion ^ wd)
    // You can only score well by doing well on BOTH — random words score near 0
    baseFloat = 100 * Math.pow(squishNorm, ws) * Math.pow(dispersionNorm, wd);
  } else if (config.combinationMode === "geometric") {
    // Weighted geometric mean: square-root blend of both opposing goals
    const s = Math.max(0.001, squishNorm);
    const d = Math.max(0.001, dispersionNorm);
    baseFloat =
      100 * Math.pow(s, ws / totalWeight) * Math.pow(d, wd / totalWeight);
    if (squishNorm === 0 || dispersionNorm === 0) {
      baseFloat = Math.min(baseFloat, 5);
    }
  } else if (config.combinationMode === "weightedSum") {
    baseFloat = 100 * ((ws * squishNorm + wd * dispersionNorm) / totalWeight);
  } else {
    // Pure ratio mode: (Dispersion ^ wd) / (Squish ^ ws), calibrated to ~0-100 scale
    const safeSquish = Math.max(0.2, rawSquish);
    const scaledDisp =
      config.dispersionMetric === "triangleArea"
        ? Math.sqrt(Math.max(0, rawDispersion)) * 1.45
        : rawDispersion;
    const ratio =
      Math.pow(Math.max(0.01, scaledDisp), wd / (totalWeight / 2)) /
      Math.pow(safeSquish, ws / (totalWeight / 2));
    baseFloat = Math.min(120, ratio * 52);
  }

  const roundMultiplier = config.roundMultipliers[roundNumber - 1] ?? 1.0;
  const baseRoundScore = Math.round(baseFloat);
  const totalScore = Math.round(baseFloat * roundMultiplier);

  return {
    rawSquish,
    rawDispersion,
    squishScore: Math.round(squishNorm * 100),
    dispersionScore: Math.round(dispersionNorm * 100),
    perPyramidSquish,
    baseRoundScore,
    roundMultiplier,
    totalScore,
  };
}

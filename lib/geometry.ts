import type { WordTuple } from "./embeddings/types";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type MetricRanges = Record<SquishMetricKey, MetricBounds>;
export interface BoardCalibration {
  absolute: MetricRanges;
  relative: MetricRanges;
}

export interface TriangleMetrics {
  calibration?: BoardCalibration;
  words: WordTuple;
  /** Pairwise Euclidean distances: [d(0,1), d(1,2), d(2,0)] */
  edges: [number, number, number];
  perimeter: number;
  meanPairwiseDistance: number;
  minPairwiseDistance: number;
  maxPairwiseDistance: number;
  /** Exact 2D area of the triangle embedded in R^d */
  area: number;
  meanRadiusFromCentroid: number;
}

export type NormativeTier =
  | "spot-on"
  | "great"
  | "good"
  | "okay"
  | "weak"
  | "far"
  | "way-off";

export type SpreadNormativeTier =
  | "expansive"
  | "wide"
  | "good"
  | "okay"
  | "tight"
  | "cramped"
  | "collapsed";

export interface GuessTriangleBenchmark {
  /** Exact empirical percentile among triangles formed by the top-200 local words (0-100) */
  localPercentile: number;
  /** Normalized spread ratio: ~0 = cramped, ~0.5 = local typical, >=0.9 = expansive */
  spreadRatio: number;
  /** Area quantiles of triangles formed by the top-200 closest common words to this base */
  localP10Area: number;
  localMedianArea: number;
  localP90Area: number;
  /** Ratio of Guess △ area to Base △ area (e.g. 1.18 = 18% larger than base) */
  baseAreaRatio: number;
  /** Exaggerated 3D visual scale multiplier (~0.52 cramped -> 1.0 typical -> 1.42 expansive) */
  visualScale: number;
  /** Normative spread tier driving 3D triangle color and player verdict */
  tier: SpreadNormativeTier;
}

export type SquishMetricKey =
  | "centroidMaxBlend"
  | "centroidDistance"
  | "maxPromptDistance"
  | "meanPromptDistance"
  | "triangleDistance"
  | "perpendicularHeight";

export interface MetricBounds {
  best: number;
  randomMedian: number;
}

export interface PyramidBenchmark {
  /** Exact empirical percentile among common English words (for Dev Inspector) */
  percentile: number;
  /** Distance-based closeness ratio: 1.0 = optimal floor, 0.0 = random median, <0 = worse than random */
  closeness: number;
  /** Best achievable mean prompt distance among non-prompt common words */
  bestMeanDist: number;
  /** Median mean prompt distance of a random common English word */
  randomMedianMeanDist: number;
  /** Best achievable perpendicular height among non-prompt common words */
  bestHeight: number;
  /** Median perpendicular height of a random common English word */
  randomMedianHeight: number;
  /** Per-metric empirical [best, randomMedian] bounds for instant live A/B switching */
  metricBounds?: MetricRanges;
  boardBounds?: MetricRanges;
  /**
   * Perceptually scaled 3D visual height on a fixed scale:
   * - ~0.12 = Spot On (pancake flat!)
   * - ~1.25 = Way Off / cold ceiling
   * - ~1.35–1.85 = Worse than random (shoots past ceiling)
   */
  visualHeight: number;
  /** Normative quality tier driving both 3D color and player verdict */
  tier: NormativeTier;
}

export interface PyramidMetrics {
  word: string;
  slotIndex: number;
  /** Exact Euclidean distance from guess to each of the 3 prompt words */
  distancesToPrompts: [number, number, number];
  /** Cosine similarity from guess to each of the 3 prompt words */
  cosinesToPrompts: [number, number, number];
  meanDistanceToPrompts: number;
  maxDistanceToPrompts: number;
  meanCosineSimilarity: number;
  /** Exact Euclidean distance to the centroid of the 3 prompt words */
  distanceToCentroid: number;
  /** Exact perpendicular altitude off the 2D plane spanned by the 3 prompt words */
  perpendicularHeight: number;
  /** Exact shortest Euclidean distance from the guess to the filled prompt triangle */
  distanceToTriangle: number;
  /** Whether the orthogonal projection of the guess lands inside the prompt triangle */
  projectsInsideTriangle: boolean;
  /** Exact tetrahedron / pyramid volume = (1/3) * baseArea * perpendicularHeight */
  volume: number;
  /** Exact isometric 3D coordinates in the base-plane frame: [x, y, perpendicularHeight] */
  apex3D: Vec3;
  /** Orthogonal projection onto the base plane: [x, y, 0] */
  foot3D: Vec3;
  /** Closest point on the base triangle: [cx, cy, 0] */
  closestOnTriangle3D: Vec3;
  /** Empirical benchmark against all common English words for this base triangle */
  benchmark?: PyramidBenchmark;
}

export interface RoundGeometry {
  baseTriangle: TriangleMetrics;
  guessTriangle: TriangleMetrics;
  pyramids: [PyramidMetrics, PyramidMetrics, PyramidMetrics];
  /** Exact 2D coordinates of the 3 base vertices centered at the base centroid (z = 0) */
  baseVertices3D: [Vec3, Vec3, Vec3];
  /** Exact 2D coordinates of the 3 guess vertices in their OWN plane, centered at their centroid (z = 0) */
  guessVertices3D: [Vec3, Vec3, Vec3];
  /** Empirical local-neighborhood benchmark for the unfolded Guess Triangle */
  guessBenchmark?: GuessTriangleBenchmark;
  /**
   * Set when two of the guesses are noticeably alike. `from` and `to` index the
   * guesses; `sharedWord` is an everyday word close to both, when there is one.
   */
  similarPair?: { from: number; to: number; sharedWord?: string };
  /** Aggregate squish averages across the 3 pyramids */
  averages: {
    meanPromptDistance: number;
    triangleDistance: number;
    perpendicularHeight: number;
    centroidDistance: number;
    meanCosineSimilarity: number;
    pyramidVolume: number;
  };
}

export interface SinglePyramidEvaluation {
  baseTriangle: TriangleMetrics;
  baseVertices3D: [Vec3, Vec3, Vec3];
  pyramid: PyramidMetrics;
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

function sub(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] - b[i];
  }
  return out;
}

function norm(a: number[]): number {
  return Math.sqrt(dot(a, a));
}

export function euclideanDistance(a: number[], b: number[]): number {
  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sumSq += d * d;
  }
  return Math.sqrt(sumSq);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const denom = norm(a) * norm(b);
  if (denom === 0) return 0;
  return dot(a, b) / denom;
}

function centroidOfThree(a: number[], b: number[], c: number[]): number[] {
  const out = new Array<number>(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = (a[i] + b[i] + c[i]) / 3;
  }
  return out;
}

export const VISUAL_RANDOM_CEILING = 1.35;

/** How much larger than typical the triangle is drawn when the guesses are as far apart as they get. */
export const MAX_SPREAD_VISUAL_SCALE = 1.42;

/** Two guesses closer than this (cosine similarity of about 0.25) count as alike. */
export const SIMILAR_PAIR_DISTANCE = 1.225;

/**
 * Maps a guess's distance against the exact empirical [bestPossible, randomMedian]
 * range of this base triangle onto an unforgiving, high-contrast 3D visual height:
 * - Spot On -> ~0.10–0.28 (crushed flat onto the base triangle)
 * - Okay (e.g. loose 1-word overlap like "lake") -> ~0.85–1.05 (clearly elevated)
 * - Weak / Far -> ~1.08–1.30 (approaching the cold ceiling)
 * - Way Off (random or worse) -> 1.35–1.95 (hits or pierces above the cold ceiling)
 */
export function computeVisualHeightFromBenchmark(
  meanDist: number,
  bestMeanDist: number,
  randomMedianMeanDist: number
): { visualHeight: number; closeness: number; tier: NormativeTier } {
  const span = Math.max(0.06, randomMedianMeanDist - bestMeanDist);
  const u = (meanDist - bestMeanDist) / span; // 0 = optimal, 1 = random median, >1 = worse than random
  const closeness = Number((1 - u).toFixed(3));

  let visualHeight: number;
  if (u <= 0) {
    visualHeight = 0.1;
  } else if (u <= 1) {
    // Sublinear exponent (<1) rises quickly off the floor so only genuinely tight guesses look flat
    visualHeight = 0.1 + (VISUAL_RANDOM_CEILING - 0.1) * Math.pow(u, 0.68);
  } else {
    visualHeight = Math.min(1.95, VISUAL_RANDOM_CEILING + (u - 1) * 1.8);
  }

  return { visualHeight, closeness, tier: tierForCloseness(closeness) };
}

function tierForCloseness(closeness: number): NormativeTier {
  let tier: NormativeTier;
  if (closeness >= 0.86) tier = "spot-on";
  else if (closeness >= 0.68) tier = "great";
  else if (closeness >= 0.45) tier = "good";
  else if (closeness >= 0.28) tier = "okay";
  else if (closeness >= 0.14) tier = "weak";
  else if (closeness >= 0.03) tier = "far";
  else tier = "way-off";

  return tier;
}

export function readPyramidMetricValue(
  pyr: PyramidMetrics,
  metric: SquishMetricKey
): number {
  switch (metric) {
    case "centroidMaxBlend":
      return 0.5 * pyr.distanceToCentroid + 0.5 * pyr.maxDistanceToPrompts;
    case "centroidDistance":
      return pyr.distanceToCentroid;
    case "maxPromptDistance":
      return pyr.maxDistanceToPrompts;
    case "meanPromptDistance":
      return pyr.meanDistanceToPrompts;
    case "triangleDistance":
      return pyr.distanceToTriangle;
    case "perpendicularHeight":
      return pyr.perpendicularHeight;
  }
}

export function proximity(raw: number, bounds: MetricBounds) {
  const span = Math.max(0.05, bounds.randomMedian - bounds.best);
  return Math.pow(Math.max(0, Math.min(1, (bounds.randomMedian - raw) / span)), 1.25);
}

export function boardFloor(board: BoardCalibration, metric: SquishMetricKey) {
  const {best, randomMedian} = board.absolute[metric];
  return computeVisualHeightFromBenchmark(board.relative[metric].best, best, randomMedian).visualHeight;
}

// The same distance always has the same height. The verdict reflects how
// close that play came to the practical optimum for these three prompts.
export function gradeDistance(raw: number, absolute: MetricBounds, relative: MetricBounds) {
  const {visualHeight} = computeVisualHeightFromBenchmark(raw, absolute.best, absolute.randomMedian);
  const closeness = proximity(raw, relative);
  return { visualHeight, closeness, tier: tierForCloseness(closeness) };
}

export function resolvePyramidVisuals(
  pyr: PyramidMetrics,
  metric: SquishMetricKey
): { visualHeight: number; closeness: number; tier: NormativeTier } {
  const bounds = pyr.benchmark?.metricBounds?.[metric];
  if (bounds) {
    return gradeDistance(readPyramidMetricValue(pyr, metric), bounds, pyr.benchmark?.boardBounds?.[metric] ?? bounds);
  }
  if (pyr.benchmark) {
    return {
      visualHeight: pyr.benchmark.visualHeight,
      closeness: pyr.benchmark.closeness,
      tier: pyr.benchmark.tier,
    };
  }
  return {
    visualHeight: pyr.perpendicularHeight,
    closeness: 0.5,
    tier: "good",
  };
}

/**
 * Maps a Guess △ area against the empirical local-200 neighborhood area
 * distribution [localP10Area, localMedianArea, localP90Area] onto a demanding
 * 7-tier normative spread ladder with rich separation in the tight/cramped tail.
 */
export function computeSpreadTierFromBenchmark(
  guessArea: number,
  localP10Area: number,
  localMedianArea: number,
  localP90Area: number
): { spreadRatio: number; visualScale: number; tier: SpreadNormativeTier } {
  // Anchor 0.0 directly at local p10 and 1.0 at local p90 (much stricter than before)
  const span = Math.max(0.05, localP90Area - localP10Area);
  const rawRatio = (guessArea - localP10Area) / span;
  const spreadRatio = Number(Math.max(-1.0, Math.min(1.5, rawRatio)).toFixed(3));

  // Center visualScale = 1.0 around localMedianArea, shrinking cramped/collapsed sharply down to 0.46x
  const medRatio = (localMedianArea - localP10Area) / span;
  const visualScale = rawRatio < medRatio
    ? 0.46 + 0.54 * Math.max(0, rawRatio) / Math.max(0.001, medRatio)
    : 1 + (MAX_SPREAD_VISUAL_SCALE - 1) * Math.min(1, (rawRatio - medRatio) / Math.max(0.001,1.08 - medRatio));

  let tier: SpreadNormativeTier;
  if (rawRatio >= 1.08) tier = "expansive";
  else if (rawRatio >= 0.85) tier = "wide";
  else if (rawRatio >= 0.66) tier = "good";
  else if (rawRatio >= 0.46) tier = "okay";
  else if (rawRatio >= 0.22) tier = "tight";
  else if (rawRatio >= 0.0) tier = "cramped";
  else tier = "collapsed";

  return { spreadRatio, visualScale, tier };
}

export function computeTriangleMetrics(
  words: WordTuple,
  vectors: [number[], number[], number[]]
): TriangleMetrics {
  const [v0, v1, v2] = vectors;
  const e01 = euclideanDistance(v0, v1);
  const e12 = euclideanDistance(v1, v2);
  const e20 = euclideanDistance(v2, v0);
  const perimeter = e01 + e12 + e20;

  const u = sub(v1, v0);
  const v = sub(v2, v0);
  const uu = dot(u, u);
  const vv = dot(v, v);
  const uv = dot(u, v);
  const area = 0.5 * Math.sqrt(Math.max(0, uu * vv - uv * uv));

  const centroid = centroidOfThree(v0, v1, v2);
  const meanRadiusFromCentroid =
    (euclideanDistance(v0, centroid) +
      euclideanDistance(v1, centroid) +
      euclideanDistance(v2, centroid)) /
    3;

  return {
    words,
    edges: [e01, e12, e20],
    perimeter,
    meanPairwiseDistance: perimeter / 3,
    minPairwiseDistance: Math.min(e01, e12, e20),
    maxPairwiseDistance: Math.max(e01, e12, e20),
    area,
    meanRadiusFromCentroid,
  };
}

/**
 * Exact closest point on a 2D triangle (A, B, C) to point P
 * using Voronoi feature regions (Ericson, Real-Time Collision Detection).
 */
function closestPointOnTriangle2D(
  p: Vec2,
  a: Vec2,
  b: Vec2,
  c: Vec2
): { point: Vec2; distanceInPlane: number; isInsideTriangle: boolean } {
  const ab: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const ac: Vec2 = [c[0] - a[0], c[1] - a[1]];
  const ap: Vec2 = [p[0] - a[0], p[1] - a[1]];

  const d1 = ab[0] * ap[0] + ab[1] * ap[1];
  const d2 = ac[0] * ap[0] + ac[1] * ap[1];
  if (d1 <= 0 && d2 <= 0) {
    return {
      point: a,
      distanceInPlane: Math.hypot(p[0] - a[0], p[1] - a[1]),
      isInsideTriangle: false,
    };
  }

  const bp: Vec2 = [p[0] - b[0], p[1] - b[1]];
  const d3 = ab[0] * bp[0] + ab[1] * bp[1];
  const d4 = ac[0] * bp[0] + ac[1] * bp[1];
  if (d3 >= 0 && d4 <= d3) {
    return {
      point: b,
      distanceInPlane: Math.hypot(p[0] - b[0], p[1] - b[1]),
      isInsideTriangle: false,
    };
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const pt: Vec2 = [a[0] + v * ab[0], a[1] + v * ab[1]];
    return {
      point: pt,
      distanceInPlane: Math.hypot(p[0] - pt[0], p[1] - pt[1]),
      isInsideTriangle: false,
    };
  }

  const cp: Vec2 = [p[0] - c[0], p[1] - c[1]];
  const d5 = ab[0] * cp[0] + ab[1] * cp[1];
  const d6 = ac[0] * cp[0] + ac[1] * cp[1];
  if (d6 >= 0 && d5 <= d6) {
    return {
      point: c,
      distanceInPlane: Math.hypot(p[0] - c[0], p[1] - c[1]),
      isInsideTriangle: false,
    };
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const pt: Vec2 = [a[0] + w * ac[0], a[1] + w * ac[1]];
    return {
      point: pt,
      distanceInPlane: Math.hypot(p[0] - pt[0], p[1] - pt[1]),
      isInsideTriangle: false,
    };
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const pt: Vec2 = [
      b[0] + w * (c[0] - b[0]),
      b[1] + w * (c[1] - b[1]),
    ];
    return {
      point: pt,
      distanceInPlane: Math.hypot(p[0] - pt[0], p[1] - pt[1]),
      isInsideTriangle: false,
    };
  }

  // Strictly inside (or on boundary of) triangle
  return {
    point: p,
    distanceInPlane: 0,
    isInsideTriangle: true,
  };
}

/**
 * Given 3 exact edge lengths [d(0,1), d(1,2), d(2,0)], returns exact centered
 * 2D coordinates (z = 0) of the triangle in its own independent plane.
 */
export function buildTriangleVertices3D(
  edges: [number, number, number]
): [Vec3, Vec3, Vec3] {
  const [e01, e12, e20] = edges;
  const p0: Vec2 = [0, 0];
  const p1: Vec2 = [e01 || 1, 0];
  const x2 = (e01 * e01 + e20 * e20 - e12 * e12) / (2 * (e01 || 1));
  const y2 = Math.sqrt(Math.max(0.0001, e20 * e20 - x2 * x2));
  const p2: Vec2 = [x2, y2];

  const cx = (p0[0] + p1[0] + p2[0]) / 3;
  const cy = (p0[1] + p1[1] + p2[1]) / 3;

  return [
    [p0[0] - cx, p0[1] - cy, 0],
    [p1[0] - cx, p1[1] - cy, 0],
    [p2[0] - cx, p2[1] - cy, 0],
  ];
}

function buildBaseFrame(promptVectors: [number[], number[], number[]]) {
  const [p0, p1, p2] = promptVectors;
  const baseCentroid = centroidOfThree(p0, p1, p2);

  const u = sub(p1, p0);
  const uNorm = norm(u) || 1;
  const e1 = u.map((x) => x / uNorm);

  const v = sub(p2, p0);
  const vDotE1 = dot(v, e1);
  const vOrtho = v.map((val, i) => val - vDotE1 * e1[i]);
  const vOrthoNorm = norm(vOrtho) || 1;
  const e2 = vOrtho.map((x) => x / vOrthoNorm);

  const base2D: [Vec2, Vec2, Vec2] = promptVectors.map((pv) => {
    const rel = sub(pv, baseCentroid);
    return [dot(rel, e1), dot(rel, e2)] as Vec2;
  }) as [Vec2, Vec2, Vec2];

  const baseVertices3D: [Vec3, Vec3, Vec3] = [
    [base2D[0][0], base2D[0][1], 0],
    [base2D[1][0], base2D[1][1], 0],
    [base2D[2][0], base2D[2][1], 0],
  ];

  return { baseCentroid, e1, e2, base2D, baseVertices3D };
}

function computeSinglePyramidInFrame(
  guessWord: string,
  guessVector: number[],
  slotIndex: number,
  promptVectors: [number[], number[], number[]],
  baseTriangle: TriangleMetrics,
  frame: ReturnType<typeof buildBaseFrame>
): PyramidMetrics {
  const [p0, p1, p2] = promptVectors;
  const { baseCentroid, e1, e2, base2D } = frame;

  const rel = sub(guessVector, baseCentroid);
  const x = dot(rel, e1);
  const y = dot(rel, e2);

  let perpNormSq = 0;
  for (let i = 0; i < rel.length; i++) {
    const residual = rel[i] - (x * e1[i] + y * e2[i]);
    perpNormSq += residual * residual;
  }
  const perpendicularHeight = Math.sqrt(Math.max(0, perpNormSq));

  const closest = closestPointOnTriangle2D(
    [x, y],
    base2D[0],
    base2D[1],
    base2D[2]
  );
  const distanceToTriangle = Math.hypot(
    closest.distanceInPlane,
    perpendicularHeight
  );

  const d0 = euclideanDistance(guessVector, p0);
  const d1 = euclideanDistance(guessVector, p1);
  const d2 = euclideanDistance(guessVector, p2);

  const c0 = cosineSimilarity(guessVector, p0);
  const c1 = cosineSimilarity(guessVector, p1);
  const c2 = cosineSimilarity(guessVector, p2);

  return {
    word: guessWord,
    slotIndex,
    distancesToPrompts: [d0, d1, d2],
    cosinesToPrompts: [c0, c1, c2],
    meanDistanceToPrompts: (d0 + d1 + d2) / 3,
    maxDistanceToPrompts: Math.max(d0, d1, d2),
    meanCosineSimilarity: (c0 + c1 + c2) / 3,
    distanceToCentroid: norm(rel),
    perpendicularHeight,
    distanceToTriangle,
    projectsInsideTriangle: closest.isInsideTriangle,
    volume: (baseTriangle.area * perpendicularHeight) / 3,
    apex3D: [x, y, perpendicularHeight],
    foot3D: [x, y, 0],
    closestOnTriangle3D: [closest.point[0], closest.point[1], 0],
  };
}

/**
 * Evaluates a single guess word against the 3 prompt words to build one exact
 * 3D tetrahedron / pyramid.
 */
export function evaluateSinglePyramid(
  prompts: WordTuple,
  promptVectors: [number[], number[], number[]],
  guess: string,
  guessVector: number[],
  slotIndex = 0
): SinglePyramidEvaluation {
  const baseTriangle = computeTriangleMetrics(prompts, promptVectors);
  const frame = buildBaseFrame(promptVectors);
  const pyramid = computeSinglePyramidInFrame(
    guess,
    guessVector,
    slotIndex,
    promptVectors,
    baseTriangle,
    frame
  );
  return {
    baseTriangle,
    baseVertices3D: frame.baseVertices3D,
    pyramid,
  };
}

/**
 * Computes exact n-dimensional geometry for one round of Semantic Triangles:
 * - The base triangle formed by the 3 prompt words
 * - The 3 triangular pyramids formed by each guess over the base triangle
 * - The new guess triangle formed by the 3 guesses in full n-D embedding space
 * - Exact isometric 3D coordinates for each pyramid AND for the unfolded guess triangle in its own plane
 */
export function evaluateRoundGeometry(
  prompts: WordTuple,
  promptVectors: [number[], number[], number[]],
  guesses: WordTuple,
  guessVectors: [number[], number[], number[]]
): RoundGeometry {
  const baseTriangle = computeTriangleMetrics(prompts, promptVectors);
  const guessTriangle = computeTriangleMetrics(guesses, guessVectors);
  const frame = buildBaseFrame(promptVectors);

  const pyramids = guessVectors.map((gv, slotIndex) =>
    computeSinglePyramidInFrame(
      guesses[slotIndex],
      gv,
      slotIndex,
      promptVectors,
      baseTriangle,
      frame
    )
  ) as [PyramidMetrics, PyramidMetrics, PyramidMetrics];

  const guessVertices3D = buildTriangleVertices3D(guessTriangle.edges);

  const avg = (fn: (p: PyramidMetrics) => number) =>
    (fn(pyramids[0]) + fn(pyramids[1]) + fn(pyramids[2])) / 3;

  return {
    baseTriangle,
    guessTriangle,
    pyramids,
    baseVertices3D: frame.baseVertices3D,
    guessVertices3D,
    averages: {
      meanPromptDistance: avg((p) => p.meanDistanceToPrompts),
      triangleDistance: avg((p) => p.distanceToTriangle),
      perpendicularHeight: avg((p) => p.perpendicularHeight),
      centroidDistance: avg((p) => p.distanceToCentroid),
      meanCosineSimilarity: avg((p) => p.meanCosineSimilarity),
      pyramidVolume: avg((p) => p.volume),
    },
  };
}

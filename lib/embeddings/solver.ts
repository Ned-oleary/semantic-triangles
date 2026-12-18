import fs from "node:fs";
import path from "node:path";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "../scoring";
import type { EmbeddingModelId, WordTuple } from "./types";

export interface OptimalRoundPlay {
  prompts: WordTuple;
  guesses: WordTuple;
  /** Exact floating round score before display rounding */
  exactScore: number;
  /** Rounded round score (matches scoreRound().totalScore) */
  score: number;
  squishScore: number;
  dispersionScore: number;
  perPyramidSquish: [number, number, number];
  area: number;
  boardBest: number;
}

export interface ThreeRoundSolution {
  puzzleId: string;
  dayNumber?: number;
  prompts: WordTuple;
  totalScore: number;
  exactTotalScore: number;
  rounds: [OptimalRoundPlay, OptimalRoundPlay, OptimalRoundPlay];
  modelId: EmbeddingModelId;
  scoringKey: string;
}

interface DailySolutionsFile {
  version: number;
  modelId: EmbeddingModelId;
  scoringKey: string;
  count: number;
  solutions: ThreeRoundSolution[];
}

export function getScoringKey(
  config: ScoringConfig = DEFAULT_SCORING_CONFIG
): string {
  const m = config.roundMultipliers;
  return [
    config.squishMetric,
    config.dispersionMetric,
    config.combinationMode,
    `abs=${config.absoluteWeight}`,
    `ws=${config.squishWeight}`,
    `wd=${config.dispersionWeight}`,
    `rm=${m[0]},${m[1]},${m[2]}`,
  ].join("|");
}

function promptKey(prompts: WordTuple): string {
  return [...prompts]
    .map((w) => w.trim().toLowerCase())
    .sort()
    .join("|");
}

interface SolutionsCache {
  fileMtimeMs: number;
  modelId: EmbeddingModelId;
  scoringKey: string;
  byId: Map<string, ThreeRoundSolution>;
  byPrompts: Map<string, ThreeRoundSolution>;
}

const globalForSolutions = globalThis as unknown as {
  __semanticTrianglesSolutions?: SolutionsCache | null;
};

function loadSolutionsCache(): SolutionsCache | null {
  const filePath = path.join(
    process.cwd(),
    "lib",
    "embeddings",
    "daily-solutions.json"
  );
  if (!fs.existsSync(filePath)) return null;

  try {
    const stat = fs.statSync(filePath);
    const cached = globalForSolutions.__semanticTrianglesSolutions;
    if (cached && cached.fileMtimeMs === stat.mtimeMs) {
      return cached;
    }

    const parsed = JSON.parse(
      fs.readFileSync(filePath, "utf8")
    ) as DailySolutionsFile;
    const byId = new Map<string, ThreeRoundSolution>();
    const byPrompts = new Map<string, ThreeRoundSolution>();
    for (const sol of parsed.solutions ?? []) {
      byId.set(sol.puzzleId, sol);
      byPrompts.set(promptKey(sol.prompts), sol);
    }

    const next: SolutionsCache = {
      fileMtimeMs: stat.mtimeMs,
      modelId: parsed.modelId,
      scoringKey: parsed.scoringKey,
      byId,
      byPrompts,
    };
    globalForSolutions.__semanticTrianglesSolutions = next;
    return next;
  } catch {
    return null;
  }
}

/**
 * Looks up the precomputed 3-round beam-search best line for a daily puzzle
 * (by puzzleId or by Round 1 seed prompts). Returns null if no solution matches
 * the active embedding model and scoring configuration.
 */
export function getPrecomputedSolution(opts: {
  puzzleId?: string;
  prompts?: WordTuple;
  modelId?: EmbeddingModelId;
  config?: ScoringConfig;
}): ThreeRoundSolution | null {
  const cache = loadSolutionsCache();
  if (!cache) return null;

  const targetModel = opts.modelId ?? "numberbatch";
  const targetKey = getScoringKey(opts.config ?? DEFAULT_SCORING_CONFIG);
  if (cache.modelId !== targetModel || cache.scoringKey !== targetKey) {
    return null;
  }

  if (opts.puzzleId) {
    const hit = cache.byId.get(opts.puzzleId);
    if (hit) return hit;
  }
  if (opts.prompts) {
    const hit = cache.byPrompts.get(promptKey(opts.prompts));
    if (hit) return hit;
  }
  return null;
}

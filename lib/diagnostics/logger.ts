import fs from "node:fs";
import path from "node:path";
import type { WordTuple, WordValidationIssue } from "../embeddings/types";
import type { PyramidMetrics, RoundGeometry, TriangleMetrics } from "../geometry";
import type { RoundScoreBreakdown, ScoringConfig } from "../scoring";

const LOG_PATH = path.join(process.cwd(), "data", "playtest-log.jsonl");

function appendJsonLine(payload: Record<string, unknown>): void {
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    fs.appendFileSync(
      LOG_PATH,
      JSON.stringify({ ts: new Date().toISOString(), ...payload }) + "\n",
      "utf8"
    );
  } catch {
    // Never break gameplay if disk logging fails
  }
}

function summarizePyramid(p: PyramidMetrics) {
  return {
    word: p.word,
    slotIndex: p.slotIndex,
    distancesToPrompts: p.distancesToPrompts.map((n) => Number(n.toFixed(4))),
    cosinesToPrompts: p.cosinesToPrompts.map((n) => Number(n.toFixed(4))),
    meanDistanceToPrompts: Number(p.meanDistanceToPrompts.toFixed(4)),
    maxDistanceToPrompts: Number(p.maxDistanceToPrompts.toFixed(4)),
    distanceToCentroid: Number(p.distanceToCentroid.toFixed(4)),
    perpendicularHeight: Number(p.perpendicularHeight.toFixed(4)),
    distanceToTriangle: Number(p.distanceToTriangle.toFixed(4)),
    meanCosineSimilarity: Number(p.meanCosineSimilarity.toFixed(4)),
    benchmark: p.benchmark
      ? {
          percentile: p.benchmark.percentile,
          closeness: p.benchmark.closeness,
          tier: p.benchmark.tier,
          visualHeight: Number(p.benchmark.visualHeight.toFixed(3)),
          metricBounds: p.benchmark.metricBounds,
        }
      : undefined,
  };
}

function summarizeTriangle(t: TriangleMetrics) {
  return {
    words: t.words,
    edges: t.edges.map((n) => Number(n.toFixed(4))),
    meanPairwiseDistance: Number(t.meanPairwiseDistance.toFixed(4)),
    minPairwiseDistance: Number(t.minPairwiseDistance.toFixed(4)),
    area: Number(t.area.toFixed(4)),
  };
}

export function logGuessEvent(params: {
  model?: string;
  prompts: WordTuple;
  guess: string;
  slotIndex: number;
  valid: boolean;
  issue?: WordValidationIssue;
  pyramid?: PyramidMetrics;
  baseTriangle?: TriangleMetrics;
}): void {
  appendJsonLine({
    event: "guess",
    model: params.model,
    valid: params.valid,
    slotIndex: params.slotIndex,
    prompts: params.prompts,
    guess: params.guess,
    issue: params.issue ?? undefined,
    baseTriangle: params.baseTriangle
      ? summarizeTriangle(params.baseTriangle)
      : undefined,
    pyramid: params.pyramid ? summarizePyramid(params.pyramid) : undefined,
  });
}

export function logRoundEvent(params: {
  model?: string;
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
  scoringConfig: ScoringConfig;
  geometry: RoundGeometry;
  score: RoundScoreBreakdown;
}): void {
  appendJsonLine({
    event: "round",
    model: params.model,
    roundNumber: params.roundNumber,
    prompts: params.prompts,
    guesses: params.guesses,
    scoringConfig: params.scoringConfig,
    score: params.score,
    baseTriangle: summarizeTriangle(params.geometry.baseTriangle),
    guessTriangle: summarizeTriangle(params.geometry.guessTriangle),
    guessBenchmark: params.geometry.guessBenchmark,
    pyramids: params.geometry.pyramids.map(summarizePyramid),
  });
}

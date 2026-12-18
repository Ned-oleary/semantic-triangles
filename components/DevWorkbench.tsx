"use client";

import React, { useEffect, useState } from "react";
import type { EnrichedPuzzle } from "@/app/api/puzzles/route";
import type {
  AvailableModelInfo,
  EmbeddingModelId,
  EmbeddingStoreMetadata,
  LexiconWordInfo,
} from "@/lib/embeddings/types";
import {
  resolvePyramidVisuals,
  type RoundGeometry,
  type TriangleMetrics,
} from "@/lib/geometry";
import {
  DISPERSION_METRIC_INFO,
  SCORING_PRESETS,
  SQUISH_METRIC_INFO,
  type CombinationMode,
  type DispersionMetric,
  type RoundScoreBreakdown,
  type ScoringConfig,
  type SquishMetric,
} from "@/lib/scoring";
import { getPyramidTierStyle, getSpreadTierStyle } from "./tiers";

type DevTab = "scoring" | "inspector" | "puzzles";

interface DevWorkbenchProps {
  scoringConfig: ScoringConfig;
  onScoringChange: (next: ScoringConfig) => void;
  puzzles: EnrichedPuzzle[];
  activePuzzle: EnrichedPuzzle;
  onSelectPuzzle: (puzzle: EnrichedPuzzle) => void;
  onRandomPuzzle: () => void;
  onResetGame: () => void;
  availableModels: AvailableModelInfo[];
  activeModelId: EmbeddingModelId;
  onSelectModel: (modelId: EmbeddingModelId) => void;
  lexiconMeta: EmbeddingStoreMetadata | null;
  usedWords: Set<string>;
  onPickWord: (word: string) => void;
  canPickWord: boolean;
  baseTriangle: TriangleMetrics;
  displayedGeometry: RoundGeometry | null;
  displayedScore: RoundScoreBreakdown | null;
  displayedRoundNumber: 1 | 2 | 3;
  activePyramidIndex: number | null;
  onSelectPyramid: (idx: number | null) => void;
  onClose?: () => void;
}

export function DevWorkbench({
  scoringConfig,
  onScoringChange,
  puzzles,
  activePuzzle,
  onSelectPuzzle,
  onRandomPuzzle,
  onResetGame,
  availableModels,
  activeModelId,
  onSelectModel,
  lexiconMeta,
  usedWords,
  onPickWord,
  canPickWord,
  baseTriangle,
  displayedGeometry,
  displayedScore,
  displayedRoundNumber,
  activePyramidIndex,
  onSelectPyramid,
  onClose,
}: DevWorkbenchProps) {
  const [tab, setTab] = useState<DevTab>("scoring");
  const [wordFilter, setWordFilter] = useState("");
  const [searchResults, setSearchResults] = useState<LexiconWordInfo[]>([]);

  const updateScoring = (patch: Partial<ScoringConfig>) => {
    onScoringChange({ ...scoringConfig, ...patch });
  };

  useEffect(() => {
    if (tab !== "puzzles") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/vocabulary?model=${encodeURIComponent(activeModelId)}&q=${encodeURIComponent(wordFilter.trim())}&limit=48`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { words: LexiconWordInfo[] };
        setSearchResults(data.words);
      } catch {
        // aborted
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tab, wordFilter, activeModelId]);

  return (
    <aside className="flex h-full flex-col border-t border-zinc-800/90 bg-[#0d0d10] lg:border-l lg:border-t-0">
      {/* Dev Panel Header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-violet-400" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-zinc-300">
            Dev Workbench
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[10px] text-zinc-500">
            {lexiconMeta
              ? `${lexiconMeta.wordCount.toLocaleString()}w · ${lexiconMeta.dimensions}D`
              : "loading"}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide Dev Workbench"
              aria-label="Hide Dev Workbench"
              className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 text-xs text-zinc-400 transition hover:border-zinc-600 hover:bg-zinc-900 hover:text-white"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Dev Tabs */}
      <div className="grid grid-cols-3 border-b border-zinc-800/80 bg-zinc-950/60 p-1">
        {(
          [
            ["scoring", "Scoring"],
            ["inspector", "Inspector"],
            ["puzzles", "Puzzles & Words"],
          ] as Array<[DevTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
              tab === id
                ? "bg-zinc-800 text-white shadow-xs"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {tab === "scoring" && (
          <>
            {/* Presets */}
            <div>
              <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Formula Presets
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {SCORING_PRESETS.map((preset) => {
                  const active =
                    preset.config.squishMetric === scoringConfig.squishMetric &&
                    preset.config.dispersionMetric ===
                      scoringConfig.dispersionMetric &&
                    preset.config.combinationMode ===
                      scoringConfig.combinationMode &&
                    preset.config.absoluteWeight === scoringConfig.absoluteWeight &&
                    preset.config.squishWeight === scoringConfig.squishWeight &&
                    preset.config.dispersionWeight ===
                      scoringConfig.dispersionWeight;

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onScoringChange(preset.config)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? "border-violet-500/60 bg-violet-500/10"
                          : "border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700"
                      }`}
                    >
                      <div className="text-xs font-medium text-zinc-100">
                        {preset.label}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-zinc-500">
                        {preset.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Squish metric */}
            <div>
              <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Squish Metric (Minimize)
              </label>
              <select
                value={scoringConfig.squishMetric}
                onChange={(e) =>
                  updateScoring({
                    squishMetric: e.target.value as SquishMetric,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-600"
              >
                {(Object.keys(SQUISH_METRIC_INFO) as SquishMetric[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {SQUISH_METRIC_INFO[key].label}
                    </option>
                  )
                )}
              </select>
            </div>

            {/* Dispersion metric */}
            <div>
              <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Dispersion Metric (Maximize)
              </label>
              <select
                value={scoringConfig.dispersionMetric}
                onChange={(e) =>
                  updateScoring({
                    dispersionMetric: e.target.value as DispersionMetric,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-600"
              >
                {(
                  Object.keys(DISPERSION_METRIC_INFO) as DispersionMetric[]
                ).map((key) => (
                  <option key={key} value={key}>
                    {DISPERSION_METRIC_INFO[key].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Combination formula */}
            <div>
              <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Combine Mode
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["product", "Product (S × D)"],
                    ["geometric", "Geo Mean (√SD)"],
                    ["ratio", "Disp / Squish"],
                    ["weightedSum", "Weighted +"],
                  ] as Array<[CombinationMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateScoring({ combinationMode: mode })}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      scoringConfig.combinationMode === mode
                        ? "border-violet-500/60 bg-violet-500/15 text-violet-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Weight Sliders */}
            <div className="space-y-3 border-t border-zinc-800/80 pt-3">
              <label className="block text-xs text-zinc-400">
                <span className="flex justify-between">
                  <span>Squish calibration</span>
                  <span className="font-mono text-emerald-300">{Math.round(scoringConfig.absoluteWeight*100)}% absolute · {Math.round((1-scoringConfig.absoluteWeight)*100)}% board</span>
                </span>
                <input className="mt-1 w-full accent-emerald-400" type="range" min="0" max="1" step="0.05" value={scoringConfig.absoluteWeight} onChange={e=>updateScoring({absoluteWeight:Number(e.target.value)})}/>
              </label>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-zinc-400">Squish Weight</span>
                  <span className="font-mono text-emerald-300">
                    {scoringConfig.squishWeight.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.1"
                  value={scoringConfig.squishWeight}
                  onChange={(e) =>
                    updateScoring({ squishWeight: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-400"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-zinc-400">Dispersion Weight</span>
                  <span className="font-mono text-violet-300">
                    {scoringConfig.dispersionWeight.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.1"
                  value={scoringConfig.dispersionWeight}
                  onChange={(e) =>
                    updateScoring({ dispersionWeight: Number(e.target.value) })
                  }
                  className="w-full accent-violet-400"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Round Multipliers</span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {scoringConfig.roundMultipliers
                      .map((m) => `${m}×`)
                      .join(" / ")}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateScoring({ roundMultipliers: [1, 1, 1] })
                    }
                    className={`rounded-lg border px-2 py-1 text-[11px] ${
                      scoringConfig.roundMultipliers[2] === 1
                        ? "border-zinc-600 bg-zinc-800 text-white"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400"
                    }`}
                  >
                    Flat (1×)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateScoring({ roundMultipliers: [1, 1.25, 1.5] })
                    }
                    className={`rounded-lg border px-2 py-1 text-[11px] ${
                      scoringConfig.roundMultipliers[2] === 1.5
                        ? "border-zinc-600 bg-zinc-800 text-white"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400"
                    }`}
                  >
                    Escalating
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === "inspector" && (
          <>
            {/* Base Triangle Telemetry */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                Round {displayedRoundNumber} Base Triangle
              </p>
              <p className="mt-1 text-xs font-medium text-zinc-200">
                {baseTriangle.words.join(" · ")}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-y-1 font-mono text-[11px]">
                <span className="text-zinc-500">Mean Spread</span>
                <span className="text-right text-zinc-200">
                  {baseTriangle.meanPairwiseDistance.toFixed(3)}
                </span>
                <span className="text-zinc-500">Min Edge</span>
                <span className="text-right text-zinc-200">
                  {baseTriangle.minPairwiseDistance.toFixed(3)}
                </span>
                <span className="text-zinc-500">Triangle Area</span>
                <span className="text-right text-zinc-200">
                  {baseTriangle.area.toFixed(3)}
                </span>
              </div>
            </div>

            {displayedGeometry && displayedScore ? (
              <>
                {/* Round Aggregate Telemetry */}
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="flex items-center justify-between">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                      Round {displayedRoundNumber} Telemetry
                    </p>
                    <span className="font-mono text-xs font-bold text-white">
                      {displayedScore.totalScore} pts
                    </span>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-y-1 font-mono text-[11px]">
                    <span className="text-zinc-500">Active Squish Raw</span>
                    <span className="text-right text-emerald-300">
                      {displayedScore.rawSquish.toFixed(3)} ({displayedScore.squishScore})
                    </span>
                    <span className="text-zinc-500">Active Disp Raw</span>
                    <span className="text-right text-violet-300">
                      {displayedScore.rawDispersion.toFixed(3)} ({displayedScore.dispersionScore})
                    </span>
                    <span className="text-zinc-500">Avg Altitude h⊥</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.averages.perpendicularHeight.toFixed(3)}
                    </span>
                    <span className="text-zinc-500">Avg △ Surface Dist</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.averages.triangleDistance.toFixed(3)}
                    </span>
                    <span className="text-zinc-500">Avg Prompt Dist</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.averages.meanPromptDistance.toFixed(3)}
                    </span>
                    <span className="text-zinc-500">Guess Spread</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.guessTriangle.meanPairwiseDistance.toFixed(3)}
                    </span>
                    <span className="text-zinc-500">Guess Min Edge</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.guessTriangle.minPairwiseDistance.toFixed(3)}
                    </span>
                    <span className="text-zinc-500">Guess △ Area</span>
                    <span className="text-right text-zinc-200">
                      {displayedGeometry.guessTriangle.area.toFixed(3)}
                    </span>
                    {displayedGeometry.guessBenchmark && (
                      <>
                        <span className="text-zinc-500">Area Tier</span>
                        <span
                          className={`text-right font-semibold ${getSpreadTierStyle(displayedGeometry.guessBenchmark).textClass}`}
                        >
                          {getSpreadTierStyle(displayedGeometry.guessBenchmark).label}{" "}
                          (local {displayedGeometry.guessBenchmark.localPercentile.toFixed(0)}
                          %ile)
                        </span>
                        <span className="text-zinc-500">Scale p10/50/90</span>
                        <span className="text-right text-zinc-400">
                          {displayedGeometry.guessBenchmark.localP10Area.toFixed(2)} /{" "}
                          {displayedGeometry.guessBenchmark.localMedianArea.toFixed(2)} /{" "}
                          {displayedGeometry.guessBenchmark.localP90Area.toFixed(2)}
                        </span>
                        <span className="text-zinc-500">Area vs Base △</span>
                        <span className="text-right text-zinc-300">
                          {Math.round(
                            (displayedGeometry.guessBenchmark.baseAreaRatio - 1) *
                              100
                          ) >= 0
                            ? `+${Math.round(
                                (displayedGeometry.guessBenchmark.baseAreaRatio -
                                  1) *
                                  100
                              )}%`
                            : `${Math.round(
                                (displayedGeometry.guessBenchmark.baseAreaRatio -
                                  1) *
                                  100
                              )}%`}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Per-pyramid breakdown */}
                <div className="space-y-2">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Per-Pyramid Breakdown (click to isolate)
                  </p>
                  {displayedGeometry.pyramids.map((pyr, idx) => {
                    const style = getPyramidTierStyle(
                      pyr,
                      scoringConfig.squishMetric
                    );
                    const visuals = resolvePyramidVisuals(
                      pyr,
                      scoringConfig.squishMetric
                    );
                    const focused = activePyramidIndex === idx;
                    return (
                      <button
                        key={pyr.word}
                        type="button"
                        onClick={() => onSelectPyramid(focused ? null : idx)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          focused
                            ? "border-zinc-500 bg-zinc-900"
                            : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                            <span
                              className={`h-2 w-2 rounded-full ${style.dotClass}`}
                            />
                            {pyr.word}
                          </span>
                          <span
                            className={`font-mono text-[11px] ${style.textClass}`}
                          >
                            {style.label} · {Math.round(visuals.closeness * 100)}%
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-y-0.5 font-mono text-[11px]">
                          <span className="text-zinc-500">centroid / max</span>
                          <span className="text-right text-zinc-300">
                            {pyr.distanceToCentroid.toFixed(2)} /{" "}
                            {pyr.maxDistanceToPrompts.toFixed(2)}
                          </span>
                          <span className="text-zinc-500">h⊥ / mean cos</span>
                          <span className="text-right text-zinc-300">
                            {pyr.perpendicularHeight.toFixed(2)} /{" "}
                            {pyr.meanCosineSimilarity.toFixed(2)}
                          </span>
                          {displayedGeometry.baseTriangle.words.map((pw, pi) => (
                            <React.Fragment key={pw}>
                              <span className="text-zinc-500">→ {pw}</span>
                              <span className="text-right text-zinc-400">
                                {pyr.distancesToPrompts[pi].toFixed(2)}
                              </span>
                            </React.Fragment>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
                Complete all 3 guesses in the round to inspect full n-D
                triangle &amp; pyramid telemetry.
              </p>
            )}

            {/* Locked words tracker */}
            <div className="border-t border-zinc-800/80 pt-3">
              <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Used Words ({usedWords.size}/12)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(usedWords).map((w) => (
                  <span
                    key={w}
                    className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-400"
                  >
                    {w}
                  </span>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === "puzzles" && (
          <>
            {/* Embedding Model Switcher */}
            {availableModels.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Embedding Model
                </p>
                <div className="space-y-1.5">
                  {availableModels.map((m) => {
                    const active = m.id === activeModelId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (!active) onSelectModel(m.id);
                        }}
                        className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? "border-emerald-500/60 bg-emerald-500/10"
                            : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
                        }`}
                      >
                        <div className="text-xs font-medium text-zinc-100">
                          {m.label}
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-500">
                          {m.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Puzzle controls */}
            <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Starting Triad
              </p>
              <select
                value={
                  puzzles.some((p) => p.id === activePuzzle.id)
                    ? activePuzzle.id
                    : ""
                }
                onChange={(e) => {
                  const chosen = puzzles.find((p) => p.id === e.target.value);
                  if (chosen) onSelectPuzzle(chosen);
                }}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-600"
              >
                {!puzzles.some((p) => p.id === activePuzzle.id) && (
                  <option value="">
                    {activePuzzle.title} ({activePuzzle.prompts.join(", ")})
                  </option>
                )}
                {puzzles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} — {p.prompts.join(", ")}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onRandomPuzzle}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-600"
                >
                  Random Trio
                </button>
                <button
                  type="button"
                  onClick={onResetGame}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-600"
                >
                  Reset Run
                </button>
              </div>
            </div>

            {/* Server-side Dictionary Lookup */}
            <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Dictionary Lookup (
                  {lexiconMeta?.wordCount.toLocaleString() ?? "—"})
                </p>
                {lexiconMeta?.model && (
                  <span className="font-mono text-[10px] text-emerald-400/80">
                    {lexiconMeta.model}
                  </span>
                )}
              </div>

              <input
                type="text"
                value={wordFilter}
                onChange={(e) => setWordFilter(e.target.value)}
                placeholder="Check if a word is in the dictionary..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
              />

              <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto pr-1">
                {searchResults.map((item) => {
                  const isUsed = usedWords.has(item.word);
                  return (
                    <button
                      key={item.word}
                      type="button"
                      disabled={isUsed || !canPickWord}
                      onClick={() => onPickWord(item.word)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                        isUsed
                          ? "border-zinc-800/50 bg-zinc-950 text-zinc-600 line-through cursor-not-allowed"
                          : canPickWord
                            ? "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-emerald-500/60 hover:text-white"
                            : "border-zinc-800/70 bg-zinc-900/50 text-zinc-400 cursor-default"
                      }`}
                    >
                      {item.word}
                    </button>
                  );
                })}
                {wordFilter.trim() && searchResults.length === 0 && (
                  <p className="text-[11px] text-zinc-500">No matches.</p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

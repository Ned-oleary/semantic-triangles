"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { EnrichedPuzzle } from "@/app/api/puzzles/route";
import type {
  AvailableModelInfo,
  EmbeddingModelId,
  EmbeddingStoreMetadata,
  WordTuple,
  WordValidationIssue,
} from "@/lib/embeddings/types";
import {
  buildTriangleVertices3D,
  resolvePyramidVisuals,
  type PyramidMetrics,
  type RoundGeometry,
  type Vec3,
} from "@/lib/geometry";
import {
  DEFAULT_SCORING_CONFIG,
  scoreRound,
  type ScoringConfig,
} from "@/lib/scoring";
import dynamic from "next/dynamic";
import { ARRIVE_MS, SLIDE_MS, UNFOLD_MS, AtlasStage } from "./AtlasStage";
import { Masthead, RoundReview, Rules } from "./AtlasControls";
import { getPyramidTierStyle, shareDot, shareSquare } from "./tiers";
import { WordInputSlot } from "./WordInputSlot";

const DevWorkbench = dynamic(() =>
  import("./DevWorkbench").then((m) => m.DevWorkbench),
);

interface CompletedRound {
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
  geometry: RoundGeometry;
}

type GamePhase = "input" | "arriving" | "placing" | "sliding" | "unfolding" | "revealing" | "review" | "complete";

const FINAL_PEAK_MS = 2000;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function shortIssueMessage(issue: WordValidationIssue): string {
  switch (issue.code) {
    case "ALREADY_USED_IN_GAME":
    case "DUPLICATE_IN_ROUND":
      return "You’ve already used that word.";
    case "NOT_IN_LEXICON":
      return "We don’t know that word.";
    case "BLOCKED_WORD":
      return "That isn’t a word you can use here.";
    case "NOT_A_NOUN":
      return "That needs to be a noun.";
    case "PLURAL_NOUN":
    case "SAME_ROOT":
      return issue.message;
    default:
      return "Please type one word, using letters only.";
  }
}

export function SemanticTrianglesGame() {
  const [puzzles, setPuzzles] = useState<EnrichedPuzzle[]>([]);
  const [activePuzzle, setActivePuzzle] = useState<EnrichedPuzzle | null>(null);
  const [availableModels, setAvailableModels] = useState<AvailableModelInfo[]>(
    [],
  );
  const [activeModelId, setActiveModelId] =
    useState<EmbeddingModelId>("numberbatch");
  const [lexiconMeta, setLexiconMeta] = useState<EmbeddingStoreMetadata | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Core game state
  const [completedRounds, setCompletedRounds] = useState<CompletedRound[]>([]);
  const [phase, setPhase] = useState<GamePhase>("input");

  const [roundPyramids, setRoundPyramids] = useState<PyramidMetrics[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [compare, setCompare] = useState(false);
  const [spotlightIndex, setSpotlightIndex] = useState<number | null>(null);
  const [inspectedSummaryRound, setInspectedSummaryRound] = useState<number>(2);

  const request = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Dev Workbench state
  const [devOpen, setDevOpen] = useState(false);
  const [scoringConfig, setScoringConfig] = useState<ScoringConfig>(
    DEFAULT_SCORING_CONFIG,
  );
  const [showRules, setShowRules] = useState(false);
  const [share, setShare] = useState("Share");

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (share === "Share") return;
    const timer = setTimeout(() => setShare("Share"), 1800);
    return () => clearTimeout(timer);
  }, [share]);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const puzzlesRes = await fetch("/api/puzzles");
        if (!puzzlesRes.ok) {
          throw new Error("Failed to load puzzles.");
        }
        const puzzlesData = (await puzzlesRes.json()) as {
          puzzles: EnrichedPuzzle[];
          lexicon: EmbeddingStoreMetadata;
          availableModels?: AvailableModelInfo[];
        };
        if (cancelled) return;
        setPuzzles(puzzlesData.puzzles);
        setActivePuzzle(puzzlesData.puzzles[0] ?? null);
        setLexiconMeta(puzzlesData.lexicon);
        setActiveModelId(puzzlesData.lexicon.id);
        if (puzzlesData.availableModels) {
          setAvailableModels(puzzlesData.availableModels);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to initialize.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (phase === "input" && !showRules && !loading && !submitting) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [phase, roundPyramids.length, loading, submitting, showRules]);

  const resetForPuzzle = useCallback((puzzle: EnrichedPuzzle) => {
    request.current?.abort();
    setSubmitting(false);
    setActivePuzzle(puzzle);
    setCompletedRounds([]);
    setPhase("input");
    setRoundPyramids([]);
    setInputValue("");
    setInputError(null);
    setSpotlightIndex(null);
    setShare("Share");
  }, []);

  const handleLoadRandomPuzzle = async () => {
    try {
      const res = await fetch(
        `/api/puzzles?model=${encodeURIComponent(activeModelId)}&random=1`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { puzzle: EnrichedPuzzle };
      resetForPuzzle(data.puzzle);
    } catch {
      // ignore transient errors
    }
  };

  const handleSelectModel = async (nextModelId: EmbeddingModelId) => {
    try {
      const res = await fetch(
        `/api/puzzles?model=${encodeURIComponent(nextModelId)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        puzzles: EnrichedPuzzle[];
        lexicon: EmbeddingStoreMetadata;
      };
      setActiveModelId(data.lexicon.id);
      setLexiconMeta(data.lexicon);
      setPuzzles(data.puzzles);
      const matching =
        data.puzzles.find((p) => p.id === activePuzzle?.id) ?? data.puzzles[0];
      if (matching) resetForPuzzle(matching);
    } catch {
      // ignore transient errors
    }
  };

  useEffect(()=>{
    const transitions:Partial<Record<GamePhase,[number,GamePhase]>>={
      placing:[1600,"sliding"], sliding:[SLIDE_MS,"input"], arriving:[ARRIVE_MS,"input"],
      unfolding:[UNFOLD_MS,completedRounds.length===3?"complete":"review"],
    };
    const transition=transitions[phase];
    if(!transition)return;
    const timer=setTimeout(()=>setPhase(transition[1]),transition[0]);
    return ()=>clearTimeout(timer);
  },[phase,completedRounds.length]);

  const reviewing = phase === "complete" || phase === "review" || phase==="unfolding";
  const inspected =
    phase === "complete" ? inspectedSummaryRound : completedRounds.length - 1;
  const previous = completedRounds.at(-1);
  const displayedRoundGeometry = reviewing
    ? completedRounds[inspected].geometry
    : null;
  const activeBaseTriangle =
    displayedRoundGeometry?.baseTriangle ??
    previous?.geometry.guessTriangle ??
    activePuzzle?.baseTriangle;
  const activeBaseWords = activeBaseTriangle?.words;
  const currentRoundNumber = Math.min(3, completedRounds.length + 1) as
    | 1
    | 2
    | 3;
  const displayedRoundNumber = reviewing
    ? completedRounds[inspected].roundNumber
    : currentRoundNumber;

  const lockedGameWords = useMemo(() => {
    const set = new Set<string>();
    if (activePuzzle) {
      activePuzzle.prompts.forEach((w) => set.add(w));
    }
    completedRounds.forEach((r) => {
      r.prompts.forEach((w) => set.add(w));
      r.guesses.forEach((w) => set.add(w));
    });
    roundPyramids.forEach((p) => set.add(p.word));
    return set;
  }, [activePuzzle, completedRounds, roundPyramids]);

  const scoredCompletedRounds = useMemo(
    () =>
      completedRounds.map((r) => ({
        ...r,
        score: scoreRound(r.geometry, r.roundNumber, scoringConfig),
      })),
    [completedRounds, scoringConfig],
  );

  const totalGameScore = useMemo(
    () => scoredCompletedRounds.reduce((sum, r) => sum + r.score.totalScore, 0),
    [scoredCompletedRounds],
  );

  const displayedScore = reviewing
    ? scoredCompletedRounds[inspected].score
    : null;
  const baseVertices3D = useMemo(
    () =>
      activeBaseTriangle && buildTriangleVertices3D(activeBaseTriangle.edges),
    [activeBaseTriangle],
  );

  const handleSubmitSingleGuess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePuzzle || !activeBaseWords || submitting || phase !== "input")
      return;

    const slotIndex = roundPyramids.length;
    if (slotIndex >= 3) return;

    const rawWord = inputValue.trim();
    if (!rawWord) return;

    setSubmitting(true);
    setInputError(null);
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;

    try {
      const res = await fetch("/api/evaluate-guess", {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: activeModelId,
          prompts: activeBaseWords,
          guess: rawWord,
          slotIndex,
          priorUsedWords: Array.from(lockedGameWords),
        }),
      });

      const data = (await res.json()) as {
        valid: boolean;
        pyramid?: PyramidMetrics;
        baseVertices3D?: [Vec3, Vec3, Vec3];
        issue?: WordValidationIssue;
      };

      if (signal.aborted) return;
      if (!res.ok || !data.valid || !data.pyramid || !data.baseVertices3D) {
        setInputError(
          data.issue ? shortIssueMessage(data.issue) : "That word didn’t work. Please try another one.",
        );
        return;
      }

      const lockedPyramid = data.pyramid;
      const nextPyramids = [...roundPyramids, lockedPyramid];

      setInputValue("");
      setSpotlightIndex(null);
      setRoundPyramids(nextPyramids);
      if (nextPyramids.length < 3) {
        if(!reducedMotion())setPhase("placing");
        return;
      }

      // Let the final peak settle while the server measures the new plane.
      setPhase("revealing");
      const guesses = nextPyramids.map((p) => p.word) as WordTuple;
      const delay = reducedMotion()
        ? 0
        : FINAL_PEAK_MS;
      const [round] = await Promise.all([
        fetch("/api/evaluate", {
          signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: activeModelId,
            roundNumber: currentRoundNumber,
            prompts: activeBaseWords,
            guesses,
            priorUsedWords: [...lockedGameWords].filter(
              (w) => !guesses.includes(w),
            ),
            scoringConfig,
          }),
        }).then(async (response) => {
          if (!response.ok) throw new Error("Round unavailable");
          return (await response.json()) as CompletedRound & { valid: boolean };
        }),
        new Promise((resolve) => setTimeout(resolve, delay)),
      ]);
      if (signal.aborted) return;
      if (!round.valid || !round.geometry) throw new Error("Round unavailable");
      setCompletedRounds((prev) => [...prev, round]);
      setCompare(false);
      setInspectedSummaryRound(2);
      setPhase(!reducedMotion()?"unfolding":currentRoundNumber === 3 ? "complete" : "review");
    } catch {
      if (!signal.aborted) {
        // A failed round evaluation must leave the third slot available.
        setRoundPyramids(roundPyramids);
        setInputValue(rawWord);
        setPhase("input");
        setInputError("Something went wrong with that word. Please try it again.");
      }
    } finally {
      if (!signal.aborted) setSubmitting(false);
    }
  };

  const handleAdvanceRound = useCallback(() => {
    setRoundPyramids([]);
    setInputValue("");
    setInputError(null);
    setSpotlightIndex(null);
    setPhase(reducedMotion()?"input":"arriving");
  }, []);

  const onView=useCallback((show:boolean)=>{
    setCompare(!show);
    setSpotlightIndex(null);
  },[]);
  const onRound=(i:number)=>{
    setInspectedSummaryRound(i);
    onView(true);
  };

  const handleShareResult = async () => {
    if (!activePuzzle || scoredCompletedRounds.length !== 3) return;
    const lines = [
      `Semantic Triangles · ${totalGameScore}`,
      // Three pyramids, then the triangle they made. No words.
      ...scoredCompletedRounds.map(
        (r) =>
          `${r.geometry.pyramids.map((p) => shareSquare(resolvePyramidVisuals(p, scoringConfig.squishMetric).tier)).join("")} ${shareDot(r.geometry.guessBenchmark?.tier ?? "okay")} ${r.score.totalScore}`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setShare("Copied to your clipboard");
    } catch {
      setShare("That didn’t copy");
    }
  };

  if (loading)
    return (
      <main className="atlas-status" role="status" aria-label="Loading puzzle">
        <span />
      </main>
    );
  if (
    loadError ||
    !activePuzzle ||
    !activeBaseTriangle ||
    !activeBaseWords ||
    !baseVertices3D
  ) {
    return (
      <main className="atlas-status" role="alert">
        {loadError ?? "Puzzle unavailable"}
      </main>
    );
  }

  const unfolded = reviewing && !compare && spotlightIndex === null;
  const guesses = displayedRoundGeometry?.pyramids ?? roundPyramids;

  const locked=phase==="placing"||phase==="sliding"||phase==="revealing"?roundPyramids.at(-1):undefined;
  const lockedStyle=getPyramidTierStyle(locked,scoringConfig.squishMetric);
  return (
    <div className={devOpen ? "atlas-shell workbench-open" : "atlas-shell"}>
      <main className="atlas">
        <Masthead
          round={displayedRoundNumber}
          complete={phase === "complete"}
          total={totalGameScore}
          scores={scoredCompletedRounds.map((r) => r.score.totalScore)}
          onHelp={() => setShowRules(true)}
        />
        <div className="atlas-board" data-final={(reviewing && completedRounds.length === 3) || undefined}>
          <AtlasStage
            key={activePuzzle.id + "-" + displayedRoundNumber}
            prompts={activeBaseWords}
            arriving={!reviewing&&!guesses.length?previous?.geometry:undefined}
            calibration={activeBaseTriangle.calibration}
            holding={phase==="placing"||phase==="revealing"}
            absoluteWeight={scoringConfig.absoluteWeight}
            vertices={baseVertices3D}
            guesses={guesses}
            result={displayedRoundGeometry}
            unfolded={unfolded}
            spotlight={spotlightIndex}
            metric={scoringConfig.squishMetric}
          >
            {!reviewing && (
              <form
                className="atlas-guesses"
                onSubmit={handleSubmitSingleGuess}
              >
                <p className="entry-label">
                  Word {Math.min(roundPyramids.length + Number(!locked), 3)} of 3
                </p>
                {phase !== "revealing" && (
                  <WordInputSlot
                    inputRef={inputRef}
                    slotIndex={Math.min(roundPyramids.length,2)}
                    hidden={!!locked}
                    value={inputValue}
                    busy={submitting||phase!=="input"}
                    error={inputError}
                    onChange={(word) => {
                      setInputValue(word);
                      setInputError(null);
                    }}
                  />
                )}
                {locked&&<div className="atlas-row locked">
                  <span className="locked-word">{locked.word}</span>
                  <span className="locked-verdict"><i style={{background:lockedStyle.stroke}}/>{lockedStyle.label}</span>
                </div>}
                {!locked && !inputError && (
                  <p className="entry-help">
                    Pick a word that’s close in meaning to <b>{activeBaseWords[0]}</b>,{" "}
                    <b>{activeBaseWords[1]}</b> and <b>{activeBaseWords[2]}</b>.
                    {roundPyramids.length > 0 && (
                      <>
                        {" "}Try to make it different from <b>{roundPyramids[0].word}</b>
                        {roundPyramids[1] && <> and <b>{roundPyramids[1].word}</b></>} as well.
                      </>
                    )}
                  </p>
                )}
              </form>
            )}
          </AtlasStage>
          {phase==="unfolding"&&<div className="round-review"/>}
          {phase!=="unfolding"&&displayedScore && displayedRoundGeometry && (
            <RoundReview
              key={displayedRoundNumber}
              score={displayedScore}
              geometry={displayedRoundGeometry}
              config={scoringConfig}
              round={displayedRoundNumber}
              total={totalGameScore}
              unfolded={unfolded}
              onView={onView}
              onRound={onRound}
              scores={scoredCompletedRounds.map(r=>r.score.totalScore)}
              onNext={phase === "review" ? handleAdvanceRound : undefined}
              onReplay={() => resetForPuzzle(activePuzzle)}
              onRandom={handleLoadRandomPuzzle}
              onShare={handleShareResult}
              share={share}
            />
          )}
        </div>
        {showRules && (
          <Rules
            onClose={() => setShowRules(false)}
            onWorkbench={() => {
              setDevOpen(true);
              setShowRules(false);
            }}
          />
        )}
      </main>
      {devOpen && (
        <div className="atlas-workbench">
          <DevWorkbench
            scoringConfig={scoringConfig}
            onScoringChange={setScoringConfig}
            puzzles={puzzles}
            activePuzzle={activePuzzle}
            onSelectPuzzle={resetForPuzzle}
            onRandomPuzzle={handleLoadRandomPuzzle}
            onResetGame={() => resetForPuzzle(activePuzzle)}
            availableModels={availableModels}
            activeModelId={activeModelId}
            onSelectModel={handleSelectModel}
            lexiconMeta={lexiconMeta}
            usedWords={lockedGameWords}
            onPickWord={(word) => {
              if (phase !== "input" || submitting) return;
              setInputValue(word);
              setInputError(null);
              inputRef.current?.focus();
            }}
            canPickWord={phase === "input" && !submitting}
            baseTriangle={activeBaseTriangle}
            displayedGeometry={displayedRoundGeometry}
            displayedScore={displayedScore}
            displayedRoundNumber={displayedRoundNumber}
            activePyramidIndex={spotlightIndex}
            onSelectPyramid={setSpotlightIndex}
            onClose={() => {
              setDevOpen(false);
              setSpotlightIndex(null);
            }}
          />
        </div>
      )}
    </div>
  );
}

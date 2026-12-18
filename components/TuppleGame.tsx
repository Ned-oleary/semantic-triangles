"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { PostgameAnalysisResponse } from "@/app/api/postgame/route";
import type { RoundShapesResponse } from "@/app/api/round-shapes/route";
import type { EnrichedPuzzle } from "@/app/api/puzzles/route";
import type {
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
  clearGameState,
  countProgressWords,
  getAnonSessionId,
  readGameState,
  saveGameState,
  saveScore,
  type SavedGameState,
} from "@/lib/results";
import { DEFAULT_SCORING_CONFIG, scoreRound } from "@/lib/scoring";
import { ARRIVE_MS, SLIDE_MS, UNFOLD_MS, AtlasStage } from "./AtlasStage";
import { RoundReview } from "./AtlasControls";
import { GameFinished, type ShareState } from "./GameFinished";
import { Count } from "./ScoreFeedback";
import { SiteHeader } from "./SiteHeader";
import { shareDot, shareSquare } from "./tiers";
import { WordInputSlot } from "./WordInputSlot";

interface CompletedRound {
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
  geometry: RoundGeometry;
}

type GamePhase =
  | "input"
  | "arriving"
  | "placing"
  | "sliding"
  | "revealing"
  | "unfolding"
  | "review"
  | "complete";

const CONFIG = DEFAULT_SCORING_CONFIG;
/** How long a new pyramid holds the stage before the board moves along. */
const PLACE_MS = 1600;
const FINAL_PEAK_MS = 2000;
/** The round review brings its parts in one at a time; this is when it's done. */
const REVIEW_STAGING_MS = 1700;
const ERROR_LEAVE_MS = 200;
const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function issueMessage(issue: WordValidationIssue): ReactNode {
  // The server names the word it's objecting to in straight quotes.
  const named = issue.message.match(/"([^"]+)"/)?.[1];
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
    case "SAME_ROOT":
      return named ? (
        <>
          That’s too similar to <b>{named}</b>.
        </>
      ) : (
        "That’s too similar to a word that’s already in this game."
      );
    case "PLURAL_NOUN":
      return named ? (
        <>
          Please use the singular, <b>{named}</b>.
        </>
      ) : (
        "Please use a singular noun."
      );
    default:
      return "Please type one word, using letters only.";
  }
}

/** Plays one puzzle: today's, or an earlier one when `day` is given. */
function createAttemptId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "";
}

function persistProgress(params: {
  puzzleId: string;
  modelId: EmbeddingModelId;
  attemptId?: string | null;
  phase: "input" | "review" | "complete";
  completedRounds: CompletedRound[];
  roundPyramids: PyramidMetrics[];
}) {
  const attemptId = params.attemptId || undefined;
  saveGameState({
    version: 1,
    puzzleId: params.puzzleId,
    modelId: params.modelId,
    attemptId,
    phase: params.phase,
    completedRounds: params.completedRounds,
    roundPyramids: params.roundPyramids,
    updatedAt: Date.now(),
  });

  const status =
    params.phase === "complete"
      ? "complete"
      : params.phase === "review"
        ? "review"
        : "in_progress";

  void fetch("/api/progress", {
    method: "PUT",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: params.modelId,
      puzzleId: params.puzzleId,
      anonSessionId: getAnonSessionId(),
      attemptId,
      status,
      completedRounds: params.completedRounds.map(
        ({ roundNumber, prompts, guesses }) => ({
          roundNumber,
          prompts,
          guesses,
        }),
      ),
      currentGuesses: params.roundPyramids.map((p) => p.word),
    }),
  }).catch(() => {
    // Non-fatal: localStorage already preserved the state
  });
}

export function TuppleGame({ day }: { day?: number }) {
  const [activePuzzle, setActivePuzzle] = useState<EnrichedPuzzle | null>(null);
  const [modelId, setModelId] = useState<EmbeddingModelId>("numberbatch");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Core game state
  const [completedRounds, setCompletedRounds] = useState<CompletedRound[]>([]);
  const [phase, setPhase] = useState<GamePhase>("input");

  const [roundPyramids, setRoundPyramids] = useState<PyramidMetrics[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [inputError, setInputError] = useState<ReactNode>(null);
  const [errorLeaving, setErrorLeaving] = useState(false);
  const [rejections, setRejections] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  // Round review: which picture is showing, and whether its entrance is over.
  const [compare, setCompare] = useState(false);
  const [settled, setSettled] = useState(false);
  const [jump, setJump] = useState(0);

  // After the game: the round being looked back at, if any, and what the best
  // possible plays would have been.
  const [inspected, setInspected] = useState<number | null>(null);
  const [scoreShown, setScoreShown] = useState(false);
  const [analysis, setAnalysis] = useState<
    PostgameAnalysisResponse | null | undefined
  >(undefined);
  // The triangles of the best game: `undefined` until they arrive, `null` if
  // they can't be drawn.
  const [bestShapes, setBestShapes] = useState<
    (RoundGeometry | null)[] | null | undefined
  >(undefined);
  const [showBest, setShowBest] = useState(false);
  const [share, setShare] = useState<ShareState>("idle");

  const request = useRef<AbortController | null>(null);
  const attemptIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const board = useRef<HTMLDivElement | null>(null);
  /** Where the typed word sat in the field, so its label can start from there. */
  const flight = useRef<{ left: number; middle: number; size: number } | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (share === "idle") return;
    const timer = setTimeout(() => setShare("idle"), 1800);
    return () => clearTimeout(timer);
  }, [share]);

  useEffect(() => {
    const controller = new AbortController();
    const which =
      typeof day === "number" && Number.isInteger(day) && day >= 1
        ? `day=${day}`
        : "daily=1";

    const applySaved = (saved: SavedGameState) => {
      attemptIdRef.current = saved.attemptId ?? null;
      setCompletedRounds(saved.completedRounds);
      setRoundPyramids(saved.roundPyramids);
      setPhase(saved.phase);
      setCompare(false);
      setInspected(null);
      setSettled(saved.phase === "review");
      setScoreShown(saved.phase === "complete");
    };

    (async () => {
      try {
        const res = await fetch(`/api/puzzles?${which}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("The puzzle didn’t load.");
        const data = (await res.json()) as {
          puzzle: EnrichedPuzzle;
          lexicon: EmbeddingStoreMetadata;
        };
        if (controller.signal.aborted) return;

        const puzzle = data.puzzle;
        const resolvedModel = data.lexicon.id;
        const local = readGameState(puzzle.id);
        const localReady =
          local && local.modelId === resolvedModel && local.roundPyramids.length < 3
            ? local
            : null;

        setActivePuzzle(puzzle);
        setModelId(resolvedModel);

        if (localReady) {
          applySaved(localReady);
          setLoading(false);
        }

        // Check Supabase for cross-device / post-sign-in progress (or pending 3rd-guess hydration)
        const anon = getAnonSessionId();
        const progUrl = `/api/progress?model=${encodeURIComponent(resolvedModel)}&puzzleId=${encodeURIComponent(puzzle.id)}${anon ? `&anonSessionId=${encodeURIComponent(anon)}` : ""}`;
        try {
          const progRes = await fetch(progUrl, { signal: controller.signal });
          if (progRes.ok && !controller.signal.aborted) {
            const progData = (await progRes.json()) as {
              progress?: Omit<SavedGameState, "version"> | null;
            };
            const remote = progData.progress;
            if (
              remote &&
              (!localReady ||
                countProgressWords(remote) > countProgressWords(localReady))
            ) {
              const merged: SavedGameState = { version: 1, ...remote };
              saveGameState(merged);
              applySaved(merged);
            }
          }
        } catch {
          // Non-fatal: localStorage or fresh board remains active
        }

        if (!controller.signal.aborted) {
          setLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof Error ? err.message : "The puzzle didn’t load.",
        );
        setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [day]);

  useEffect(() => {
    if (phase === "input" && !loading && !submitting) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [phase, roundPyramids.length, loading, submitting]);

  // A message about a word that wasn't taken leaves as soon as typing resumes.
  useEffect(() => {
    if (!errorLeaving) return;
    const timer = setTimeout(() => {
      setInputError(null);
      setErrorLeaving(false);
    }, ERROR_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [errorLeaving]);

  const resetGame = useCallback(() => {
    request.current?.abort();
    setSubmitting(false);
    attemptIdRef.current = null;
    if (activePuzzle) {
      clearGameState(activePuzzle.id);
      const anon = getAnonSessionId();
      void fetch(
        `/api/progress?puzzleId=${encodeURIComponent(activePuzzle.id)}${anon ? `&anonSessionId=${encodeURIComponent(anon)}` : ""}`,
        { method: "DELETE", keepalive: true },
      ).catch(() => {
        // ignore network errors on reset
      });
    }
    setCompletedRounds([]);
    setPhase("input");
    setRoundPyramids([]);
    setInputValue("");
    setInputError(null);
    setErrorLeaving(false);
    setInspected(null);
    setScoreShown(false);
    setAnalysis(undefined);
    setBestShapes(undefined);
    setShowBest(false);
    setShare("idle");
  }, [activePuzzle]);

  useEffect(() => {
    const transitions: Partial<Record<GamePhase, [number, GamePhase]>> = {
      placing: [PLACE_MS, "sliding"],
      sliding: [SLIDE_MS, "input"],
      arriving: [ARRIVE_MS, "input"],
      unfolding: [UNFOLD_MS, "review"],
    };
    const transition = transitions[phase];
    if (!transition) return;
    const timer = setTimeout(() => setPhase(transition[1]), transition[0]);
    return () => clearTimeout(timer);
  }, [phase]);

  // The round review arrives a piece at a time. A click or a key press at any
  // point jumps straight to the end of that.
  const staging = (phase === "unfolding" || phase === "review") && !settled;
  useEffect(() => {
    if (!staging) return;
    const skip = (e: Event) => {
      if (e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta"].includes(e.key))
        return;
      setJump((n) => n + 1);
      setSettled(true);
      setPhase((p) => (p === "unfolding" ? "review" : p));
    };
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [staging]);
  useEffect(() => {
    if (phase !== "review" || settled) return;
    const timer = setTimeout(() => setSettled(true), REVIEW_STAGING_MS);
    return () => clearTimeout(timer);
  }, [phase, settled]);

  const lookingBack = phase === "complete" && inspected !== null;
  const reviewing = phase === "review" || phase === "unfolding" || lookingBack;
  const shownIndex = lookingBack ? inspected : completedRounds.length - 1;
  const previous = completedRounds.at(-1);
  const displayedRoundGeometry = reviewing
    ? completedRounds[shownIndex].geometry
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
    ? completedRounds[shownIndex].roundNumber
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
        score: scoreRound(r.geometry, r.roundNumber, CONFIG),
      })),
    [completedRounds],
  );

  const totalGameScore = useMemo(
    () => scoredCompletedRounds.reduce((sum, r) => sum + r.score.totalScore, 0),
    [scoredCompletedRounds],
  );

  // Once the third round is in: remember the score in this browser, and ask
  // what the best possible plays were so the finished screen can compare.
  const finished = completedRounds.length === 3;
  const puzzleId = activePuzzle?.id;
  const puzzleDayNumber = activePuzzle?.dayNumber;
  useEffect(() => {
    if (!finished || !puzzleId) return;
    if (!attemptIdRef.current) {
      attemptIdRef.current = createAttemptId();
    }
    const attemptId = attemptIdRef.current;
    saveScore(puzzleId, totalGameScore);
    const controller = new AbortController();
    fetch("/api/postgame", {
      signal: controller.signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        attemptId: attemptId || undefined,
        puzzleId,
        dayNumber: puzzleDayNumber,
        anonSessionId: getAnonSessionId(),
        rounds: completedRounds.map(({ roundNumber, prompts, guesses }) => ({
          roundNumber,
          prompts,
          guesses,
        })),
      }),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Analysis unavailable");
        return res.json() as Promise<PostgameAnalysisResponse>;
      })
      .then((data) => {
        setAnalysis(data);
        // The best game is drawn as triangles too, which needs its geometry.
        if (!data.bestGameLine) return setBestShapes(null);
        return fetch("/api/round-shapes", {
          signal: controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: modelId,
            rounds: data.bestGameLine.rounds.map(({ prompts, guesses }) => ({
              prompts,
              guesses,
            })),
          }),
        })
          .then((res) => {
            if (!res.ok) throw new Error("Shapes unavailable");
            return res.json() as Promise<RoundShapesResponse>;
          })
          .then((shapes) => setBestShapes(shapes.shapes))
          .catch(() => {
            if (!controller.signal.aborted) setBestShapes(null);
          });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAnalysis(null);
          setBestShapes(null);
        }
      });
    return () => controller.abort();
  }, [finished, puzzleId, puzzleDayNumber, modelId, completedRounds, totalGameScore]);

  const displayedScore = reviewing
    ? scoredCompletedRounds[shownIndex].score
    : null;
  const baseVertices3D = useMemo(
    () =>
      activeBaseTriangle && buildTriangleVertices3D(activeBaseTriangle.edges),
    [activeBaseTriangle],
  );

  // The word that was just sent doesn't vanish from the field: its label above
  // the new pyramid starts where it was typed and travels up into place.
  useLayoutEffect(() => {
    const from = flight.current;
    flight.current = null;
    if (!from) return;
    const names = board.current?.querySelectorAll<HTMLElement>(".peak-name");
    const name = names?.[names.length - 1];
    if (!name) return;
    const to = name.getBoundingClientRect();
    const style = getComputedStyle(name);
    const scale = from.size / parseFloat(style.fontSize);
    const x = from.left - to.left - parseFloat(style.paddingLeft) * scale;
    const y = from.middle - (to.top + to.height / 2);
    name.animate(
      [
        { transformOrigin: "0 50%", transform: `translate(${x}px, ${y}px) scale(${scale})` },
        { transformOrigin: "0 50%", transform: "none" },
      ],
      { duration: 450, easing: "cubic-bezier(0.22, 0.75, 0.24, 1)" },
    );
  }, [roundPyramids.length]);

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
    setErrorLeaving(false);
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;

    try {
      const res = await fetch("/api/evaluate-guess", {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelId,
          puzzleId: activePuzzle.id,
          anonSessionId: getAnonSessionId(),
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
          data.issue
            ? issueMessage(data.issue)
            : "That word didn’t work. Please try another one.",
        );
        setRejections((n) => n + 1);
        return;
      }

      const lockedPyramid = data.pyramid;
      const nextPyramids = [...roundPyramids, lockedPyramid];

      const field = inputRef.current;
      if (field && !reducedMotion()) {
        const box = field.getBoundingClientRect();
        flight.current = {
          left: box.left,
          middle: box.top + box.height / 2,
          size: parseFloat(getComputedStyle(field).fontSize),
        };
      }
      setInputValue("");
      setRoundPyramids(nextPyramids);
      if (!attemptIdRef.current) {
        attemptIdRef.current = createAttemptId();
      }
      persistProgress({
        puzzleId: activePuzzle.id,
        modelId,
        attemptId: attemptIdRef.current,
        phase: "input",
        completedRounds,
        roundPyramids: nextPyramids,
      });
      if (nextPyramids.length < 3) {
        if (!reducedMotion()) setPhase("placing");
        return;
      }

      // Let the final peak settle while the server measures the new plane.
      setPhase("revealing");
      const guesses = nextPyramids.map((p) => p.word) as WordTuple;
      const delay = reducedMotion() ? 0 : FINAL_PEAK_MS;
      const [round] = await Promise.all([
        fetch("/api/evaluate", {
          signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: modelId,
            roundNumber: currentRoundNumber,
            prompts: activeBaseWords,
            guesses,
            priorUsedWords: [...lockedGameWords].filter(
              (w) => !guesses.includes(w),
            ),
            scoringConfig: CONFIG,
          }),
        }).then(async (response) => {
          if (!response.ok) throw new Error("Round unavailable");
          return (await response.json()) as CompletedRound & { valid: boolean };
        }),
        new Promise((resolve) => setTimeout(resolve, delay)),
      ]);
      if (signal.aborted) return;
      if (!round.valid || !round.geometry) throw new Error("Round unavailable");
      const nextCompleted = [...completedRounds, round];
      setCompletedRounds(nextCompleted);
      setCompare(false);
      setInspected(null);
      persistProgress({
        puzzleId: activePuzzle.id,
        modelId,
        attemptId: attemptIdRef.current,
        phase: currentRoundNumber === 3 ? "complete" : "review",
        completedRounds: nextCompleted,
        roundPyramids: [],
      });
      if (currentRoundNumber === 3) {
        // Nobody wants a review of only the last round: go straight to the end.
        setPhase("complete");
      } else {
        setSettled(reducedMotion());
        setPhase(reducedMotion() ? "review" : "unfolding");
      }
    } catch {
      if (!signal.aborted) {
        // A failed round evaluation must leave the third slot available.
        flight.current = null;
        setRoundPyramids(roundPyramids);
        persistProgress({
          puzzleId: activePuzzle.id,
          modelId,
          attemptId: attemptIdRef.current,
          phase: "input",
          completedRounds,
          roundPyramids,
        });
        setInputValue(rawWord);
        setPhase("input");
        setInputError("Something went wrong with that word. Please try it again.");
        setRejections((n) => n + 1);
      }
    } finally {
      if (!signal.aborted) setSubmitting(false);
    }
  };

  const handleAdvanceRound = useCallback(() => {
    setRoundPyramids([]);
    setInputValue("");
    setInputError(null);
    setErrorLeaving(false);
    setPhase(reducedMotion() ? "input" : "arriving");
    if (activePuzzle) {
      persistProgress({
        puzzleId: activePuzzle.id,
        modelId,
        attemptId: attemptIdRef.current,
        phase: "input",
        completedRounds,
        roundPyramids: [],
      });
    }
  }, [activePuzzle, modelId, completedRounds]);

  const onView = useCallback((showTriangle: boolean) => {
    setCompare(!showTriangle);
  }, []);

  const possible = analysis?.bestGameLine
    ? Math.max(analysis.bestGameLine.totalScore, totalGameScore)
    : null;

  const handleShareResult = async () => {
    if (!activePuzzle || scoredCompletedRounds.length !== 3) return;
    const lines = [
      `Tupple${activePuzzle.dayNumber ? `, puzzle ${activePuzzle.dayNumber}` : ""}`,
      possible
        ? `${totalGameScore} out of a possible ${possible}`
        : `${totalGameScore} points`,
      // Three pyramids, then the triangle they made. No words.
      ...scoredCompletedRounds.map(
        (r) =>
          `${r.geometry.pyramids.map((p) => shareSquare(resolvePyramidVisuals(p, CONFIG.squishMetric).tier)).join("")} ${shareDot(r.geometry.guessBenchmark?.tier ?? "okay")} ${r.score.totalScore}`,
      ),
      "",
      new URL(activePuzzle.dayNumber ? `/puzzles/${activePuzzle.dayNumber}` : "/", window.location.origin).href,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setShare("copied");
    } catch {
      setShare("failed");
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
        {loadError ?? "The puzzle didn’t load."}
      </main>
    );
  }

  const unfolded = reviewing && !compare;
  const guesses = displayedRoundGeometry?.pyramids ?? roundPyramids;
  const entering = phase === "input";
  // While the field is away, its help line keeps the words it left with.
  const placed = roundPyramids
    .slice(0, entering ? 3 : Math.max(0, roundPyramids.length - 1))
    .map((p) => p.word);
  const latestScore = scoredCompletedRounds.at(-1)?.score.totalScore ?? 0;

  return (
    <main className="atlas">
      <SiteHeader
        onHelpClosed={() => {
          if (phase === "input") inputRef.current?.focus({ preventScroll: true });
        }}
      >
        {phase !== "complete" && (
          <>
            <span>Round {displayedRoundNumber} of 3</span>
            <span aria-live="polite">
              <span key={completedRounds.length} className="site-total">
                {completedRounds.length ? (
                  <Count
                    value={totalGameScore}
                    from={totalGameScore - latestScore}
                    delay={UNFOLD_MS + 800}
                    duration={600}
                    instant={settled}
                  />
                ) : (
                  0
                )}{" "}
                {totalGameScore === 1 ? "point" : "points"}
                <span className="so-far"> so far</span>
              </span>
            </span>
          </>
        )}
      </SiteHeader>

      {phase === "complete" && inspected === null ? (
        <GameFinished
          rounds={scoredCompletedRounds}
          total={totalGameScore}
          analysis={analysis}
          bestShapes={bestShapes}
          showBest={showBest}
          onShowBest={setShowBest}
          instant={scoreShown}
          share={share}
          onShare={handleShareResult}
          onReplay={resetGame}
          onOpenRound={(index) => {
            setInspected(index);
            setCompare(false);
            setSettled(true);
            setScoreShown(true);
          }}
        />
      ) : (
        <div className="atlas-board" ref={board} data-settled={settled || undefined}>
          <AtlasStage
            key={activePuzzle.id + "-" + displayedRoundNumber}
            prompts={activeBaseWords}
            arriving={!reviewing && !guesses.length ? previous?.geometry : undefined}
            holding={phase === "placing" || phase === "revealing"}
            absoluteWeight={CONFIG.absoluteWeight}
            vertices={baseVertices3D}
            guesses={guesses}
            result={displayedRoundGeometry}
            unfolded={unfolded}
            spotlight={null}
            metric={CONFIG.squishMetric}
            jump={jump}
          >
            {!reviewing && (
              <form className="atlas-guesses" onSubmit={handleSubmitSingleGuess}>
                <WordInputSlot
                  inputRef={inputRef}
                  slotIndex={Math.min(roundPyramids.length, 2)}
                  hidden={!entering}
                  value={inputValue}
                  busy={submitting || !entering}
                  error={inputError}
                  errorLeaving={errorLeaving}
                  rejections={rejections}
                  help={
                    placed.length === 0 ? (
                      "Pick a word that’s close in meaning to all three."
                    ) : placed.length === 1 ? (
                      <>
                        Now another one, but make it different from <b>{placed[0]}</b>.
                      </>
                    ) : (
                      <>
                        One more, and make it different from <b>{placed[0]}</b> and{" "}
                        <b>{placed[1]}</b>.
                      </>
                    )
                  }
                  onChange={(word) => {
                    setInputValue(word);
                    if (inputError) setErrorLeaving(true);
                  }}
                />
              </form>
            )}
          </AtlasStage>
          {phase === "unfolding" && <div className="round-review" />}
          {phase !== "unfolding" && displayedScore && displayedRoundGeometry && (
            <RoundReview
              key={displayedRoundNumber}
              score={displayedScore}
              geometry={displayedRoundGeometry}
              config={CONFIG}
              round={displayedRoundNumber}
              settled={settled}
              unfolded={unfolded}
              onView={onView}
              onNext={phase === "review" ? handleAdvanceRound : undefined}
              onBack={() => setInspected(null)}
            />
          )}
        </div>
      )}
    </main>
  );
}

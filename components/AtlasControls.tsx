"use client";

import { useRef, useEffect } from "react";
import type { RoundScoreBreakdown, ScoringConfig } from "@/lib/scoring";
import type { RoundGeometry } from "@/lib/geometry";
import type { SpreadNormativeTier } from "@/lib/geometry";
import { Count, explainRound, ScoreMath } from "./ScoreFeedback";
import { scoreStroke } from "./tiers";
import { Arrow } from "./WordInputSlot";

export function Masthead({
  round,
  total,
  scores,
  complete,
  onHelp,
}: {
  round: number;
  total: number;
  scores: number[];
  complete: boolean;
  onHelp: () => void;
}) {
  // Kept deliberately quiet: the stage is what the player should be looking at.
  return (
    <header className="atlas-header">
      <h1>
        <svg
          viewBox="0 0 44 44"
          width="26"
          height="26"
          aria-hidden="true"
          strokeLinejoin="round"
        >
          <path
            d="M2 39L22 4L42 39Z"
            stroke="var(--blue)"
            fill="var(--blue)"
            strokeWidth="2"
          />
          <path
            d="M5 40L22 4L39 40M9 40L22 4L36 40M13 40L22 4L33 40M17 40L22 4L30 40M21 40L22 4L27 40"
            fill="none"
            stroke="white"
            strokeWidth="1.1"
          />
        </svg>
        <span className="sr-only">Semantic Triangles</span>
      </h1>
      <div className="atlas-tools">
        <span>{complete ? "Game finished" : `Round ${round} of 3`}</span>
        <span aria-live="polite">
          <span key={scores.length} className="atlas-total">
            {scores.length ? (
              <Count
                value={total}
                from={total - scores[scores.length - 1]}
                delay={1500}
              />
            ) : (
              0
            )}{" "}
            {total === 1 ? "point" : "points"} {complete ? "in total" : "so far"}
          </span>
        </span>
        <button type="button" aria-label="How to play" onClick={onHelp}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 28 28"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
          >
            <circle cx="14" cy="14" r="12" />
            <path
              d="M10.8 10.8a3.35 3.35 0 1 1 5 2.9Q14 14.7 14 16"
              strokeLinecap="round"
            />
            <circle
              cx="14"
              cy="19.4"
              r="1.2"
              fill="currentColor"
              stroke="none"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Close" onClick={onClick}>
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      >
        <path d="M5 5l14 14M5 19L19 5" />
      </svg>
    </button>
  );
}

// How hard the next round is likely to be, going by how far apart its prompts are.
const NEXT_ROUND_NOTE: Record<SpreadNormativeTier, string> = {
  expansive: "They’re very far apart, so it’s going to be a hard one.",
  wide: "They’re very far apart, so it’s going to be a hard one.",
  good: "They’re a fair distance apart, so it won’t be easy.",
  okay: "They’re a fair distance apart, so it won’t be easy.",
  tight: "They’re fairly close together, so it shouldn’t be too hard.",
  cramped: "They’re fairly close together, so it shouldn’t be too hard.",
  collapsed: "They’re fairly close together, so it shouldn’t be too hard.",
};

export function RoundReview({
  score,
  geometry,
  config,
  round,
  total,
  unfolded,
  onView,
  onNext,scores,onRound,
  onReplay,
  onShare,
  onRandom,
  share,
}: {
  score: RoundScoreBreakdown;
  geometry: RoundGeometry;
  config: ScoringConfig;
  round: number;
  total: number;
  unfolded: boolean;
  onView: (unfold: boolean) => void;
  scores:number[];onRound:(index:number)=>void;
  onNext?: () => void;
  onReplay: () => void;
  onShare: () => void;
  onRandom: () => void;
  share: string;
}) {
  const next = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (onNext) next.current?.focus({ preventScroll: true });
  }, [onNext]);
  // The most a round can pay, so every score reads against its ceiling.
  const ceiling = (multiplier: number) =>
    Math.round((config.combinationMode === "ratio" ? 120 : 100) * multiplier);
  const limit = ceiling(score.roundMultiplier);
  const gameLimit = config.roundMultipliers.reduce((sum, m) => sum + ceiling(m), 0);
  const great = score.totalScore >= limit * 0.75;
  const tier = geometry.guessBenchmark?.tier ?? "okay";
  // Each row also switches the stage to the picture that explains it.
  const rows = [
    {
      name: "Close to the prompts",
      value: score.squishScore,
      color: scoreStroke(score.squishScore),
      triangle: false,
      hint: "Show the three pyramids",
    },
    {
      name: "Different from each other",
      value: score.dispersionScore,
      color: scoreStroke(score.dispersionScore),
      triangle: true,
      hint: "Show the triangle",
    },
  ];
  return (
    <section className="round-review" aria-label={`Round ${round} results`}>
      <div className="round-columns">
        <div className="round-result">
          <div className="round-summary">
            <p className="round-points">
              <strong className={great ? "great-score" : ""}>
                <span>+<Count value={score.totalScore} delay={480} /></span>
              </strong>{" "}
              {score.totalScore === 1 ? "point" : "points"}{" "}
              {onNext ? "this round" : `in round ${round}`}
            </p>
            <div className="two-scores">
              {rows.map((row) => (
                <button
                  key={row.name}
                  type="button"
                  className="score-row"
                  aria-pressed={unfolded === row.triangle}
                  title={row.hint}
                  onClick={() => onView(row.triangle)}
                >
                  <span className="score-name">{row.name}</span>
                  <span className="track">
                    <span style={{ width: row.value + "%", backgroundColor: row.color }} />
                  </span>
                  <span className="score-value">
                    <b style={{ color: row.color }}><Count value={row.value} /></b> out of 100
                  </span>
                </button>
              ))}
            </div>
          </div>
          <p className="round-why">
            {explainRound(geometry, score, config)}{" "}
            <button type="button" onClick={() => details.current?.showModal()}>
              More about the scoring
            </button>
          </p>
        </div>
        {onNext ? (
          <div className="round-next">
            <button ref={next} className="next" type="button" onClick={onNext}>
              Go to round {round + 1}
              <Arrow />
            </button>
            <p>
              These three words will be your prompts in the next round.{" "}
              {NEXT_ROUND_NOTE[tier]}
            </p>
          </div>
        ) : (
          <div className="round-next game-total">
            Your final score
            <strong>
              {total}
              <small> out of {gameLimit}</small>
            </strong>
          </div>
        )}
      </div>
      {!onNext && (
        <div className="summary-actions">
          <div className="round-chips" role="group" aria-label="Rounds">{scores.map((points,i)=><button key={i} type="button" aria-pressed={round===i+1} onClick={()=>onRound(i)}>Round {i+1} <b>{points}</b></button>)}</div>
          <div className="atlas-end">
            <button type="button" onClick={onShare}>
              {share}
            </button>
            <button type="button" onClick={onReplay}>
              Play again
            </button>
            <button type="button" onClick={onRandom}>
              New puzzle <Arrow />
            </button>
          </div>
        </div>
      )}
      <dialog
        ref={details}
        className="atlas-help"
        aria-labelledby="math-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) details.current?.close();
        }}
      >
        <section>
          <header>
            <h2 id="math-title">How round {round} was scored</h2>
            <CloseButton onClick={() => details.current?.close()} />
          </header>
          <ScoreMath geometry={geometry} score={score} config={config} />
        </section>
      </dialog>
    </section>
  );
}

export function Rules({
  onClose,
  onWorkbench,
}: {
  onClose: () => void;
  onWorkbench: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="atlas-help"
      aria-labelledby="rules-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <section>
        <header>
          <h2 id="rules-title">How to play</h2>
          <CloseButton onClick={() => dialog.current?.close()} />
        </header>
        <div className="rule-steps">
          <div><svg viewBox="0 0 96 68" aria-hidden="true">
            <path d="M10 54L46 5l40 49" strokeDasharray="2 5" stroke="var(--quiet)"/>
            <path d="M10 54l36-17 40 17-28 9ZM46 37l12 26" fill="#214cee1c" stroke="var(--blue)"/>
            <path d="M46 12v15m-5-5 5 5 5-5"/>
          </svg><p><strong>Stay close to the prompts</strong>You’ll be shown three words. Type a word that’s close in meaning to all three of them. The closer it is, the flatter its pyramid will be.</p></div>
          <div><svg viewBox="0 0 96 68" aria-hidden="true">
            <circle cx="48" cy="40" r="20" strokeDasharray="2 5" stroke="var(--quiet)"/>
            <path d="M8 60L48 6l40 54Z" fill="#214cee1c" stroke="var(--blue)"/>
            {[8,48,88].map(x=><circle key={x} cx={x} cy={x===48?6:60} r="4" fill="var(--blue)" stroke="white"/>)}
          </svg><p><strong>Keep your words different</strong>You get three guesses each round. Try to pick three words that are quite different from each other, because you get more points when they are.</p></div>
          <div><svg viewBox="0 0 96 68" aria-hidden="true">
            <path d="M3 46l17-28 17 28Z" stroke="var(--quiet)"/>
            <path d="M42 34h13m-5-5 5 5-5 5"/>
            <path d="M60 46l17-28 17 28Z" fill="#214cee1c" stroke="var(--blue)"/>
          </svg><p><strong>Three rounds</strong>The words you guess in one round are the words you’re given in the next one. So if they’re very different from each other, the next round will be harder.</p></div>
        </div>
        <button type="button" onClick={onWorkbench}>
          Open Dev Workbench
        </button>
      </section>
    </dialog>
  );
}

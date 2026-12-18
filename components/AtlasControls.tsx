"use client";

import { useEffect, useRef, useState } from "react";
import type { RoundGeometry } from "@/lib/geometry";
import type { RoundScoreBreakdown, ScoringConfig } from "@/lib/scoring";
import { Dialog } from "./Dialog";
import { ArrowIcon, PillLabel } from "./Pill";
import { Count, ScoreMath } from "./ScoreFeedback";
import { scoreStroke } from "./tiers";

/**
 * What a finished round shows under the triangle: the points, the two scores
 * behind them, and the one button that moves the game on. No sentences here;
 * the advice is saved for the end of the game.
 */
export function RoundReview({
  score,
  geometry,
  config,
  round,
  settled,
  unfolded,
  onView,
  onNext,
  onBack,
}: {
  score: RoundScoreBreakdown;
  geometry: RoundGeometry;
  config: ScoringConfig;
  round: number;
  /** The arriving animation is over, or the player has skipped it. */
  settled: boolean;
  unfolded: boolean;
  onView: (unfold: boolean) => void;
  /** Mid-game: on to the next round. */
  onNext?: () => void;
  /** After the game: back to the finished screen. */
  onBack?: () => void;
}) {
  const section = useRef<HTMLElement>(null);
  const [why, setWhy] = useState(false);
  const proceed = onNext ?? onBack;
  // Focus lands on the review as a whole, so Enter moves the game on without a
  // focus ring appearing on the button every round. Tab still reaches it.
  useEffect(() => {
    if (settled) section.current?.focus({ preventScroll: true });
  }, [settled]);

  // Each row also switches the stage to the picture that explains it.
  const rows = [
    {
      name: "Close to the prompts",
      value: score.squishScore,
      triangle: false,
      hint: "Show the three pyramids",
    },
    {
      name: "Different from each other",
      value: score.dispersionScore,
      triangle: true,
      hint: "Show the triangle",
    },
  ];
  return (
    <section
      ref={section}
      className="round-review"
      aria-label={`Round ${round} results`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") {
          e.preventDefault();
          proceed?.();
        }
      }}
    >
      <div className="round-result">
        <p className="round-points">
          <strong>
            +<Count value={score.totalScore} delay={800} duration={600} instant={settled} />
          </strong>
          <span>
            {score.totalScore === 1 ? "point" : "points"}{" "}
            {onNext ? "this round" : `in round ${round}`}
          </span>
        </p>
        <div className="two-scores">
          {rows.map((row, i) => (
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
                <span style={{ width: row.value + "%", backgroundColor: scoreStroke(row.value) }} />
              </span>
              <span className="score-value" style={{ color: scoreStroke(row.value) }}>
                <Count value={row.value} delay={200 + i * 200} duration={500} instant={settled} />
              </span>
            </button>
          ))}
          <button type="button" className="quiet-link" onClick={() => setWhy(true)}>
            Why this score?
          </button>
        </div>
      </div>
      <div className="round-next">
        {onNext ? (
          <button className="pill-main" type="button" onClick={onNext}>
            <PillLabel>Go to round {round + 1}</PillLabel>
          </button>
        ) : (
          <button className="pill-main icon-first" type="button" onClick={onBack}>
            <PillLabel icon={<ArrowIcon back />} iconFirst>
              Back to your final score
            </PillLabel>
          </button>
        )}
      </div>
      {why && (
        <Dialog title={`How round ${round} was scored`} onClose={() => setWhy(false)}>
          <ScoreMath geometry={geometry} score={score} config={config} />
        </Dialog>
      )}
    </section>
  );
}

"use client";

import { Fragment, useEffect, useState } from "react";
import type { RoundGeometry } from "@/lib/geometry";
import {
  getRoundRatings,
  type RoundScoreBreakdown,
  type ScoringConfig,
} from "@/lib/scoring";

export function Count({
  value,
  delay = 0,
  from = 0,
  duration = 520,
  instant = false,
}: {
  value: number;
  delay?: number;
  from?: number;
  duration?: number;
  /** Show the final number straight away, e.g. when the player skips ahead. */
  instant?: boolean;
}) {
  // Mount once per award. Config edits update the final number without
  // restarting the celebration.
  const [fraction, setFraction] = useState(() =>
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1
      : 0,
  );
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now() + delay;
    let frame: number;
    function tick(now: number) {
      const t = motion.matches
        ? 1
        : Math.min(1, Math.max(0, (now - start) / duration));
      setFraction(1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [delay, duration]);
  return (
    <>
      <span aria-hidden="true">
        {Math.round(from + (instant ? 1 : fraction) * (value - from))}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}

function Words({ words }: { words: string[] }) {
  return (
    <>
      {words.map((word, i) => (
        <Fragment key={word}>
          {i > 0 && (i === words.length - 1 ? " and " : ", ")}
          <b>{word}</b>
        </Fragment>
      ))}
    </>
  );
}

/** One or two plain sentences on why the round scored what it did. */
export function explainRound(
  geometry: RoundGeometry,
  score: RoundScoreBreakdown,
  config: ScoringConfig,
) {
  const {
    perPyramidSquish: each,
    squishScore: close,
    dispersionScore: different,
    totalScore,
  } = score;
  const words = geometry.guessTriangle.words;
  const [p0, p1, p2] = geometry.baseTriangle.words;
  // The sums below only hold for the plain "multiply the two scores" rule.
  const plain =
    config.combinationMode === "product" &&
    config.squishWeight === 1 &&
    config.dispersionWeight === 1;
  const zeroRule = plain
    ? " The two scores are multiplied together, so if either one is 0 the round is worth 0."
    : "";

  const missed = words.filter((_, i) => each[i] === 0);
  if (totalScore === 0 && missed.length) {
    return (
      <>
        You didn’t get any points this round because{" "}
        {missed.length === 3 ? (
          "none of your three words were"
        ) : (
          <>
            <Words words={missed} /> {missed.length > 1 ? "weren’t" : "wasn’t"}
          </>
        )}{" "}
        close to {p0}, {p1} or {p2}.{zeroRule}
      </>
    );
  }
  if (totalScore === 0 && different === 0) {
    return (
      <>
        You didn’t get any points this round because your three words were too
        similar to each other.{zeroRule}
      </>
    );
  }

  const sum =
    plain && score.roundMultiplier === 1
      ? `The two scores are multiplied together to get your points (${close} × ${different} ÷ 100 is about ${totalScore}).`
      : "Your points for the round come from combining the two scores.";
  if (close >= 85 && different >= 85) {
    return <>{sum} That was a really good round.</>;
  }
  if (close < different) {
    const i = each.indexOf(Math.min(...each));
    return (
      <>
        {sum} You would have got more if <b>{words[i]}</b> had been closer to{" "}
        {p0}, {p1} and {p2}.
      </>
    );
  }
  // Side i joins words i and i+1, so the word across from the longest side is
  // the one sitting close to both of the others.
  const { edges } = geometry.guessTriangle;
  const crowded = (edges.indexOf(Math.max(...edges)) + 2) % 3;
  return (
    <>
      {sum} You would have got more if <b>{words[crowded]}</b> had been less
      similar to your other two words.
    </>
  );
}

export function ScoreMath({
  geometry,
  score,
  config,
}: {
  geometry: RoundGeometry;
  score: RoundScoreBreakdown;
  config: ScoringConfig;
}) {
  const {
    squishScore,
    dispersionScore,
    roundMultiplier,
    baseRoundScore,
    totalScore,
  } = score;
  const { squishNorm, dispersionNorm } = getRoundRatings(geometry, config);
  const { combinationMode: mode, squishWeight, dispersionWeight } = config;
  const equal = squishWeight === dispersionWeight;
  const factor = (norm: number) =>
    Number((Math.max(0.001, norm) * 100).toFixed(2));
  const real = Math.round(config.absoluteWeight * 100);

  return (
    <div className="score-math">
      <p className="score-why">{explainRound(geometry, score, config)}</p>
      <dl>
        <div>
          <dt>Close to the prompts</dt>
          <dd>
            {squishScore}
            <small> out of 100</small>
          </dd>
        </div>
        {geometry.pyramids.map(({ word }, i) => (
          <div className="word-match" key={word}>
            <dt>{word}</dt>
            <dd>{score.perPyramidSquish[i]}</dd>
          </div>
        ))}
        <div>
          <dt>Different from each other</dt>
          <dd>
            {dispersionScore}
            <small> out of 100</small>
          </dd>
        </div>
      </dl>
      <section>
        <h3>How the scores are worked out</h3>
        {mode === "ratio" ? (
          <p>
            In this scoring mode, we take how far apart your three words are and
            divide it by how far they are, on average, from the prompts. The two
            scores above aren’t used directly.
          </p>
        ) : (
          <>
            <p>
              Each of your words gets a score out of 100 for how close it is to
              the three prompts. {real}% of that score is based on how close the
              word really is, and the other {100 - real}% is based on how it
              compares with the best words anyone could have picked for these
              prompts.
            </p>
            <p>
              The three word scores are then combined into the one “close to
              the prompts” score. It isn’t a simple average. If one of your
              words is a long way off, the combined score drops a lot, and if
              one of them scores 0 the combined score is 0 as well.
            </p>
            <p>
              The “different from each other” score is based on the size of the
              triangle your three words make. The more different the words
              are, the bigger the triangle is.
            </p>
            {mode === "product" ? (
              <p>
                To get your points, the two scores are multiplied together and
                divided by 100. That means you need both of them to be good to
                get a lot of points.
                {(!equal || squishWeight !== 1) &&
                  ` In this setup the first score is raised to the power of ${squishWeight} and the second to the power of ${dispersionWeight} before they’re multiplied.`}
              </p>
            ) : mode === "geometric" && equal ? (
              <p>
                To get your points, the two scores are multiplied together and
                then we take the square root of that.
              </p>
            ) : (
              <p>
                To get your points, we take a{" "}
                {equal
                  ? "simple average"
                  : mode === "geometric"
                    ? "weighted geometric mean"
                    : "weighted average"}{" "}
                of the two scores.
                {!equal &&
                  ` The first score has a weight of ${squishWeight} and the second has a weight of ${dispersionWeight}.`}
              </p>
            )}
            {mode === "product" && squishWeight === 1 && dispersionWeight === 1 && (
              <strong>
                ({Number((squishNorm * 100).toFixed(1))} ×{" "}
                {Number((dispersionNorm * 100).toFixed(1))}) ÷ 100 ≈{" "}
                {baseRoundScore}
              </strong>
            )}
            {mode === "geometric" &&
              Math.min(squishNorm, dispersionNorm) < 0.001 && (
                <p>
                  Any score below 0.1 is counted as 0.1, and if either score is
                  0 the round can’t be worth more than 5 points.
                </p>
              )}
            {mode === "geometric" && equal && (
              <strong>
                √({factor(squishNorm)} × {factor(dispersionNorm)}) ≈{" "}
                {baseRoundScore}
              </strong>
            )}
          </>
        )}
        {roundMultiplier !== 1 && (
          <p>
            The result is then multiplied by {roundMultiplier}, which gives{" "}
            {totalScore} points.
          </p>
        )}
      </section>
    </div>
  );
}

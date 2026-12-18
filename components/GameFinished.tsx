"use client";

import Link from "next/link";
import type { PostgameAnalysisResponse } from "@/app/api/postgame/route";
import type { RoundGeometry } from "@/lib/geometry";
import type { RoundScoreBreakdown } from "@/lib/scoring";
import { PillLabel, ShareIcon } from "./Pill";
import { Count } from "./ScoreFeedback";
import { RoundThumb } from "./TrianglePictures";

export interface FinishedRound {
  roundNumber: 1 | 2 | 3;
  geometry: RoundGeometry;
  score: RoundScoreBreakdown;
}

export type ShareState = "idle" | "copied" | "failed";

const SHARE_LABEL: Record<ShareState, string> = {
  idle: "Share your score",
  copied: "Copied",
  failed: "Couldn’t copy",
};

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M6.5 3.5L12 9L6.5 14.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** "30 points in round 1", with the number doing the talking. */
function RoundPoints({ points, round }: { points: number; round: number }) {
  return (
    <>
      <b>{points}</b> {points === 1 ? "point" : "points"} in round {round}
    </>
  );
}

/**
 * The end of the game. The score is the one loud thing; then what to do next;
 * then, quietly, where the points went in each round and how the player's game
 * compares with the best one there is.
 */
export function GameFinished({
  rounds,
  total,
  analysis,
  bestShapes,
  showBest,
  onShowBest,
  instant,
  share,
  onShare,
  onReplay,
  onOpenRound,
}: {
  rounds: FinishedRound[];
  total: number;
  /** `undefined` while it's being worked out, `null` if it couldn't be. */
  analysis: PostgameAnalysisResponse | null | undefined;
  /** The best game's triangles, round by round. Same convention as `analysis`. */
  bestShapes: (RoundGeometry | null)[] | null | undefined;
  showBest: boolean;
  onShowBest: (show: boolean) => void;
  /** Coming back from a round's review: no need to count the score up again. */
  instant: boolean;
  share: ShareState;
  onShare: () => void;
  onReplay: () => void;
  onOpenRound: (index: number) => void;
}) {
  const line = analysis?.bestGameLine ?? null;
  const possible = line ? Math.max(line.totalScore, total) : null;
  const bests = rounds.map(
    (_, i) => analysis?.bestFromYourBoards[i]?.bestFromYourBoard ?? null,
  );
  const canShowBest = bests.some(Boolean) || !!line;

  return (
    <div className="finished" data-instant={instant || undefined}>
      <section className="final-score" aria-label="Your final score">
        <p className="final-number">
          <Count value={total} duration={900} instant={instant} />
        </p>
        {/* The line keeps its place while the best possible score is worked out. */}
        <p className="final-line" data-ready={analysis !== undefined || undefined}>
          {analysis === null ? (
            "Your final score"
          ) : (
            <>
              out of a possible <b>{possible ?? "000"}</b>
            </>
          )}
        </p>
        {analysis !== null && (
          <div className="final-bar" aria-hidden="true">
            <span style={{ width: possible ? (100 * total) / possible + "%" : 0 }} />
          </div>
        )}
      </section>

      <div className="final-actions">
        <button type="button" className="pill-main" onClick={onShare}>
          <PillLabel icon={<ShareIcon />}>
            <span className="swap" aria-live="polite">
              {(Object.keys(SHARE_LABEL) as ShareState[]).map((state) => (
                <span key={state} aria-hidden={state !== share} data-on={state === share || undefined}>
                  {SHARE_LABEL[state]}
                </span>
              ))}
            </span>
          </PillLabel>
        </button>
        <button type="button" className="pill-other" onClick={onReplay}>
          Play again
        </button>
        <Link className="pill-other" href="/puzzles">
          More puzzles
        </Link>
      </div>

      <div className="recap">
        <section>
          <div className="recap-head">
            <h2>Where you could have got more points</h2>
            {canShowBest && (
              <button
                type="button"
                className="quiet-link"
                aria-expanded={showBest}
                onClick={() => onShowBest(!showBest)}
              >
                {showBest ? "Hide the best words" : "Show the best words"}
              </button>
            )}
          </div>
          <div className="recap-rounds">
            {rounds.map((round, i) => {
              const words = round.geometry.pyramids.map((p) => p.word);
              const points = round.score.totalScore;
              const each = round.score.perPyramidSquish;
              const low = Math.min(...each);
              const pair = round.geometry.similarPair;
              const best = bests[i];
              const wasBest = !!best && points >= best.score;
              return (
                <button
                  key={round.roundNumber}
                  type="button"
                  className="recap-round"
                  style={{ animationDelay: 1100 + i * 120 + "ms" }}
                  aria-label={`Round ${round.roundNumber}, ${points} points. Open this round.`}
                  onClick={() => onOpenRound(i)}
                >
                  <span className="recap-top">
                    <RoundThumb geometry={round.geometry} />
                    <span className="recap-score">
                      <span className="recap-points">
                        <span>
                          <RoundPoints points={points} round={round.roundNumber} />
                        </span>
                        <Chevron />
                      </span>
                      {analysis !== null && (
                        <>
                          <span className="recap-possible" data-ready={!!best || undefined}>
                            {wasBest ? (
                              "That was the best possible here."
                            ) : (
                              <>
                                out of a possible <b>{best?.score ?? "00"}</b>
                              </>
                            )}
                          </span>
                          <span className="recap-bar" aria-hidden="true">
                            <span style={{ width: best ? (100 * points) / Math.max(best.score, points, 1) + "%" : 0 }} />
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="recap-why">
                    <span>
                      {low >= 70 ? (
                        "All three words were close to the prompts."
                      ) : (
                        <>
                          Your weakest word was <b>{words[each.indexOf(low)]}</b>.
                        </>
                      )}
                    </span>
                    <span>
                      {pair ? (
                        <>
                          <b>{words[pair.from]}</b> and <b>{words[pair.to]}</b> were too alike.
                        </>
                      ) : (
                        "No two words were too alike."
                      )}
                    </span>
                  </span>
                  {showBest && best && !wasBest && (
                    <span className="recap-best">
                      <strong>
                        {best.guesses[0]}, {best.guesses[1]} and {best.guesses[2]}
                      </strong>
                      <span>were the best three words here.</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {showBest && line && (
          <section className="best-game">
            <h2>
              The best game we’ve found scores <b>{line.totalScore}</b>
            </h2>
            <div className="best-game-rounds">
              {line.rounds.map((round, i) => (
                <div className="best-round" key={i}>
                  {bestShapes !== null && <RoundThumb geometry={bestShapes?.[i] ?? null} />}
                  <div>
                    <p className="recap-points">
                      <span>
                        <RoundPoints points={round.score} round={i + 1} />
                      </span>
                    </p>
                    <ul>
                      {round.guesses.map((word) => (
                        <li key={word}>{word}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

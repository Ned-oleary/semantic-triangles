"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  ArchivePuzzle,
  PuzzleArchiveResponse,
} from "@/app/api/puzzles/archive/route";
import { readScores, type SavedScores } from "@/lib/results";
import { PillLabel } from "./Pill";
import { SiteHeader } from "./SiteHeader";
import { PromptTriangle, StatusTriangle } from "./TrianglePictures";

const FIRST_PAGE = 14;
const NEXT_PAGE = 30;

const DIFFICULTY = { easy: "Easy", medium: "Medium", hard: "Hard" } as const;

/**
 * Puzzles change over at midnight UTC, which is "tomorrow" for some people and
 * "later today" for others.
 */
function nextPuzzleDay(todayIso: string) {
  const next = new Date(`${todayIso}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toDateString() === new Date().toDateString() ? "later today" : "tomorrow";
}

// Puzzle dates are calendar days, not moments, so they're always read in UTC.
function dateParts(iso: string, length: "long" | "short") {
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: length,
    day: "numeric",
    month: length,
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(`${iso}T00:00:00Z`));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    day: `${part("weekday")} ${part("day")} ${part("month")}`,
    month: `${part("month")} ${part("year")}`,
  };
}

function Row({ puzzle, score }: { puzzle: ArchivePuzzle; score: number | undefined }) {
  const played = score !== undefined;
  return (
    <li>
      <Link className="puzzle-row" href={`/puzzles/${puzzle.dayNumber}`}>
        <span className="row-mark">
          <StatusTriangle
            fraction={played ? (puzzle.best ? score / puzzle.best : 1) : null}
          />
        </span>
        <span className="row-date">{dateParts(puzzle.date, "short").day}</span>
        <span className="row-number">Puzzle {puzzle.dayNumber}</span>
        <span className="row-words">{puzzle.prompts.join(", ")}</span>
        <span className="row-level">{DIFFICULTY[puzzle.difficulty]}</span>
        <span className="row-result" data-played={played || undefined}>
          {!played ? (
            "Not played yet"
          ) : puzzle.best ? (
            <>
              <b>{score}</b> of a possible {Math.max(puzzle.best, score)}
            </>
          ) : (
            <>
              <b>{score}</b> {score === 1 ? "point" : "points"}
            </>
          )}
        </span>
        <span className="row-go">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path
              d="M6.5 3.5L12 9L6.5 14.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </Link>
    </li>
  );
}

/** Today's puzzle up top, then every earlier one, newest first. */
export function PuzzleList() {
  const [archive, setArchive] = useState<PuzzleArchiveResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [scores, setScores] = useState<SavedScores>({});
  const [shown, setShown] = useState(FIRST_PAGE);

  useEffect(() => {
    const onScoresUpdated = () => setScores(readScores());
    window.addEventListener("tupple:scores-updated", onScoresUpdated);
    return () => {
      window.removeEventListener("tupple:scores-updated", onScoresUpdated);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // ?asOf= is passed through so the page can be previewed for a later day.
    const asOf = new URLSearchParams(window.location.search).get("asOf");
    fetch(`/api/puzzles/archive${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ""}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("Puzzles unavailable");
        return res.json() as Promise<PuzzleArchiveResponse>;
      })
      .then((data) => {
        setScores(readScores());
        setArchive(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  if (!archive) {
    return (
      <main className="atlas">
        <SiteHeader current="puzzles" />
        {failed ? (
          <p className="page-status" role="alert">
            The puzzles didn’t load. Please try again in a moment.
          </p>
        ) : (
          <p className="page-status" role="status" aria-label="Loading the puzzles">
            <span />
          </p>
        )}
      </main>
    );
  }

  const { today, earlier } = archive;
  const todayScore = scores[today.id];
  const visible = earlier.slice(0, shown);
  // Group the visible rows under the month they came out in.
  const months: { name: string; puzzles: ArchivePuzzle[] }[] = [];
  for (const puzzle of visible) {
    const name = dateParts(puzzle.date, "long").month;
    if (months.at(-1)?.name === name) months.at(-1)!.puzzles.push(puzzle);
    else months.push({ name, puzzles: [puzzle] });
  }

  return (
    <main className="atlas">
      <SiteHeader current="puzzles" />
      <div className="puzzles">
        <section className="today" aria-label="Today’s puzzle">
          <div className="today-text">
            <h1 className="today-date">{dateParts(today.date, "long").day}</h1>
            {todayScore !== undefined && (
              <p className="today-result">
                You got <b>{todayScore}</b>
                {today.best ? ` of a possible ${Math.max(today.best, todayScore)}` : " points"}.
              </p>
            )}
            <Link className="pill-main" href="/">
              <PillLabel>
                {todayScore === undefined ? "Play today’s puzzle" : "Play it again"}
              </PillLabel>
            </Link>
          </div>
          <PromptTriangle words={today.prompts} edges={today.edges} />
        </section>

        {earlier.length === 0 && (
          <section className="earlier-none">
            <h2>
              Puzzle {today.dayNumber + 1} comes out {nextPuzzleDay(today.date)}
            </h2>
            <p>This is the first one. Older puzzles will be listed here.</p>
          </section>
        )}
        {earlier.length > 0 && (
          <section className="earlier" aria-labelledby="earlier-title">
            <div className="earlier-head">
              <h2 id="earlier-title">Earlier puzzles</h2>
              <p>The triangle fills up to show how close you got to the best possible score.</p>
            </div>
            {months.map((month) => (
              <div className="month" key={month.name}>
                <h3>{month.name}</h3>
                <ul>
                  {month.puzzles.map((puzzle) => (
                    <Row key={puzzle.dayNumber} puzzle={puzzle} score={scores[puzzle.id]} />
                  ))}
                </ul>
              </div>
            ))}
            {earlier.length > shown && (
              <div className="earlier-more">
                <button
                  type="button"
                  className="pill-other"
                  onClick={() => setShown(shown + NEXT_PAGE)}
                >
                  Show older puzzles
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

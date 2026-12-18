import type { WordTuple } from "@/lib/embeddings/types";
import {
  MAX_SPREAD_VISUAL_SCALE,
  resolvePyramidVisuals,
  type RoundGeometry,
} from "@/lib/geometry";
import { DEFAULT_SCORING_CONFIG, scoreGuess } from "@/lib/scoring";
import { scoreStroke, TIER_STYLE } from "./tiers";
import { flatTriangle, lines, spreadShape } from "./triangleArt";

/** A puzzle's three prompt words as the triangle they make, in the board's blue. */
export function PromptTriangle({
  words,
  edges,
}: {
  words: WordTuple;
  edges: [number, number, number];
}) {
  const points = flatTriangle(edges, { width: 306, height: 254, cx: 220, baseY: 297 });
  const [a, b, c] = points;
  const top = Math.min(...points.map((p) => p[1]));
  return (
    <svg
      className="today-art"
      viewBox="0 0 440 380"
      fill="none"
      role="img"
      aria-label={`The triangle made by ${words.join(", ")}`}
    >
      <path
        d={lines(a, b, c, 16) + lines(b, c, a, 16) + lines(c, a, b, 16)}
        stroke="var(--blue)"
        opacity=".6"
      />
      <path d={`M${a}L${b}L${c}Z`} stroke="var(--blue)" strokeWidth="2" strokeLinejoin="round" />
      {points.map(([x, y], i) => (
        <g key={words[i]}>
          <circle cx={x} cy={y} r="5.5" fill="var(--blue)" />
          <text
            x={x}
            y={y === top ? y - 20 : y + 40}
            textAnchor="middle"
            fontSize="24"
            fontWeight="700"
            letterSpacing="-.03em"
            fill="var(--ink)"
          >
            {words[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

/**
 * A finished round's triangle, small: how far apart the three guesses were.
 * Without a geometry it's just the ring, holding the triangle's place.
 */
export function RoundThumb({ geometry }: { geometry: RoundGeometry | null }) {
  const { squishMetric, absoluteWeight } = DEFAULT_SCORING_CONFIG;
  const ring = 60;
  if (!geometry) {
    return (
      <svg className="round-thumb" viewBox="0 0 136 136" width="136" height="136" fill="none" aria-hidden="true">
        <circle cx="68" cy="68" r={ring} stroke="#aab1bd" strokeDasharray="2 5" strokeLinecap="round" />
      </svg>
    );
  }
  const [a, b, c] = spreadShape(
    geometry.guessVertices3D,
    geometry.guessBenchmark?.visualScale ?? 1,
    ring / MAX_SPREAD_VISUAL_SCALE,
    68,
    68,
  );
  // Each fan hugs the corner named second, so list them in corner order.
  const fans = [lines(c, a, b, 11, 0.59), lines(a, b, c, 11, 0.59), lines(b, c, a, 11, 0.59)];
  const inks = geometry.pyramids.map((guess) => ({
    color: TIER_STYLE[resolvePyramidVisuals(guess, squishMetric).tier].stroke,
    opacity: 0.2 + (0.76 * scoreGuess(guess, squishMetric, absoluteWeight)) / 100,
  }));
  return (
    <svg
      className="round-thumb"
      viewBox="0 0 136 136"
      width="136"
      height="136"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* The furthest apart three words get. */}
      <circle cx="68" cy="68" r={ring} stroke="#aab1bd" strokeDasharray="2 5" />
      {fans.map((d, i) => (
        <path key={i} d={d} stroke={inks[i].color} opacity={inks[i].opacity} strokeWidth=".9" />
      ))}
      <path d={`M${a}L${b}L${c}Z`} stroke="var(--ink)" strokeWidth="1.3" />
      {[a, b, c].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3.4" fill={inks[i].color} stroke="white" strokeWidth="1.2" />
      ))}
    </svg>
  );
}

/**
 * The mark at the start of a row in the list of puzzles. An empty outline for
 * a puzzle that hasn't been played; otherwise it fills from the bottom to show
 * how close the player got to the best possible score.
 */
export function StatusTriangle({ fraction }: { fraction: number | null }) {
  const f = fraction === null ? 0 : Math.min(1, Math.max(0, fraction));
  const color = fraction === null ? "#c3c8d2" : scoreStroke(f * 100);
  return (
    <svg width="28" height="26" viewBox="0 0 28 26" fill="none" aria-hidden="true">
      {f > 0 && (
        <path d={`M1 24H27L${27 - 13 * f} ${24 - 22 * f}H${1 + 13 * f}Z`} fill={color} />
      )}
      <path d="M14 2L27 24H1Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

# Tupple

A 3-round semantic word game built with Next.js, TypeScript, Tailwind CSS, and SVG.

## Concept

Every English word maps to a point in high-dimensional semantic embedding space:

- **Three prompt words** form a **base triangle** on a 2D plane.
- Each **guess word** sits off that plane, forming a **triangular pyramid** over the base triangle.
- In each round, you submit **three distinct guesses**, one at a time. You are balancing two opposing objectives:
  1. **Squish (Minimize pyramid height / distance):** Keep each guess semantically close to all three base words.
  2. **Dispersion (Maximize guess spread):** Keep your three guesses semantically distinct from one another so they form a wide triangle.
- **The 3-Round Cascade:** After all three guesses land, their peaks unfold into their own triangle plane—and **those three guesses become the base triangle for the next round**. Pushing huge dispersion early boosts your score in Round 1, but hands you a much wider, harder triangle to squish in Round 2 (and Round 2 sets up Round 3).
- All **12 words** across a full game (3 starting prompts + 9 guesses) must be unique.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Sharing and search

Set `SITE_URL` to the game's public origin (for example, `https://game.example.com`) before building to use a single domain for canonical links, social previews, structured data, and the sitemap. Otherwise Tupple uses the request host and protocol. The 1200 × 630 preview at `public/tupple.png` contains no puzzle answers.

### Building the Full 462k-Word OpenAI Embedding Store (Recommended)

Out of the box, the app falls back to a small 240-word starter lexicon if the binary embedding file isn't present. To generate the full **~462,000-word English lexicon** using OpenAI `text-embedding-3-large` (256D, mean-centered and Int8-quantized, ~115 MB on disk, ~$0.18 one-time cost, ~65 seconds):

1. Add your OpenAI API key to `.env.local`:

   ```bash
   OPENAI_API_KEY=sk-...
   ```

2. Run the one-time embedding pipeline:

   ```bash
   npm run build:embeddings
   ```

   This generates `data/embeddings.bin` and `data/vocab.tsv` (both gitignored) along with `data/embeddings.meta.json`. Restart `npm run dev` and the backend will automatically load the binary store into memory (<1ms lookups, $0 runtime API cost).

## UI Layout

The look is dark ink on white with one cobalt accent (DM Sans, hairline rules). Cobalt draws the board and the next action. The seven tier colors only appear on things the player earned: a pyramid, a corner of the output triangle, a verdict.

The input sits under the active slot and moves with the base triangle from left to right. The three prompts are plain words beside the base corners. Each guess and its verdict sit on top of its pyramid, on one fixed height scale marked by three hairlines: the ground, `best` (the top of a pale slab that rises on harder boards) and `cold`. The default view turns each board corner-on so two faces of every pyramid show; the face toward the lamp is pale, the far one solid, and taller pyramids cast longer shadows. Drag to rotate all three pyramids together and double-click to reset. The camera buttons are at the top right of the stage.

Once the third guess lands, the peaks unfold into the triangle for the next round, with the spread verdict in the center or below the triangle when space is tight. Each corner keeps the color of the pyramid it came from. The round review replaces the input: points under slot 1, **Squish** and **Spread** under slot 2, and the next-round button where the last word was typed. Select **Squish** to compare the three pyramids or **Spread** to see the triangle. Select the round points for a breakdown by word. Expand **How we calculate your score** for the math. By default the score is the geometric mean of the two unrounded ratings, with a floor for tiny ratings and a cap when either is zero. Reduced motion skips the animations and the final hold.

Open **? → Open Dev Workbench** for the tuning tools.

  - **Scoring:** Live presets, squish metric selector, dispersion metric selector, combination formula (`Geo Mean`, `Disp / Squish`, `Weighted +`), weights, and round multipliers. All completed rounds recalculate immediately.
  - **Inspector:** Exact n-D geometric telemetry for the base triangle, guess triangle, and each individual pyramid ($h_\perp$, centroid distance, mean prompt distance, cosine similarity, per-vertex distances, and locked words).
  - **Puzzles & Words:** Curated starting trios, random common-noun triad generator, run reset, and live server-side dictionary lookup.

## Geometry Notes

- **Individual pyramids are exact in 3D:** Any 4 points in $\mathbb{R}^d$ embed isometrically in $\mathbb{R}^3$. By placing the 3 prompt words on $z = 0$ and each guess at $(x, y, h_\perp)$, every single pyramid preserves exact Euclidean distances to all 3 base vertices.
- **The guess triangle unfolds into its own plane:** Because 6 points in general position cannot preserve all 15 pairwise distances simultaneously in 3D, each round renders its 3 pyramids individually and then unfolds the 3 guess peaks into their own independent plane at exact n-D edge lengths (`guessVertices3D`).
- **Scoring always uses full n-D vectors** (256D when using the OpenAI store), never compressed 3D coordinates.

## Project Structure

```text
app/
  page.tsx                       # Main entry page
  api/
    puzzles/route.ts             # GET curated puzzles or ?random=1 triad
    vocabulary/route.ts          # GET server-side dictionary search & lexicon metadata
    evaluate-guess/route.ts      # POST single-guess validation & exact 3D pyramid geometry
    evaluate/route.ts            # POST full 3-guess round geometry & score breakdown
components/
  TuppleGame.tsx                 # Three-round game state and scoring requests
  AtlasStage.tsx                 # Projected wireframes, peak and plane animation
  AtlasControls.tsx              # Round navigation, score meters and help
  MiniPyramidCard.tsx            # Compact side-rail SVG mini-pyramids
  ScoreFeedback.tsx              # Animated counts and scoring details
  WordInputSlot.tsx              # Guess input and validation errors
  DevWorkbench.tsx               # 1/3 developer scoring, inspector, and puzzle panel
lib/
  geometry.ts                    # Exact n-D triangle & pyramid math + 3D plane projections
  scoring.ts                     # Tunable squish/dispersion scoring formulas & presets
  embeddings/
    types.ts                     # Pluggable EmbeddingStore & validation interfaces
    store.ts                     # Store factory, blocklist hook, & round validation
    binary-store.ts              # Fast in-memory reader for data/embeddings.bin
    starter-lexicon.ts           # Fallback 240-word semantic lexicon & curated puzzles
scripts/
  build-embeddings.mjs           # One-time OpenAI batch embedding & quantization script
```

## Scripts

- `npm run dev` — start the Next.js development server
- `npm run build` — production build
- `npm run start` — run production server
- `npm run lint` — run ESLint
- `npm run build:embeddings` — generate the local 116k-word OpenAI embedding store

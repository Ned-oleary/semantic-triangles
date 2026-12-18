# Semantic Triangles — Product & Visual Design Brief

> **Audience:** Product / Visual Designer  
> **Status:** Working playable prototype (Next.js + Three.js + ConceptNet Numberbatch 300D, 358k English words)  
> **Goal:** Elevate the core player experience from functional prototype to a crisp, iconic, visual-first daily word game (in the spirit of *Wordle*, *Connections*, and *Monument Valley*).

---

## 1. The Game in 30 Seconds

**Semantic Triangles** is a 3-round word game played in semantic embedding space.

- Every word is a point in high-dimensional meaning space.
- **Three prompt words** form a **base triangle** on a flat 2D plane.
- Submitting a **guess word** creates a **3D triangular pyramid** hovering above that base triangle. The closer your guess is in meaning to all three base words, the **flatter** the pyramid.
- In each round, the player submits **three unique guesses**, one at a time, balancing two opposing forces:
  1. **Squish (Flatten):** Make each of your 3 pyramids as low/flat as possible against the base triangle.
  2. **Spread (Expand):** Make your 3 guesses as distinct from *each other* as possible so they form a wide output triangle.
- **The 3-Round Carryover Twist:** Once all 3 guesses are locked in, their peaks unfold into their own triangle—and **those 3 guesses become the base triangle for the next round**. Blowing your triangle wide in Round 1 scores big on Spread, *but* hands you three far-apart words as your Round 2 base—making Round 2 much harder to squish.
- **Uniqueness rule:** All **12 words** across the game (3 starting prompts + 9 guesses) must be unique.

---

## 2. Core Design Principles

1. **Ruthless Visual Minimalism:** If something can be communicated spatially, geometrically, or through motion and color, **do not explain it with text**. No instruction paragraphs, no statistical jargon (`Top 0.4%`, `cosine 0.32`), no dev telemetry in the player viewport.
2. **Honest Geometry, Expressive Scale:** High-dimensional embeddings compress distances into a narrow raw range. Visual heights and triangle sizes should be perceptually mapped on a **fixed, consistent scale** so the difference between a brilliant play and a mediocre play is unmistakable at a glance.
3. **Instant Normative Feedback:** The player should feel within 100ms whether a guess was a bullseye, decent, or way off—through aligned **height + color + 1–2 word verdict**.
4. **Physical Continuity:** Every transition should feel like manipulating real geometric objects (pyramids rising out of a triangle, a fresh base sliding to the next slot, peaks lifting and unfolding into the next round's base).

---

## 3. Core Spatial Experience

The player viewport is centered around **one unified 3D Three.js stage**, moving seamlessly between two geometric views:

### A. The 3-Slot Left-to-Right Series (Guessing Phase)
All three guesses in a round are laid out horizontally (**Slot 1 → Slot 2 → Slot 3**) on one shared ground plane and **one fixed vertical scale**, so all three pyramids are directly comparable side-by-side.

1. **Round Start:** The active emerald **Base Triangle** (with its 3 prompt word pills) sits in **Slot 1** (left). Slots 2 and 3 appear as quiet ground pads to the right.
2. **Guess Locked In (on Enter):** No editing or undo. **Pyramid 1 rises** smoothly out of Slot 1 to its earned height, displaying the guess word + normative verdict above its peak.
3. **Base Slides Right (~1.6s later):** Pyramid 1 stays **permanently planted in Slot 1**, while a fresh copy of the emerald Base Triangle glides smoothly from **Slot 1 → Slot 2**.
4. **Repeat for Slots 2 & 3:** By Guess 3, all three pyramids stand side-by-side across the stage at identical scale.

### B. The 3D Rotate & Unfold (End-of-Round Spread Reveal)
Because 3 pyramids in high-dimensional space cannot accurately show guess-to-guess distances while overlaid on the old base plane, **the output triangle unfolds into its own independent plane**:

1. After Guess 3 holds briefly (~2s) so you can compare all three pyramids, the 3 old base planes dissolve.
2. The 3D camera executes a smooth orbital rotation as the **3 pyramid peaks lift off Slots 1, 2, and 3**, converge toward center, and connect into the **Output Triangle** at its exact shape and exaggerated spread scale.
3. A quiet top-left icon toggle lets the player flip back and forth between the **3 Pyramids** view and the **Output Triangle** view.
4. Clicking **`Round 2 →`** smoothly turns that unfolded Output Triangle emerald and slides it into **Slot 1** as Round 2's active Base Triangle.

```mermaid
flowchart LR
    A["Slot 1: Base △<br/>(Pre-guess 'best' floor visible)"] --> B["Guess 1 Locked<br/>Pyramid 1 Rises"]
    B --> C["Base △ Slides → Slot 2<br/>(Pyramid 1 stays planted)"]
    C --> D["Guess 2 Locked<br/>Pyramid 2 Rises"]
    D --> E["Base △ Slides → Slot 3<br/>(Pyramids 1 & 2 planted)"]
    E --> F["Guess 3 Locked<br/>All 3 Pyramids Side-by-Side"]
    F --> G["3D Rotate & Unfold<br/>Output △ in Own Plane"]
    G -->|"Next Round"| A
```

---

## 4. The Key Feedback Mechanic: Absolute Difficulty vs. Relative Mastery

Playtesting surfaced an essential tension that the UI must communicate **before and after** every guess:

- **Problem:** On a tight Round 1 triangle (`ocean / ship / whale`), a great guess (`submarine`) can get very close in absolute space. On a wide Round 2/3 triangle (`thriller / dismissal / static`), *no word in English* is close to all three—the **#28 best word in the entire 36,000-word dictionary (`shock`)** still sits at a mediocre *absolute* distance.
  - Grading purely **relative** to the board erases the Round 1 → Round 2 difficulty penalty (a weak guess on a wide base gets flattered as `Spot On`).
  - Grading purely **absolute** feels demoralizing when a brilliant `#28` play on a brutal board gets labeled `Okay`.

### Proposed Visual Solution: The Rising `best` Floor Line

Render **three clean horizontal landmarks** across the 3-slot 3D stage on a fixed absolute vertical scale:

| Landmark | Position | Visual Role |
|---|---|---|
| **`flat`** *(ground plane)* | Fixed `y = 0` | Ideal zero-distance floor. |
| **`best`** *(dynamic floor line)* | **Computed before Guess 1** for this round's base triangle | Subtle dashed horizontal line + faint translucent **"unreachable zone"** shaded below it. Sits low on an easy Round 1 base; **visibly rises halfway up the stage** on a hard Round 2/3 base—telegraphing round difficulty *before the player types a single letter*. |
| **`cold`** *(ceiling line)* | Fixed `y = 1.35` | Subtle dashed rose line representing an unrelated/random word. Terrible guesses hit or pierce above it. |

**How each guess reads against those landmarks:**
- **Pyramid 3D Height = Absolute Proximity** (always true to global space—so widening Round 1 visibly compresses your playable vertical space between `best` and `cold` in Round 2, and `shock` sits visibly higher than `submarine`).
- **Color + Verdict Badge = Play Quality Relative to the Board** (how close you landed to the `best` floor vs. `cold`):
  - On `[thriller, dismissal, static]`, **`shock`** lands right on top of the risen `best` floor line and earns a crisp **`Great`** badge, while **`surprise`** (#3,950) hovers near `cold` and reads **`Weak`**.
- **Scoring:** Blended **60% Absolute + 40% Board-Relative** (exact ratio tunable in Dev Workbench)—widening Round 1 still taxes Round 2 heavily (~48 pts for `shock` vs. ~98 pts for `submarine`), while hero plays on hard boards remain genuinely rewarding and salvageable.

---

## 5. Normative Visual System (7-Tier Ramp)

Both **Pyramid Quality** (Squish) and **Output Triangle Size** (Spread) share one unified, demanding **7-tier normative color ramp**, with rich visual separation in the lower tail so mediocre and bad guesses clearly separate:

| Tier (Best → Worst) | Pyramid Verdict | Output △ Verdict | Accent Color |
|---|---|---|---|
| **Tier 1** *(Top)* | `Spot On` | `Expansive` | Emerald `#10b981` |
| **Tier 2** | `Great` | `Wide` | Cyan `#22d3ee` |
| **Tier 3** | `Good` | `Good` | Lime `#84cc16` |
| **Tier 4** *(Mid)* | `Okay` | `Okay` | Amber `#f59e0b` |
| **Tier 5** | `Weak` | `Tight` | Orange `#f97316` |
| **Tier 6** | `Far` | `Cramped` | Rose `#fb7185` |
| **Tier 7** *(Bottom)* | `Way Off` | `Collapsed` | Crimson `#e11d48` |

### Output Triangle Visual Cues
- **Exaggerated 3D scale** (`0.46×` for `Collapsed` up to `1.42×` for `Expansive`) on a fixed camera distance so tight clusters look unmistakably pinched and expansive triangles look wide open.
- **Quiet dashed `typical` reference ring** on the ground plane so the player immediately sees whether their triangle shrunk inward or burst outward.
- **Centered verdict pill** inside the triangle (`Expansive`, `Okay`, `Cramped`), with each vertex pill bordered by that guess's own earned pyramid color.

---

## 6. Screen-by-Screen Player Chrome

Keep the player frame ultra-clean (currently framed at max ~920px wide on dark `#070709` / `#0b0b0e`, with a collapsible Dev Workbench tucked behind a quiet corner pill during development):

1. **Header (single minimal strip):**
   - Left: Minimal geometric triangle mark + `Semantic Triangles`
   - Center: 3 triangle progress icons (`▲ ▲ △`) — filled when complete, subtly ringed when active, clickable after Round 3 to revisit any round's 3D stage.
   - Right: Crisp monospace total score + `?` icon (opens a 3-diagram visual How-to-Play card—no walls of text).
2. **3D Stage:**
   - Top-right: 3 icon-only camera buttons (`3D Iso`, `Side Height`, `Top`). Draggable 3D orbit.
   - Top-left *(after Guess 3 only)*: 2 icon-only view toggle buttons (`3 Pyramids` / `Output △`).
3. **Round Score Strip *(shown only once a round unfolds)*:**
   - Two compact icon-driven meters side-by-side: **Squish** (downward flatten icon + bar + number) and **Spread** (outward expand icon + bar + normative verdict), plus **`+RoundScore`**.
4. **Bottom Input Dock:**
   - *Guessing:* One centered word input with a quiet `1` / `2` / `3` step badge + `→` submit button. No autocomplete dropdown (accepts 358k+ English words freely).
   - *Revealing:* Locked word pill + tier dot + verdict while the pyramid rises and the base slides.
   - *Between Rounds:* Single primary CTA (`Round 2 →` / `Round 3 →`).
   - *Game Complete:* Clickable `R1 / R2 / R3` score chips + `Share` + `Replay` + `New Triad`.

---

## 7. Open Areas for the Designer to Elevate

We have the working mechanics, math, and Three.js prototype in place. We'd love the designer's perspective and polish on:

1. **Visual Aesthetic & Theme:** Light editorial paper/ink feel (NYT Games style) vs. luminous dark obsidian/glass geometry (current prototype), or a bespoke tactile palette.
2. **Rendering the `best` Floor & Unreachable Zone:** How to make the rising `best` floor line feel atmospheric, intuitive, and unmistakable on Round 2/3 without making the 3D scene feel busy or cluttered (e.g., subtle frosted glass plane, gradient mist below `best`, or crisp architectural elevation ticks on the left margin).
3. **3D Pyramid Materials & Lighting:** Upgrading from flat translucent meshes to refined lighting, edge glow, subtle shadows on the base plane, and celebratory motion when a player hits `Spot On` vs. a sharp visual recoil on `Way Off`.
4. **Typography & 3D Label Placement:** Keeping the 3 base word pills and 3 guess peak pills legible and non-overlapping at every camera angle—especially on **mobile portrait screens**, where a horizontal 3-slot layout is tight (e.g., camera panning smoothly slot-by-slot on mobile vs. full-width on desktop).
5. **End-of-Game Summary & Share Card:** Designing a memorable, instantly recognizable Wordle-style visual share graphic (capturing the 3-round cascade of 3 pyramid heights + 3 triangle spreads without spoiling the words!).
6. **Micro-copy & Sound/Haptics:** Refining the 7-tier verdict words if punchier language fits better, and exploring subtle procedural audio cues (low resonant chord for a flat pyramid, high brittle ping for a tall miss, harmonic swell on triangle unfold).

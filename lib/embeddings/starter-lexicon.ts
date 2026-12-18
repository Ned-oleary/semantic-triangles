import type { PuzzleDefinition } from "./types";

/**
 * 32 interpretable semantic axes used to build a rich, deterministic starter
 * embedding space (48D total with a small orthogonal per-word signature).
 *
 * This gives meaningful semantic geometry out of the box while we iterate on
 * game mechanics and scoring — and can be swapped cleanly for a full corpus
 * embedding store later via EmbeddingStore.
 */
export const SEMANTIC_AXES = [
  "water",
  "fire",
  "earth",
  "air",
  "flora",
  "fauna",
  "cosmos",
  "weather",
  "travel",
  "shelter",
  "craft",
  "music",
  "story",
  "science",
  "food",
  "body",
  "emotion",
  "conflict",
  "light",
  "shadow",
  "time",
  "value",
  "play",
  "sacred",
  "scale_large",
  "living",
  "motion",
  "human_made",
  "acoustic",
  "cold",
  "abstract",
  "collective",
] as const;

export type SemanticAxis = (typeof SEMANTIC_AXES)[number];
type AxisWeights = Partial<Record<SemanticAxis, number>>;

interface RawLexiconWord {
  word: string;
  domain: string;
  weights: AxisWeights;
}

const RAW_WORDS: RawLexiconWord[] = [
  // --- Ocean, Water & Maritime ---
  { word: "ocean", domain: "water", weights: { water: 1.0, scale_large: 0.95, motion: 0.6, shadow: 0.3, weather: 0.35 } },
  { word: "sea", domain: "water", weights: { water: 0.95, scale_large: 0.85, motion: 0.55, travel: 0.35 } },
  { word: "wave", domain: "water", weights: { water: 0.9, motion: 0.9, acoustic: 0.4, weather: 0.3 } },
  { word: "tide", domain: "water", weights: { water: 0.85, cosmos: 0.45, time: 0.65, motion: 0.65 } },
  { word: "river", domain: "water", weights: { water: 0.9, earth: 0.45, motion: 0.75, travel: 0.35, flora: 0.25 } },
  { word: "lake", domain: "water", weights: { water: 0.85, earth: 0.4, light: 0.3, flora: 0.25, cold: 0.2 } },
  { word: "waterfall", domain: "water", weights: { water: 0.9, earth: 0.55, motion: 0.9, acoustic: 0.75, scale_large: 0.55 } },
  { word: "coral", domain: "water", weights: { water: 0.85, flora: 0.45, fauna: 0.5, living: 0.75, light: 0.3, earth: 0.3 } },
  { word: "reef", domain: "water", weights: { water: 0.85, earth: 0.55, fauna: 0.4, conflict: 0.2, living: 0.45 } },
  { word: "abyss", domain: "water", weights: { water: 0.65, shadow: 0.95, scale_large: 0.8, emotion: 0.35, cold: 0.45 } },
  { word: "island", domain: "water", weights: { water: 0.7, earth: 0.8, flora: 0.4, travel: 0.35, shelter: 0.3 } },
  { word: "harbor", domain: "water", weights: { water: 0.75, shelter: 0.7, travel: 0.7, human_made: 0.75, collective: 0.45 } },
  { word: "ship", domain: "water", weights: { water: 0.75, travel: 0.9, craft: 0.65, human_made: 0.85, motion: 0.6 } },
  { word: "sailor", domain: "water", weights: { water: 0.75, travel: 0.8, body: 0.5, living: 0.6, collective: 0.35 } },
  { word: "anchor", domain: "water", weights: { water: 0.7, craft: 0.7, human_made: 0.85, earth: 0.3, travel: 0.55 } },
  { word: "voyage", domain: "water", weights: { water: 0.55, travel: 0.95, time: 0.55, story: 0.45, motion: 0.65, abstract: 0.45 } },
  { word: "lighthouse", domain: "water", weights: { water: 0.65, light: 0.9, shelter: 0.7, travel: 0.6, human_made: 0.85, shadow: 0.3 } },
  { word: "compass", domain: "water", weights: { travel: 0.9, science: 0.65, craft: 0.75, human_made: 0.9, water: 0.4 } },
  { word: "whale", domain: "water", weights: { water: 0.85, fauna: 0.9, living: 0.9, scale_large: 0.95, music: 0.35, shadow: 0.25 } },
  { word: "dolphin", domain: "water", weights: { water: 0.85, fauna: 0.9, living: 0.9, play: 0.65, motion: 0.75, acoustic: 0.4 } },
  { word: "octopus", domain: "water", weights: { water: 0.85, fauna: 0.9, living: 0.85, shadow: 0.45, play: 0.3 } },
  { word: "kraken", domain: "water", weights: { water: 0.8, fauna: 0.65, story: 0.7, shadow: 0.75, conflict: 0.65, scale_large: 0.9 } },
  { word: "pearl", domain: "water", weights: { water: 0.65, value: 0.85, light: 0.6, fauna: 0.35, earth: 0.3 } },
  { word: "glacier", domain: "water", weights: { water: 0.75, cold: 0.95, earth: 0.6, scale_large: 0.9, time: 0.55 } },

  // --- Fire, Earth & Elements ---
  { word: "fire", domain: "elements", weights: { fire: 1.0, light: 0.75, motion: 0.65, conflict: 0.35, craft: 0.25 } },
  { word: "flame", domain: "elements", weights: { fire: 0.95, light: 0.8, motion: 0.7, emotion: 0.3 } },
  { word: "ember", domain: "elements", weights: { fire: 0.85, light: 0.55, shadow: 0.45, time: 0.45, earth: 0.3 } },
  { word: "ash", domain: "elements", weights: { fire: 0.7, earth: 0.6, shadow: 0.55, time: 0.45, air: 0.35 } },
  { word: "smoke", domain: "elements", weights: { fire: 0.65, air: 0.75, shadow: 0.55, motion: 0.55 } },
  { word: "steam", domain: "elements", weights: { water: 0.65, fire: 0.65, air: 0.65, motion: 0.65, craft: 0.35 } },
  { word: "volcano", domain: "elements", weights: { fire: 0.9, earth: 0.9, scale_large: 0.9, conflict: 0.45, light: 0.35, weather: 0.25 } },
  { word: "lava", domain: "elements", weights: { fire: 0.95, earth: 0.75, motion: 0.55, light: 0.5, water: 0.2 } },
  { word: "geyser", domain: "elements", weights: { water: 0.75, fire: 0.6, earth: 0.6, motion: 0.85, air: 0.3 } },
  { word: "mountain", domain: "elements", weights: { earth: 0.95, scale_large: 0.95, cold: 0.45, air: 0.4, time: 0.4 } },
  { word: "canyon", domain: "elements", weights: { earth: 0.9, water: 0.4, scale_large: 0.85, time: 0.65, shadow: 0.35 } },
  { word: "cave", domain: "elements", weights: { earth: 0.85, shadow: 0.85, shelter: 0.55, cold: 0.35, time: 0.35 } },
  { word: "desert", domain: "elements", weights: { earth: 0.85, fire: 0.65, scale_large: 0.85, light: 0.6, travel: 0.35 } },
  { word: "dune", domain: "elements", weights: { earth: 0.8, air: 0.5, fire: 0.45, motion: 0.45, scale_large: 0.5 } },
  { word: "stone", domain: "elements", weights: { earth: 0.95, craft: 0.4, time: 0.5, shelter: 0.3 } },
  { word: "crystal", domain: "elements", weights: { earth: 0.7, light: 0.85, science: 0.45, value: 0.55, cold: 0.3 } },
  { word: "diamond", domain: "elements", weights: { earth: 0.6, value: 0.95, light: 0.85, craft: 0.4 } },
  { word: "obsidian", domain: "elements", weights: { earth: 0.75, fire: 0.55, shadow: 0.85, conflict: 0.4, craft: 0.4 } },
  { word: "gold", domain: "elements", weights: { value: 0.95, earth: 0.65, light: 0.65, craft: 0.5, fire: 0.25 } },
  { word: "iron", domain: "elements", weights: { earth: 0.7, craft: 0.8, conflict: 0.5, fire: 0.4, human_made: 0.55 } },
  { word: "forge", domain: "elements", weights: { fire: 0.85, craft: 0.95, human_made: 0.8, earth: 0.45, acoustic: 0.5, conflict: 0.3 } },
  { word: "spark", domain: "elements", weights: { fire: 0.75, light: 0.8, motion: 0.65, play: 0.35, emotion: 0.35 } },

  // --- Sky, Weather & Air ---
  { word: "sky", domain: "sky", weights: { air: 0.95, light: 0.7, scale_large: 0.95, cosmos: 0.45, weather: 0.45 } },
  { word: "wind", domain: "sky", weights: { air: 0.95, weather: 0.75, motion: 0.9, acoustic: 0.45 } },
  { word: "cloud", domain: "sky", weights: { air: 0.85, water: 0.6, weather: 0.75, light: 0.4, motion: 0.4 } },
  { word: "rain", domain: "sky", weights: { water: 0.85, weather: 0.9, air: 0.55, flora: 0.35, acoustic: 0.45, emotion: 0.25 } },
  { word: "storm", domain: "sky", weights: { weather: 0.95, air: 0.7, water: 0.65, conflict: 0.55, acoustic: 0.75, shadow: 0.5, motion: 0.8 } },
  { word: "thunder", domain: "sky", weights: { weather: 0.9, acoustic: 0.95, air: 0.6, conflict: 0.45, scale_large: 0.65 } },
  { word: "lightning", domain: "sky", weights: { weather: 0.9, light: 0.95, fire: 0.55, air: 0.65, motion: 0.9, conflict: 0.4 } },
  { word: "snow", domain: "sky", weights: { cold: 0.95, water: 0.65, weather: 0.85, light: 0.65, air: 0.4 } },
  { word: "frost", domain: "sky", weights: { cold: 0.95, weather: 0.75, water: 0.5, light: 0.45, flora: 0.2 } },
  { word: "mist", domain: "sky", weights: { water: 0.65, air: 0.75, weather: 0.65, shadow: 0.55, cold: 0.35 } },
  { word: "rainbow", domain: "sky", weights: { light: 0.9, water: 0.55, weather: 0.75, air: 0.65, emotion: 0.5, play: 0.3 } },
  { word: "aurora", domain: "sky", weights: { light: 0.9, cosmos: 0.7, cold: 0.7, air: 0.65, shadow: 0.45, sacred: 0.4 } },
  { word: "horizon", domain: "sky", weights: { air: 0.6, earth: 0.55, light: 0.6, scale_large: 0.85, travel: 0.55, time: 0.35 } },
  { word: "breeze", domain: "sky", weights: { air: 0.9, weather: 0.55, motion: 0.55, flora: 0.3, emotion: 0.25 } },

  // --- Flora & Fauna ---
  { word: "forest", domain: "nature", weights: { flora: 0.95, living: 0.85, earth: 0.5, shadow: 0.45, scale_large: 0.75, shelter: 0.3 } },
  { word: "tree", domain: "nature", weights: { flora: 0.95, living: 0.85, earth: 0.5, time: 0.45, scale_large: 0.55 } },
  { word: "root", domain: "nature", weights: { flora: 0.85, earth: 0.8, living: 0.7, shadow: 0.35, time: 0.4 } },
  { word: "leaf", domain: "nature", weights: { flora: 0.95, living: 0.8, air: 0.4, light: 0.4, motion: 0.3 } },
  { word: "flower", domain: "nature", weights: { flora: 0.95, living: 0.85, light: 0.55, emotion: 0.5, food: 0.2 } },
  { word: "rose", domain: "nature", weights: { flora: 0.85, emotion: 0.75, living: 0.75, conflict: 0.3, light: 0.35 } },
  { word: "moss", domain: "nature", weights: { flora: 0.85, water: 0.5, earth: 0.65, living: 0.75, shadow: 0.4, time: 0.35 } },
  { word: "seed", domain: "nature", weights: { flora: 0.85, living: 0.8, time: 0.55, earth: 0.5, food: 0.4 } },
  { word: "garden", domain: "nature", weights: { flora: 0.9, human_made: 0.5, shelter: 0.45, living: 0.75, food: 0.35, emotion: 0.4 } },
  { word: "meadow", domain: "nature", weights: { flora: 0.85, earth: 0.55, light: 0.6, air: 0.45, living: 0.7 } },
  { word: "jungle", domain: "nature", weights: { flora: 0.9, fauna: 0.65, water: 0.55, living: 0.9, shadow: 0.45, scale_large: 0.7 } },
  { word: "wolf", domain: "nature", weights: { fauna: 0.95, living: 0.9, shadow: 0.55, cold: 0.45, collective: 0.55, conflict: 0.45, acoustic: 0.4 } },
  { word: "eagle", domain: "nature", weights: { fauna: 0.9, air: 0.85, living: 0.9, motion: 0.8, light: 0.45, scale_large: 0.4 } },
  { word: "owl", domain: "nature", weights: { fauna: 0.9, air: 0.7, shadow: 0.75, living: 0.85, story: 0.35, acoustic: 0.35 } },
  { word: "raven", domain: "nature", weights: { fauna: 0.85, air: 0.65, shadow: 0.85, story: 0.55, living: 0.8, acoustic: 0.4 } },
  { word: "fox", domain: "nature", weights: { fauna: 0.9, living: 0.9, flora: 0.45, play: 0.45, motion: 0.7, fire: 0.2 } },
  { word: "bear", domain: "nature", weights: { fauna: 0.9, living: 0.9, flora: 0.45, earth: 0.45, cold: 0.4, scale_large: 0.75 } },
  { word: "deer", domain: "nature", weights: { fauna: 0.9, living: 0.9, flora: 0.6, motion: 0.65, light: 0.3 } },
  { word: "butterfly", domain: "nature", weights: { fauna: 0.85, air: 0.75, flora: 0.55, living: 0.85, light: 0.6, motion: 0.6 } },
  { word: "bee", domain: "nature", weights: { fauna: 0.85, flora: 0.65, food: 0.55, collective: 0.75, air: 0.55, living: 0.85, craft: 0.35 } },
  { word: "spider", domain: "nature", weights: { fauna: 0.85, craft: 0.65, shadow: 0.65, living: 0.85 } },
  { word: "serpent", domain: "nature", weights: { fauna: 0.85, earth: 0.5, shadow: 0.65, story: 0.55, conflict: 0.45, living: 0.8 } },
  { word: "horse", domain: "nature", weights: { fauna: 0.85, travel: 0.8, motion: 0.85, living: 0.9, conflict: 0.3 } },
  { word: "falcon", domain: "nature", weights: { fauna: 0.9, air: 0.85, motion: 0.95, conflict: 0.4, living: 0.9 } },
  { word: "feather", domain: "nature", weights: { fauna: 0.6, air: 0.85, light: 0.45, story: 0.35, motion: 0.35 } },
  { word: "nest", domain: "nature", weights: { fauna: 0.65, shelter: 0.8, flora: 0.55, craft: 0.45, living: 0.5 } },

  // --- Cosmos, Light & Time ---
  { word: "sun", domain: "cosmos", weights: { cosmos: 0.9, fire: 0.9, light: 1.0, scale_large: 0.95, time: 0.5 } },
  { word: "moon", domain: "cosmos", weights: { cosmos: 0.95, light: 0.65, shadow: 0.65, water: 0.4, time: 0.65, sacred: 0.35 } },
  { word: "star", domain: "cosmos", weights: { cosmos: 0.95, light: 0.9, fire: 0.45, travel: 0.35, shadow: 0.4, scale_large: 0.8 } },
  { word: "planet", domain: "cosmos", weights: { cosmos: 0.95, earth: 0.55, scale_large: 0.95, science: 0.55, motion: 0.4 } },
  { word: "comet", domain: "cosmos", weights: { cosmos: 0.9, cold: 0.6, light: 0.75, motion: 0.9, fire: 0.35, time: 0.4 } },
  { word: "nebula", domain: "cosmos", weights: { cosmos: 0.95, light: 0.75, air: 0.45, scale_large: 0.95, science: 0.55, shadow: 0.4 } },
  { word: "eclipse", domain: "cosmos", weights: { cosmos: 0.9, shadow: 0.85, light: 0.6, time: 0.6, sacred: 0.45 } },
  { word: "orbit", domain: "cosmos", weights: { cosmos: 0.9, science: 0.75, motion: 0.8, time: 0.6, abstract: 0.55 } },
  { word: "gravity", domain: "cosmos", weights: { cosmos: 0.8, science: 0.9, earth: 0.5, abstract: 0.75, scale_large: 0.65 } },
  { word: "galaxy", domain: "cosmos", weights: { cosmos: 1.0, scale_large: 1.0, light: 0.65, shadow: 0.55, science: 0.55, collective: 0.5 } },
  { word: "dawn", domain: "cosmos", weights: { light: 0.9, time: 0.85, air: 0.45, emotion: 0.45, fire: 0.3 } },
  { word: "dusk", domain: "cosmos", weights: { shadow: 0.8, light: 0.45, time: 0.85, air: 0.4, emotion: 0.45 } },
  { word: "midnight", domain: "cosmos", weights: { shadow: 0.95, time: 0.9, cosmos: 0.5, emotion: 0.3 } },
  { word: "shadow", domain: "cosmos", weights: { shadow: 1.0, light: 0.45, abstract: 0.45, emotion: 0.3 } },
  { word: "prism", domain: "cosmos", weights: { light: 0.95, science: 0.75, earth: 0.35, craft: 0.55, human_made: 0.6 } },
  { word: "mirror", domain: "cosmos", weights: { light: 0.85, craft: 0.6, human_made: 0.75, abstract: 0.4, shadow: 0.35 } },
  { word: "lantern", domain: "cosmos", weights: { light: 0.9, fire: 0.65, craft: 0.65, travel: 0.55, shadow: 0.45, human_made: 0.8 } },
  { word: "candle", domain: "cosmos", weights: { light: 0.85, fire: 0.8, time: 0.45, sacred: 0.45, shadow: 0.4, human_made: 0.7 } },
  { word: "beacon", domain: "cosmos", weights: { light: 0.95, fire: 0.45, travel: 0.65, shelter: 0.45, shadow: 0.35, human_made: 0.65 } },
  { word: "clock", domain: "cosmos", weights: { time: 0.95, craft: 0.75, science: 0.55, human_made: 0.9, acoustic: 0.45 } },
  { word: "hourglass", domain: "cosmos", weights: { time: 0.95, earth: 0.4, craft: 0.65, human_made: 0.8, abstract: 0.4 } },
  { word: "calendar", domain: "cosmos", weights: { time: 0.95, cosmos: 0.45, science: 0.5, human_made: 0.75, collective: 0.45 } },
  { word: "epoch", domain: "cosmos", weights: { time: 0.95, story: 0.55, scale_large: 0.8, abstract: 0.8, earth: 0.3 } },
  { word: "eternity", domain: "cosmos", weights: { time: 0.95, abstract: 0.9, sacred: 0.65, cosmos: 0.55, scale_large: 0.85 } },
  { word: "fossil", domain: "cosmos", weights: { time: 0.85, earth: 0.85, fauna: 0.55, science: 0.65, flora: 0.35 } },
  { word: "ruin", domain: "cosmos", weights: { time: 0.8, shelter: 0.7, earth: 0.65, story: 0.55, shadow: 0.5, human_made: 0.6 } },

  // --- Architecture, Cities & Travel ---
  { word: "city", domain: "places", weights: { shelter: 0.9, collective: 0.9, human_made: 0.95, scale_large: 0.85, value: 0.45, acoustic: 0.45 } },
  { word: "village", domain: "places", weights: { shelter: 0.85, collective: 0.75, human_made: 0.75, flora: 0.35, earth: 0.35 } },
  { word: "castle", domain: "places", weights: { shelter: 0.9, conflict: 0.65, value: 0.6, story: 0.6, human_made: 0.9, earth: 0.4, scale_large: 0.7 } },
  { word: "tower", domain: "places", weights: { shelter: 0.85, scale_large: 0.75, air: 0.45, human_made: 0.9, earth: 0.35 } },
  { word: "bridge", domain: "places", weights: { shelter: 0.65, travel: 0.85, water: 0.5, craft: 0.7, human_made: 0.9 } },
  { word: "road", domain: "places", weights: { travel: 0.95, earth: 0.5, human_made: 0.75, motion: 0.6 } },
  { word: "train", domain: "places", weights: { travel: 0.9, motion: 0.85, human_made: 0.9, craft: 0.65, acoustic: 0.55, collective: 0.5 } },
  { word: "balloon", domain: "places", weights: { air: 0.85, travel: 0.7, play: 0.6, motion: 0.55, human_made: 0.75, fire: 0.25 } },
  { word: "chariot", domain: "places", weights: { travel: 0.8, conflict: 0.65, motion: 0.8, craft: 0.6, story: 0.5, human_made: 0.8 } },
  { word: "caravan", domain: "places", weights: { travel: 0.9, collective: 0.7, value: 0.55, earth: 0.4, time: 0.35 } },
  { word: "map", domain: "places", weights: { travel: 0.85, science: 0.6, story: 0.45, craft: 0.55, human_made: 0.85, abstract: 0.4 } },
  { word: "labyrinth", domain: "places", weights: { shelter: 0.65, play: 0.65, shadow: 0.65, story: 0.7, travel: 0.5, human_made: 0.75 } },
  { word: "temple", domain: "places", weights: { sacred: 0.95, shelter: 0.8, time: 0.55, earth: 0.4, human_made: 0.85, collective: 0.45 } },
  { word: "cathedral", domain: "places", weights: { sacred: 0.9, shelter: 0.85, music: 0.55, light: 0.55, scale_large: 0.85, human_made: 0.9, acoustic: 0.6 } },
  { word: "library", domain: "places", weights: { story: 0.95, shelter: 0.75, time: 0.5, science: 0.55, human_made: 0.85, collective: 0.5 } },
  { word: "market", domain: "places", weights: { value: 0.85, collective: 0.85, food: 0.6, human_made: 0.75, acoustic: 0.55, shelter: 0.4 } },
  { word: "hearth", domain: "places", weights: { fire: 0.8, shelter: 0.85, food: 0.45, emotion: 0.6, human_made: 0.65 } },
  { word: "window", domain: "places", weights: { shelter: 0.7, light: 0.8, air: 0.45, human_made: 0.85 } },
  { word: "arch", domain: "places", weights: { shelter: 0.8, craft: 0.7, earth: 0.45, human_made: 0.85 } },
  { word: "gate", domain: "places", weights: { shelter: 0.75, travel: 0.6, conflict: 0.35, human_made: 0.85, sacred: 0.25 } },

  // --- Music, Sound & Performance ---
  { word: "music", domain: "arts", weights: { music: 1.0, acoustic: 0.95, emotion: 0.75, time: 0.45, play: 0.5, abstract: 0.55 } },
  { word: "melody", domain: "arts", weights: { music: 0.95, acoustic: 0.85, emotion: 0.75, air: 0.25, abstract: 0.55 } },
  { word: "rhythm", domain: "arts", weights: { music: 0.9, time: 0.8, motion: 0.75, acoustic: 0.8, body: 0.45 } },
  { word: "harmony", domain: "arts", weights: { music: 0.9, collective: 0.7, emotion: 0.65, acoustic: 0.75, abstract: 0.65 } },
  { word: "symphony", domain: "arts", weights: { music: 0.95, collective: 0.85, acoustic: 0.9, scale_large: 0.75, emotion: 0.7 } },
  { word: "chorus", domain: "arts", weights: { music: 0.9, collective: 0.9, acoustic: 0.9, body: 0.5, sacred: 0.35 } },
  { word: "echo", domain: "arts", weights: { acoustic: 0.95, shadow: 0.5, time: 0.55, earth: 0.4, air: 0.45, abstract: 0.4 } },
  { word: "whisper", domain: "arts", weights: { acoustic: 0.75, air: 0.55, shadow: 0.6, story: 0.45, emotion: 0.5, body: 0.4 } },
  { word: "drum", domain: "arts", weights: { music: 0.9, acoustic: 0.95, craft: 0.65, conflict: 0.4, time: 0.55, human_made: 0.8 } },
  { word: "violin", domain: "arts", weights: { music: 0.95, craft: 0.75, acoustic: 0.9, emotion: 0.7, human_made: 0.85 } },
  { word: "piano", domain: "arts", weights: { music: 0.95, craft: 0.7, acoustic: 0.9, human_made: 0.9, emotion: 0.6 } },
  { word: "flute", domain: "arts", weights: { music: 0.9, air: 0.75, acoustic: 0.85, craft: 0.65, flora: 0.3, human_made: 0.75 } },
  { word: "harp", domain: "arts", weights: { music: 0.9, sacred: 0.55, acoustic: 0.85, craft: 0.65, light: 0.45, human_made: 0.75 } },
  { word: "bell", domain: "arts", weights: { acoustic: 0.95, music: 0.7, sacred: 0.6, time: 0.55, craft: 0.65, human_made: 0.85 } },
  { word: "song", domain: "arts", weights: { music: 0.95, story: 0.7, acoustic: 0.85, emotion: 0.75, body: 0.4 } },
  { word: "dance", domain: "arts", weights: { motion: 0.95, music: 0.8, body: 0.85, play: 0.7, emotion: 0.65, collective: 0.5 } },
  { word: "theater", domain: "arts", weights: { story: 0.9, collective: 0.75, shelter: 0.6, emotion: 0.7, play: 0.65, human_made: 0.75 } },
  { word: "mask", domain: "arts", weights: { story: 0.65, shadow: 0.65, craft: 0.65, play: 0.55, body: 0.4, human_made: 0.8 } },
  { word: "canvas", domain: "arts", weights: { craft: 0.8, story: 0.55, light: 0.45, human_made: 0.85, emotion: 0.45 } },
  { word: "sculpture", domain: "arts", weights: { craft: 0.85, earth: 0.6, body: 0.45, human_made: 0.9, time: 0.4 } },

  // --- Story, Language & Myth ---
  { word: "story", domain: "story", weights: { story: 1.0, time: 0.55, emotion: 0.65, collective: 0.5, abstract: 0.65 } },
  { word: "myth", domain: "story", weights: { story: 0.95, sacred: 0.8, time: 0.65, abstract: 0.7, collective: 0.55 } },
  { word: "legend", domain: "story", weights: { story: 0.95, time: 0.7, conflict: 0.45, collective: 0.55, abstract: 0.55 } },
  { word: "poem", domain: "story", weights: { story: 0.9, music: 0.65, emotion: 0.8, abstract: 0.65 } },
  { word: "book", domain: "story", weights: { story: 0.95, craft: 0.55, human_made: 0.85, time: 0.45, science: 0.35 } },
  { word: "ink", domain: "story", weights: { story: 0.8, shadow: 0.65, water: 0.45, craft: 0.65, human_made: 0.75 } },
  { word: "quill", domain: "story", weights: { story: 0.8, air: 0.55, fauna: 0.45, craft: 0.65, human_made: 0.6 } },
  { word: "riddle", domain: "story", weights: { story: 0.75, play: 0.85, shadow: 0.45, science: 0.45, abstract: 0.8 } },
  { word: "oracle", domain: "story", weights: { sacred: 0.9, time: 0.75, story: 0.75, shadow: 0.55, abstract: 0.65 } },
  { word: "phoenix", domain: "story", weights: { fire: 0.9, air: 0.7, story: 0.8, sacred: 0.65, light: 0.75, time: 0.5, fauna: 0.5 } },
  { word: "dragon", domain: "story", weights: { fire: 0.85, fauna: 0.7, air: 0.65, story: 0.85, conflict: 0.7, value: 0.5, scale_large: 0.9 } },
  { word: "ghost", domain: "story", weights: { shadow: 0.9, sacred: 0.65, time: 0.6, story: 0.7, air: 0.45, emotion: 0.5 } },
  { word: "dream", domain: "story", weights: { shadow: 0.6, emotion: 0.8, story: 0.75, sacred: 0.55, abstract: 0.85, cosmos: 0.35 } },
  { word: "memory", domain: "story", weights: { time: 0.85, emotion: 0.85, story: 0.75, abstract: 0.85, shadow: 0.35 } },
  { word: "symbol", domain: "story", weights: { story: 0.8, abstract: 0.9, sacred: 0.5, science: 0.45, human_made: 0.6 } },
  { word: "letter", domain: "story", weights: { story: 0.85, travel: 0.45, emotion: 0.55, human_made: 0.75 } },

  // --- Science, Craft & Technology ---
  { word: "atom", domain: "science", weights: { science: 1.0, cosmos: 0.55, abstract: 0.7, earth: 0.35 } },
  { word: "lens", domain: "science", weights: { science: 0.85, light: 0.85, craft: 0.75, human_made: 0.85 } },
  { word: "telescope", domain: "science", weights: { science: 0.9, cosmos: 0.9, light: 0.7, craft: 0.65, human_made: 0.9 } },
  { word: "microscope", domain: "science", weights: { science: 0.95, light: 0.65, living: 0.5, craft: 0.65, human_made: 0.9 } },
  { word: "magnet", domain: "science", weights: { science: 0.85, earth: 0.55, travel: 0.45, motion: 0.45, human_made: 0.65 } },
  { word: "battery", domain: "science", weights: { science: 0.8, fire: 0.45, light: 0.5, craft: 0.65, human_made: 0.95 } },
  { word: "circuit", domain: "science", weights: { science: 0.9, human_made: 0.95, light: 0.45, craft: 0.7, motion: 0.45 } },
  { word: "engine", domain: "science", weights: { craft: 0.85, motion: 0.9, fire: 0.55, science: 0.75, human_made: 0.95, acoustic: 0.55 } },
  { word: "gear", domain: "science", weights: { craft: 0.9, time: 0.55, motion: 0.7, science: 0.65, human_made: 0.95 } },
  { word: "pendulum", domain: "science", weights: { time: 0.85, science: 0.8, motion: 0.8, craft: 0.6, human_made: 0.75 } },
  { word: "astrolabe", domain: "science", weights: { cosmos: 0.85, travel: 0.75, science: 0.85, craft: 0.75, time: 0.55, human_made: 0.85 } },
  { word: "alchemy", domain: "science", weights: { science: 0.7, fire: 0.6, value: 0.65, sacred: 0.65, story: 0.55, abstract: 0.65 } },
  { word: "formula", domain: "science", weights: { science: 0.95, abstract: 0.85, story: 0.35, craft: 0.35 } },
  { word: "matrix", domain: "science", weights: { science: 0.9, abstract: 0.9, collective: 0.45, human_made: 0.5 } },
  { word: "vector", domain: "science", weights: { science: 0.9, motion: 0.75, travel: 0.45, abstract: 0.85 } },
  { word: "spectrum", domain: "science", weights: { light: 0.9, science: 0.85, abstract: 0.7, music: 0.3 } },
  { word: "hammer", domain: "science", weights: { craft: 0.95, human_made: 0.9, conflict: 0.45, acoustic: 0.55, earth: 0.3 } },
  { word: "loom", domain: "science", weights: { craft: 0.95, human_made: 0.85, story: 0.35, flora: 0.3, time: 0.35 } },
  { word: "thread", domain: "science", weights: { craft: 0.85, story: 0.5, human_made: 0.7, motion: 0.25 } },
  { word: "key", domain: "science", weights: { craft: 0.75, shelter: 0.6, shadow: 0.45, human_made: 0.9, value: 0.45, play: 0.35 } },
  { word: "glass", domain: "science", weights: { light: 0.8, craft: 0.8, fire: 0.45, earth: 0.45, human_made: 0.85 } },

  // --- Food & Harvest ---
  { word: "bread", domain: "food", weights: { food: 0.95, fire: 0.45, flora: 0.45, shelter: 0.45, collective: 0.45, human_made: 0.65 } },
  { word: "honey", domain: "food", weights: { food: 0.95, fauna: 0.55, flora: 0.55, light: 0.55, value: 0.45, living: 0.4 } },
  { word: "wine", domain: "food", weights: { food: 0.85, water: 0.45, flora: 0.55, time: 0.55, emotion: 0.55, collective: 0.55, sacred: 0.35 } },
  { word: "coffee", domain: "food", weights: { food: 0.9, fire: 0.5, flora: 0.45, water: 0.4, motion: 0.4, emotion: 0.35 } },
  { word: "tea", domain: "food", weights: { food: 0.85, water: 0.65, flora: 0.65, fire: 0.4, sacred: 0.35, emotion: 0.4 } },
  { word: "spice", domain: "food", weights: { food: 0.9, fire: 0.55, value: 0.65, travel: 0.55, flora: 0.5 } },
  { word: "salt", domain: "food", weights: { food: 0.8, water: 0.65, earth: 0.65, value: 0.5, science: 0.35 } },
  { word: "apple", domain: "food", weights: { food: 0.9, flora: 0.75, living: 0.55, story: 0.4, science: 0.25 } },
  { word: "harvest", domain: "food", weights: { food: 0.9, flora: 0.8, time: 0.6, collective: 0.65, earth: 0.55, value: 0.45 } },
  { word: "feast", domain: "food", weights: { food: 0.95, collective: 0.85, emotion: 0.65, play: 0.5, shelter: 0.45 } },
  { word: "kitchen", domain: "food", weights: { food: 0.9, shelter: 0.8, fire: 0.55, craft: 0.55, human_made: 0.8 } },
  { word: "orchard", domain: "food", weights: { flora: 0.9, food: 0.85, earth: 0.5, human_made: 0.4, living: 0.75 } },
  { word: "grain", domain: "food", weights: { food: 0.85, flora: 0.8, earth: 0.55, value: 0.4, collective: 0.35 } },

  // --- Human, Emotion, Society & Conflict ---
  { word: "heart", domain: "human", weights: { body: 0.95, emotion: 0.95, living: 0.9, music: 0.35, fire: 0.3 } },
  { word: "breath", domain: "human", weights: { body: 0.85, air: 0.85, living: 0.9, motion: 0.45, sacred: 0.35 } },
  { word: "hand", domain: "human", weights: { body: 0.95, craft: 0.75, living: 0.8, collective: 0.3 } },
  { word: "eye", domain: "human", weights: { body: 0.9, light: 0.75, living: 0.8, science: 0.35, shadow: 0.25 } },
  { word: "voice", domain: "human", weights: { body: 0.75, acoustic: 0.9, music: 0.65, story: 0.65, emotion: 0.6 } },
  { word: "mind", domain: "human", weights: { body: 0.65, abstract: 0.9, science: 0.65, emotion: 0.65, story: 0.5 } },
  { word: "soul", domain: "human", weights: { sacred: 0.9, emotion: 0.85, abstract: 0.85, living: 0.5, light: 0.4 } },
  { word: "love", domain: "human", weights: { emotion: 1.0, abstract: 0.75, body: 0.5, collective: 0.55, light: 0.45 } },
  { word: "grief", domain: "human", weights: { emotion: 0.95, shadow: 0.75, water: 0.35, time: 0.5, abstract: 0.7 } },
  { word: "joy", domain: "human", weights: { emotion: 0.95, light: 0.75, play: 0.7, music: 0.45, abstract: 0.65 } },
  { word: "awe", domain: "human", weights: { emotion: 0.85, sacred: 0.75, scale_large: 0.75, cosmos: 0.55, light: 0.45, abstract: 0.75 } },
  { word: "courage", domain: "human", weights: { emotion: 0.85, conflict: 0.75, fire: 0.45, abstract: 0.8, body: 0.35 } },
  { word: "peace", domain: "human", weights: { emotion: 0.75, collective: 0.7, sacred: 0.6, light: 0.55, abstract: 0.85 } },
  { word: "justice", domain: "human", weights: { collective: 0.75, abstract: 0.9, value: 0.55, conflict: 0.45, light: 0.4 } },
  { word: "freedom", domain: "human", weights: { air: 0.55, motion: 0.6, abstract: 0.9, emotion: 0.7, travel: 0.45 } },
  { word: "crown", domain: "human", weights: { value: 0.9, collective: 0.65, conflict: 0.45, craft: 0.6, human_made: 0.85, story: 0.45 } },
  { word: "coin", domain: "human", weights: { value: 0.95, craft: 0.6, human_made: 0.9, collective: 0.55, earth: 0.3 } },
  { word: "sword", domain: "human", weights: { conflict: 0.95, craft: 0.75, human_made: 0.9, fire: 0.3, story: 0.5 } },
  { word: "shield", domain: "human", weights: { conflict: 0.85, shelter: 0.7, craft: 0.75, human_made: 0.9 } },
  { word: "arrow", domain: "human", weights: { conflict: 0.8, motion: 0.9, air: 0.65, craft: 0.65, human_made: 0.8 } },
  { word: "armor", domain: "human", weights: { conflict: 0.85, shelter: 0.65, craft: 0.8, body: 0.5, human_made: 0.9 } },
  { word: "fortress", domain: "human", weights: { shelter: 0.9, conflict: 0.85, earth: 0.55, scale_large: 0.8, human_made: 0.9 } },
  { word: "banner", domain: "human", weights: { collective: 0.8, conflict: 0.6, air: 0.5, story: 0.55, human_made: 0.75 } },
  { word: "treaty", domain: "human", weights: { collective: 0.85, story: 0.65, conflict: 0.45, abstract: 0.75, value: 0.45 } },

  // --- Games, Play & Wonder ---
  { word: "chess", domain: "play", weights: { play: 0.95, conflict: 0.65, science: 0.6, craft: 0.5, abstract: 0.6, human_made: 0.8 } },
  { word: "dice", domain: "play", weights: { play: 0.95, science: 0.45, value: 0.45, human_made: 0.85, motion: 0.45 } },
  { word: "puzzle", domain: "play", weights: { play: 0.95, science: 0.65, craft: 0.55, abstract: 0.7, human_made: 0.7 } },
  { word: "kite", domain: "play", weights: { air: 0.9, play: 0.85, motion: 0.7, craft: 0.55, light: 0.45, human_made: 0.75 } },
  { word: "carnival", domain: "play", weights: { play: 0.9, collective: 0.85, music: 0.7, light: 0.7, emotion: 0.7, food: 0.4 } },
  { word: "festival", domain: "play", weights: { collective: 0.9, play: 0.8, music: 0.7, sacred: 0.5, light: 0.65, food: 0.55 } },
  { word: "firework", domain: "play", weights: { fire: 0.8, light: 0.95, air: 0.7, play: 0.8, acoustic: 0.85, collective: 0.55 } },
  { word: "origami", domain: "play", weights: { craft: 0.85, play: 0.8, air: 0.4, science: 0.45, human_made: 0.85 } },
  { word: "marble", domain: "play", weights: { earth: 0.75, craft: 0.65, play: 0.6, light: 0.5, value: 0.5 } },
  { word: "carousel", domain: "play", weights: { play: 0.9, motion: 0.75, music: 0.65, light: 0.6, human_made: 0.85, time: 0.35 } },
  { word: "talisman", domain: "play", weights: { sacred: 0.85, value: 0.6, craft: 0.65, story: 0.65, shadow: 0.4, human_made: 0.75 } },
  { word: "sanctuary", domain: "play", weights: { sacred: 0.85, shelter: 0.9, flora: 0.4, emotion: 0.55, collective: 0.4 } },
  { word: "pilgrim", domain: "play", weights: { travel: 0.85, sacred: 0.85, time: 0.45, body: 0.45, story: 0.5 } },
  { word: "monument", domain: "play", weights: { shelter: 0.6, time: 0.85, earth: 0.65, scale_large: 0.85, story: 0.65, human_made: 0.9, collective: 0.55 } },
];

const EXTRA_SIGNATURE_DIMS = 16;
export const EMBEDDING_DIMENSIONS = SEMANTIC_AXES.length + EXTRA_SIGNATURE_DIMS;

/**
 * Deterministic hash-based micro-signature across 16 orthogonal dimensions.
 * Kept small (~0.18 magnitude before unit normalization) so semantic structure
 * dominates distances while guaranteeing every distinct word is genuinely
 * distinct and non-collinear in embedding space.
 */
function buildWordVector(word: string, weights: AxisWeights): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);

  for (let i = 0; i < SEMANTIC_AXES.length; i++) {
    const axis = SEMANTIC_AXES[i];
    vec[i] = weights[axis] ?? 0;
  }

  // Deterministic PRNG seeded from word characters (FNV-1a style)
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }

  const sigScale = 0.14;
  for (let i = 0; i < EXTRA_SIGNATURE_DIMS; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const normalized = ((h >>> 0) / 4294967295) * 2 - 1;
    vec[SEMANTIC_AXES.length + i] = normalized * sigScale;
  }

  // Normalize to unit vector on the hypersphere
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < vec.length; i++) {
    vec[i] /= norm;
  }

  return vec;
}

export interface StarterLexiconEntry {
  word: string;
  domain: string;
  vector: number[];
}

export const STARTER_LEXICON: StarterLexiconEntry[] = RAW_WORDS.map((entry) => ({
  word: entry.word.toLowerCase(),
  domain: entry.domain,
  vector: buildWordVector(entry.word.toLowerCase(), entry.weights),
}));

export const CURATED_PUZZLES: PuzzleDefinition[] = [
  {
    id: "maritime",
    title: "Open Waters",
    description: "A tight maritime trio — easy to enter, tricky to expand cleanly.",
    prompts: ["ocean", "ship", "whale"],
  },
  {
    id: "elemental-clash",
    title: "Fire & Stone",
    description: "Spanning volcanic heat, high peaks, and stormy skies.",
    prompts: ["volcano", "storm", "mountain"],
  },
  {
    id: "night-stage",
    title: "Nocturne",
    description: "Where sound, moonlight, and myth intersect.",
    prompts: ["moon", "melody", "owl"],
  },
  {
    id: "makers",
    title: "The Workshop",
    description: "Precision craft meets timekeeping and optical science.",
    prompts: ["clock", "forge", "lens"],
  },
  {
    id: "wanderer",
    title: "Crossroads",
    description: "Wide-open themes of journey, shelter, and stories.",
    prompts: ["bridge", "lantern", "story"],
  },
  {
    id: "celestial-feast",
    title: "Wild Triad",
    description: "A wider starting triangle that challenges you from Round 1.",
    prompts: ["star", "forest", "symphony"],
  },
];

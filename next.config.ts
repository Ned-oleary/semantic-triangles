import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingIncludes: {
    "/api/**": ["./data/deploy/**/*"],
  },
  outputFileTracingExcludes: {
    "/api/**": [
      "./data/numberbatch.bin",
      "./data/numberbatch-vocab.tsv",
      "./data/embeddings.bin",
      "./data/vocab.tsv",
      "./data/word-rules.tsv",
      "./data/sources/**/*",
      "./data/playtest-log.jsonl",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

import { NextRequest, NextResponse } from "next/server";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";

export async function GET(request: NextRequest) {
  const modelId = parseModelId(request.nextUrl.searchParams.get("model"));
  const store = getEmbeddingStore(modelId);
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "24");
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(100, limitParam))
    : 24;

  const words = store.searchWords(q, limit);

  return NextResponse.json({
    lexicon: store.getMetadata(),
    words,
  });
}

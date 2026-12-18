import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/supabase/server";
import {
  claimAnonymousSubmissions,
  getUserBestScores,
} from "@/lib/supabase/submissions-repo";

/**
 * POST /api/auth/claim
 * Links any anonymous submissions from this browser (`anonSessionId`) to the
 * currently authenticated Supabase Auth user and returns their synced best
 * scores across all devices.
 */
export async function POST(request: NextRequest) {
  const userId = await getCurrentUserId();
  if (!userId) {
    return NextResponse.json(
      { authenticated: false, claimed: 0, bestScores: {} },
      { status: 401 }
    );
  }

  let anonSessionId: string | undefined;
  try {
    const body = (await request.json()) as { anonSessionId?: unknown };
    if (typeof body?.anonSessionId === "string" && body.anonSessionId.trim()) {
      anonSessionId = body.anonSessionId.trim();
    }
  } catch {
    // Empty body is fine (user may just want their synced cloud scores)
  }

  const claimed = anonSessionId
    ? await claimAnonymousSubmissions(userId, anonSessionId)
    : 0;
  const bestScores = await getUserBestScores(userId);

  return NextResponse.json({
    authenticated: true,
    claimed,
    bestScores,
  });
}

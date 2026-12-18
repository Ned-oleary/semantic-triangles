"use client";

import type { User } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { getAnonSessionId, mergeScores, readScores } from "@/lib/results";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Dialog } from "./Dialog";

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

function userLabel(user: User): string {
  const full =
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
    "";
  if (full.trim()) return full.trim().split(/\s+/)[0];
  if (user.email) return user.email.split("@")[0];
  return "Account";
}

export function AuthControl({ onClosed }: { onClosed?: () => void }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number>(0);
  const syncedUserId = useRef<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    const syncAccount = async (signedInUser: User | null) => {
      if (!active) return;
      setUser(signedInUser);
      setReady(true);

      if (!signedInUser) {
        syncedUserId.current = null;
        return;
      }
      if (syncedUserId.current === signedInUser.id) return;
      syncedUserId.current = signedInUser.id;

      try {
        const res = await fetch("/api/auth/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ anonSessionId: getAnonSessionId() }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          bestScores?: Record<string, number>;
        };
        if (data.bestScores) {
          const merged = mergeScores(data.bestScores);
          if (active) setSavedCount(Object.keys(merged).length);
        }
      } catch {
        // Non-fatal: local scores still work offline
      }
    };

    void supabase.auth.getUser().then(({ data }) => {
      void syncAccount(data.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        void syncAccount(session?.user ?? null);
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  if (!ready) return null;

  const handleGoogleSignIn = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const nextPath = `${window.location.pathname}${window.location.search}`;
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      },
    });
    if (authError) {
      setError(authError.message || "Couldn’t start Google sign-in.");
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    await supabase.auth.signOut();
    setBusy(false);
    setOpen(false);
    onClosed?.();
  };

  const count = Math.max(savedCount, Object.keys(readScores()).length);

  return (
    <>
      <button
        type="button"
        className="auth-link"
        onClick={() => {
          setError(null);
          setSavedCount(Object.keys(readScores()).length);
          setOpen(true);
        }}
      >
        {user ? userLabel(user) : "Sign in"}
      </button>

      {open && (
        <Dialog
          title={user ? "Account" : "Sign in"}
          onClose={() => {
            setOpen(false);
            setBusy(false);
            onClosed?.();
          }}
        >
          {user ? (
            <div className="auth-panel">
              <p className="auth-identity">
                <strong>
                  {(typeof user.user_metadata?.full_name === "string" &&
                    user.user_metadata.full_name) ||
                    userLabel(user)}
                </strong>
                {user.email && <span>{user.email}</span>}
              </p>
              <p className="auth-copy">
                {count === 0
                  ? "Your completed games will be saved to this Google account across devices."
                  : `${count} ${count === 1 ? "puzzle" : "puzzles"} saved to your account.`}
              </p>
              <div className="auth-actions">
                <button
                  type="button"
                  className="pill-other"
                  disabled={busy}
                  onClick={handleSignOut}
                >
                  {busy ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </div>
          ) : (
            <div className="auth-panel">
              <p className="auth-copy">
                Sign in with Google to save your completed games and keep your
                scores synced across devices. Any puzzles you’ve already played
                in this browser will come with you.
              </p>
              <div className="auth-actions">
                <button
                  type="button"
                  className="auth-google"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                >
                  <GoogleMark />
                  <span>{busy ? "Opening Google…" : "Continue with Google"}</span>
                </button>
              </div>
              {error && (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

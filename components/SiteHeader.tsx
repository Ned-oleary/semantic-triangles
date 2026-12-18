"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AuthControl } from "./AuthControl";
import { Rules } from "./Dialog";

/**
 * Kept deliberately quiet: a small mark, where you are in the game (if you're
 * in one), the way to the other puzzles, and help.
 */
export function SiteHeader({
  children,
  current,
  onHelpClosed,
}: {
  /** Where the player is in a game, e.g. the round and the points so far. */
  children?: ReactNode;
  current?: "puzzles";
  onHelpClosed?: () => void;
}) {
  const [help, setHelp] = useState(false);
  return (
    <header className="site-header">
      <h1>
        <Link href="/" className="site-logo" aria-label="Tupple, today’s puzzle">
          <svg viewBox="0 0 44 44" width="26" height="26" aria-hidden="true" strokeLinejoin="round">
            <path d="M2 39L22 4L42 39Z" stroke="var(--blue)" fill="var(--blue)" strokeWidth="2" />
            <path
              d="M5 40L22 4L39 40M9 40L22 4L36 40M13 40L22 4L33 40M17 40L22 4L30 40M21 40L22 4L27 40"
              fill="none"
              stroke="white"
              strokeWidth="1.1"
            />
          </svg>
        </Link>
      </h1>
      <nav className="site-nav" aria-label="Site">
        {children}
        <Link href="/puzzles" aria-current={current === "puzzles" ? "page" : undefined}>
          Puzzles
        </Link>
        <AuthControl onClosed={onHelpClosed} />
        <button type="button" className="help-link" onClick={() => setHelp(true)}>
          How to play
        </button>
      </nav>
      {help && (
        <Rules
          onClose={() => {
            setHelp(false);
            onHelpClosed?.();
          }}
        />
      )}
    </header>
  );
}

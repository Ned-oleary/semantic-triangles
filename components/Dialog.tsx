"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function Dialog({
  title,
  onClose,
  className,
  children,
}: {
  title: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={className ? `atlas-dialog ${className}` : "atlas-dialog"}
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            <path d="M4 4L16 16M16 4L4 16" />
          </svg>
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Rules({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose}>
      <div className="rule-steps">
        <div>
          <svg viewBox="0 0 96 68" aria-hidden="true">
            <path d="M10 54L46 5l40 49" strokeDasharray="2 5" stroke="var(--quiet)" />
            <path d="M10 54l36-17 40 17-28 9ZM46 37l12 26" fill="#214cee1c" stroke="var(--blue)" />
            <path d="M46 12v15m-5-5 5 5 5-5" />
          </svg>
          <p>
            <strong>Stay close to the prompts</strong>You’ll be shown three words. Type a word
            that’s close in meaning to all three of them. The closer it is, the flatter its
            pyramid will be.
          </p>
        </div>
        <div>
          <svg viewBox="0 0 96 68" aria-hidden="true">
            <circle cx="48" cy="40" r="20" strokeDasharray="2 5" stroke="var(--quiet)" />
            <path d="M8 60L48 6l40 54Z" fill="#214cee1c" stroke="var(--blue)" />
            {[8, 48, 88].map((x) => (
              <circle key={x} cx={x} cy={x === 48 ? 6 : 60} r="4" fill="var(--blue)" stroke="white" />
            ))}
          </svg>
          <p>
            <strong>Keep your words different</strong>You get three guesses each round. Try to
            pick three words that are quite different from each other, because you get more
            points when they are.
          </p>
        </div>
        <div>
          <svg viewBox="0 0 96 68" aria-hidden="true">
            <path d="M3 46l17-28 17 28Z" stroke="var(--quiet)" />
            <path d="M42 34h13m-5-5 5 5-5 5" />
            <path d="M60 46l17-28 17 28Z" fill="#214cee1c" stroke="var(--blue)" />
          </svg>
          <p>
            <strong>Three rounds</strong>The words you guess in one round are the words you’re
            given in the next one. So if they’re very different from each other, the next round
            will be harder.
          </p>
        </div>
      </div>
    </Dialog>
  );
}

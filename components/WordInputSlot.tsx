"use client";

import type { RefObject } from "react";
export function Arrow() {
  return (
    <span className="atlas-arrow" aria-hidden="true">
      <svg width="29" height="29" viewBox="0 0 24 24" fill="none">
        <path
          d="M3 12H21M13 4L21 12L13 20"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function WordInputSlot({
  inputRef,
  slotIndex,
  value,
  onChange,
  error,
  busy,hidden,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  slotIndex: number;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  busy: boolean;hidden:boolean;
}) {
  return (
    <div className="atlas-row entry" hidden={hidden} aria-busy={busy}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        readOnly={busy}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        enterKeyHint="send"
        spellCheck={false}
        aria-label={`Word ${slotIndex + 1} of 3`}
        aria-invalid={!!error}
        aria-describedby={error ? "word-error" : undefined}
        placeholder="Type a word"
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="submit"
        className="atlas-submit"
        aria-label="Enter this word"
        disabled={busy || !value.trim()}
      >
        <Arrow />
      </button>
      {error && (
        <span id="word-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

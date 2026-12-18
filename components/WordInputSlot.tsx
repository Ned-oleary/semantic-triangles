"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { ArrowIcon } from "./Pill";

/**
 * The one place a word is typed: a plain pill with the send arrow at its end,
 * and a single line under it that either says what to aim for or why the last
 * word wasn't taken.
 */
export function WordInputSlot({
  inputRef,
  slotIndex,
  value,
  onChange,
  help,
  error,
  errorLeaving,
  rejections,
  busy,
  hidden,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  slotIndex: number;
  value: string;
  onChange: (value: string) => void;
  help: ReactNode;
  error: ReactNode;
  /** The message is on its way out because the player has started typing again. */
  errorLeaving: boolean;
  /** Goes up by one each time a word is turned down, so the field shakes again. */
  rejections: number;
  busy: boolean;
  hidden: boolean;
}) {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rejections) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    field.current?.animate(
      [0, -8, 8, -5, 5, -2, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 320, easing: "ease-out" },
    );
  }, [rejections]);

  const wrong = !!error && !errorLeaving;
  return (
    <div className="word-entry" data-hidden={hidden || undefined}>
      <div className="word-field" ref={field} data-error={wrong || undefined} aria-busy={busy}>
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
          aria-invalid={wrong}
          aria-describedby={error ? "word-error" : "word-help"}
          placeholder="Type a word"
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="submit"
          className="word-send"
          aria-label="Enter this word"
          disabled={busy || !value.trim()}
        >
          <ArrowIcon />
        </button>
      </div>
      <div className="word-notes">
        <p id="word-help" className="word-help" data-off={!!error || undefined}>
          {help}
        </p>
        {error && (
          <p
            id="word-error"
            className="word-error"
            role="alert"
            data-leaving={errorLeaving || undefined}
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

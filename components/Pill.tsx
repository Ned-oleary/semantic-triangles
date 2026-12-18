import type { ReactNode } from "react";

/** The arrow that sits in the circle of a filled button and of the word field. */
export function ArrowIcon({ back = false }: { back?: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={back ? "arrow-back" : undefined}
    >
      <path
        d="M3.5 10H16.5M11 4.5L16.5 10L11 15.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ShareIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M6 14L14 6M7.5 6H14V12.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** What goes inside a filled button: its words, then an icon in a white circle. */
export function PillLabel({
  children,
  icon = <ArrowIcon />,
  iconFirst = false,
}: {
  children: ReactNode;
  icon?: ReactNode;
  iconFirst?: boolean;
}) {
  const circle = <span className="pill-circle">{icon}</span>;
  return (
    <>
      {iconFirst && circle}
      <span>{children}</span>
      {!iconFirst && circle}
    </>
  );
}

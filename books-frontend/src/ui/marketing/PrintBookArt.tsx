/**
 * Drawn stand-ins for the two print formats, shown on the pricing cards until a
 * real photograph is uploaded. They are artwork, not placeholders: no dashed box,
 * no "upload here" label, nothing a visitor could mistake for a missing image.
 * Pure inline SVG (no network), in the page's own palette: a coral softcover and
 * a navy case-bound hardcover with its board edge, cloth spine and page block.
 */
export function PrintBookArt({ kind, className }: { kind: "paperback" | "hardcover"; className?: string }) {
  const hard = kind === "hardcover";
  return (
    <svg viewBox="0 0 400 280" role="presentation" aria-hidden className={className} xmlns="http://www.w3.org/2000/svg">
      <rect width="400" height="280" fill="#f9ebe2" />
      <ellipse cx="200" cy="240" rx={hard ? 120 : 104} ry="11" fill="#6e2513" opacity="0.14" />
      {hard ? (
        <g transform="translate(200 132) rotate(-3) translate(-96 -96)">
          {/* page block, visible along the right and bottom edges */}
          <rect x="9" y="8" width="186" height="186" rx="3" fill="#f3e6d3" />
          <path d="M193 14v176M189 16v172M185 18v168" stroke="#d9c6a8" strokeWidth="1" />
          {/* case-bound cover */}
          <rect width="186" height="186" rx="4" fill="var(--color-ink-800)" />
          <rect x="0" width="16" height="186" rx="4" fill="var(--color-ink-900)" />
          <rect x="16" width="2" height="186" fill="#ffffff" opacity="0.12" />
          <rect x="30" y="20" width="140" height="36" rx="3" fill="#fbf3ec" />
          <rect x="44" y="33" width="86" height="5" rx="2.5" fill="var(--color-ink-300)" />
          <rect x="44" y="43" width="56" height="4" rx="2" fill="var(--color-ink-200)" />
          <circle cx="132" cy="112" r="21" fill="var(--color-accent-300)" />
          <path d="M16 186c34-48 70-60 110-52 24 5 44 18 60 36v16z" fill="#7f9468" />
          <path d="M16 186c46-30 88-36 130-18l40 18z" fill="#6c8157" />
        </g>
      ) : (
        <g transform="translate(200 134) rotate(-4) translate(-84 -84)">
          <rect x="3" y="4" width="168" height="168" rx="3" fill="#f3e6d3" />
          <rect width="168" height="168" rx="3" fill="var(--color-brand-500)" />
          <rect width="7" height="168" rx="3" fill="var(--color-brand-700)" opacity="0.7" />
          <rect x="22" y="18" width="126" height="34" rx="3" fill="#fbf3ec" />
          <rect x="36" y="30" width="78" height="5" rx="2.5" fill="var(--color-brand-300)" />
          <rect x="36" y="40" width="50" height="4" rx="2" fill="var(--color-brand-200)" />
          <circle cx="118" cy="98" r="19" fill="var(--color-accent-200)" />
          <path d="M7 168c30-44 62-54 98-47 22 4 40 16 54 32v15z" fill="#7f9468" />
          <path d="M7 168c42-27 80-33 118-16l36 16z" fill="#6c8157" />
        </g>
      )}
    </svg>
  );
}

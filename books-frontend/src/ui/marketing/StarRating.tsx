import { cn } from "../lib/cn";

/**
 * A whole-star rating (1–5) as five inline SVG stars. Exposed to assistive tech
 * as a single image with a plain-language label; the individual stars are
 * decorative. Renders nothing for a missing/invalid rating, so callers can pass
 * an optional value straight through.
 */
export function StarRating({
  rating,
  className,
  size = "md",
}: {
  rating?: number;
  className?: string;
  size?: "sm" | "md";
}) {
  if (typeof rating !== "number" || !Number.isFinite(rating) || rating < 1 || rating > 5) {
    return null;
  }
  const whole = Math.round(rating);
  return (
    <span
      role="img"
      aria-label={`Rated ${whole} out of 5 stars`}
      className={cn("inline-flex items-center gap-0.5 text-accent-400", className)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <svg
          key={n}
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={size === "sm" ? "size-3.5" : "size-[18px]"}
          fill={n <= whole ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinejoin="round"
          style={n <= whole ? undefined : { opacity: 0.35 }}
        >
          <path d="M12 2.8l2.78 5.64 6.22.9-4.5 4.39 1.06 6.2L12 17.01 6.44 19.93l1.06-6.2L3 9.34l6.22-.9L12 2.8z" />
        </svg>
      ))}
    </span>
  );
}

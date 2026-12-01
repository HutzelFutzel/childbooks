import type { SVGProps } from "react";

/**
 * Delicate hand-drawn botanical sprigs & storybook accents used across the
 * editorial landing page (Hero margin, Founder frames, FAQ corner).
 * Pure inline SVG so they stay razor-sharp at every screen density with 0 KB
 * network overhead.
 */
export function BotanicalSprig({
  flip = false,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
      {...props}
    >
      {/* Main curved stem */}
      <path
        d="M36 106C31 82 28 54 35 10"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Left leaves */}
      <path
        d="M32 82C19 79 12 70 15 62C22 64 30 72 32 82Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M31 54C18 50 13 40 17 32C24 35 30 44 31 54Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Right leaves */}
      <path
        d="M33 68C45 64 51 55 48 47C41 50 35 58 33 68Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M33 40C44 35 49 26 46 19C39 22 35 30 33 40Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Top bud leaf */}
      <path
        d="M35 16C31 9 33 3 38 4C41 9 39 14 35 16Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Small organic 4-point storybook star / sparkle accent. */
export function StorybookSparkle({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path
        d="M12 2.5C12.7 7.8 16.2 11.3 21.5 12C16.2 12.7 12.7 16.2 12 21.5C11.3 16.2 7.8 12.7 2.5 12C7.8 11.3 11.3 7.8 12 2.5Z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

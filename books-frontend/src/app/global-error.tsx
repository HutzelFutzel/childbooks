"use client";

/**
 * Catches a crash in the root layout itself (above where `error.tsx` sits —
 * a provider, `ClientLogInit`, anything mounted in `layout.tsx`). Next only
 * renders this when nothing else caught the error, so it must supply its own
 * `<html>`/`<body>` and cannot assume the site's CSS loaded: inline styles
 * only, no Tailwind classes, no shared UI components.
 */
import { useEffect } from "react";
import { clientLog } from "../platform/clientLogger";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    clientLog.error({
      domain: "system",
      event: "ui.root_crash",
      message: error.message || "The app shell failed to render",
      error,
      context: { digest: error.digest || undefined },
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "1rem",
          padding: "1.5rem",
          textAlign: "center",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          color: "#1a1a1a",
          background: "#fdfbf7",
        }}
      >
        <h1 style={{ fontSize: "1.25rem", fontWeight: 600, margin: 0 }}>
          Something went wrong.
        </h1>
        <p style={{ maxWidth: 420, fontSize: "0.9rem", color: "#555", margin: 0, lineHeight: 1.5 }}>
          Please reload the page. If this keeps happening, try again in a few minutes.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          style={{
            padding: "0.6rem 1.25rem",
            borderRadius: "9999px",
            border: "1px solid #ccc",
            background: "#fff",
            cursor: "pointer",
            fontSize: "0.875rem",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}

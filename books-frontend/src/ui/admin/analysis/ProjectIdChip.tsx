"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";

/**
 * A book's project id, in monospace, copied on click. Clicking never bubbles,
 * so it is safe inside clickable table rows.
 */
export function ProjectIdChip({ projectId, className = "" }: { projectId: string; className?: string }) {
  return (
    <button
      type="button"
      title="Project id — click to copy"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard.writeText(projectId).then(
          () => toast.success("Project id copied."),
          () => toast.error("Could not copy the project id."),
        );
      }}
      className={`inline-flex max-w-full items-center gap-1 font-mono text-[11px] text-ink-400 hover:text-brand-600 ${className}`}
    >
      <span className="truncate">{projectId}</span>
      <Copy className="size-3 shrink-0" />
    </button>
  );
}

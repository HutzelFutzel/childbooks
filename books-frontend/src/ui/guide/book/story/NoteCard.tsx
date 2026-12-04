import { cn } from "../../../lib/cn";

/** The rail's card: notes and changes share it, so the rail looks the same with or without a review. */
export function NoteCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-white px-3.5 py-3 shadow-[0_0_0_1px_rgba(20,22,58,0.06),0_6px_18px_-8px_rgba(20,22,58,0.14)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

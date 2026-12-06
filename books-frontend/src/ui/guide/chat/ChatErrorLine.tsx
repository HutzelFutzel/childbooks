"use client";

/**
 * Why the last thing the reader asked for didn't happen. The store keeps one
 * `error` for every chat action (a confirm, a button skill, a typed turn, a
 * start); it shows here, once, above whatever card is open, until the next
 * action clears it or the reader dismisses it.
 */
import { X } from "lucide-react";
import { motion } from "framer-motion";
import { useChatStudio } from "../../../state/chatStudio";
import { GuideCharacter } from "./GuideCharacter";
import { lineRise } from "../motion";

export function ChatErrorLine() {
  const error = useChatStudio((s) => s.error);
  const clear = useChatStudio((s) => s.clearError);
  if (!error) return null;
  return (
    <motion.div
      role="alert"
      variants={lineRise}
      initial="hidden"
      animate="show"
      className="flex w-full items-center gap-2.5 rounded-2xl bg-[linear-gradient(180deg,#fff8f8_0%,#fff1f2_100%)] py-2 pr-2.5 pl-2 text-sm leading-snug text-ink-800 ring-1 ring-inset ring-danger-200/70"
    >
      <GuideCharacter pose="oops" size="xs" className="shrink-0" />
      <p className="min-w-0 flex-1">{error}</p>
      <button
        type="button"
        onClick={clear}
        aria-label="Dismiss"
        className="shrink-0 rounded-full p-1.5 text-ink-500 transition hover:bg-danger-100/60 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </motion.div>
  );
}

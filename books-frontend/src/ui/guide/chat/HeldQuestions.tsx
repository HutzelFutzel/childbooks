"use client";

/**
 * The guide has something to ask, and is waiting because the reader is busy
 * with something else (`core/guide/questionFocus.ts`). One quiet line, never a
 * card: it says the question is there and kept, and one tap brings it up now.
 * It goes by itself once the question comes on screen.
 */
import { AnimatePresence, motion } from "framer-motion";
import { MessageCircleQuestion } from "lucide-react";
import { lineRise } from "../motion";
import { useGuideT } from "../intl";

export function HeldQuestions({ count, onShow }: { count: number; onShow: () => void }) {
  const t = useGuideT("chrome");
  return (
    <AnimatePresence initial={false}>
      {count > 0 && (
        <motion.button
          key="held"
          type="button"
          variants={lineRise}
          initial="hidden"
          animate="show"
          exit="hidden"
          onClick={onShow}
          className="group inline-flex items-center gap-2 self-start rounded-full bg-white/70 py-1.5 pr-3 pl-2 text-xs font-medium text-ink-600 shadow-soft ring-1 ring-magic-200 transition hover:bg-white hover:text-ink-900 hover:ring-magic-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-500"
        >
          <MessageCircleQuestion className="size-4 text-magic-600" aria-hidden />
          {t("heldQuestions", { count })}
          <span className="text-magic-700 underline decoration-magic-300 underline-offset-2 group-hover:decoration-magic-500">
            {t("heldShow")}
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}

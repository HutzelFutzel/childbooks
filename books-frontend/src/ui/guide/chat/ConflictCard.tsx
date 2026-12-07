"use client";

/**
 * Two devices changed the same part of the book. One plain choice; the
 * version not chosen is kept in the book's history. Saving waits until then.
 */
import { ArrowLeftRight } from "lucide-react";
import { useProjectsStore } from "../../../state/projectsStore";
import { useGuideT } from "../intl";
import { wellIn } from "../motion";
import { WellCard } from "./WellCard";
import { WellButton, WellNote } from "./wellKit";

const FIELD_NAMES: [prefix: string, name: string][] = [
  ["config.storyText", "story"],
  ["config.artStyle", "style"],
  ["config.styleReady", "style"],
  ["authoringState.styleSourceArt", "style"],
  ["authoringState.styleSourceOnly", "style"],
  ["config.storyBrief", "people"],
  ["title", "title"],
  ["screenplay", "pages"],
  ["design", "pages"],
  ["illustrations", "pictures"],
  ["anchors", "pictures"],
  ["authoringState.cover", "cover"],
];

function fieldName(path: string): string {
  return FIELD_NAMES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}.`))?.[1] ?? "settings";
}

export function ConflictCard() {
  const t = useGuideT("conflict");
  const conflict = useProjectsStore((s) => s.bookConflict);
  const settle = useProjectsStore((s) => s.settleBookConflict);
  if (!conflict) return null;
  const names = [...new Set(conflict.conflicts.map(fieldName))].map((key) => t(`fields.${key}`));
  return (
    <WellCard
      tone="attention"
      variants={wellIn}
      initial="hidden"
      animate="show"
      exit="exit"
      role="alertdialog"
      aria-label={t("title")}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-100 text-accent-700 ring-1 ring-accent-900/10">
            <ArrowLeftRight className="size-3.5" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-display text-[15px] font-semibold tracking-tight text-ink-900">{t("title")}</p>
            <WellNote>{t("body", { fields: names.join(", ") })}</WellNote>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <WellButton kind="commit" onClick={() => void settle("mine")}>
            {t("mine")}
          </WellButton>
          <WellButton kind="option" onClick={() => void settle("theirs")}>
            {t("theirs")}
          </WellButton>
        </div>
      </div>
    </WellCard>
  );
}

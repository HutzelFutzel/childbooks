"use client";

/**
 * A proposed change in the rail: what kind it is, why the guide made it, the
 * words before and after, and the decision. Decided, it folds to one quiet row
 * with Undo until the review closes.
 */
import { useRef } from "react";
import { Check, Undo2, X } from "lucide-react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE } from "../../motion";
import { KIND_COLORS, pageFont } from "./pageStyle";
import type { ChangeView } from "./reviewModel";

export function ChangeCard({
  view,
  decision,
  active,
  busy,
  floating = false,
  onDecide,
  onUndo,
  onHover,
  onActivate,
}: {
  view: ChangeView;
  decision?: StoryRevisionDecision;
  active: boolean;
  busy: boolean;
  /** Opened beside its words on a narrow page, not anchored in the rail. */
  floating?: boolean;
  onDecide: (id: string, decision: StoryRevisionDecision) => void;
  onUndo: (id: string) => void;
  onHover?: (id: string | null) => void;
  onActivate?: (id: string) => void;
}) {
  const t = useGuideT("storyEditor");
  const colors = KIND_COLORS[view.kind];
  const folded = Boolean(decision) && !floating;
  const root = useRef<HTMLElement>(null);
  // In the rail the cards arrive one after another, from the right.
  // The rail places cards with `y`, so only the fade is cleared afterwards, never the transform.
  useGSAP(
    () => {
      if (floating || prefersReducedMotion()) return;
      gsap.fromTo(
        root.current,
        { autoAlpha: 0, x: 18 },
        { autoAlpha: 1, x: 0, duration: DURATION.slow, ease: GSAP_EASE, delay: 0.1 + (view.n - 1) * 0.07, clearProps: "opacity,visibility" },
      );
    },
    { scope: root },
  );
  const reason =
    view.kind === "cf" ? t("conflictReason") : view.detached ? t("overlapReason") : view.change.reason;

  return (
    <article
      ref={root}
      data-card={view.id}
      onMouseEnter={() => onHover?.(view.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("button")) onActivate?.(view.id);
      }}
      className={cn(
        "rounded-2xl bg-white text-left transition-[box-shadow,translate] duration-200",
        !floating && "absolute inset-x-3.5 top-0 will-change-transform",
        folded ? "bg-white/70 px-3 py-2 shadow-[0_0_0_1px_rgba(20,22,58,0.05)]" : "px-3.5 py-3",
        !folded && (active ? "-translate-x-1 shadow-lifted" : "shadow-[0_0_0_1px_rgba(20,22,58,0.06),0_6px_18px_-8px_rgba(20,22,58,0.14)]"),
      )}
      style={active && !folded ? { boxShadow: `0 0 0 1.5px ${colors.solid}, 0 18px 40px -18px rgba(20,22,58,.28)` } : undefined}
    >
      <div className="flex items-center gap-2">
        <span
          className="grid size-[19px] shrink-0 place-items-center rounded-full text-[10.5px] font-semibold leading-none text-white"
          style={{ backgroundColor: folded ? "#c6c8de" : colors.solid }}
        >
          {view.n}
        </span>
        <span
          className="text-[10px] font-semibold uppercase tracking-[0.12em]"
          style={{ color: folded ? "#9195b8" : colors.solid }}
        >
          {t(`kind_${view.kind}`)}
        </span>
        <span className="flex-1" />
        {folded && (
          <>
            <span className="inline-flex items-center gap-1 text-xs text-ink-500">
              {decision === "accepted" && <Check className="size-3.5" aria-hidden />}
              {t(decision === "accepted" ? "accepted" : "rejected")}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onUndo(view.id)}
              aria-label={t("undo")}
              title={t("undo")}
              className="grid size-6 place-items-center rounded-md text-ink-500 transition hover:bg-ink-50 hover:text-ink-900 disabled:opacity-40"
            >
              <Undo2 className="size-3.5" aria-hidden />
            </button>
          </>
        )}
      </div>

      {!folded && (
        <>
          {reason && <p className="mt-2 text-[12.5px] leading-snug text-ink-600">{reason}</p>}
          <div
            className="mt-2.5 rounded-xl px-2.5 py-2 text-[13.5px] leading-normal text-ink-900"
            style={{ ...pageFont, backgroundColor: colors.tint }}
          >
            {view.kind === "add" ? (
              <span className="whitespace-pre-wrap">{view.after}</span>
            ) : view.kind === "del" ? (
              <s className="whitespace-pre-wrap decoration-[rgba(194,71,59,.6)]">{view.before}</s>
            ) : (
              <>
                <Row label={view.kind === "cf" ? t("yours") : t("was")} muted={view.kind !== "cf"}>
                  {view.before}
                </Row>
                <Row label={view.kind === "cf" ? t("guide") : t("now")}>{view.after}</Row>
              </>
            )}
          </div>
          <div className="mt-2.5 flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(view.id, "rejected")}
              className={cn(BUTTON, "bg-ink-50 text-ink-700 hover:bg-ink-100 hover:text-ink-900", decision === "rejected" && "ring-1 ring-ink-400")}
            >
              {view.kind !== "cf" && <X className="size-3.5" aria-hidden />}
              {view.kind === "cf" ? t("keepMine") : t("reject")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(view.id, "accepted")}
              className={cn(BUTTON, "bg-ink-900 text-white hover:bg-ink-700", decision === "accepted" && "ring-2 ring-emerald-400")}
            >
              {view.kind !== "cf" && <Check className="size-3.5" aria-hidden />}
              {view.kind === "cf" ? t("useGuide") : t("accept")}
            </button>
          </div>
        </>
      )}
    </article>
  );
}

const BUTTON =
  "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] font-medium transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-400";

function Row({ label, muted = false, children }: { label: string; muted?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[2.6rem_1fr] items-baseline gap-1.5 border-black/10 [&+&]:mt-1.5 [&+&]:border-t [&+&]:border-dashed [&+&]:pt-1.5">
      <span className="font-sans text-[9.5px] font-semibold uppercase tracking-[0.1em] text-ink-400">{label}</span>
      <span className={cn("whitespace-pre-wrap", muted && "text-ink-500")}>{children || "—"}</span>
    </div>
  );
}

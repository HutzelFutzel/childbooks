"use client";

/**
 * The signup survey: a small card that docks in the corner of the library.
 *
 * "After signup" can't mean the instant the account exists — that's the verify
 * screen, and asking anything there is in the way of the one thing they're trying
 * to do. So it means the first calm visit to the library after the email is
 * verified, a few seconds in, with the tab actually in front of them. The server
 * decides the rest: whether a signup survey is live, whether the account is still
 * inside its window, the cooldown and every "stop asking" rule shared with the
 * purchase survey.
 *
 * Cheap to carry on every library visit: accounts older than any signup window
 * never ask the server at all, and a "nothing to ask" answer is remembered for the
 * rest of the browser session.
 */
import { useEffect, useRef, useState } from "react";
import { MAX_SIGNUP_WINDOW_DAYS } from "../../core/config/surveys";
import { useAuthStore } from "../../state/authStore";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useLiveSurvey } from "./controller";
import { SurveyStage } from "./SurveyStage";

/** Long enough to have landed and looked around; short enough to still be here. */
const SETTLE_MS = 6000;
const CHECKED_KEY = "cb:survey:signup:none";
const SIGNUP_CONTEXT = { trigger: "signup" as const };

function accountIsYoung(created: string | undefined): boolean {
  const at = created ? Date.parse(created) : NaN;
  if (!Number.isFinite(at)) return false;
  return Date.now() - at <= MAX_SIGNUP_WINDOW_DAYS * 24 * 3_600_000;
}

function alreadyChecked(): boolean {
  try {
    return sessionStorage.getItem(CHECKED_KEY) === "1";
  } catch {
    return false;
  }
}

export function SignupSurveyDock() {
  const level = useAuthStore((s) => s.accessLevel);
  const created = useAuthStore((s) => s.user?.metadata.creationTime);
  const eligible = level === "full" && accountIsYoung(created);
  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (!eligible || ready || alreadyChecked()) return;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.visibilityState === "visible") setReady(true);
      }, SETTLE_MS);
    };
    // A hidden tab doesn't count as a visit: start the clock again when it's back.
    const onVisible = () => document.visibilityState === "visible" && arm();
    arm();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [eligible, ready]);

  const c = useLiveSurvey({
    context: SIGNUP_CONTEXT,
    ready,
    onNothingToAsk: () => {
      try {
        sessionStorage.setItem(CHECKED_KEY, "1");
      } catch {
        // Private mode: we'll just ask the server again next visit.
      }
    },
  });

  if (!c || closed) return null;
  return <Dock key={c.survey.id} c={c} onClosed={() => setClosed(true)} />;
}

function Dock({ c, onClosed }: { c: NonNullable<ReturnType<typeof useLiveSurvey>>; onClosed: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(root.current, { y: 48, opacity: 0, scale: 0.96, duration: 0.8, ease: "expo.out", delay: 0.1 });
    },
    { scope: root },
  );
  const { contextSafe } = useGSAP({ scope: root });

  const leave = contextSafe(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (prefersReducedMotion() || !root.current) return onClosed();
    gsap.to(root.current, { y: 32, opacity: 0, scale: 0.97, duration: 0.4, ease: "power2.in", onComplete: onClosed });
  });

  // A finished, skipped or opted-out card doesn't linger in the corner. Read
  // through a ref: `leave` is a fresh function every render, and depending on it
  // would restart the timer each time.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (c.phase === "gone") return leaveRef.current();
    const wait = c.thanks ? 4500 : c.phase === "skipped" ? 7000 : 0;
    if (!wait) return;
    const id = window.setTimeout(() => leaveRef.current(), wait);
    return () => window.clearTimeout(id);
  }, [c.phase, c.thanks]);

  return (
    <div
      ref={root}
      className="fixed inset-x-3 bottom-3 z-40 max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-[30px] shadow-[0_30px_80px_-20px_rgba(20,22,58,0.45)] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[420px]"
    >
      {c.phase === "gone" ? null : <SurveyStage c={c} />}
    </div>
  );
}

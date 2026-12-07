"use client";

/**
 * The state behind a survey card, separate from how it looks.
 *
 * Every design (deck, story, sparks) renders the same {@link SurveyController},
 * so the rules that matter — what counts as answered, when the card may be sent,
 * that a skip is recorded and a "don't ask again" is honoured — live once, here,
 * and a new design can't quietly break them. The admin preview drives the very
 * same designs with {@link usePreviewSurvey}, which does everything except talk
 * to the server.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  answered,
  canSubmit,
  emptyAnswer,
  validateAnswers,
  type Survey,
  type SurveyAnswer,
  type SurveyPresentation,
} from "../../core/config/surveys";
import { previewOffers } from "../../platform/offers";
import {
  dismissSurvey,
  fetchSurvey,
  setSurveyOptOut,
  submitSurvey,
  type SurveyContext,
} from "../../platform/surveys";
import { useSurveyLocale } from "./copy";

export type SurveyPhase = "asking" | "skipped" | "gone";

export interface SurveyController {
  survey: Survey;
  /** The resolved design. Never `rotate`. */
  presentation: SurveyPresentation;
  askNumber: number;
  /** A campaign's promise for answering ("Get 20 Sparks"), or null. */
  reward: string | null;
  answers: SurveyAnswer[];
  answerFor: (questionId: string) => SurveyAnswer;
  setAnswer: (answer: SurveyAnswer) => void;
  isAnswered: (questionId: string) => boolean;
  /** How many of the card's questions have something in them. */
  answeredCount: number;
  errors: Record<string, string>;
  canSend: boolean;
  busy: boolean;
  /** Set once the answers are in: the line to show in place of the questions. */
  thanks: string | null;
  phase: SurveyPhase;
  skip: () => void;
  neverAgain: () => void;
  send: () => Promise<void>;
  /** Whether "don't ask again" may be offered on the card itself (repeat asks). */
  offerNeverAgain: boolean;
}

function asPresentation(survey: Survey): SurveyPresentation {
  // The server resolves `rotate` before handing a survey over; a stray one (an old
  // cached response) falls back to the deck rather than rendering nothing.
  return survey.presentation === "rotate" ? "deck" : survey.presentation;
}

/** Answers, validation and derived counts — shared by live cards and previews. */
function useAnswers(survey: Survey | null) {
  const [answers, setAnswers] = useState<SurveyAnswer[]>([]);
  useEffect(() => setAnswers([]), [survey?.id]);

  const setAnswer = useCallback(
    (next: SurveyAnswer) =>
      setAnswers((prev) => [...prev.filter((a) => a.questionId !== next.questionId), next]),
    [],
  );
  const answerFor = useCallback(
    (id: string) => answers.find((a) => a.questionId === id) ?? emptyAnswer(id),
    [answers],
  );
  const derived = useMemo(() => {
    if (!survey) return { errors: {}, canSend: false, answeredCount: 0 };
    return {
      errors: validateAnswers(survey, answers).errors,
      canSend: canSubmit(survey, answers),
      answeredCount: survey.questions.filter((q) =>
        answered(answers.find((a) => a.questionId === q.id)),
      ).length,
    };
  }, [survey, answers]);

  return {
    answers,
    setAnswer,
    answerFor,
    isAnswered: (id: string) => answered(answers.find((a) => a.questionId === id)),
    ...derived,
  };
}

/**
 * A live card: asks the server what to ask, records skips and opt-outs, submits.
 *
 * `ready` gates the fetch, because fetching IS asking — the server records the
 * ask, and that record is what makes the response rate honest. Pass true only
 * when the card is about to be on screen.
 */
export function useLiveSurvey({
  context,
  ready,
  onNothingToAsk,
}: {
  context: SurveyContext;
  ready: boolean;
  /** Called when the server had nothing for this person — lets a host stop asking. */
  onNothingToAsk?: () => void;
}): SurveyController | null {
  // The question text comes back in this language; ids and options never change
  // with it, so answers in every language count together.
  const locale = useSurveyLocale();
  context = { ...context, locale };
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [askNumber, setAskNumber] = useState(1);
  const [thanks, setThanks] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<SurveyPhase>("asking");
  const [reward, setReward] = useState<string | null>(null);
  const state = useAnswers(survey);

  const onNothingRef = useRef(onNothingToAsk);
  onNothingRef.current = onNothingToAsk;

  // Stable identity for the effect: the caller rebuilds `context` every render.
  const contextKey = JSON.stringify(context);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void fetchSurvey(JSON.parse(contextKey) as SurveyContext).then((next) => {
      if (cancelled) return;
      const asked = (JSON.parse(contextKey) as SurveyContext).trigger ?? "purchase";
      // A survey for a different moment is never shown here. Guards the window
      // where an older backend ignores `?trigger=` and answers as if for a purchase.
      if (!next || (next.survey.trigger ?? "purchase") !== asked) {
        onNothingRef.current?.();
        return;
      }
      setSurvey(next.survey);
      setAskNumber(next.askNumber);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, contextKey]);

  useEffect(() => {
    if (!survey) return;
    let cancelled = false;
    // Asked through the campaign engine's own preview, so the promise on the card
    // is produced by the code that will actually pay. Empty in the normal case.
    void previewOffers({ trigger: "survey_completed", surveyId: survey.id }).then((previews) => {
      if (!cancelled && previews.length > 0) setReward(previews[0].message);
    });
    return () => {
      cancelled = true;
    };
  }, [survey]);

  if (!survey) return null;

  return {
    survey,
    presentation: asPresentation(survey),
    askNumber,
    reward,
    ...state,
    busy,
    thanks,
    phase,
    offerNeverAgain: askNumber > 1,
    skip: () => {
      setPhase("skipped");
      dismissSurvey(survey.id, context.paymentId);
    },
    neverAgain: () => {
      // Optimistic: the customer would rather the card were gone now than see an
      // error about a questionnaire. A lost write costs one more card at worst —
      // a run of dismissals stops the asking anyway.
      setPhase("gone");
      void setSurveyOptOut({ optOut: true, surveyId: survey.id, paymentId: context.paymentId });
    },
    send: async () => {
      setBusy(true);
      // Only answers actually given are sent; blanks are dropped by the validator
      // rather than stored as "no opinion", which would be a lie in a report.
      const cleaned = validateAnswers(survey, state.answers).answers;
      const message = await submitSurvey({ surveyId: survey.id, answers: cleaned, context });
      setBusy(false);
      setThanks(message);
    },
  };
}

/**
 * The admin's preview: the real designs, the real validator, no server. Sending
 * shows the survey's own thank-you line; skipping can be undone with `reset`.
 */
export function usePreviewSurvey(
  survey: Survey,
  presentation: SurveyPresentation,
  opts: { reward?: string | null; askNumber?: number } = {},
): SurveyController & { reset: () => void } {
  const [thanks, setThanks] = useState<string | null>(null);
  const [phase, setPhase] = useState<SurveyPhase>("asking");
  const [busy, setBusy] = useState(false);
  const state = useAnswers(survey);
  const askNumber = opts.askNumber ?? 1;

  return {
    survey,
    presentation,
    askNumber,
    reward: opts.reward ?? null,
    ...state,
    busy,
    thanks,
    phase,
    offerNeverAgain: askNumber > 1,
    skip: () => setPhase("skipped"),
    neverAgain: () => setPhase("gone"),
    send: async () => {
      setBusy(true);
      await new Promise((r) => setTimeout(r, 450));
      setBusy(false);
      setThanks(survey.thanks || "Thank you.");
    },
    reset: () => {
      setThanks(null);
      setPhase("asking");
      for (const q of survey.questions) state.setAnswer(emptyAnswer(q.id));
    },
  };
}

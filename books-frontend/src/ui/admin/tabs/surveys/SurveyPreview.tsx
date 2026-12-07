"use client";

/**
 * The survey exactly as a customer would meet it — the real designs, the real
 * validator, the real animations — on a stand-in for the screen it lives on.
 *
 * Driven by `usePreviewSurvey`, which never talks to the server: nothing here is
 * recorded as an ask, and sending shows the survey's own thank-you. "Later ask"
 * shows what a repeat customer sees once the ask-once questions have dropped out,
 * and "With a reward" what the card looks like when a campaign pays for answers.
 */
import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  SURVEY_PRESENTATIONS,
  SURVEY_PRESENTATION_LABELS,
  SURVEY_TRANSLATION_LOCALES,
  localizeSurvey,
  prepareSurvey,
  type Survey,
  type SurveyPresentation,
} from "../../../../core/config/surveys";
import { Button } from "../../../components/Button";
import { cn } from "../../../lib/cn";
import { usePreviewSurvey } from "../../../surveys/controller";
import { SurveyStage } from "../../../surveys/SurveyStage";
import { Section } from "../products/parts";
import { localeName } from "./TranslationsSection";

const SAMPLE_REWARD = "Get 20 Sparks";

export function SurveyPreview({ survey }: { survey: Survey }) {
  const [design, setDesign] = useState<SurveyPresentation>(
    survey.presentation === "rotate" ? "deck" : survey.presentation,
  );
  const [later, setLater] = useState(false);
  const [reward, setReward] = useState(false);
  const [locale, setLocale] = useState("en");
  const [run, setRun] = useState(0);

  // Follow the editor when the survey's own design changes.
  const [lastSetting, setLastSetting] = useState(survey.presentation);
  if (lastSetting !== survey.presentation) {
    setLastSetting(survey.presentation);
    if (survey.presentation !== "rotate") setDesign(survey.presentation);
  }

  const shown = useMemo(() => {
    // A later ask: every ask-once question counts as answered already.
    const prepared = prepareSurvey(
      survey,
      later ? 2 : 1,
      later ? survey.questions.filter((q) => q.askOnce).map((q) => q.id) : [],
    );
    // Exactly what the server would send a customer reading this language.
    return { ...localizeSurvey(prepared, locale), presentation: design };
  }, [survey, later, design, locale]);

  const replay = () => setRun((n) => n + 1);
  const canRepeat = survey.trigger === "purchase" && survey.maxAsks > 1;

  return (
    <Section
      title="Preview"
      hint="The real card, animations and all. Nothing here is recorded or sent."
      action={
        <Button type="button" size="sm" variant="ghost" onClick={replay}>
          <RotateCcw className="size-3.5" /> Replay
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Design" className="inline-flex rounded-lg bg-ink-50 p-0.5 ring-1 ring-ink-100 ring-inset">
          {SURVEY_PRESENTATIONS.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={design === p}
              onClick={() => {
                setDesign(p);
                replay();
              }}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition",
                design === p ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800",
              )}
            >
              {SURVEY_PRESENTATION_LABELS[p]}
              {survey.presentation === p && <span className="ml-1 text-brand-500">•</span>}
            </button>
          ))}
        </div>
        {canRepeat && (
          <Toggle checked={later} onChange={(v) => { setLater(v); replay(); }} label="Later ask" />
        )}
        <Toggle checked={reward} onChange={(v) => { setReward(v); replay(); }} label="With a reward" />
        {SURVEY_TRANSLATION_LOCALES.length > 0 && (
          <div role="tablist" aria-label="Language" className="inline-flex rounded-lg bg-ink-50 p-0.5 ring-1 ring-ink-100 ring-inset">
            {["en", ...SURVEY_TRANSLATION_LOCALES].map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={locale === l}
                onClick={() => {
                  setLocale(l);
                  replay();
                }}
                className={cn(
                  "rounded-md px-2 py-1 text-xs font-medium uppercase transition",
                  locale === l ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800",
                )}
                title={localeName(l)}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </div>

      {shown.questions.length === 0 ? (
        <p className="rounded-xl bg-ink-50/60 px-4 py-6 text-center text-xs text-ink-400">
          {survey.questions.length === 0
            ? "Add a question to see the card."
            : "Nothing left to ask on a later ask — every question is ask-once."}
        </p>
      ) : survey.trigger === "signup" ? (
        <LibraryFrame>
          <PreviewCard key={`${run}-${design}-${locale}`} survey={shown} design={design} reward={reward} askNumber={later ? 2 : 1} locale={locale} />
        </LibraryFrame>
      ) : (
        <ConfirmationFrame>
          <PreviewCard key={`${run}-${design}-${locale}`} survey={shown} design={design} reward={reward} askNumber={later ? 2 : 1} locale={locale} />
        </ConfirmationFrame>
      )}
    </Section>
  );
}

function PreviewCard({
  survey,
  design,
  reward,
  askNumber,
  locale,
}: {
  survey: Survey;
  design: SurveyPresentation;
  reward: boolean;
  askNumber: number;
  locale: string;
}) {
  const c = usePreviewSurvey(survey, design, { reward: reward ? SAMPLE_REWARD : null, askNumber });
  if (c.phase === "gone") {
    return (
      <p className="rounded-2xl bg-ink-50 px-4 py-3 text-center text-xs text-ink-400">
        Opted out — this customer won&apos;t be asked again.{" "}
        <button type="button" className="font-medium text-brand-600 underline" onClick={c.reset}>
          Reset
        </button>
      </p>
    );
  }
  return <SurveyStage c={c} locale={locale} />;
}

/** A sketch of the order confirmation the purchase card sits under. */
function ConfirmationFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-canvas p-4 ring-1 ring-ink-100 sm:p-6">
      <div className="mx-auto max-w-xl">
        <div aria-hidden className="flex items-center gap-3">
          <span className="size-10 rounded-full bg-success-100" />
          <div className="space-y-1.5">
            <span className="block h-3 w-40 rounded-full bg-ink-200" />
            <span className="block h-2 w-56 rounded-full bg-ink-100" />
          </div>
        </div>
        <div aria-hidden className="mt-4 h-16 rounded-xl bg-white ring-1 ring-ink-100" />
        {children}
      </div>
    </div>
  );
}

/** A sketch of the library the signup card docks into. */
function LibraryFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative h-[600px] overflow-hidden rounded-2xl bg-canvas p-4 ring-1 ring-ink-100 sm:p-6">
      <div aria-hidden>
        <span className="block h-6 w-44 rounded-full bg-ink-200" />
        <span className="mt-2 block h-2.5 w-64 rounded-full bg-ink-100" />
        <div className="mt-6 grid grid-cols-3 gap-4 sm:grid-cols-4">
          {[...Array(8)].map((_, i) => (
            <span key={i} className="aspect-[3/4] rounded-lg bg-white ring-1 ring-ink-100" />
          ))}
        </div>
      </div>
      <div className="absolute inset-x-3 bottom-3 max-h-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-[30px] shadow-[0_30px_80px_-20px_rgba(20,22,58,0.45)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[400px] sm:max-h-[calc(100%-2.5rem)]">
        {children}
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition",
        checked ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-ink-500 ring-ink-100 hover:text-ink-800",
      )}
    >
      <span className={cn("size-2 rounded-full", checked ? "bg-brand-500" : "bg-ink-200")} />
      {label}
    </button>
  );
}

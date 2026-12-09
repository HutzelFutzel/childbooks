"use client";

/**
 * The survey exactly as a customer would meet it — the real designs, the real
 * validator, the real animations — on a stand-in for the screen it lives on.
 *
 * Driven by `usePreviewSurvey`, which never talks to the server: nothing here is
 * recorded as an ask, and sending shows the survey's own thank-you. "Later ask"
 * shows what a repeat customer sees once the ask-once questions have dropped out,
 * and "With a reward" what the card looks like when a campaign pays for answers.
 *
 * Headed "Customer sees" so it can't be mistaken for part of the form; the
 * editor keeps it beside the fields on wide screens.
 */
import { useId, useMemo, useState } from "react";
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
  const headingId = useId();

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
    <section aria-labelledby={`${headingId}`} className="space-y-3 rounded-3xl border border-ink-100 bg-white p-4 shadow-2xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={headingId} className="text-sm font-semibold text-ink-900">
            Customer sees
          </h3>
          <p className="text-xs text-ink-500">The real card, animations and all. Nothing here is recorded or sent.</p>
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={replay}
          leftIcon={<RotateCcw aria-hidden className="size-3.5" />}
        >
          Replay
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Design">
          {SURVEY_PRESENTATIONS.map((p) => (
            <SegmentButton
              key={p}
              selected={design === p}
              onClick={() => {
                setDesign(p);
                replay();
              }}
            >
              {SURVEY_PRESENTATION_LABELS[p]}
              {survey.presentation === p && (
                <>
                  <span aria-hidden className="ml-1 text-brand-500">•</span>
                  <span className="sr-only"> (this survey&apos;s design)</span>
                </>
              )}
            </SegmentButton>
          ))}
        </Segmented>
        {SURVEY_TRANSLATION_LOCALES.length > 0 && (
          <Segmented label="Language">
            {["en", ...SURVEY_TRANSLATION_LOCALES].map((l) => (
              <SegmentButton
                key={l}
                selected={locale === l}
                title={localeName(l)}
                onClick={() => {
                  setLocale(l);
                  replay();
                }}
              >
                <span className="uppercase">{l}</span>
              </SegmentButton>
            ))}
          </Segmented>
        )}
        {canRepeat && (
          <PreviewSwitch checked={later} onChange={(v) => { setLater(v); replay(); }} label="Later ask" />
        )}
        <PreviewSwitch checked={reward} onChange={(v) => { setReward(v); replay(); }} label="With a reward" />
      </div>

      {shown.questions.length === 0 ? (
        <p className="rounded-2xl bg-ink-50 px-4 py-6 text-center text-sm text-ink-500">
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
    </section>
  );
}

/** A small segmented control for the preview's own switches (not saved). */
function Segmented({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex flex-wrap rounded-xl bg-ink-100/80 p-1 ring-1 ring-inset ring-ink-200/60"
    >
      {children}
    </div>
  );
}

function SegmentButton({
  selected,
  onClick,
  title,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      title={title}
      onClick={onClick}
      className={cn(
        "rounded-xl px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-400 pointer-coarse:min-h-11",
        selected ? "bg-white text-ink-900 shadow-2xs" : "text-ink-600 hover:text-ink-900",
      )}
    >
      {children}
    </button>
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
      <div className="absolute inset-x-3 bottom-3 max-h-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-3xl shadow-[0_30px_80px_-20px_rgba(20,22,58,0.45)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[400px] sm:max-h-[calc(100%-2.5rem)]">
        {children}
      </div>
    </div>
  );
}

/** A preview-only on/off chip ("Later ask", "With a reward"); not a saved setting. */
function PreviewSwitch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition-colors",
        "focus-visible:outline-2 focus-visible:outline-brand-400 pointer-coarse:min-h-11",
        checked ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-ink-600 ring-ink-200 hover:text-ink-900",
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", checked ? "bg-brand-500" : "bg-ink-300")} />
      {label}
    </button>
  );
}

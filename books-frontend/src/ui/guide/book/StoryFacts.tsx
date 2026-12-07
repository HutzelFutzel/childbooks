"use client";

/**
 * What the story says about its people, beside what the cast says.
 *
 * A name or an age is one fact kept in two places, and the reader may change
 * either one. Two things are offered here, both one tap and never automatic:
 *
 * - A name marked in the story can be renamed everywhere: the cast, the story,
 *   the page plan and the title follow (`renameCastMember`).
 * - An age the story states plainly that the cast does not have: set the person
 *   to the story's age, or revise the story to the cast's. The ages are read
 *   only where they are unambiguous (`ageMismatches`); a birthday during the
 *   story is not an age to copy.
 *
 * Each fact is a note card in the story editor's rail, the same card the rest
 * of the rail uses.
 */
import { useMemo, useState } from "react";
import { UserPen, X } from "lucide-react";
import { ageMismatches, ageRevisionInstruction, type AgeMismatch, type AgeValue } from "../../../core/guide/ageSync";
import { foldName } from "../../../core/guide/agent/resolve";
import { briefOf, namedCast } from "../../../core/story/brief";
import type { Project } from "../../../core/types";
import type { StoryMark } from "../../../core/story/storyMark";
import { renameCastMember, reviseStoryFor, updateCastMember } from "../bookActions";
import { useGuideT } from "../intl";
import { NoteCard } from "./story/NoteCard";

const CHIP =
  "inline-flex h-8 flex-1 items-center justify-center rounded-[10px] bg-ink-50 px-2.5 text-[12.5px] font-medium text-ink-700 transition hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-magic-500 disabled:opacity-50";

export function StoryFacts({ project, mark }: { project: Project; mark: StoryMark | null }) {
  const cast = briefOf(project.config).cast;
  const storyText = project.config.storyText;
  const mismatches = useMemo(() => ageMismatches(project), [storyText, cast]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const markedName = mark?.text.trim() ?? "";
  const marked = markedName
    ? namedCast(briefOf(project.config)).find((member) => foldName(member.name) === foldName(markedName))
    : undefined;
  const shown = mismatches.filter((mismatch) => !dismissed.has(ageKey(mismatch)));
  if (!marked && shown.length === 0) return null;
  return (
    <>
      {marked && <RenameMarked key={marked.id} id={marked.id} name={marked.name.trim()} />}
      {shown.map((mismatch) => (
        <AgeMismatchNote
          key={ageKey(mismatch)}
          mismatch={mismatch}
          onDismiss={() => setDismissed((current) => new Set(current).add(ageKey(mismatch)))}
        />
      ))}
    </>
  );
}

function ageKey(mismatch: AgeMismatch): string {
  return `${mismatch.castId}:${JSON.stringify(mismatch.story)}:${JSON.stringify(mismatch.cast ?? null)}`;
}

function RenameMarked({ id, name }: { id: string; name: string }) {
  const t = useGuideT("chrome");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<"taken" | "busy" | null>(null);
  const [working, setWorking] = useState(false);
  const submit = async () => {
    if (!value.trim() || working) return;
    setWorking(true);
    setProblem(null);
    const outcome = await renameCastMember(id, value);
    setWorking(false);
    if (outcome.ok) return;
    if (outcome.reason === "taken" || outcome.reason === "busy") setProblem(outcome.reason);
  };
  return (
    <NoteCard>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={`rename-${id}`} className="flex items-center gap-2 text-[13px] font-semibold text-ink-900">
          <UserPen className="size-3.5 shrink-0 text-ink-500" aria-hidden />
          {t("renameEverywhere", { name })}
        </label>
        <div className="mt-2.5 flex gap-1.5">
          <input
            id={`rename-${id}`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={t("renamePlaceholder")}
            maxLength={60}
            className="h-8 min-w-0 flex-1 rounded-[10px] bg-white px-2.5 text-[13px] text-ink-900 ring-1 ring-ink-200 placeholder:text-ink-300 focus:outline-none focus:ring-2 focus:ring-magic-300"
          />
          <button
            type="submit"
            disabled={!value.trim() || working}
            className="h-8 shrink-0 rounded-[10px] bg-ink-900 px-3 text-[12.5px] font-medium text-white transition hover:bg-ink-700 disabled:opacity-45"
          >
            {t("renameAction")}
          </button>
        </div>
        {problem && (
          <p role="alert" className="mt-2 text-xs text-accent-700">
            {t(problem === "busy" ? "renameBusy" : "renameTaken")}
          </p>
        )}
      </form>
    </NoteCard>
  );
}

function useAgeLabel() {
  const t = useGuideT("chrome");
  return (age: AgeValue) =>
    age.ageMonths !== undefined && age.age === undefined
      ? t("ageMonthsValue", { n: age.ageMonths })
      : t("ageYearsValue", { n: age.age ?? 0 });
}

function AgeMismatchNote({ mismatch, onDismiss }: { mismatch: AgeMismatch; onDismiss: () => void }) {
  const t = useGuideT("chrome");
  const label = useAgeLabel();
  const [working, setWorking] = useState(false);
  const { name, story, cast } = mismatch;
  return (
    <NoteCard>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink-700">
          {cast
            ? t("ageStoryDiffers", { name, story: label(story), cast: label(cast) })
            : t("ageStoryStates", { name, story: label(story) })}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("ageKeepBoth")}
          title={t("ageKeepBoth")}
          className="-mr-1 -mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-ink-400 transition hover:bg-ink-50 hover:text-ink-800"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={working}
          onClick={() => {
            setWorking(true);
            void updateCastMember(mismatch.castId, { age: story.age, ageMonths: story.ageMonths }).finally(() => setWorking(false));
          }}
          className={CHIP}
        >
          {t("ageUseStory", { name, story: label(story) })}
        </button>
        {cast && (
          <button
            type="button"
            disabled={working}
            onClick={() => {
              setWorking(true);
              void reviseStoryFor(ageRevisionInstruction(name, cast)).finally(() => setWorking(false));
            }}
            className={CHIP}
          >
            {t("ageUseCast", { cast: label(cast) })}
          </button>
        )}
      </div>
    </NoteCard>
  );
}

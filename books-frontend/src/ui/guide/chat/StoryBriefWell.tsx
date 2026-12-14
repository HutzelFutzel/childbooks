"use client";

/**
 * The story card: optional details before the first draft, and "Write the
 * story". It is tap-only: toggles and choice trays stay right on the card, and
 * anything in the parent's own words is typed in the chat composer below, which
 * is the one place to type. The card never has an input of its own.
 */
import { LanguageChips } from "../book/languages/LanguageChips";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Lightbulb, Moon, RefreshCw, X } from "lucide-react";
import { resolveStoryCraft } from "../../../core/config/storyCraft";
import { offeredDetails } from "../../../core/guide/briefPolicy";
import {
  STORY_DETAILS,
  cleanDetailValue,
  filledDetails,
  type StoryDetailId,
} from "../../../core/guide/storyDetails";
import { briefOf } from "../../../core/story/brief";
import type { Project, StoryPremise } from "../../../core/types";
import { cleanAccountRules } from "../../../core/story/accountRules";
import { parseHouseRules } from "../../../core/story/wordCraft";
import { saveWritingRules } from "../../../platform/writingRules";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAuthStore } from "../../../state/authStore";
import { useProfileStore } from "../../../state/profileStore";
import { useChatStudio } from "../../../state/chatStudio";
import { ideasSignature, useStoryPremises } from "../../../state/storyPremises";
import { cn } from "../../lib/cn";
import { WellButton, WellHint, WellLabel, WellLink, WellNote, WellTile, WellTileGroup } from "./wellKit";
import { useGuideLabel, useGuideT } from "../intl";

export function StoryBriefWell({
  project,
  focus,
  onDefault,
}: {
  project: Project;
  focus: StoryDetailId | null;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("brief");
  const label = useGuideLabel();
  const config = useAppConfigStore((s) => s.guide.brief);
  const storyCraft = useAppConfigStore((s) => s.storyCraft);
  const setDetail = useChatStudio((s) => s.setStoryDetail);
  const startStory = useChatStudio((s) => s.startStory);
  const [open, setOpen] = useState<StoryDetailId | null>(() =>
    focus && STORY_DETAILS[focus].kind !== "text" && STORY_DETAILS[focus].kind !== "toggle" ? focus : null,
  );
  useEffect(() => {
    setOpen(
      focus && STORY_DETAILS[focus].kind !== "text" && STORY_DETAILS[focus].kind !== "toggle" ? focus : null,
    );
  }, [focus]);

  const craft = useMemo(
    () => resolveStoryCraft(project.config.ageRangeId, storyCraft),
    [project.config.ageRangeId, storyCraft],
  );
  const brief = briefOf(project.config);
  const chosen = filledDetails(brief);
  const allOffered = offeredDetails(config);
  // Toggles get their own dedicated switch row; choice pills (with dropdown trays) sit in the pill grid.
  const toggleOffered = allOffered.filter((id) => STORY_DETAILS[id].kind === "toggle");
  const choiceOffered = allOffered.filter((id) => {
    const kind = STORY_DETAILS[id].kind;
    if (kind === "text" || kind === "toggle") return false;
    return !chosen.includes(id);
  });
  // Text-only details ("Favorite things", "Anything else", "Leave out"…) are
  // explained as a single quiet hint pointing to the chat composer below,
  // instead of spawning separate mini-inputs.
  const textOffered = allOffered.filter((id) => STORY_DETAILS[id].kind === "text" && !chosen.includes(id));
  const chosenNonToggle = chosen.filter((id) => STORY_DETAILS[id].kind !== "toggle");

  const optionLabel = (id: StoryDetailId, optionId: string): string => {
    const key = `options.${id}.${optionId}`;
    if (t.has(key)) return t(key);
    return STORY_DETAILS[id].options(craft).find((option) => option.id === optionId)?.label ?? optionId;
  };
  const valueText = (id: StoryDetailId): string => {
    const value = cleanDetailValue(STORY_DETAILS[id].read(brief));
    if (!value || STORY_DETAILS[id].kind === "toggle") return "";
    return [...(value.ids ?? []).map((optionId) => optionLabel(id, optionId)), ...(value.text ? [value.text] : [])].join(", ");
  };
  const focusComposer = () => {
    useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
  };
  const pick = (id: StoryDetailId) => {
    const def = STORY_DETAILS[id];
    if (def.kind === "toggle") {
      const isOn = chosen.includes(id);
      void setDetail(id, isOn ? null : { on: true });
    } else if (def.kind === "text") {
      focusComposer();
    } else {
      setOpen(open === id ? null : id);
    }
  };

  const tl = useGuideT("languages");
  const tap = useChatStudio((s) => s.tap);
  const write = () => void tap(label("writeStory"), startStory);
  const start = useRef(write);
  start.current = write;
  useEffect(() => {
    onDefault(() => start.current());
    return () => onDefault(null);
  }, [onDefault]);

  return (
    <div className="flex w-full flex-col gap-3">
      <WellNote className="px-0.5">{t("hint")}</WellNote>

      {chosenNonToggle.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chosenNonToggle.map((id) => {
            const field = t(`fields.${id}`);
            const text = valueText(id);
            const kind = STORY_DETAILS[id].kind;
            return (
              <span
                key={id}
                className={cn(
                  "inline-flex max-w-full items-center rounded-full bg-magic-50/80 text-xs text-ink-900 ring-1 ring-magic-300/70 shadow-2xs",
                  open === id && "ring-2 ring-magic-500",
                )}
              >
                {kind === "text" ? (
                  <span className="min-w-0 truncate py-1.5 pl-3 text-left">
                    <span className="font-semibold text-magic-900">{field}</span>
                    {text && <span className="text-ink-700">: {text}</span>}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpen(open === id ? null : id)}
                    className="min-w-0 truncate py-1.5 pl-3 text-left focus-visible:outline-none hover:text-magic-800"
                  >
                    <span className="font-semibold text-magic-900">{field}</span>
                    {text && <span className="text-ink-700">: {text}</span>}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void setDetail(id, null)}
                  aria-label={t("remove", { label: field })}
                  className="ml-0.5 mr-1 rounded-full p-1 text-ink-400 transition hover:bg-magic-200/50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {choiceOffered.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {choiceOffered.map((id) => {
            const isOpen = open === id;
            return (
              <button
                key={id}
                type="button"
                aria-expanded={isOpen}
                onClick={() => pick(id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400",
                  isOpen
                    ? "bg-magic-50 text-magic-900 ring-2 ring-magic-500"
                    : "bg-white text-ink-700 shadow-2xs ring-1 ring-ink-900/12 hover:text-ink-900 hover:ring-magic-300",
                )}
              >
                {t(`fields.${id}`)}
                <ChevronDown
                  className={cn("size-3 text-ink-400 transition-transform", isOpen && "rotate-180 text-magic-700")}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
      )}

      {/* The book's languages, before the story is written: the same chips as the editor. */}
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-2">
        <span className="text-xs font-semibold text-ink-700">{tl("row")}</span>
        <LanguageChips project={project} withLead tone="card" />
      </div>

      {open && (
        <DetailOptions
          id={open}
          project={project}
          craft={craft}
          optionLabel={optionLabel}
          onDone={() => setOpen(null)}
        />
      )}

      {toggleOffered.map((id) => {
        const activeToggle = chosen.includes(id);
        return (
          <button
            key={id}
            type="button"
            role="switch"
            aria-checked={activeToggle}
            onClick={() => pick(id)}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400",
              activeToggle
                ? "bg-magic-50/80 text-ink-900 ring-1 ring-magic-300"
                : "bg-paper-100/70 text-ink-700 ring-1 ring-inset ring-accent-900/8 hover:bg-white hover:ring-magic-200",
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                  activeToggle ? "bg-magic-600 text-white shadow-[0_4px_10px_-4px_rgba(124,58,237,0.6)]" : "bg-white text-ink-500 ring-1 ring-ink-900/8",
                )}
              >
                {id === "bedtime" ? <Moon className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-ink-900">{t(`fields.${id}`)}</span>
                {id === "bedtime" && (
                  <span className="block text-xs leading-snug text-ink-500">{t("bedtimeHint")}</span>
                )}
              </span>
            </span>
            <span
              aria-hidden
              className={cn(
                "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors",
                activeToggle ? "bg-magic-600" : "bg-ink-200",
              )}
            >
              <span
                className={cn(
                  "size-4 rounded-full bg-white shadow-2xs transition-transform",
                  activeToggle && "translate-x-4",
                )}
              />
            </span>
          </button>
        );
      })}
      {textOffered.length > 0 && (
        <WellHint onClick={focusComposer}>{t("typeBelowHint")}</WellHint>
      )}

      <AccountRules bookRules={brief.details?.rules?.text ?? ""} />

      {config.ideas !== "off" && brief.mode !== "own" && !brief.customTheme?.trim() && (
        <StoryIdeas project={project} autoLoad={config.ideas === "show"} />
      )}

      <div className="w-full border-t border-dashed border-ink-900/10 pt-3">
        <WellButton kind="commit" onClick={() => start.current()} className="min-h-11 px-5 text-base font-semibold">
          {label("writeStory")}
          <ArrowRight className="size-4" aria-hidden />
        </WellButton>
      </div>
    </div>
  );
}

/**
 * The parent's rules for every book, shown under this book's so nothing steers
 * the story unseen, and a way to keep this book's rules for all of them. Only
 * for a signed-in account: a guest has no account to keep them on.
 */
function AccountRules({ bookRules }: { bookRules: string }) {
  const t = useGuideT("brief");
  const account = useProfileStore((s) => s.profile?.writingRules?.text ?? "");
  const signedIn = useAuthStore((s) => Boolean(s.user && !s.user.isAnonymous && s.user.emailVerified));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const accountRules = parseHouseRules(account).rules;
  const known = new Set(accountRules.map((rule) => rule.toLowerCase()));
  const fresh = parseHouseRules(bookRules).rules.filter((rule) => !known.has(rule.toLowerCase()));
  if (!signedIn || (accountRules.length === 0 && fresh.length === 0 && state !== "saved")) return null;

  const keep = async () => {
    setState("saving");
    const saved = await saveWritingRules(cleanAccountRules([account, ...fresh].join("\n")).text);
    setState(saved ? "saved" : "failed");
  };

  return (
    <div className="flex flex-col gap-1 px-0.5">
      {accountRules.length > 0 && (
        <WellNote className="text-xs">
          {t("accountRules", { rules: accountRules.join("; ") })}{" "}
          <a
            href="/account/settings"
            target="_blank"
            rel="noopener"
            className="font-medium text-ink-600 underline decoration-ink-300 underline-offset-2 hover:text-ink-900"
          >
            {t("accountRulesChange")}
          </a>
        </WellNote>
      )}
      {fresh.length > 0 && state !== "saved" && (
        <div>
          <WellLink onClick={() => void keep()} disabled={state === "saving"}>
            {t("accountRulesSave")}
          </WellLink>
        </div>
      )}
      {state === "saved" && <WellNote className="text-xs">{t("accountRulesSaved")}</WellNote>}
      {state === "failed" && <WellNote className="text-xs">{t("accountRulesFailed")}</WellNote>}
    </div>
  );
}

/**
 * Three story ideas to build the book on, pitched for the brief as it stands.
 * Optional like everything on the card: without a pick the story still gets an
 * idea of its own while it is written. Tapping the chosen idea again lets it go.
 */
const NO_PREMISES: StoryPremise[] = [];

function StoryIdeas({ project, autoLoad }: { project: Project; autoLoad: boolean }) {
  const t = useGuideT("brief");
  const mine = useStoryPremises((s) => s.projectId === project.id);
  const status = useStoryPremises((s) => (mine ? s.status : "idle"));
  const premises = useStoryPremises((s) => (mine ? s.premises : NO_PREMISES));
  const load = useStoryPremises((s) => s.load);
  const pick = useStoryPremises((s) => s.pick);
  const chosen = briefOf(project.config).premise ?? null;
  const latest = useRef(project);
  latest.current = project;

  useEffect(() => {
    if (autoLoad && !chosen && useStoryPremises.getState().projectId !== project.id) {
      void load(latest.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoad, project.id]);

  // Ideas pitched for another theme, child or detail no longer fit: pitch again
  // for the brief as it is now. A picked idea stays: the parent chose it.
  const signature = ideasSignature(project);
  useEffect(() => {
    const shown = useStoryPremises.getState();
    if (chosen || shown.projectId !== project.id || shown.status === "loading" || shown.status === "idle") return;
    if (shown.signature !== signature) void load(latest.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const sameIdea = (a: StoryPremise, b: StoryPremise | null) => Boolean(b) && a.title === b?.title && a.hook === b?.hook;
  const shown = chosen && !premises.some((premise) => sameIdea(premise, chosen)) ? [chosen, ...premises] : premises;
  const loading = status === "loading";

  if (shown.length === 0 && !loading) {
    return (
      <div className="flex flex-col gap-1.5">
        <WellButton kind="option" icon={<Lightbulb className="size-4" aria-hidden />} onClick={() => void load(project)}>
          {t("ideasShow")}
        </WellButton>
        {status === "error" && <WellNote className="px-0.5">{t("ideasError")}</WellNote>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" aria-busy={loading}>
      <WellLabel>{t("ideasTitle")}</WellLabel>
      {shown.length > 0 && (
        <WellTileGroup key={shown.map((premise) => premise.title).join("|")} label={t("ideasTitle")} className="flex flex-col gap-1.5">
          {shown.map((premise) => {
            const on = sameIdea(premise, chosen);
            return (
              <WellTile
                key={premise.title}
                size="sm"
                pressed={on}
                disabled={loading}
                title={premise.title}
                hint={premise.hook}
                onClick={() => void pick(on ? null : premise)}
              />
            );
          })}
        </WellTileGroup>
      )}
      {loading && <WellNote className="px-0.5">{t("ideasLoading")}</WellNote>}
      {status === "error" && !loading && <WellNote className="px-0.5">{t("ideasError")}</WellNote>}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <WellNote>{chosen ? t("ideasChosen") : t("ideasHint")}</WellNote>
        <WellLink onClick={() => void load(project)} disabled={loading} className="inline-flex items-center gap-1">
          <RefreshCw className={cn("size-3", loading && "animate-spin")} aria-hidden />
          {t("ideasMore")}
        </WellLink>
      </div>
    </div>
  );
}

function DetailOptions({
  id,
  project,
  craft,
  optionLabel,
  onDone,
}: {
  id: StoryDetailId;
  project: Project;
  craft: ReturnType<typeof resolveStoryCraft>;
  optionLabel: (id: StoryDetailId, optionId: string) => string;
  onDone: () => void;
}) {
  const t = useGuideT("brief");
  const setDetail = useChatStudio((s) => s.setStoryDetail);
  const def = STORY_DETAILS[id];
  const options = def.options(craft);
  const selected = STORY_DETAILS[id].read(briefOf(project.config))?.ids ?? [];

  const toggle = (optionId: string) => {
    if (def.kind === "multi") {
      const next = selected.includes(optionId)
        ? selected.filter((candidate) => candidate !== optionId)
        : [...selected, optionId].slice(-def.maxIds);
      void setDetail(id, { ids: next.length > 0 ? next : null });
      return;
    }
    const clearing = selected.includes(optionId);
    void setDetail(id, clearing ? { ids: null } : { ids: [optionId] });
    if (!clearing) onDone();
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-paper-100/80 p-3 ring-1 ring-inset ring-accent-900/8">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">
          {t(`fields.${id}`)}
        </span>
        <button
          type="button"
          onClick={onDone}
          aria-label={t("cancel")}
          className="rounded-full p-1 text-ink-400 transition hover:bg-ink-900/6 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const on = selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(option.id)}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-medium transition duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400",
                on
                  ? "bg-magic-50 text-magic-900 ring-2 ring-magic-500"
                  : "bg-white text-ink-700 ring-1 ring-ink-900/12 hover:text-ink-900 hover:ring-magic-300",
              )}
            >
              {optionLabel(id, option.id)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

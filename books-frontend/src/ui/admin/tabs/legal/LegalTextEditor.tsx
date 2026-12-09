"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Braces, ChevronRight, History, LayoutTemplate } from "lucide-react";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/buttonStyles";
import { Callout } from "../../../components/Callout";
import { Textarea } from "../../../components/Input";
import { Popover } from "../../../components/Popover";
import { Select } from "../../../components/Select";
import { Tabs } from "../../../components/Tabs";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import { backendFetch } from "../../../../platform/backend";
import { LOCALES } from "../../../../core/i18n/locales";
import { toLegalSlug, type LegalLink } from "../../../../core/config/legal";
import {
  MAX_LEGAL_TEXT_CHARS,
  extractLegalHeadings,
  type LegalText,
  type LegalTextFormat,
  type LegalTextVersion,
  type LegalTextVersionSummary,
} from "../../../../core/config/legalTexts";
import {
  DERIVED_LEGAL_FACTS,
  LEGAL_FACTS,
  checkLegalPlaceholders,
  fillLegalPlaceholders,
  imprintTemplate,
  legalFactLabel,
  legalPlaceholderMarker,
  resolveLegalFacts,
  type LegalFacts,
} from "../../../../core/config/legalFacts";
import { LegalProse } from "../../../legal/LegalProse";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";
import { OverflowItem, OverflowMenu } from "../products/parts";

interface TextsResponse {
  texts: Record<string, LegalText>;
  versions: LegalTextVersionSummary[];
}

const FORMAT_OPTIONS = [
  { value: "markdown", label: "Markdown" },
  { value: "html", label: "HTML" },
];

async function readError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    return j.error?.message ?? "Request failed.";
  } catch {
    return "Request failed.";
  }
}

/** Best guess of the pasted format, so pasting generator HTML just works. */
function sniffFormat(body: string): LegalTextFormat {
  return /<(p|h[1-6]|div|ul|ol|br|strong|a)\b[^>]*>/i.test(body) ? "html" : "markdown";
}

function fmtTime(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * The texts of one hosted (`page`) legal document: one tab per language, a
 * write/preview switch, placeholders for the business details, and the archive
 * of every version. Publishing saves the language immediately at
 * `/legal/{slug}` (once its market is on) and archives it under the
 * document's CURRENT version.
 */
export function LegalTextEditor({
  link,
  saved,
  sections = [],
  facts,
}: {
  link: LegalLink;
  saved: boolean;
  /** Documents that are chapters of this one — checked against the text's headings. */
  sections?: LegalLink[];
  /** Business details (the draft, so the preview reflects unsaved edits). */
  facts: LegalFacts;
}) {
  const readOnly = useReadOnly();
  const [data, setData] = useState<TextsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [locale, setLocale] = useState<string>(LOCALES[0].id);
  const [body, setBody] = useState("");
  const [format, setFormat] = useState<LegalTextFormat>("markdown");
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, { save: () => onSave() });
  const [busy, setBusy] = useState<null | "save" | "remove">(null);
  const [view, setView] = useState<"write" | "preview">("write");
  const [showHistory, setShowHistory] = useState(false);
  const [archived, setArchived] = useState<LegalTextVersion | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await backendFetch(`/admin/legal/texts/${encodeURIComponent(link.id)}`);
      if (!res.ok) throw new Error(await readError(res));
      setData((await res.json()) as TextsResponse);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the texts.");
    } finally {
      setLoading(false);
    }
  }, [link.id]);

  useEffect(() => {
    setData(null);
    setDirty(false);
    setArchived(null);
    if (saved) void load();
  }, [saved, load]);

  // Switching language (or fresh data) loads that language's text into the box.
  useEffect(() => {
    if (dirty) return;
    const current = data?.texts[locale];
    setBody(current?.body ?? "");
    setFormat(current?.format ?? "markdown");
  }, [data, locale, dirty]);

  const headings = useMemo(
    () => extractLegalHeadings(body, format).map((text) => ({ text, anchor: toLegalSlug(text) })),
    [body, format],
  );
  const placeholders = useMemo(() => checkLegalPlaceholders(body, facts), [body, facts]);
  const values = useMemo(() => resolveLegalFacts(facts), [facts]);

  const localeTabs = useMemo(() => {
    const known = LOCALES.map((l) => ({ id: l.id, name: l.englishName }));
    const extra = Object.keys(data?.texts ?? {})
      .filter((id) => !known.some((k) => k.id === id))
      .map((id) => ({ id, name: id.toUpperCase() }));
    return [...known, ...extra];
  }, [data]);

  if (!saved) {
    return (
      <Callout tone="info" title="Save your changes first">
        This document is new. Once it is saved you can write its text here.
      </Callout>
    );
  }

  const current = data?.texts[locale];
  const versionsHere = (data?.versions ?? []).filter((v) => v.locale === locale);
  const overwritesArchive = !!current && current.version === link.version;
  const tooLong = body.length > MAX_LEGAL_TEXT_CHARS;
  const canTemplate = link.role === "imprint" && !readOnly;

  const edit = (next: string) => {
    // First paste into an empty box: pick the format for the admin.
    if (!body.trim() && next.trim()) setFormat(sniffFormat(next));
    setBody(next);
    setDirty(true);
  };

  /** Put `{{key}}` at the cursor (or replace the selection). */
  const insertPlaceholder = (key: string) => {
    const token = `{{${key}}}`;
    const el = textareaRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    setDirty(true);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const applyTemplate = async () => {
    if (
      body.trim() &&
      !(await adminConfirm({ message: "Replace the text in the box with the imprint template?", confirmLabel: "Replace" }))
    )
      return;
    setBody(imprintTemplate(locale, facts));
    setFormat("markdown");
    setDirty(true);
    setView("write");
  };

  const switchLocale = async (id: string) => {
    if (id === locale) return;
    if (dirty && !(await adminConfirm({ message: "Discard the unsaved text for this language?", confirmLabel: "Discard", danger: true }))) return;
    setDirty(false);
    setArchived(null);
    setLocale(id);
  };

  const onSave = async () => {
    if (!body.trim()) {
      toast.error("Write or paste the text first.");
      return;
    }
    if (
      overwritesArchive &&
      current?.body.trim() !== body.trim() &&
      !(await adminConfirm({
        message:
          `This replaces the archived text of version ${link.version}. That's right for typo fixes. ` +
          `For a material change, cancel, raise the version under Settings, save, then publish again.`,
        confirmLabel: "Replace text",
      }))
    )
      return;
    setBusy("save");
    try {
      const res = await backendFetch(`/admin/legal/texts/${encodeURIComponent(link.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, body, format }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setData((await res.json()) as TextsResponse);
      setDirty(false);
      toast.success(`Published (${locale.toUpperCase()}, version ${link.version}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish the text.");
    } finally {
      setBusy(null);
    }
  };

  const onRemove = async () => {
    if (
      !(await adminConfirm({
        message: `Unpublish the ${locale.toUpperCase()} text of "${link.label}"? It disappears from the site; the archived versions are kept.`,
        confirmLabel: "Unpublish",
        danger: true,
      }))
    )
      return;
    setBusy("remove");
    try {
      const res = await backendFetch(
        `/admin/legal/texts/${encodeURIComponent(link.id)}/${encodeURIComponent(locale)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(await readError(res));
      setData((await res.json()) as TextsResponse);
      setDirty(false);
      toast.success("Text unpublished.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not unpublish the text.");
    } finally {
      setBusy(null);
    }
  };

  const openArchived = async (key: string) => {
    try {
      const res = await backendFetch(
        `/admin/legal/texts/${encodeURIComponent(link.id)}/versions/${encodeURIComponent(key)}`,
      );
      if (!res.ok) throw new Error(await readError(res));
      setArchived(((await res.json()) as { version: LegalTextVersion }).version);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load that version.");
    }
  };

  const status = loading
    ? "Loading…"
    : dirty
      ? "Unpublished changes"
      : current
        ? `Published · version ${current.version} · ${fmtTime(current.updatedAt)}`
        : "Not written yet";

  return (
    <div className="space-y-4">
      {/* Languages + write/preview */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Language" className="flex flex-wrap gap-1.5">
          {localeTabs.map((l) => {
            const has = !!data?.texts[l.id];
            const active = l.id === locale;
            return (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchLocale(l.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors pointer-coarse:h-11",
                  active
                    ? "bg-ink-900 text-white"
                    : "bg-white text-ink-600 ring-1 ring-inset ring-ink-200 hover:ring-ink-400",
                )}
              >
                <span
                  aria-hidden
                  className={cn("size-1.5 rounded-full", has ? "bg-success-500" : active ? "bg-white/40" : "bg-ink-300")}
                />
                {l.name}
                <span className="sr-only">{has ? "(published)" : "(no text)"}</span>
              </button>
            );
          })}
        </div>
        <Tabs
          items={[
            { id: "write", label: readOnly ? "Source" : "Write" },
            { id: "preview", label: "Preview" },
          ]}
          value={view}
          onChange={(v) => setView(v as "write" | "preview")}
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white focus-within:border-ink-400">
        {view === "write" ? (
          <>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 bg-ink-50/60 px-3 py-2">
                <Popover
                  align="start"
                  panelClassName="w-80 max-h-96 overflow-y-auto rounded-xl p-1"
                  trigger={
                    <span className={buttonClass({ variant: "ghost", size: "xs" })}>
                      <Braces aria-hidden className="size-3.5" /> Insert detail
                    </span>
                  }
                >
                  {(close) => (
                    <div className="py-0.5">
                      {[...LEGAL_FACTS.map((f) => f.key), ...DERIVED_LEGAL_FACTS.map((f) => f.key)].map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            insertPlaceholder(key);
                            close();
                          }}
                          className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-ink-50"
                        >
                          <span className="text-sm text-ink-800">{legalFactLabel(key)}</span>
                          <span className="max-w-full truncate text-xs text-ink-500">
                            {values[key]?.split("\n").join(", ") || <em>empty</em>}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Popover>
                {canTemplate && (
                  <Button
                    variant="ghost"
                    size="xs"
                    leftIcon={<LayoutTemplate className="size-3.5" />}
                    onClick={applyTemplate}
                  >
                    Use imprint template
                  </Button>
                )}
                <label className="ml-auto flex items-center gap-2 text-xs text-ink-500">
                  Format
                  <Select
                    value={format}
                    options={FORMAT_OPTIONS}
                    className="h-8 py-0 text-xs"
                    onChange={(e) => {
                      setFormat(e.target.value as LegalTextFormat);
                      setDirty(true);
                    }}
                  />
                </label>
              </div>
            )}
            <Textarea
              ref={textareaRef}
              value={body}
              rows={18}
              readOnly={readOnly}
              spellCheck={false}
              aria-label={`${link.label} text (${locale.toUpperCase()})`}
              placeholder={
                "Write or paste the full text here.\n\n" +
                "Markdown, plain text or the HTML from a legal-text generator all work. " +
                "Use {{contact.email}} and the other business details instead of typing them."
              }
              className="rounded-none border-0 font-mono text-xs leading-relaxed shadow-none focus:ring-0"
              onChange={(e) => edit(e.target.value)}
            />
          </>
        ) : (
          <div className="max-h-[36rem] overflow-y-auto p-6">
            {body.trim() ? (
              <LegalProse body={fillLegalPlaceholders(body, format, facts, legalPlaceholderMarker(format))} format={format} />
            ) : (
              <p className="text-sm text-ink-400">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>

      {(placeholders.unknown.length > 0 || placeholders.empty.length > 0) && (
        <Callout tone="warning" title="Some placeholders show nothing">
          {placeholders.unknown.length > 0 && (
            <>
              Unknown: {placeholders.unknown.map((k) => `{{${k}}}`).join(", ")} (check the spelling).{" "}
            </>
          )}
          {placeholders.empty.length > 0 && (
            <>Empty in Business details: {placeholders.empty.map(legalFactLabel).join(", ")}.</>
          )}
        </Callout>
      )}

      {body.trim() && sections.length > 0 && <ChapterCheck headings={headings} sections={sections} />}

      {/* Status + actions */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-xs text-ink-500">{status}</span>
        <span className={tooLong ? "text-xs font-medium text-danger-600" : "text-xs text-ink-400"}>
          {body.length.toLocaleString()} / {MAX_LEGAL_TEXT_CHARS.toLocaleString()}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {versionsHere.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<History className="size-3.5" />}
              aria-expanded={showHistory}
              onClick={() => setShowHistory((s) => !s)}
            >
              History ({versionsHere.length})
            </Button>
          )}
          {!readOnly && (
            <>
              {dirty && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDirty(false);
                    setBody(current?.body ?? "");
                    setFormat(current?.format ?? "markdown");
                  }}
                >
                  Discard
                </Button>
              )}
              {current && (
                <OverflowMenu>
                  {(close) => (
                    <OverflowItem
                      label={`Unpublish the ${locale.toUpperCase()} text`}
                      busy={busy === "remove"}
                      onSelect={() => {
                        close();
                        void onRemove();
                      }}
                    />
                  )}
                </OverflowMenu>
              )}
              <Button
                variant="dark"
                size="sm"
                loading={busy === "save"}
                disabled={!dirty || tooLong || !body.trim()}
                onClick={onSave}
              >
                Publish {locale.toUpperCase()}
              </Button>
            </>
          )}
        </div>
      </div>

      {showHistory && versionsHere.length > 0 && (
        <ul className="divide-y divide-ink-100 rounded-2xl border border-ink-100 bg-white">
          {versionsHere.map((v) => (
            <li key={v.key}>
              <button
                type="button"
                onClick={() => openArchived(v.key)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-ink-50"
              >
                <span className="font-medium text-ink-800">Version {v.version}</span>
                <span className="text-xs text-ink-500">
                  {fmtTime(v.savedAt)} · {v.chars.toLocaleString()} characters · {v.format}
                </span>
                <ChevronRight aria-hidden className="ml-auto size-4 text-ink-400" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {archived && (
        <div className="space-y-3 rounded-2xl border border-ink-200 bg-ink-50/50 p-4">
          <div className="flex items-center justify-between gap-2 text-sm text-ink-600">
            <span>
              Archived <strong className="text-ink-800">version {archived.version}</strong> (
              {archived.locale.toUpperCase()}), saved {fmtTime(archived.savedAt)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setArchived(null)}>
              Close
            </Button>
          </div>
          <div className="max-h-[24rem] overflow-y-auto rounded-xl bg-white p-5">
            <LegalProse body={archived.body} format={archived.format} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Which chapter documents (withdrawal notice, refunds, …) this text's headings
 * serve, and which have no matching heading in this language — those links
 * would land at the top of the page instead of the chapter.
 */
function ChapterCheck({
  headings,
  sections,
}: {
  headings: { text: string; anchor: string }[];
  sections: LegalLink[];
}) {
  const anchors = new Set(headings.map((h) => h.anchor));
  return (
    <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
      <div className="mb-2 text-xs font-medium text-ink-500">Chapters in this text</div>
      <ul className="flex flex-wrap gap-1.5">
        {sections.map((s) => {
          const found = s.anchors.some((a) => anchors.has(a));
          return (
            <li key={s.id}>
              <span
                title={found ? `Links land on #${s.slug}` : `No heading like: ${s.anchors.join(" / ") || "none set"}`}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs ring-1 ring-inset",
                  found
                    ? "bg-success-50 text-success-700 ring-success-100"
                    : "bg-accent-50 text-accent-700 ring-accent-100",
                )}
              >
                {s.label}
                <span className="font-medium">{found ? "found" : "heading missing"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

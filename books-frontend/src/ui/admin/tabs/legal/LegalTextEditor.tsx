"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Eye, History, Pencil, Save, Trash2 } from "lucide-react";
import { Button } from "../../../components/Button";
import { Field, Textarea } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { useReadOnly } from "../../../components/ReadOnlyContext";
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
import { LegalProse } from "../../../legal/LegalProse";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";

interface TextsResponse {
  texts: Record<string, LegalText>;
  versions: LegalTextVersionSummary[];
}

const FORMAT_OPTIONS = [
  { value: "markdown", label: "Markdown / plain text" },
  { value: "html", label: "HTML (from a legal-text generator)" },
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
 * The pasted texts of one hosted (`page`) legal document: one tab per
 * language, a paste box with live preview, and the archive of every version
 * saved so far. Saving publishes immediately at `/legal/{slug}` (once the
 * document's market is on) and archives the text under the document's
 * CURRENT version.
 */
export function LegalTextEditor({
  link,
  saved,
  sections = [],
}: {
  link: LegalLink;
  saved: boolean;
  /** Documents that are chapters of this one — checked against the text's headings. */
  sections?: LegalLink[];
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
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [archived, setArchived] = useState<LegalTextVersion | null>(null);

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

  const localeTabs = useMemo(() => {
    const known = LOCALES.map((l) => ({ id: l.id, name: l.englishName }));
    const extra = Object.keys(data?.texts ?? {})
      .filter((id) => !known.some((k) => k.id === id))
      .map((id) => ({ id, name: id.toUpperCase() }));
    return [...known, ...extra];
  }, [data]);

  if (!saved) {
    return (
      <p className="rounded-lg bg-accent-50 px-3 py-2 text-xs text-accent-800">
        Save the document list first — then you can paste this document&apos;s text here.
      </p>
    );
  }

  const current = data?.texts[locale];
  const versionsHere = (data?.versions ?? []).filter((v) => v.locale === locale);
  const overwritesArchive = !!current && current.version === link.version;
  const tooLong = body.length > MAX_LEGAL_TEXT_CHARS;

  const switchLocale = async (id: string) => {
    if (dirty && !(await adminConfirm({ message: "Discard the unsaved text for this language?", confirmLabel: "Discard", danger: true }))) return;
    setDirty(false);
    setArchived(null);
    setLocale(id);
  };

  const onSave = async () => {
    if (!body.trim()) {
      toast.error("Paste the text first.");
      return;
    }
    if (
      overwritesArchive &&
      current?.body.trim() !== body.trim() &&
      !(await adminConfirm({ message: `This replaces the archived text of version ${link.version}. That's right for typo fixes. ` +
          `For a material change, cancel, bump the document's version, save the list, then paste again.`, confirmLabel: "Replace text" }))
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
      toast.success(`Text saved (${locale.toUpperCase()}, version ${link.version}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the text.");
    } finally {
      setBusy(null);
    }
  };

  const onRemove = async () => {
    if (
      !(await adminConfirm({ message: `Remove the ${locale.toUpperCase()} text of "${link.label}"? It disappears from the site; the archived versions are kept.`, confirmLabel: "Remove", danger: true }))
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
      toast.success("Text removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the text.");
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

  return (
    <div className="space-y-3 rounded-xl bg-ink-50/60 p-3 ring-1 ring-inset ring-ink-100">
      <div className="flex flex-wrap items-center gap-1.5">
        {localeTabs.map((l) => {
          const has = !!data?.texts[l.id];
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => switchLocale(l.id)}
              className={
                l.id === locale
                  ? "rounded-full bg-ink-900 px-3 py-1 text-xs font-medium text-white"
                  : "rounded-full bg-white px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-inset ring-ink-200 hover:ring-ink-400"
              }
            >
              {l.name}
              <span className={has ? "ml-1.5 text-success-400" : "ml-1.5 text-ink-300"}>{has ? "●" : "○"}</span>
            </button>
          );
        })}
        <div className="ml-auto flex gap-1">
          <Button
            variant={view === "edit" ? "secondary" : "ghost"}
            size="sm"
            leftIcon={<Pencil className="size-3.5" />}
            onClick={() => setView("edit")}
          >
            {readOnly ? "Source" : "Paste"}
          </Button>
          <Button
            variant={view === "preview" ? "secondary" : "ghost"}
            size="sm"
            leftIcon={<Eye className="size-3.5" />}
            onClick={() => setView("preview")}
          >
            Preview
          </Button>
        </div>
      </div>

      <p className="text-xs text-ink-500">
        {loading
          ? "Loading…"
          : current
            ? `Published: version ${current.version}, saved ${fmtTime(current.updatedAt)}.`
            : "No text for this language yet."}{" "}
        Saving archives the text as <strong>version {link.version}</strong>. Visitors see the language
        matching their browser (falling back to English, then any language you pasted).
      </p>

      {view === "edit" ? (
        <>
          {!readOnly && (
            <Field label="Format" className="max-w-xs">
              <Select
                value={format}
                options={FORMAT_OPTIONS}
                onChange={(e) => {
                  setFormat(e.target.value as LegalTextFormat);
                  setDirty(true);
                }}
              />
            </Field>
          )}
          <Textarea
            value={body}
            rows={16}
            spellCheck={false}
            placeholder={
              "Paste the full text here.\n\nMarkdown, plain text or the HTML from a legal-text generator " +
              "(eRecht24, IT-Recht Kanzlei, Termly, iubenda, …) all work. Scripts and styles are stripped."
            }
            className="font-mono text-xs"
            onChange={(e) => {
              const next = e.target.value;
              // First paste into an empty box: pick the format for the admin.
              if (!body.trim() && next.trim()) setFormat(sniffFormat(next));
              setBody(next);
              setDirty(true);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className={tooLong ? "text-xs font-medium text-danger-600" : "text-xs text-ink-400"}>
              {body.length.toLocaleString()} / {MAX_LEGAL_TEXT_CHARS.toLocaleString()} characters
            </span>
            {!readOnly && (
              <div className="ml-auto flex gap-2">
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
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Trash2 className="size-3.5" />}
                    loading={busy === "remove"}
                    onClick={onRemove}
                  >
                    Remove text
                  </Button>
                )}
                <Button
                  size="sm"
                  leftIcon={<Save className="size-3.5" />}
                  loading={busy === "save"}
                  disabled={!dirty || tooLong || !body.trim()}
                  onClick={onSave}
                >
                  Save &amp; publish text
                </Button>
              </div>
            )}
          </div>
          {body.trim() && (sections.length > 0 || headings.length > 0) && (
            <ChapterCheck headings={headings} sections={sections} />
          )}
        </>
      ) : (
        <div className="max-h-[32rem] overflow-y-auto rounded-xl bg-white p-5 ring-1 ring-inset ring-ink-100">
          {body.trim() ? (
            <LegalProse body={body} format={format} />
          ) : (
            <p className="text-sm text-ink-400">Nothing to preview yet.</p>
          )}
        </div>
      )}

      {versionsHere.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-ink-500">
            <History className="size-3.5" /> Archived versions ({locale.toUpperCase()})
          </div>
          <ul className="divide-y divide-ink-100 rounded-lg bg-white ring-1 ring-inset ring-ink-100">
            {versionsHere.map((v) => (
              <li key={v.key} className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-ink-600">
                <span>
                  <strong className="text-ink-800">Version {v.version}</strong> · saved {fmtTime(v.savedAt)} ·{" "}
                  {v.chars.toLocaleString()} chars · {v.format}
                </span>
                <Button variant="ghost" size="sm" onClick={() => openArchived(v.key)}>
                  View
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {archived && (
        <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-inset ring-ink-200">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-600">
            <span>
              Archived <strong>version {archived.version}</strong> ({archived.locale.toUpperCase()}), saved{" "}
              {fmtTime(archived.savedAt)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setArchived(null)}>
              Close
            </Button>
          </div>
          <div className="max-h-[24rem] overflow-y-auto">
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
  const missing = sections.filter((s) => !s.anchors.some((a) => anchors.has(a)));
  const sectionFor = (anchor: string) => sections.find((s) => s.anchors.includes(anchor));
  return (
    <div className="space-y-2 rounded-lg bg-white p-3 text-xs ring-1 ring-inset ring-ink-100">
      {missing.length > 0 && (
        <p className="rounded-md bg-accent-50 px-2 py-1.5 text-accent-800">
          No heading found for:{" "}
          {missing.map((s) => `${s.label} (${s.anchors.join(" / ") || "no heading set"})`).join(", ")}. Add
          that chapter to the text, or fix the chapter&apos;s heading under its document.
        </p>
      )}
      {headings.length > 0 && (
        <div>
          <div className="mb-1 font-semibold text-ink-500">Headings in this text</div>
          <div className="flex flex-wrap gap-1.5">
            {headings.map((h, i) => {
              const s = sectionFor(h.anchor);
              return (
                <span
                  key={`${h.anchor}-${i}`}
                  title={`#${h.anchor}`}
                  className={
                    s
                      ? "rounded-full bg-success-50 px-2 py-0.5 text-success-700 ring-1 ring-inset ring-success-100"
                      : "rounded-full bg-ink-50 px-2 py-0.5 text-ink-600"
                  }
                >
                  {h.text}
                  {s && <span className="ml-1 font-semibold">→ {s.label}</span>}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

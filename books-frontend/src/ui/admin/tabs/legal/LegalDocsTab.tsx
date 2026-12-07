"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, FileText, Mail, Plus, Trash2 } from "lucide-react";
import { Button } from "../../../components/Button";
import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import {
  LEGAL_DOC_CATALOG,
  LEGAL_ROLES,
  blankLegalLink,
  isLegalLinkPublished,
  isLegalRegionActive,
  legalCatalogEntry,
  legalHref,
  legalLinkFromCatalog,
  legalSectionParent,
  normalizeAnchors,
  toLegalSlug,
  type LegalCatalogEntry,
  type LegalConfig,
  type LegalLink,
  type LegalNeed,
  type LegalRegion,
  type LegalRole,
  type LegalSource,
} from "../../../../core/config/legal";
import { Grid, Section, TextField } from "../products/parts";
import { LegalTextEditor } from "./LegalTextEditor";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "None (extra document)" },
  ...LEGAL_ROLES.map((r) => ({ value: r, label: legalCatalogEntry(r)?.label ?? r })),
];

const REGION_OPTIONS: { value: LegalRegion; label: string }[] = [
  { value: "all", label: "All markets" },
  { value: "eu", label: "EU only (needs EU mode)" },
  { value: "us", label: "US only (needs US mode)" },
];

const SOURCE_OPTIONS: { value: LegalSource; label: string }[] = [
  { value: "page", label: "Own page — text pasted here" },
  { value: "section", label: "Chapter of another document" },
  { value: "external", label: "External URL" },
];

const NEED_STYLE: Record<LegalNeed, string> = {
  required: "bg-danger-50 text-danger-700 ring-danger-100",
  conditional: "bg-accent-50 text-accent-700 ring-accent-100",
  recommended: "bg-info-50 text-info-700 ring-info-100",
};

type Status = { label: string; className: string };

/** Where a document stands, judged on what is SAVED (texts are server-side). */
function statusOf(config: LegalConfig, link: LegalLink | undefined): Status {
  if (!link) return { label: "Not added", className: "bg-ink-100 text-ink-500" };
  if (!isLegalLinkPublished(config, link)) {
    const warn = "bg-accent-50 text-accent-700";
    if (link.source === "page") return { label: "Needs text", className: warn };
    if (link.source === "external") return { label: "Needs URL", className: warn };
    const parent = legalSectionParent(config, link);
    return parent
      ? { label: `Waits for ${parent.label || "its document"}'s text`, className: warn }
      : { label: "Pick the document it belongs to", className: warn };
  }
  if (!isLegalRegionActive(config, link)) {
    return {
      label: `Ready — hidden until ${link.region === "eu" ? "EU" : "US"} mode is on`,
      className: "bg-ink-100 text-ink-600",
    };
  }
  return { label: "Live", className: "bg-success-50 text-success-700" };
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${status.className}`}>{status.label}</span>
  );
}

/** An id for a catalogue document: its role when free (keeps `legalTexts/terms` readable). */
function catalogId(draft: LegalConfig, entry: LegalCatalogEntry): string {
  return draft.links.some((l) => l.id === entry.role) ? blankLegalLink().id : entry.role;
}

/**
 * Legal & Privacy → Documents. Edits `appConfig/legal`: the list of legal
 * documents, each EITHER a text pasted right here (served at `/legal/{slug}`,
 * one text per language, every version archived) OR a link to an external
 * URL. Roles let the signup line / cookie banner find a specific document;
 * regions + the EU / US mode switches decide which market sees it; the version
 * drives re-consent. The checklist on top offers every document a shop like
 * this typically needs, so launching is: add → paste → switch the market on.
 */
export function LegalDocsTab() {
  const stored = useAppConfigStore((s) => s.legal);
  const save = useAppConfigStore((s) => s.saveLegal);
  const notify = useAppConfigStore((s) => s.notifyPolicyUpdate);
  const readOnly = useReadOnly();

  const [draft, setDraft] = useState<LegalConfig>(stored);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, { save: () => onSave() });
  const [saving, setSaving] = useState(false);
  const [notifying, setNotifying] = useState<string | null>(null);
  const [openEditor, setOpenEditor] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setDraft(stored);
  }, [stored, dirty]);

  const storedById = new Map(stored.links.map((l) => [l.id, l]));
  /** The draft, with each document's text languages taken from what is saved (server-owned). */
  const statusConfig: LegalConfig = {
    ...draft,
    links: draft.links.map((l) => ({ ...l, localesWithText: storedById.get(l.id)?.localesWithText ?? [] })),
  };
  const statusFor = (link: LegalLink): Status => {
    if (!storedById.has(link.id)) return { label: "Unsaved", className: "bg-ink-100 text-ink-600" };
    return statusOf(statusConfig, statusConfig.links.find((l) => l.id === link.id));
  };
  const pageOptions = (self: LegalLink) => [
    { value: "", label: "Choose…" },
    ...draft.links
      .filter((l) => l.source === "page" && l.id !== self.id)
      .map((l) => ({ value: l.id, label: l.label || l.slug || "Untitled" })),
  ];

  const patchDraft = (fn: (d: LegalConfig) => LegalConfig) => {
    setDraft(fn);
    setDirty(true);
  };

  const update = (id: string, patch: Partial<LegalLink>) =>
    patchDraft((d) => ({ ...d, links: d.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  const addCatalog = (entry: LegalCatalogEntry) =>
    patchDraft((d) => ({ ...d, links: [...d.links, legalLinkFromCatalog(entry, catalogId(d, entry), d.links)] }));

  const addAllMissing = () =>
    patchDraft((d) => {
      const links = [...d.links];
      for (const entry of LEGAL_DOC_CATALOG) {
        if (links.some((l) => l.role === entry.role)) continue;
        links.push(legalLinkFromCatalog(entry, catalogId({ ...d, links }, entry), links));
      }
      return { ...d, links };
    });

  const addBlank = () => patchDraft((d) => ({ ...d, links: [...d.links, blankLegalLink()] }));

  const remove = async (link: LegalLink) => {
    if (
      storedById.get(link.id)?.localesWithText.length &&
      !(await adminConfirm({ message: `Remove "${link.label}"? Its pasted texts and archive are kept, and come back if you re-add the same document.`, confirmLabel: "Remove", danger: true }))
    )
      return;
    patchDraft((d) => ({ ...d, links: d.links.filter((l) => l.id !== link.id) }));
  };

  const onSave = async () => {
    setSaving(true);
    try {
      await save(draft);
      setDirty(false);
      toast.success("Legal documents saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onNotify = async (role: LegalRole, label: string) => {
    if (dirty) {
      toast.error("Save your changes first, then notify users.");
      return;
    }
    if (
      !(await adminConfirm({ message: `Email ALL users about the updated "${label}"? This sends the "Policy update" email once per user for the current version.`, confirmLabel: "Send emails", danger: true }))
    )
      return;
    setNotifying(role);
    try {
      const { recipients, sent } = await notify(role);
      toast.success(`Notified users — ${sent} sent of ${recipients} accounts.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send notifications.");
    } finally {
      setNotifying(null);
    }
  };

  const missing = LEGAL_DOC_CATALOG.filter((e) => !draft.links.some((l) => l.role === e.role));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-xs leading-relaxed text-ink-500">
          Legal documents shown in the footer, at signup and on <code>/legal</code>. Keep the
          footer short: <strong>Imprint, Privacy, Terms</strong> get their own page (paste the text
          here, per language, every version archived); most other documents are{" "}
          <strong>chapters</strong> of those — e.g. the withdrawal notice inside the Terms, reachable
          at <code>/legal/terms#withdrawal</code>. A document goes live once it has a text (or its
          document does) <em>and</em> its market is on. Bump a document&apos;s{" "}
          <strong>version</strong> when it changes materially, then use <em>Notify users</em>.
        </p>
        {!readOnly && (
          <div className="flex gap-2">
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(stored);
                  setDirty(false);
                }}
              >
                Discard
              </Button>
            )}
            <Button size="sm" onClick={onSave} loading={saving} disabled={!dirty}>
              Save documents
            </Button>
          </div>
        )}
      </div>

      <Section
        title="Markets"
        hint="Region-specific documents only appear while their market is on. Prepare EU documents (Imprint, withdrawal notice) now and switch EU mode on at launch."
      >
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <Toggle
              checked={draft.euMode}
              onChange={(v) => patchDraft((d) => ({ ...d, euMode: v }))}
              label="EU mode enabled"
            />
            EU mode {draft.euMode ? "on" : "off"}
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <Toggle
              checked={draft.usMode}
              onChange={(v) => patchDraft((d) => ({ ...d, usMode: v }))}
              label="US mode enabled"
            />
            US mode {draft.usMode ? "on" : "off"}
          </label>
        </div>
      </Section>

      <Section
        title="Checklist"
        hint="What a German-registered shop selling personalized books to consumers in the EU and US typically needs. Chapters are added inside Terms / Privacy — ask your legal-text provider to include them there. Not legal advice."
        collapsible
        defaultOpen={missing.length > 0}
        summary={
          missing.length === 0
            ? "Every recommended document is in the list."
            : `${missing.length} recommended document${missing.length === 1 ? "" : "s"} not added yet.`
        }
        action={
          !readOnly && missing.length > 0 ? (
            <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={addAllMissing}>
              Add all missing
            </Button>
          ) : undefined
        }
      >
        <ul className="divide-y divide-ink-100">
          {LEGAL_DOC_CATALOG.map((entry) => {
            const link = draft.links.find((l) => l.role === entry.role);
            return (
              <li key={entry.role} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide ring-1 ring-inset ${NEED_STYLE[entry.need]}`}
                >
                  {entry.need}
                </span>
                <span className="text-sm font-medium text-ink-800">{entry.label}</span>
                {entry.region !== "all" && (
                  <span className="text-2xs font-semibold text-ink-400">{entry.region.toUpperCase()}</span>
                )}
                <StatusBadge status={link ? statusFor(link) : statusOf(draft, undefined)} />
                <span className="basis-full text-xs text-ink-500 sm:basis-auto sm:flex-1">{entry.why}</span>
                {!link && !readOnly && (
                  <Button variant="ghost" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={() => addCatalog(entry)}>
                    Add
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      <div className="space-y-2">
        {draft.links.map((link) => {
          const saved = storedById.get(link.id);
          const isPage = link.source === "page";
          const isSection = link.source === "section";
          const href = legalHref(statusConfig, link);
          return (
            <Section
              key={link.id}
              title={link.label || "Untitled document"}
              action={<StatusBadge status={statusFor(link)} />}
            >
              <Grid cols={3}>
                <TextField label="Label" value={link.label} onChange={(v) => update(link.id, { label: v })} />
                <Field label="Role">
                  <Select
                    value={link.role ?? ""}
                    options={ROLE_OPTIONS}
                    onChange={(e) => update(link.id, { role: (e.target.value || null) as LegalRole | null })}
                  />
                </Field>
                <Field label="Market">
                  <Select
                    value={link.region}
                    options={REGION_OPTIONS}
                    onChange={(e) => update(link.id, { region: e.target.value as LegalRegion })}
                  />
                </Field>
              </Grid>
              <Grid cols={2}>
                <Field label="Published as">
                  <Select
                    value={link.source}
                    options={SOURCE_OPTIONS}
                    onChange={(e) => update(link.id, { source: e.target.value as LegalSource })}
                  />
                </Field>
                {isSection ? (
                  <Field label="Chapter of">
                    <Select
                      value={link.parentId}
                      options={pageOptions(link)}
                      onChange={(e) => update(link.id, { parentId: e.target.value })}
                    />
                  </Field>
                ) : isPage ? (
                  <Field label="Address" hint={`Served at ${href}`}>
                    <Input
                      value={link.slug}
                      placeholder="terms"
                      onChange={(e) => update(link.id, { slug: e.target.value })}
                      onBlur={(e) => update(link.id, { slug: toLegalSlug(e.target.value) })}
                    />
                  </Field>
                ) : (
                  <TextField
                    label="URL"
                    value={link.url}
                    placeholder="https://…"
                    onChange={(v) => update(link.id, { url: v })}
                  />
                )}
              </Grid>
              {isSection && (
                <Grid cols={2}>
                  <Field label="Anchor" hint={href ? `Links to ${href}` : "Pick the document first"}>
                    <Input
                      value={link.slug}
                      placeholder="withdrawal"
                      onChange={(e) => update(link.id, { slug: e.target.value })}
                      onBlur={(e) => update(link.id, { slug: toLegalSlug(e.target.value) })}
                    />
                  </Field>
                  <Field
                    label="Starts at heading"
                    hint="The chapter's heading in each language, comma-separated — e.g. Right of withdrawal, Widerrufsbelehrung. The editor of its document lists the headings it found."
                  >
                    <Input
                      value={link.anchors.join(", ")}
                      placeholder="Right of withdrawal, Widerrufsbelehrung"
                      onChange={(e) =>
                        update(link.id, {
                          // Split around commas only, so typing ", " and inner spaces survive.
                          anchors: e.target.value.split(/\s*,\s*/),
                        })
                      }
                      onBlur={(e) => update(link.id, { anchors: normalizeAnchors(e.target.value) })}
                    />
                  </Field>
                </Grid>
              )}
              <Grid cols={2}>
                <TextField label="Version" value={link.version} onChange={(v) => update(link.id, { version: v })} />
                <Field label="Effective date (optional)">
                  <Input
                    type="date"
                    value={link.effectiveDate}
                    onChange={(e) => update(link.id, { effectiveDate: e.target.value })}
                  />
                </Field>
              </Grid>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-ink-700">
                  <Toggle
                    checked={link.showInFooter}
                    onChange={(v) => update(link.id, { showInFooter: v })}
                    label="Show in footer"
                  />
                  Show in footer
                </label>
                <label className="flex items-center gap-2 text-sm text-ink-700">
                  <Toggle
                    checked={link.showAtSignup}
                    onChange={(v) => update(link.id, { showAtSignup: v })}
                    label="Show at signup"
                  />
                  Show at signup
                </label>
                <div className="ml-auto flex flex-wrap gap-2">
                  {isPage && (
                    <Button
                      variant={openEditor === link.id ? "secondary" : "ghost"}
                      size="sm"
                      leftIcon={<FileText className="size-3.5" />}
                      onClick={() => setOpenEditor((o) => (o === link.id ? null : link.id))}
                    >
                      {openEditor === link.id ? "Hide text" : readOnly ? "View text" : "Paste text"}
                      {saved && saved.localesWithText.length > 0 && (
                        <span className="ml-1 text-ink-400">({saved.localesWithText.join(", ").toUpperCase()})</span>
                      )}
                    </Button>
                  )}
                  {saved && isLegalLinkPublished(stored, saved) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<ExternalLink className="size-3.5" />}
                      onClick={() => window.open(legalHref(stored, saved), "_blank", "noopener")}
                    >
                      Open
                    </Button>
                  )}
                  {link.role && !readOnly && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Mail className="size-3.5" />}
                      loading={notifying === link.role}
                      onClick={() => onNotify(link.role as LegalRole, link.label)}
                    >
                      Notify users
                    </Button>
                  )}
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Trash2 className="size-3.5" />}
                      onClick={() => remove(link)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
              {isPage && openEditor === link.id && (
                <LegalTextEditor
                  link={saved ?? link}
                  saved={!!saved && !dirty}
                  sections={draft.links.filter((l) => l.source === "section" && l.parentId === link.id)}
                />
              )}
            </Section>
          );
        })}
      </div>

      {!readOnly && (
        <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={addBlank}>
          Add custom document
        </Button>
      )}
    </div>
  );
}

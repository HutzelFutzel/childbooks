"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Building2, CornerDownRight, ExternalLink, FileText, Link2, Plus } from "lucide-react";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/buttonStyles";
import { Popover } from "../../../components/Popover";
import { StickyActionBar } from "../../../components/StickyActionBar";
import { Tabs } from "../../../components/Tabs";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import {
  LEGAL_DOC_CATALOG,
  blankLegalLink,
  isLegalLinkPublished,
  legalCatalogEntry,
  legalHref,
  legalLinkFromCatalog,
  type LegalCatalogEntry,
  type LegalConfig,
  type LegalLink,
  type LegalNeed,
  type LegalRole,
} from "../../../../core/config/legal";
import { missingLegalFacts } from "../../../../core/config/legalFacts";
import { LegalTextEditor } from "./LegalTextEditor";
import { LegalDocSettings } from "./LegalDocSettings";
import { LegalFactsPanel } from "./LegalFactsPanel";
import { TONE_BADGE, TONE_DOT, legalDocStatus, type DocStatus } from "./legalDocStatus";
import { OverflowItem, OverflowMenu } from "../products/parts";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";

const FACTS = "facts";

const NEED_TONE: Record<LegalNeed, "danger" | "accent" | "neutral"> = {
  required: "danger",
  conditional: "neutral",
  recommended: "accent",
};

/** An id for a catalogue document: its role when free (keeps `legalTexts/terms` readable). */
function catalogId(draft: LegalConfig, entry: LegalCatalogEntry): string {
  return draft.links.some((l) => l.id === entry.role) ? blankLegalLink().id : entry.role;
}

/** Pages with their chapters right under them, then external links and loose chapters. */
function orderForList(links: LegalLink[]): { link: LegalLink; nested: boolean }[] {
  const pages = links.filter((l) => l.source === "page");
  const pageIds = new Set(pages.map((p) => p.id));
  const out: { link: LegalLink; nested: boolean }[] = [];
  for (const page of pages) {
    out.push({ link: page, nested: false });
    for (const l of links) if (l.source === "section" && l.parentId === page.id) out.push({ link: l, nested: true });
  }
  for (const l of links) {
    if (l.source === "external" || (l.source === "section" && !pageIds.has(l.parentId))) out.push({ link: l, nested: false });
  }
  return out;
}

function NavItem({
  active,
  onClick,
  icon,
  title,
  meta,
  dot,
  nested,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  meta: string;
  dot?: string;
  nested?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors pointer-coarse:min-h-11",
        nested && "pl-7",
        active ? "bg-ink-900 text-white" : "text-ink-700 hover:bg-ink-50",
      )}
    >
      <span className={cn("shrink-0", active ? "text-white/70" : "text-ink-400")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className={cn("block truncate text-xs", active ? "text-white/60" : "text-ink-500")}>{meta}</span>
      </span>
      {dot && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot)} />}
    </button>
  );
}

/**
 * Legal & Privacy → Documents. One list on the left (business details first,
 * then every document with its chapters), the selected item on the right.
 * Structure, settings and business details are one draft saved together from
 * the bar at the bottom; each language's text is published on its own from
 * the editor (texts live in `legalTexts/*`, archived per version).
 */
export function LegalDocsTab() {
  const stored = useAppConfigStore((s) => s.legal);
  const save = useAppConfigStore((s) => s.saveLegal);
  const notify = useAppConfigStore((s) => s.notifyPolicyUpdate);
  const readOnly = useReadOnly();

  const [draft, setDraft] = useState<LegalConfig>(stored);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [selected, setSelected] = useState<string>(() =>
    missingLegalFacts(stored.facts).length > 0 ? FACTS : (stored.links[0]?.id ?? FACTS),
  );
  const [view, setView] = useState<"text" | "settings">("text");
  useUnsavedChanges(dirty, { save: () => onSave() });

  useEffect(() => {
    if (!dirty) setDraft(stored);
  }, [stored, dirty]);

  const storedById = useMemo(() => new Map(stored.links.map((l) => [l.id, l])), [stored]);
  /** The draft, with each document's text languages taken from what is saved (server-owned). */
  const statusConfig: LegalConfig = useMemo(
    () => ({
      ...draft,
      links: draft.links.map((l) => ({ ...l, localesWithText: storedById.get(l.id)?.localesWithText ?? [] })),
    }),
    [draft, storedById],
  );
  const statusOf = (link: LegalLink): DocStatus => legalDocStatus(statusConfig, link, storedById.has(link.id));

  const patchDraft = (fn: (d: LegalConfig) => LegalConfig) => {
    setDraft(fn);
    setDirty(true);
  };
  const update = (id: string, patch: Partial<LegalLink>) =>
    patchDraft((d) => ({ ...d, links: d.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const setFact = (key: string, value: string) =>
    patchDraft((d) => {
      const facts = { ...d.facts, [key]: value };
      if (!value) delete facts[key];
      return { ...d, facts };
    });

  const select = (id: string) => {
    setSelected(id);
    const link = draft.links.find((l) => l.id === id);
    setView(link?.source === "page" ? "text" : "settings");
  };

  const addCatalog = (entry: LegalCatalogEntry) => {
    const id = catalogId(draft, entry);
    patchDraft((d) => ({ ...d, links: [...d.links, legalLinkFromCatalog(entry, id, d.links)] }));
    setSelected(id);
    setView("settings");
  };
  const addBlank = () => {
    const link = { ...blankLegalLink(), label: "New document" };
    patchDraft((d) => ({ ...d, links: [...d.links, link] }));
    setSelected(link.id);
    setView("settings");
  };

  const remove = async (link: LegalLink) => {
    const hasText = !!storedById.get(link.id)?.localesWithText.length;
    if (
      !(await adminConfirm({
        message: hasText
          ? `Remove "${link.label}"? Its texts and archive are kept and come back if you add the same document again.`
          : `Remove "${link.label}"?`,
        confirmLabel: "Remove",
        danger: true,
      }))
    )
      return;
    patchDraft((d) => ({ ...d, links: d.links.filter((l) => l.id !== link.id) }));
    setSelected(FACTS);
  };

  async function onSave() {
    setSaving(true);
    try {
      await save(draft);
      setDirty(false);
      toast.success("Changes saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  const onNotify = async (role: LegalRole, label: string) => {
    if (dirty) {
      toast.error("Save your changes first, then notify users.");
      return;
    }
    if (
      !(await adminConfirm({
        message: `Email ALL users about the updated "${label}"? This sends the "Policy update" email once per user for the current version.`,
        confirmLabel: "Send emails",
        danger: true,
      }))
    )
      return;
    setNotifying(true);
    try {
      const { recipients, sent } = await notify(role);
      toast.success(`Notified users — ${sent} sent of ${recipients} accounts.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send notifications.");
    } finally {
      setNotifying(false);
    }
  };

  const listed = orderForList(draft.links);
  const missingDocs = LEGAL_DOC_CATALOG.filter((e) => !draft.links.some((l) => l.role === e.role));
  const missingRequired = missingDocs.filter((e) => e.need === "required").length;
  const liveCount = draft.links.filter((l) => statusOf(l).tone === "live").length;
  const missingFacts = missingLegalFacts(draft.facts);
  const link = draft.links.find((l) => l.id === selected);

  return (
    <div className="space-y-5">
      {/* Overview */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-100 bg-white px-5 py-4">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink-900">
            {liveCount} of {draft.links.length} document{draft.links.length === 1 ? "" : "s"} live
          </div>
          <div className="text-xs text-ink-500">
            {missingRequired > 0
              ? `${missingRequired} required document${missingRequired === 1 ? "" : "s"} not added yet. Use Add document.`
              : missingFacts.length > 0
                ? `${missingFacts.length} required business detail${missingFacts.length === 1 ? "" : "s"} missing.`
                : "Not legal advice. Have a lawyer or legal-text service check the texts."}
          </div>
        </div>
        <div className="flex items-center gap-5" role="group" aria-label="Markets">
          {(
            [
              ["euMode", "EU market"],
              ["usMode", "US market"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm text-ink-700">
              <Toggle checked={draft[key]} onChange={(v) => patchDraft((d) => ({ ...d, [key]: v }))} label={label} />
              {label}
            </label>
          ))}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        {/* List */}
        <nav aria-label="Legal documents" className="space-y-1 rounded-2xl border border-ink-100 bg-white p-2 lg:sticky lg:top-4">
          <NavItem
            active={selected === FACTS}
            onClick={() => select(FACTS)}
            icon={<Building2 className="size-4" />}
            title="Business details"
            meta={missingFacts.length > 0 ? `${missingFacts.length} missing` : "Complete"}
            dot={missingFacts.length > 0 ? TONE_DOT.todo : TONE_DOT.live}
          />
          <div className="px-3 pb-1 pt-3 text-xs font-medium text-ink-400">Documents</div>
          {listed.map(({ link: l, nested }) => {
            const status = statusOf(l);
            return (
              <NavItem
                key={l.id}
                active={selected === l.id}
                onClick={() => select(l.id)}
                nested={nested}
                icon={
                  nested ? (
                    <CornerDownRight className="size-4" />
                  ) : l.source === "external" ? (
                    <Link2 className="size-4" />
                  ) : (
                    <FileText className="size-4" />
                  )
                }
                title={l.label || "Untitled"}
                meta={status.label}
                dot={TONE_DOT[status.tone]}
              />
            );
          })}
          {!readOnly && (
            <div className="px-1 pb-1 pt-2">
              <Popover
                align="start"
                panelClassName="w-80 max-h-[28rem] overflow-y-auto rounded-xl p-1"
                trigger={
                  <span className={buttonClass({ variant: "secondary", size: "sm" })}>
                    <Plus aria-hidden className="size-3.5" /> Add document
                  </span>
                }
              >
                {(close) => (
                  <div className="py-0.5">
                    {missingDocs.map((entry) => (
                      <button
                        key={entry.role}
                        type="button"
                        onClick={() => {
                          addCatalog(entry);
                          close();
                        }}
                        className="flex w-full flex-col items-start gap-1 rounded-lg px-3 py-2 text-left hover:bg-ink-50"
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-medium text-ink-800">{entry.label}</span>
                          <Badge tone={NEED_TONE[entry.need]}>{entry.need}</Badge>
                        </span>
                        <span className="text-xs leading-relaxed text-ink-500">{entry.why}</span>
                      </button>
                    ))}
                    {missingDocs.length > 0 && <div className="my-1 border-t border-ink-100" />}
                    <button
                      type="button"
                      onClick={() => {
                        addBlank();
                        close();
                      }}
                      className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-ink-50"
                    >
                      <span className="text-sm font-medium text-ink-800">Custom document</span>
                      <span className="text-xs text-ink-500">Any other page or link.</span>
                    </button>
                  </div>
                )}
              </Popover>
            </div>
          )}
        </nav>

        {/* Detail */}
        <div className="min-w-0">
          {selected === FACTS || !link ? (
            <LegalFactsPanel facts={draft.facts} onChange={setFact} />
          ) : (
            <DocDetail
              key={link.id}
              config={statusConfig}
              stored={stored}
              link={link}
              status={statusOf(link)}
              view={view}
              onView={setView}
              dirty={dirty}
              update={(patch) => update(link.id, patch)}
              onRemove={() => remove(link)}
              onNotify={() => link.role && onNotify(link.role, link.label)}
              notifying={notifying}
            />
          )}
        </div>
      </div>

      {dirty && !readOnly && (
        <StickyActionBar hint="Unsaved changes to documents, markets or business details.">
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
          <Button size="sm" onClick={onSave} loading={saving}>
            Save changes
          </Button>
        </StickyActionBar>
      )}
    </div>
  );
}

function DocDetail({
  config,
  stored,
  link,
  status,
  view,
  onView,
  dirty,
  update,
  onRemove,
  onNotify,
  notifying,
}: {
  config: LegalConfig;
  stored: LegalConfig;
  link: LegalLink;
  status: DocStatus;
  view: "text" | "settings";
  onView: (v: "text" | "settings") => void;
  dirty: boolean;
  update: (patch: Partial<LegalLink>) => void;
  onRemove: () => void;
  onNotify: () => void;
  notifying: boolean;
}) {
  const readOnly = useReadOnly();
  const saved = stored.links.find((l) => l.id === link.id);
  const why = link.role ? legalCatalogEntry(link.role)?.why : undefined;
  const isPage = link.source === "page";
  const openHref = saved && isLegalLinkPublished(stored, saved) ? legalHref(stored, saved) : "";
  const sections = config.links.filter((l) => l.source === "section" && l.parentId === link.id);
  const tab = isPage ? view : "settings";

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-ink-900">{link.label || "Untitled"}</h2>
            <Badge tone={TONE_BADGE[status.tone]}>{status.label}</Badge>
          </div>
          <p className="text-sm text-ink-600">{status.detail}</p>
          {why && <p className="max-w-2xl text-xs leading-relaxed text-ink-500">{why}</p>}
        </div>
        <div className="flex items-center gap-2">
          {openHref && (
            <a
              href={openHref}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <ExternalLink aria-hidden className="size-3.5" /> Open
            </a>
          )}
          {!readOnly && (
            <OverflowMenu>
              {(close) => (
                <>
                  {link.role && (
                    <OverflowItem
                      label="Email all users about this version…"
                      busy={notifying}
                      disabledReason={dirty ? "Save your changes first." : null}
                      onSelect={() => {
                        close();
                        onNotify();
                      }}
                    />
                  )}
                  <OverflowItem
                    label="Remove document"
                    onSelect={() => {
                      close();
                      onRemove();
                    }}
                  />
                </>
              )}
            </OverflowMenu>
          )}
        </div>
      </header>

      {isPage && (
        <Tabs
          items={[
            { id: "text", label: "Text" },
            { id: "settings", label: "Settings" },
          ]}
          value={tab}
          onChange={(v) => onView(v as "text" | "settings")}
        />
      )}

      {tab === "text" ? (
        <LegalTextEditor link={saved ?? link} saved={!!saved} sections={sections} facts={config.facts} />
      ) : (
        <LegalDocSettings config={config} link={link} update={update} />
      )}
    </div>
  );
}

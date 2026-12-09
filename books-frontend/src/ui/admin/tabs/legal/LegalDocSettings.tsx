"use client";

import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import {
  LEGAL_ROLES,
  legalCatalogEntry,
  legalHref,
  normalizeAnchors,
  toLegalSlug,
  type LegalConfig,
  type LegalLink,
  type LegalRegion,
  type LegalRole,
  type LegalSource,
} from "../../../../core/config/legal";

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "None (extra document)" },
  ...LEGAL_ROLES.map((r) => ({ value: r, label: legalCatalogEntry(r)?.label ?? r })),
];

const REGION_OPTIONS: { value: LegalRegion; label: string }[] = [
  { value: "all", label: "All markets" },
  { value: "eu", label: "EU only" },
  { value: "us", label: "US only" },
];

const SOURCE_OPTIONS: { value: LegalSource; label: string }[] = [
  { value: "page", label: "Its own page on this site" },
  { value: "section", label: "A chapter of another document" },
  { value: "external", label: "An external URL" },
];

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-ink-100 bg-white p-5">
      <div>
        <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
        {hint && <p className="text-xs leading-relaxed text-ink-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <div className="text-sm font-medium text-ink-800">{label}</div>
        <div className="text-xs text-ink-500">{hint}</div>
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** Everything about a document except its text, in three plain groups. */
export function LegalDocSettings({
  config,
  link,
  update,
}: {
  config: LegalConfig;
  link: LegalLink;
  update: (patch: Partial<LegalLink>) => void;
}) {
  const readOnly = useReadOnly();
  const href = legalHref(config, link);
  const pages = config.links.filter((l) => l.source === "page" && l.id !== link.id);

  return (
    <fieldset disabled={readOnly} className="space-y-4">
      <Group title="Basics">
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <Field label="Name" hint="As shown in the footer and links.">
            <Input value={link.label} onChange={(e) => update({ label: e.target.value })} />
          </Field>
          <Field label="Published as">
            <Select
              value={link.source}
              options={SOURCE_OPTIONS}
              onChange={(e) => update({ source: e.target.value as LegalSource })}
            />
          </Field>

          {link.source === "page" && (
            <Field label="Address" hint={`Served at ${href}`}>
              <Input
                value={link.slug}
                placeholder="terms"
                onChange={(e) => update({ slug: e.target.value })}
                onBlur={(e) => update({ slug: toLegalSlug(e.target.value) })}
              />
            </Field>
          )}

          {link.source === "external" && (
            <Field label="URL" className="sm:col-span-2">
              <Input
                type="url"
                value={link.url}
                placeholder="https://…"
                onChange={(e) => update({ url: e.target.value })}
              />
            </Field>
          )}

          {link.source === "section" && (
            <>
              <Field label="Chapter of">
                <Select
                  value={link.parentId}
                  options={[
                    { value: "", label: "Choose…" },
                    ...pages.map((l) => ({ value: l.id, label: l.label || l.slug || "Untitled" })),
                  ]}
                  onChange={(e) => update({ parentId: e.target.value })}
                />
              </Field>
              <Field label="Anchor" hint={href ? `Links go to ${href}` : "Pick the document first."}>
                <Input
                  value={link.slug}
                  placeholder="withdrawal"
                  onChange={(e) => update({ slug: e.target.value })}
                  onBlur={(e) => update({ slug: toLegalSlug(e.target.value) })}
                />
              </Field>
              <Field
                label="Starts at heading"
                hint="The chapter's heading in each language, comma-separated."
                className="sm:col-span-2"
              >
                <Input
                  value={link.anchors.join(", ")}
                  placeholder="Right of withdrawal, Widerrufsbelehrung"
                  // Split around commas only, so typing ", " and inner spaces survive.
                  onChange={(e) => update({ anchors: e.target.value.split(/\s*,\s*/) })}
                  onBlur={(e) => update({ anchors: normalizeAnchors(e.target.value) })}
                />
              </Field>
            </>
          )}
        </div>
      </Group>

      <Group title="Where it shows">
        <div className="space-y-4">
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field label="Market" hint="EU / US documents only show while that market is on.">
              <Select
                value={link.region}
                options={REGION_OPTIONS}
                onChange={(e) => update({ region: e.target.value as LegalRegion })}
              />
            </Field>
            <Field label="Role" hint="Lets the signup line, cookie banner and emails find this document.">
              <Select
                value={link.role ?? ""}
                options={ROLE_OPTIONS}
                onChange={(e) => update({ role: (e.target.value || null) as LegalRole | null })}
              />
            </Field>
          </div>
          <div className="space-y-3 border-t border-ink-100 pt-4">
            <SwitchRow
              label="Footer"
              hint="A link on every page."
              checked={link.showInFooter}
              onChange={(v) => update({ showInFooter: v })}
            />
            <SwitchRow
              label="Signup"
              hint="Named in the consent line when people create an account."
              checked={link.showAtSignup}
              onChange={(v) => update({ showAtSignup: v })}
            />
          </div>
        </div>
      </Group>

      <Group
        title="Version"
        hint="Raise the version for a material change, then publish the new text and notify users. Typo fixes keep the version."
      >
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <Field label="Version">
            <Input value={link.version} onChange={(e) => update({ version: e.target.value })} />
          </Field>
          <Field label="Effective date" hint="Optional.">
            <Input
              type="date"
              value={link.effectiveDate}
              onChange={(e) => update({ effectiveDate: e.target.value })}
            />
          </Field>
        </div>
      </Group>
    </fieldset>
  );
}

/**
 * **Business details**: the single source of truth for the facts that legal
 * texts repeat (who runs the shop, its address, email, VAT ID, …).
 *
 * They are entered once in Admin → Legal documents → Business details and
 * stored with the legal config (`appConfig/legal`, field `facts`; public by
 * nature, they are printed in the Imprint anyway). Pasted texts refer to them
 * as placeholders, `{{contact.email}}`, which are filled in when the page is
 * rendered. Change the address once and the Imprint, Privacy Policy and Terms
 * all follow, in every language.
 *
 * The `/legal-texts` skill (`.claude/skills/legal-texts`) writes texts with
 * these placeholders; keep its fact list in step with {@link LEGAL_FACTS}.
 */
import { z } from "zod";

export const LEGAL_FORMS = ["soleTrader", "ek", "ug", "gmbh", "other"] as const;
export type LegalForm = (typeof LEGAL_FORMS)[number];

export const LEGAL_FORM_LABELS: Record<LegalForm, string> = {
  soleTrader: "Sole trader (Einzelunternehmen)",
  ek: "Registered merchant (e.K.)",
  ug: "UG (haftungsbeschränkt)",
  gmbh: "GmbH",
  other: "Other",
};

export type LegalFactGroup = "business" | "address" | "contact" | "register" | "responsibility";

export const LEGAL_FACT_GROUPS: { id: LegalFactGroup; label: string; hint: string }[] = [
  { id: "business", label: "Business", hint: "Who runs the shop." },
  { id: "address", label: "Address", hint: "Where you can be served legal post. No PO box." },
  { id: "contact", label: "Contact", hint: "Shown as plain text. Make sure every address receives mail." },
  { id: "register", label: "Register & tax", hint: "Only what you have. Never your tax number (Steuernummer)." },
  { id: "responsibility", label: "Responsibility & privacy", hint: "People and authorities the texts name." },
];

/** When a fact must be filled in: always, only for some legal forms, or never (optional). */
export type LegalFactNeed = "required" | "companies" | "registered" | "optional";

export interface LegalFactDef {
  key: string;
  label: string;
  group: LegalFactGroup;
  need: LegalFactNeed;
  hint?: string;
  placeholder?: string;
  /** `select` facts take one of `options`; `email`/`tel`/`url` pick the input type. */
  type?: "text" | "email" | "tel" | "url" | "select";
  options?: { value: string; label: string }[];
}

export const LEGAL_FACTS: readonly LegalFactDef[] = [
  {
    key: "business.legalForm",
    label: "Legal form",
    group: "business",
    need: "required",
    type: "select",
    options: LEGAL_FORMS.map((v) => ({ value: v, label: LEGAL_FORM_LABELS[v] })),
  },
  {
    key: "business.name",
    label: "Legal name",
    group: "business",
    need: "required",
    hint: "Sole trader: your full first and last name. Company: its name with the legal form.",
    placeholder: "Max Mustermann",
  },
  {
    key: "business.tradingName",
    label: "Brand / trading name",
    group: "business",
    need: "optional",
    hint: "Shown next to the legal name (“trading as …”).",
    placeholder: "Childbook Studio",
  },
  {
    key: "business.representative",
    label: "Managing director",
    group: "business",
    need: "companies",
    hint: "Who represents the company (Geschäftsführer). Only for UG / GmbH.",
  },
  { key: "address.street", label: "Street and number", group: "address", need: "required", placeholder: "Musterstraße 1" },
  { key: "address.postalCode", label: "Postal code", group: "address", need: "required", placeholder: "10115" },
  { key: "address.city", label: "City", group: "address", need: "required", placeholder: "Berlin" },
  { key: "address.country", label: "Country", group: "address", need: "required", placeholder: "Deutschland / Germany" },
  {
    key: "contact.email",
    label: "Legal email",
    group: "contact",
    need: "required",
    type: "email",
    hint: "Required by § 5 DDG. A dedicated alias keeps spam out of your main inbox.",
    placeholder: "legal@childbook.studio",
  },
  {
    key: "contact.phone",
    label: "Phone",
    group: "contact",
    need: "optional",
    type: "tel",
    hint: "Not strictly required, but the safe choice as the second fast contact channel.",
    placeholder: "+49 30 1234567",
  },
  {
    key: "contact.privacyEmail",
    label: "Privacy email",
    group: "contact",
    need: "optional",
    type: "email",
    hint: "For data requests. The Privacy Policy falls back to the legal email when empty.",
    placeholder: "privacy@childbook.studio",
  },
  { key: "contact.website", label: "Website", group: "contact", need: "optional", type: "url", placeholder: "https://childbook.studio" },
  {
    key: "register.court",
    label: "Register court",
    group: "register",
    need: "registered",
    hint: "e.K., UG and GmbH only.",
    placeholder: "Amtsgericht Berlin-Charlottenburg",
  },
  { key: "register.number", label: "Register number", group: "register", need: "registered", placeholder: "HRB 123456" },
  {
    key: "tax.vatId",
    label: "VAT ID (USt-IdNr.)",
    group: "register",
    need: "optional",
    hint: "Only if you have one. Small businesses (Kleinunternehmer) often don't.",
    placeholder: "DE123456789",
  },
  {
    key: "tax.businessId",
    label: "Business ID (W-IdNr.)",
    group: "register",
    need: "optional",
    hint: "Only once the tax office has issued one.",
    placeholder: "DE123456789-00001",
  },
  {
    key: "content.responsible",
    label: "Responsible for content",
    group: "responsibility",
    need: "required",
    hint: "§ 18 (2) MStV, needed because of the blog. Usually you.",
    placeholder: "Max Mustermann",
  },
  {
    key: "privacy.dpo",
    label: "Data protection officer",
    group: "responsibility",
    need: "optional",
    hint: "Only if you appointed one (usually from 20 people handling personal data).",
  },
  {
    key: "privacy.authority",
    label: "Data protection authority",
    group: "responsibility",
    need: "optional",
    hint: "The supervisory authority of your federal state, named in the Privacy Policy.",
    placeholder: "Berliner Beauftragte für Datenschutz und Informationsfreiheit",
  },
];

/** Placeholders computed from other facts. */
export const DERIVED_LEGAL_FACTS: readonly { key: string; label: string; hint: string }[] = [
  { key: "address.full", label: "Full address", hint: "Street, postal code + city, country on separate lines." },
  { key: "business.displayName", label: "Name with brand", hint: "“Legal name, trading as Brand”, or just the legal name." },
  { key: "contact.privacyEmailOrLegal", label: "Privacy email (or legal email)", hint: "The privacy email, falling back to the legal email." },
];

export type LegalFacts = Record<string, string>;

const FACT_KEYS = new Set(LEGAL_FACTS.map((f) => f.key));
const ALL_KEYS = new Set([...FACT_KEYS, ...DERIVED_LEGAL_FACTS.map((f) => f.key)]);

export function legalFactDef(key: string): LegalFactDef | undefined {
  return LEGAL_FACTS.find((f) => f.key === key);
}

/** The label of a fact or derived fact (the key itself when unknown). */
export function legalFactLabel(key: string): string {
  return legalFactDef(key)?.label ?? DERIVED_LEGAL_FACTS.find((f) => f.key === key)?.label ?? key;
}

export const MAX_LEGAL_FACT_CHARS = 500;

/** Known keys only, trimmed strings; empty values dropped. */
export function normalizeLegalFacts(input: unknown): LegalFacts {
  const out: LegalFacts = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!FACT_KEYS.has(key) || typeof raw !== "string") continue;
    const value = raw.trim().slice(0, MAX_LEGAL_FACT_CHARS);
    if (!value) continue;
    if (key === "business.legalForm" && !(LEGAL_FORMS as readonly string[]).includes(value)) continue;
    out[key] = value;
  }
  return out;
}

export const legalFactsSchema = z.record(z.string(), z.string().max(MAX_LEGAL_FACT_CHARS));

/** Whether a fact must be filled in, given the legal form chosen. */
export function isLegalFactRequired(def: LegalFactDef, facts: LegalFacts): boolean {
  const form = facts["business.legalForm"] as LegalForm | undefined;
  switch (def.need) {
    case "required":
      return true;
    case "companies":
      return form === "ug" || form === "gmbh";
    case "registered":
      return form === "ek" || form === "ug" || form === "gmbh";
    default:
      return false;
  }
}

/** Facts that are required for the chosen legal form but still empty. */
export function missingLegalFacts(facts: LegalFacts): LegalFactDef[] {
  return LEGAL_FACTS.filter((f) => isLegalFactRequired(f, facts) && !facts[f.key]?.trim());
}

/** Every placeholder value: the facts plus the derived ones. Empty when unknown. */
export function resolveLegalFacts(facts: LegalFacts): LegalFacts {
  const out: LegalFacts = { ...facts };
  const cityLine = [facts["address.postalCode"], facts["address.city"]].filter(Boolean).join(" ");
  out["address.full"] = [facts["address.street"], cityLine, facts["address.country"]].filter(Boolean).join("\n");
  const name = facts["business.name"] ?? "";
  const brand = facts["business.tradingName"] ?? "";
  out["business.displayName"] = name && brand && brand !== name ? `${name}, trading as ${brand}` : name || brand;
  out["contact.privacyEmailOrLegal"] = facts["contact.privacyEmail"] || facts["contact.email"] || "";
  if (facts["business.legalForm"]) {
    out["business.legalForm"] = LEGAL_FORM_LABELS[facts["business.legalForm"] as LegalForm] ?? facts["business.legalForm"];
  }
  return out;
}

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z][\w.]*)\s*\}\}/g;

/** The distinct placeholder keys a text uses, in order of first use. */
export function findLegalPlaceholders(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(PLACEHOLDER_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Placeholders in a text that aren't facts at all (typos) or that are empty right now. */
export function checkLegalPlaceholders(
  body: string,
  facts: LegalFacts,
): { unknown: string[]; empty: string[] } {
  const values = resolveLegalFacts(facts);
  const used = findLegalPlaceholders(body);
  return {
    unknown: used.filter((k) => !ALL_KEYS.has(k)),
    empty: used.filter((k) => ALL_KEYS.has(k) && !values[k]?.trim()),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Escape Markdown syntax in a value so a name like `*Studio*` stays literal.
 * `_` is left alone: GFM ignores it inside words, and escaping it would break
 * email autolinks like `first_last@…`.
 */
function escapeMarkdown(s: string): string {
  return s.replace(/([\\`*[\]<>#|])/g, "\\$1");
}

/**
 * Fill a text's placeholders with the business details. Values are escaped for
 * the text's format; line breaks (the full address) become hard breaks.
 * `missing` decides what an empty or unknown placeholder becomes: nothing on
 * the public page, a visible marker in the admin preview.
 */
export function fillLegalPlaceholders(
  body: string,
  format: "markdown" | "html",
  facts: LegalFacts,
  missing: (key: string) => string = () => "",
): string {
  const values = resolveLegalFacts(facts);
  return body.replace(PLACEHOLDER_RE, (_m, key: string) => {
    const value = values[key]?.trim();
    if (!value) return missing(key);
    const lines = value.split(/\r?\n/);
    return format === "html"
      ? lines.map(escapeHtml).join("<br>")
      : lines.map(escapeMarkdown).join("  \n");
  });
}

/** The marker the admin preview shows for an empty placeholder. */
export function legalPlaceholderMarker(format: "markdown" | "html"): (key: string) => string {
  return (key) => {
    const text = `[missing: ${legalFactLabel(key)}]`;
    return format === "html" ? `<mark>${escapeHtml(text)}</mark>` : `**${escapeMarkdown(text)}**`;
  };
}

// ---- Imprint template --------------------------------------------------------

/**
 * A ready Imprint in Markdown, built from placeholders, so it follows the
 * business details by itself. Lines for facts that don't apply (no register
 * entry, no VAT ID) are left out based on the facts as they are now; the
 * `/legal-texts` skill writes fuller texts.
 */
export function imprintTemplate(locale: string, facts: LegalFacts): string {
  const de = locale.split("-")[0] === "de";
  const has = (k: string) => !!facts[k]?.trim();
  const form = facts["business.legalForm"] as LegalForm | undefined;
  const company = form === "ug" || form === "gmbh";
  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);

  push(de ? "# Impressum" : "# Imprint", "");
  push(de ? "## Angaben gemäß § 5 DDG" : "## Information pursuant to § 5 DDG (German Digital Services Act)", "");
  push(
    has("business.tradingName")
      ? `{{business.name}}  \n${de ? "handelnd unter" : "trading as"} „{{business.tradingName}}“  `
      : "{{business.name}}  ",
  );
  push("{{address.full}}", "");
  if (company) push(`${de ? "Vertreten durch" : "Represented by"}: {{business.representative}}`, "");

  push(de ? "## Kontakt" : "## Contact", "");
  if (has("contact.phone")) push(`${de ? "Telefon" : "Phone"}: {{contact.phone}}  `);
  push(`${de ? "E-Mail" : "Email"}: {{contact.email}}`, "");

  if (form === "ek" || company) {
    push(de ? "## Registereintrag" : "## Register entry", "");
    push(`${de ? "Registergericht" : "Register court"}: {{register.court}}  `);
    push(`${de ? "Registernummer" : "Registration number"}: {{register.number}}`, "");
  }
  if (has("tax.vatId") || has("tax.businessId")) {
    push(de ? "## Umsatzsteuer-ID" : "## VAT ID", "");
    if (has("tax.vatId")) {
      push(
        de
          ? "Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: {{tax.vatId}}  "
          : "VAT identification number pursuant to § 27a UStG: {{tax.vatId}}  ",
      );
    }
    if (has("tax.businessId")) {
      push(de ? "Wirtschafts-Identifikationsnummer: {{tax.businessId}}" : "Business identification number: {{tax.businessId}}");
    }
    push("");
  }

  push(
    de ? "## Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV" : "## Responsible for content pursuant to § 18 (2) MStV",
    "",
    "{{content.responsible}}  ",
    "{{address.full}}",
    "",
  );
  push(de ? "## Verbraucherstreitbeilegung" : "## Consumer dispute resolution", "");
  push(
    de
      ? "Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen."
      : "We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.",
  );
  return lines.join("\n").replace(/ +\n\n/g, "\n\n") + "\n";
}

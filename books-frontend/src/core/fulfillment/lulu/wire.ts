/**
 * Lulu Print API wire shapes (only the fields we use) and pure mappers between
 * those shapes and our provider-agnostic domain types. Keeping this isolated
 * means no Lulu-specific JSON ever leaks past the adapter.
 *
 * Reference: https://api.lulu.com/docs/ (OpenAPI: /api-docs/openapi-specs/openapi_public.yml)
 */
import type {
  AddressValidation,
  AddressWarning,
  FulfillmentOrder,
  Money,
  OrderStage,
  Quote,
  ShipmentInfo,
  ShippingMethod,
  ShippingOption,
  StatusWebhook,
  SuggestedAddress,
} from "../types";

// ---- Shared sub-shapes ----------------------------------------------------

/** A reference to a print-ready file Lulu downloads from a public URL. */
export interface LuluSourceFile {
  source_url: string;
}

export interface LuluShippingAddress {
  name?: string;
  street1?: string;
  street2?: string;
  city?: string;
  state_code?: string;
  country_code: string;
  postcode?: string;
  phone_number?: string;
  email?: string;
  /**
   * The recipient's own tax id. Lulu REQUIRES it for Brazil (CPF/CNPJ), Chile
   * (RUT) and Mexico (RFC) and accepts it unvalidated for a long tail of
   * others; it standardizes the format itself, so separators are fine.
   *
   * Only enforced on print-job creation — a cost calculation for Brazil
   * succeeds without it, which is why checkout has to collect it up front
   * rather than discovering the requirement after payment.
   */
  recipient_tax_id?: string;
}

// ---- Outbound (request) shapes -------------------------------------------

/** Line item for a print job (page count is inferred from the interior PDF). */
export interface LuluPrintJobLineItem {
  external_id?: string;
  title: string;
  quantity: number;
  printable_normalization: {
    pod_package_id: string;
    interior: LuluSourceFile;
    cover: LuluSourceFile;
    /** Linen wrap only: spine foil lines, 42 characters together at most. */
    foil_stamp_title_text?: string;
    foil_stamp_author_text?: string;
  };
}

export interface LuluPrintJobRequest {
  contact_email?: string;
  external_id?: string;
  line_items: LuluPrintJobLineItem[];
  shipping_address: LuluShippingAddress;
  /** Shipping speed: MAIL | PRIORITY_MAIL | GROUND | EXPEDITED | EXPRESS. */
  shipping_level: string;
}

/** Line item for a cost calculation (no files; page count supplied explicitly). */
export interface LuluCostLineItem {
  page_count: number;
  pod_package_id: string;
  quantity: number;
}

export interface LuluCostRequest {
  line_items: LuluCostLineItem[];
  shipping_address: LuluShippingAddress;
  shipping_level: string;
}

/**
 * `POST /shipping-options/` — every service Lulu runs to a destination.
 *
 * Note how little it needs: a country is enough. No street, no postcode, no
 * phone. That's the difference between asking "what reaches here" and asking
 * "price this order", and it's why coverage can be swept worldwide.
 */
export interface LuluShippingOptionsRequest {
  /** Lulu quotes in AUD, CAD, EUR, GBP or USD. Defaults to USD. */
  currency?: string;
  line_items: LuluCostLineItem[];
  shipping_address: {
    country: string;
    /** ISO-3166-2 subdivision; required by some countries for accurate results. */
    state?: string;
    city?: string;
    postcode?: string;
  };
}

// ---- Inbound (response) shapes -------------------------------------------

/**
 * The shipping address as Lulu echoes it back, with its validation verdict
 * attached. Returned by BOTH the cost calculation and the print job, so the
 * correction is available while the customer is still typing.
 */
export interface LuluValidatedAddress {
  street1?: string;
  street2?: string;
  city?: string;
  state_code?: string;
  postcode?: string;
  country_code?: string;
  /**
   * Documented as an array, but Lulu's own examples show a bare object — hence
   * the union. {@link normalizeWarnings} accepts either.
   */
  warnings?: LuluAddressWarning[] | LuluAddressWarning;
  /**
   * Typed loosely on purpose. The spec says every field is a string, but Lulu's
   * own documented example returns `postcode: 23552` (a number) and
   * `state_code: null`, so {@link text} coerces rather than trusting the schema —
   * a `.trim()` on a number here would throw inside the pricing path.
   */
  suggested_address?: Record<string, unknown>;
}

interface LuluAddressWarning {
  type?: string;
  code?: string;
  /** Where the warning came from (e.g. "external" for the carrier database). */
  path?: string;
  /** Typically "field: submitted -> suggested". */
  message?: string;
}

interface LuluCostBlock {
  total_cost_excl_tax?: string;
  total_cost_incl_tax?: string;
  currency?: string;
}

interface LuluCostResponse {
  line_item_costs?: LuluCostBlock[];
  shipping_cost?: LuluCostBlock;
  total_cost_excl_tax?: string;
  total_cost_incl_tax?: string;
  total_tax?: string;
  currency?: string;
  /** The address we asked it to price, with the carrier's verdict on it. */
  shipping_address?: LuluValidatedAddress;
}

/** One entry from `POST /shipping-options/`. */
export interface LuluShippingOption {
  id?: number;
  /** MAIL | PRIORITY_MAIL | GROUND_HD | GROUND_BUS | GROUND | EXPEDITED | EXPRESS */
  level?: string;
  /** Decimal string, and null unless quantity + currency were both supplied. */
  cost_excl_tax?: string | null;
  currency?: string;
  /** Business days from start of production to delivery. */
  total_days_min?: number;
  total_days_max?: number;
  transit_time?: number;
  traceable?: boolean;
  postbox_ok?: boolean;
  home_only?: boolean;
  business_only?: boolean;
}

interface LuluPrintJobStatus {
  name?: string;
  message?: string;
  /**
   * What Lulu actually sends: notes keyed by kind (`info`, `error`, …), each a
   * string or a list of them. A rejection's reason lives here, often only on
   * the line item.
   */
  messages?: Record<string, unknown>;
  /** When the job entered this status (ISO 8601). Orders webhook deliveries. */
  changed?: string;
}

/** The human text in a Lulu status, whichever shape it came in. */
function statusNote(status: LuluPrintJobStatus | undefined): string | null {
  if (!status) return null;
  if (typeof status.message === "string" && status.message.trim()) return status.message.trim();
  const parts: string[] = [];
  for (const [kind, value] of Object.entries(status.messages ?? {})) {
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (typeof item === "string" && item.trim()) parts.push(kind === "info" ? item.trim() : `${kind}: ${item.trim()}`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

interface LuluPrintJobLineItemResponse {
  tracking_id?: string;
  tracking_urls?: string[];
  carrier_name?: string;
  status?: LuluPrintJobStatus;
}

export interface LuluPrintJobResponse {
  id?: number | string;
  external_id?: string;
  status?: LuluPrintJobStatus;
  line_items?: LuluPrintJobLineItemResponse[];
  /** The address the job was placed with, plus the carrier's verdict on it. */
  shipping_address?: LuluValidatedAddress;
  /**
   * What Lulu charges US. `total_cost_incl_tax` is the headline; the excl-tax
   * total + tax split lets bookkeeping deduct reclaimable VAT. Costs may be
   * absent on creation (Lulu finalizes them after file validation) and arrive
   * later via status webhooks.
   */
  costs?: {
    total_cost_incl_tax?: string;
    total_cost_excl_tax?: string;
    total_tax?: string;
    currency?: string;
  };
}

/** Webhook configuration returned by `/webhooks/`. */
export interface LuluWebhook {
  id?: string;
  url?: string;
  is_active?: boolean;
  topics?: string[];
}

/** The envelope Lulu POSTs to a webhook URL: `{ topic, data }`. */
export interface LuluWebhookEnvelope {
  topic?: string;
  data?: LuluPrintJobResponse;
}

interface LuluCoverDimensionsResponse {
  // Lulu returns these as decimal strings (e.g. "920.000"), in points by default.
  width?: number | string;
  height?: number | string;
  unit?: string;
}

// ---- Mappers --------------------------------------------------------------

const DEFAULT_CURRENCY = "USD";

function money(amount: string | undefined, currency: string | undefined): Money {
  return { amount: amount ?? "0", currency: currency ?? DEFAULT_CURRENCY };
}

/** A trimmed string from an untyped field, or undefined for anything empty. */
function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/** Lulu documents `warnings` as an array but exemplifies a bare object. */
function normalizeWarnings(
  raw: LuluAddressWarning[] | LuluAddressWarning | undefined,
): AddressWarning[] {
  const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  return list.flatMap((w) => {
    const message = text(w.message);
    if (!message) return [];
    // Messages read "street1: Holstenstr. 40 -> Holstenstraße 40", so the part
    // before the colon names the field the carrier changed.
    const field = message.includes(":") ? message.slice(0, message.indexOf(":")).trim() : undefined;
    return [{ code: (text(w.code) ?? "WARNING").toUpperCase(), message, ...(field ? { field } : {}) }];
  });
}

/** The code Lulu uses when validation rewrote a field and can suggest the fix. */
const CORRECTABLE_CODE = "REPLACED";

/**
 * Loose equality for address parts: case, spacing and punctuation don't count.
 *
 * Letters and digits of ANY script are kept. Stripping to `a-z0-9` reduced every
 * non-Latin part ("東京", "Москва") to the empty string, so two genuinely
 * different values compared equal and a real correction was never offered. NFKC
 * first, so an accent typed as one character and as base + combining mark (which
 * look identical) are the same thing.
 */
function samePart(a: string | undefined, b: string | undefined): boolean {
  const norm = (v: string | undefined) =>
    (v ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, "");
  return norm(a) === norm(b);
}

const wordsOf = (v: string | undefined): string[] =>
  (v ?? "").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

/**
 * Whether `newLine1` now contains everything in `line2` that `oldLine1` didn't
 * already — i.e. the carrier moved the second line up into the street line.
 *
 * Counted word by word rather than "is it somewhere in there": line 2 `18` is
 * not absorbed by `18 Main St` -> `18 Main Street` (the 18 was already there),
 * but is by `18 Main St` -> `18 Main St #18`.
 */
function absorbsLine2(
  newLine1: string,
  oldLine1: string | undefined,
  line2: string | undefined,
): boolean {
  const wanted = wordsOf(line2);
  if (wanted.length === 0) return false;
  const spare = new Map<string, number>();
  for (const w of wordsOf(newLine1)) spare.set(w, (spare.get(w) ?? 0) + 1);
  for (const w of wordsOf(oldLine1)) {
    const n = spare.get(w);
    if (n) spare.set(w, n - 1);
  }
  for (const w of wanted) {
    const n = spare.get(w) ?? 0;
    if (n <= 0) return false;
    spare.set(w, n - 1);
  }
  return true;
}

/**
 * The suggested address, reduced to the fields that actually DIFFER from what
 * was submitted — and `null` when nothing does.
 *
 * Lulu returns a `suggested_address` even when it matches, so mapping it
 * verbatim would put a "did you mean…?" prompt in front of customers whose
 * address was already perfect. `echo` is Lulu's copy of what we sent, which
 * makes the comparison exact rather than a guess at the original input.
 */
function mapSuggested(
  suggested: Record<string, unknown> | undefined,
  echo: LuluValidatedAddress,
): SuggestedAddress | null {
  if (!suggested) return null;
  const out: SuggestedAddress = {};
  const consider = (
    key: keyof SuggestedAddress,
    wireKey: string,
    submitted: string | undefined,
  ) => {
    const next = text(suggested[wireKey]);
    // An absent, blank or null suggestion is "no opinion", not "delete this".
    if (!next) return;
    if (samePart(next, submitted)) return;
    out[key] = next;
  };
  consider("line1", "street1", echo.street1);
  consider("line2", "street2", echo.street2);
  // The carrier often folds the unit into the street line ("1850 Sand Hill Road"
  // + "18" -> "1850 Sand Hill Rd #18") and sends `street2: null`. A null is
  // normally "no opinion" (see above), but HERE it means the second line moved:
  // leaving it in place meant adopting the suggestion produced the unit twice,
  // the carrier folded the second copy in again on the next check, and every
  // click on "Use suggested address" added another one.
  //
  // Only when the new street line demonstrably gained the second line's words —
  // an unrelated correction to the street must never delete a "c/o Jane".
  if (
    out.line1 !== undefined &&
    out.line2 === undefined &&
    !text(suggested.street2) &&
    absorbsLine2(out.line1, echo.street1, echo.street2)
  ) {
    out.line2 = "";
  }
  consider("townOrCity", "city", echo.city);
  consider("stateOrCounty", "state_code", echo.state_code);
  consider("postalOrZipCode", "postcode", echo.postcode);
  consider("countryCode", "country_code", echo.country_code);
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * The carrier's verdict on a shipping address, or `undefined` when it had none.
 * Returned alongside prices so checkout can offer the correction BEFORE payment
 * — a mismatch discovered afterwards parks the print job awaiting manual
 * confirmation, with the customer already charged.
 */
export function mapAddressValidation(
  address: LuluValidatedAddress | undefined,
): AddressValidation | undefined {
  if (!address) return undefined;
  const warnings = normalizeWarnings(address.warnings);
  const suggested = mapSuggested(address.suggested_address, address);
  if (warnings.length === 0 && !suggested) return undefined;
  // Lulu routes addresses through Google's validation service and REFUSES to
  // create a print job for one it can't validate. `REPLACED` always arrives with
  // a correction to offer; a warning that brings no suggestion is the other case
  // — "we couldn't make sense of this" — which is fatal, not cosmetic. Reading it
  // structurally beats matching on message text we don't control.
  const correctable = suggested != null || warnings.some((w) => w.code === CORRECTABLE_CODE);
  return { warnings, suggested, severity: correctable ? "warning" : "error" };
}

/**
 * Map a cost-calculation response (for one shipping level) into a single Quote.
 * Lulu returns item + shipping costs together for the requested level.
 */
export function mapCostToQuote(json: LuluCostResponse, shippingLevel: string): Quote {
  const currency = json.currency ?? DEFAULT_CURRENCY;
  const itemsExcl = (json.line_item_costs ?? []).reduce(
    (sum, c) => sum + Number(c.total_cost_excl_tax ?? 0),
    0,
  );
  const addressValidation = mapAddressValidation(json.shipping_address);
  const lineItems = (json.line_item_costs ?? []).map((c) =>
    money(Number(c.total_cost_excl_tax ?? 0).toFixed(2), c.currency ?? currency),
  );
  return {
    shippingMethod: shippingLevel,
    items: money(itemsExcl.toFixed(2), currency),
    ...(lineItems.length > 0 ? { lineItems } : {}),
    shipping: money(json.shipping_cost?.total_cost_excl_tax, json.shipping_cost?.currency ?? currency),
    shipments: [{ cost: money(json.shipping_cost?.total_cost_excl_tax, currency) }],
    ...(addressValidation ? { addressValidation } : {}),
  };
}

/**
 * Map `POST /shipping-options/` entries into domain {@link ShippingOption}s.
 *
 * `methodForLevel` is injected rather than imported because the level↔tier map
 * lives in the provider, which already imports this module. Levels it doesn't
 * recognise (GROUND_HD, GROUND_BUS) are KEPT with an undefined `method`:
 * dropping them would under-report what a country can actually receive, and
 * coverage is the whole point of this call.
 */
export function mapShippingOptions(
  json: LuluShippingOption[] | undefined,
  methodForLevel: (level: string) => ShippingMethod | undefined,
): ShippingOption[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((o) => {
    const level = text(o.level);
    if (!level) return [];
    const amount = text(o.cost_excl_tax);
    return [
      {
        level,
        method: methodForLevel(level),
        ...(typeof o.total_days_min === "number" ? { transitDaysMin: o.total_days_min } : {}),
        ...(typeof o.total_days_max === "number" ? { transitDaysMax: o.total_days_max } : {}),
        traceable: o.traceable ?? false,
        postboxOk: o.postbox_ok ?? false,
        businessOnly: o.business_only ?? false,
        ...(amount ? { cost: money(amount, o.currency) } : {}),
      },
    ];
  });
}

function mapStage(name?: string): OrderStage {
  switch ((name ?? "").toUpperCase()) {
    case "CREATED":
      return "draft";
    case "UNPAID":
    case "PAYMENT_IN_PROGRESS":
    case "PRODUCTION_DELAYED":
      return "onHold";
    case "PRODUCTION_READY":
    case "IN_PRODUCTION":
      return "inProgress";
    case "SHIPPED":
      return "complete";
    case "CANCELED":
      return "cancelled";
    case "REJECTED":
    case "ERROR":
      return "error";
    default:
      return "inProgress";
  }
}

export function mapOrder(json: LuluPrintJobResponse): FulfillmentOrder {
  if (json.id === undefined || json.id === null) {
    return {
      id: "",
      providerId: "print",
      stage: "error",
      shipments: [],
      charges: [],
      issues: ["Provider returned no print job."],
      raw: json,
    };
  }

  const shipments: ShipmentInfo[] = (json.line_items ?? [])
    .filter((li) => li.tracking_id || (li.tracking_urls && li.tracking_urls.length))
    .map((li) => ({
      carrier: li.carrier_name,
      status: li.status?.name,
      trackingUrl: li.tracking_urls?.[0],
      trackingNumber: li.tracking_id,
    }));

  const charges: Money[] = json.costs?.total_cost_incl_tax
    ? [money(json.costs.total_cost_incl_tax, json.costs.currency)]
    : [];
  // The tax portion of the charge, when Lulu breaks it out — lets bookkeeping
  // book the net (excl-tax) cost where VAT is reclaimed.
  const taxCharged: Money | undefined =
    json.costs?.total_tax && Number(json.costs.total_tax) > 0
      ? money(json.costs.total_tax, json.costs.currency)
      : undefined;

  const addressValidation = mapAddressValidation(json.shipping_address);
  // Address warnings ride in `issues` too, so they reach the order's status note
  // and history — a correction the provider makes silently is exactly the kind
  // of thing that strands a paid order in "awaiting confirmation".
  // A dead job's reason is usually on the line item, not the job.
  const stage = mapStage(json.status?.name);
  const jobNote = statusNote(json.status);
  const itemNotes =
    stage === "error" || stage === "onHold"
      ? (json.line_items ?? []).map((li) => statusNote(li.status)).filter((n): n is string => Boolean(n))
      : [];
  const issues = [
    ...(jobNote ? [jobNote] : []),
    ...itemNotes.filter((n) => n !== jobNote),
    ...(addressValidation?.warnings.map((w) => w.message) ?? []),
  ];
  const changedAt = json.status?.changed ? Date.parse(json.status.changed) : NaN;

  return {
    id: String(json.id),
    providerId: "print",
    stage,
    ...(Number.isFinite(changedAt) ? { statusChangedAt: changedAt } : {}),
    merchantReference: json.external_id,
    shipments,
    charges,
    taxCharged,
    issues,
    ...(addressValidation ? { addressValidation } : {}),
    raw: json,
  };
}

/** Map a Lulu webhook configuration to the neutral {@link StatusWebhook}. */
export function mapWebhook(json: LuluWebhook): StatusWebhook {
  return {
    id: String(json.id ?? ""),
    url: json.url ?? "",
    isActive: json.is_active ?? false,
    topics: json.topics,
  };
}

/** Conversion to millimetres for each unit Lulu may report (defaults to points). */
const COVER_UNIT_TO_MM: Record<string, number> = {
  pt: 25.4 / 72, // print points — Lulu's default
  in: 25.4,
  mm: 1,
};

export function mapCoverDimensionsMm(
  json: LuluCoverDimensionsResponse,
): { widthMm: number; heightMm: number } {
  const width = Number(json.width);
  const height = Number(json.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error("Cover dimensions unavailable for this product.");
  }
  const factor = COVER_UNIT_TO_MM[(json.unit ?? "pt").toLowerCase()] ?? COVER_UNIT_TO_MM.pt;
  return { widthMm: width * factor, heightMm: height * factor };
}

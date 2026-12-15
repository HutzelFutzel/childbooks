/**
 * Project debug export: everything we hold about one book, in one file, so an
 * admin can paste it into an AI (or a bug ticket) and ask "what went wrong for
 * this person?".
 *
 * This module is the shared, pure half. It is imported by:
 *   - the server (`functions/src/projectDebugExport.ts`), which gathers the data,
 *   - the admin UI (`ui/admin/analysis/DebugExportModal.tsx`), which offers the
 *     section checkboxes and turns the bundle into Markdown,
 *   - the offline check (`scripts/debug-export-invariants.ts`, `yarn check:debug-export`).
 *
 * ── Keeping it up to date ────────────────────────────────────────────────────
 * An export that silently misses the new thing is worse than none: it reads as
 * "the data says nothing happened". Three things keep it honest, and each one
 * FAILS (compile or CI) instead of drifting:
 *
 *   1. `DEBUG_SECTIONS` is the single list of sections. The server's collectors
 *      are a `Record<DebugSectionId, …>`, so adding a section without a collector
 *      (or the reverse) is a type error.
 *   2. `PROJECT_FIELDS` / `GUIDE_MESSAGE_FIELDS` are mapped types over `Project`
 *      and `GuideMessage`. Adding a field to either type without saying how the
 *      export treats it is a type error. Fields are included by default; that
 *      map is where you opt OUT (with a reason).
 *   3. `DATA_STORE_COVERAGE` names every Firestore collection / per-user
 *      subcollection / KV key the code touches, and which section exports it
 *      (or why none does). `yarn check:debug-export` scans the source tree and
 *      fails on any store missing from this list.
 *
 * Everything else is generic on purpose: stored documents are passed through
 * `sanitizeForExport` whole, so a new field on an existing document appears in
 * the export without anyone touching this file.
 */
import type { PermissionKey } from "../config/permissions";
import type { Project } from "../types";
import type { GuideMessage } from "../guide/session";

/** Bump when the bundle's shape changes in a way a reader (human or AI) should know. */
export const DEBUG_EXPORT_FORMAT_VERSION = 1;

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export type DebugSectionGroup = "book" | "conversation" | "activity" | "commerce" | "raw";

export interface DebugSectionDef {
  id: string;
  title: string;
  /** One line for the checkbox list. */
  description: string;
  group: DebugSectionGroup;
  /** Ticked when the dialog opens. */
  defaultOn: boolean;
  /**
   * Grant the admin needs (besides `analysis.users.pii`, which the whole export
   * requires). Sections they lack are reported as `denied`, never silently empty.
   */
  needs?: PermissionKey;
  /** What the AI should know about how to read this section. Goes in the Markdown. */
  readingNote?: string;
}

export const DEBUG_SECTIONS = [
  {
    id: "overview",
    title: "Overview",
    description: "Admin mirror: stage, milestones, counters, models used, timing, lifetime P&L.",
    group: "book",
    defaultOn: true,
    needs: "analysis.projects",
    readingNote:
      "Server-side summary of the book (`projects/{uid}__{projectId}`), kept up to date from the client's saves and from every billed action. Milestones are first-time timestamps.",
  },
  {
    id: "book",
    title: "Book document",
    description: "The saved book: settings, story text, page plan, cast, pictures, design, authoring state.",
    group: "book",
    defaultOn: true,
    readingNote:
      "The client-authored project document (`users/{uid}/store/project:{projectId}`). It trails the editor by one sync interval. Version trees are collapsed to their current version unless the export was made in full mode; `versions` says how many existed.",
  },
  {
    id: "assets",
    title: "Assets & storage paths",
    description: "Every picture the book references, where it lives in Storage, whether the file exists.",
    group: "book",
    defaultOn: true,
    needs: "analysis.projects",
    readingNote:
      "Blob ids are found by walking the book document; `refs` are the JSON paths that point at each one. `exists=false` means the document references a file that is not in the bucket.",
  },
  {
    id: "transcript",
    title: "Chat transcript",
    description: "The guide conversation exactly as the user saw it (their words and the guide's).",
    group: "conversation",
    defaultOn: true,
    readingNote:
      "Stored beside the book (`users/{uid}/store/guide:{projectId}`), capped to the most recent messages. `applied` lists facts a turn changed; `failed` marks a turn that did not send.",
  },
  {
    id: "guideTurns",
    title: "Guide interpretation log",
    description: "Server log of each chat turn: what the model understood, claims, refusals, outcome, latency.",
    group: "conversation",
    defaultOn: true,
    readingNote:
      "`users/{uid}/guideTurns` (kept 90 days) and `users/{uid}/guideEvents`. A turn is the server's proposal; `outcome` is what the browser reported actually applying.",
  },
  {
    id: "logs",
    title: "Logs",
    description: "System logs for this book (backend + frontend), plus the user's untagged logs during its lifetime.",
    group: "activity",
    defaultOn: true,
    needs: "analysis.logs",
    readingNote:
      "`systemLogs`. Info/warn are kept 30 days, error/fatal 90 days, so an old book may have none. Entries tagged with another book are excluded; untagged entries from the same user are included when 'user logs' is on.",
  },
  {
    id: "runs",
    title: "Actions & provider calls",
    description: "Every billed action (generate, redraw, write story…) with outcome, cost and duration.",
    group: "activity",
    defaultOn: true,
    needs: "analysis.projects",
    readingNote:
      "`actionRuns` (one per user click) and, when requested, the provider calls behind each run from `users/{uid}/usage`.",
  },
  {
    id: "jobs",
    title: "Background jobs",
    description: "Generation jobs and their tasks, render jobs, story revisions, generation quotes.",
    group: "activity",
    defaultOn: true,
    needs: "analysis.projects",
    readingNote:
      "Server-side work queued for this book. A job stuck in `running` or a task with an `error` is usually where a 'nothing happens' report comes from.",
  },
  {
    id: "alerts",
    title: "Admin alerts",
    description: "Alerts raised that mention this book.",
    group: "activity",
    defaultOn: true,
    needs: "analysis.finance",
  },
  {
    id: "orders",
    title: "Orders & fulfillment",
    description: "Payments, orders, print orders (with events), print prep, order snapshots, ebook downloads.",
    group: "commerce",
    defaultOn: true,
    needs: "analysis.orders",
  },
  {
    id: "money",
    title: "Sparks & finance ledger",
    description: "Sparks spent/refunded on this book and finance events booked against it.",
    group: "commerce",
    defaultOn: false,
    needs: "analysis.finance",
  },
  {
    id: "raw",
    title: "Raw documents",
    description: "The stored book and transcript exactly as saved, full version history included. Large.",
    group: "raw",
    defaultOn: false,
    readingNote: "Unprocessed JSON, for when the summarized sections are suspected of hiding the problem.",
  },
] as const satisfies readonly DebugSectionDef[];

export type DebugSectionId = (typeof DEBUG_SECTIONS)[number]["id"];

export const DEBUG_SECTION_IDS: DebugSectionId[] = DEBUG_SECTIONS.map((s) => s.id);

export function isDebugSectionId(value: string): value is DebugSectionId {
  return (DEBUG_SECTION_IDS as string[]).includes(value);
}

export function debugSection(id: DebugSectionId): DebugSectionDef {
  return DEBUG_SECTIONS.find((s) => s.id === id)!;
}

export interface DebugPreset {
  id: string;
  label: string;
  sections: DebugSectionId[];
}

export const DEBUG_PRESETS: DebugPreset[] = [
  { id: "default", label: "Recommended", sections: DEBUG_SECTIONS.filter((s) => s.defaultOn).map((s) => s.id) },
  { id: "everything", label: "Everything", sections: [...DEBUG_SECTION_IDS] },
  { id: "chat", label: "Chat problem", sections: ["overview", "book", "transcript", "guideTurns", "logs"] },
  { id: "generation", label: "Pictures / generation", sections: ["overview", "book", "assets", "runs", "jobs", "logs"] },
  { id: "order", label: "Order / print", sections: ["overview", "orders", "money", "logs", "alerts"] },
];

// ---------------------------------------------------------------------------
// Options & bundle
// ---------------------------------------------------------------------------

export interface DebugExportOptions {
  /** Keep every version in version trees and the large undo fields on chat messages. */
  full: boolean;
  /** Also include the owner's logs that carry no book id, within the book's lifetime. */
  userLogs: boolean;
  /** Max log entries. */
  logLimit: number;
  /** Fetch the provider calls behind each action run (one query per run). */
  runCalls: boolean;
  /** Check each referenced Storage file exists (one request per file, capped). */
  checkFiles: boolean;
}

export const DEFAULT_DEBUG_OPTIONS: DebugExportOptions = {
  full: false,
  userLogs: true,
  logLimit: 400,
  runCalls: false,
  checkFiles: true,
};

export const MAX_LOG_LIMIT = 1000;

export type DebugSectionStatus = "ok" | "empty" | "denied" | "error";

export interface DebugSectionResult {
  status: DebugSectionStatus;
  /** Ready-made Markdown lines that summarize the section (tables, story text…). */
  summary?: string[];
  /** The sanitized documents. Always JSON-safe. */
  data?: unknown;
  /** Truncation and caveats ("only the newest 400 of 1,203 logs"). */
  notes?: string[];
  /** Why the section is denied or failed. */
  error?: string;
}

export interface DebugExportBundle {
  formatVersion: number;
  generatedAt: string;
  /** dev | sandbox | live */
  env: string;
  /** Who made the export (admin uid). */
  exportedBy: string | null;
  key: string;
  uid: string;
  projectId: string;
  title: string | null;
  options: DebugExportOptions;
  /** Requested sections, in registry order. */
  sectionIds: DebugSectionId[];
  sections: Partial<Record<DebugSectionId, DebugSectionResult>>;
}

/** Parse `?sections=a,b` into known ids in registry order; empty/missing means the defaults. */
export function parseSectionList(raw: string | null | undefined): DebugSectionId[] {
  const wanted = new Set(
    String(raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (wanted.size === 0) return DEBUG_PRESETS[0].sections;
  return DEBUG_SECTION_IDS.filter((id) => wanted.has(id));
}

export function parseDebugOptions(q: Record<string, unknown>): DebugExportOptions {
  const flag = (name: keyof DebugExportOptions, fallback: boolean) => {
    const v = q[name];
    if (v === undefined || v === null || v === "") return fallback;
    return v === true || v === "true" || v === "1";
  };
  const limit = Number(q.logLimit);
  return {
    full: flag("full", DEFAULT_DEBUG_OPTIONS.full),
    userLogs: flag("userLogs", DEFAULT_DEBUG_OPTIONS.userLogs),
    runCalls: flag("runCalls", DEFAULT_DEBUG_OPTIONS.runCalls),
    checkFiles: flag("checkFiles", DEFAULT_DEBUG_OPTIONS.checkFiles),
    logLimit:
      Number.isFinite(limit) && limit > 0
        ? Math.min(Math.floor(limit), MAX_LOG_LIMIT)
        : DEFAULT_DEBUG_OPTIONS.logLimit,
  };
}

// ---------------------------------------------------------------------------
// Field coverage (compile-time): every field must be classified
// ---------------------------------------------------------------------------

/**
 * How one field of a document is exported.
 *   - "include": always.
 *   - "full": only in full mode (large and rarely the problem).
 *   - { omit }: never, with the reason.
 */
export type FieldTreatment = "include" | "full" | { omit: string };

/**
 * Every field of `Project`. Adding a field to `Project` without adding it here is
 * a type error — that is the point. Default to "include".
 */
export const PROJECT_FIELDS: { [K in keyof Required<Project>]: FieldTreatment } = {
  id: "include",
  title: "include",
  createdAt: "include",
  updatedAt: "include",
  rev: "include",
  stage: "include",
  config: "include",
  furthestStage: "include",
  analysis: "include",
  anchors: "include",
  screenplay: "include",
  illustrations: "include",
  design: "include",
  removedPages: "include",
  authoringState: "include",
  storyLanguages: "include",
};

/** Every field of a chat message. Same rule as `PROJECT_FIELDS`. */
export const GUIDE_MESSAGE_FIELDS: { [K in keyof Required<GuideMessage>]: FieldTreatment } = {
  id: "include",
  role: "include",
  text: "include",
  at: "include",
  applied: "include",
  skipped: "include",
  failed: "include",
  about: "include",
  // Undo snapshots: whole copies of book fields, large and only useful when the
  // bug is in undo itself.
  before: "full",
  restore: "full",
  changeId: "include",
  pageRefs: "include",
  keys: "include",
  receipt: "include",
  fit: "include",
  quote: "include",
  localized: "include",
  well: "include",
  pending: "include",
};

/** Apply a field map to one record. Fields the map doesn't know (older/newer data) are kept. */
export function applyFieldTreatment(
  record: Record<string, unknown>,
  fields: Record<string, FieldTreatment>,
  full: boolean,
): { value: Record<string, unknown>; unknownFields: string[] } {
  const value: Record<string, unknown> = {};
  const unknownFields: string[] = [];
  for (const [k, v] of Object.entries(record)) {
    const t = fields[k];
    if (t === undefined) {
      unknownFields.push(k);
      value[k] = v;
      continue;
    }
    if (t === "include" || (t === "full" && full)) value[k] = v;
  }
  return { value, unknownFields };
}

// ---------------------------------------------------------------------------
// Data-store coverage (checked by `yarn check:debug-export`)
// ---------------------------------------------------------------------------

export type StoreCoverage = { section: DebugSectionId } | { skip: string };

/**
 * Every place the app stores data, as the source scan names it:
 *   - `name`                    a top-level collection
 *   - `users/{uid}/name`        a per-user subcollection
 *   - `kv:prefix`               a key in the per-user KV store (`users/{uid}/store`)
 *
 * When `yarn check:debug-export` fails because of a new store: if any of its
 * documents can be tied to a single book (a `projectId` field, the id in its key,
 * or its owner during the book's lifetime), add it to a section's collector in
 * `functions/src/projectDebugExport.ts` and map it here. Otherwise map it to
 * `{ skip: "<why it is not about one book>" }`.
 */
export const DATA_STORE_COVERAGE: Record<string, StoreCoverage> = {
  // ── Book itself ──
  projects: { section: "overview" },
  "users/{uid}/store": { section: "book" },
  "kv:project:": { section: "book" },
  "kv:guide:": { section: "transcript" },
  "kv:settings": { skip: "User-level app settings, not about one book." },
  invoices: { skip: "Invoices and credit notes belong to a payment (Admin → Invoices), not to a book's state." },
  membershipInvoices: { skip: "Membership invoices belong to a subscription payment, not to a book's state." },
  "users/{uid}/membershipInvoices": { skip: "The member's own copy of their membership invoices; account billing, not a book's state." },
  legalTexts: { skip: "The shop's hosted legal texts (Admin → Legal), the same for every book." },
  versions: { skip: "Published versions of a hosted legal text (`legalTexts/{id}/versions`), not about one book." },
  contractDeclarations: { skip: "Cancellation and withdrawal declarations belong to a buyer and a contract, not to a book's state." },
  invoiceCounters: { skip: "Running invoice numbers per series; bookkeeping, not about one book." },
  "kv:projects": { skip: "Legacy pre-split project list; migrated away and no longer written." },
  "kv:models:": { skip: "Cached model discovery per provider." },
  "kv:library-order": { skip: "The user's shelf ordering across all books." },
  "users/{uid}/projects": { skip: "Read by guide analysis but never written; the book lives in the KV store." },
  "users/{uid}/blobs": { section: "assets" },
  "users/{uid}/likenessPhotos": { section: "assets" },
  "users/{uid}/likeness": { section: "assets" },
  "users/{uid}/renders": { section: "assets" },
  "users/{uid}/upscaled": { section: "assets" },
  revisions: { skip: "Version history of a user's custom art style (`users/{uid}/artStyles/{id}/revisions`), shared across books." },
  "users/{uid}/artStyles": { skip: "The user's custom styles are shared across books; the book records which one it uses." },
  "users/{uid}/styleShowcase": { skip: "Style previews, not tied to a book." },

  // ── Conversation ──
  "users/{uid}/guideTurns": { section: "guideTurns" },
  "users/{uid}/guideEvents": { section: "guideTurns" },
  "users/{uid}/studio": { skip: "Per-user studio preferences, not about one book." },

  // ── Activity ──
  systemLogs: { section: "logs" },
  actionRuns: { section: "runs" },
  "users/{uid}/usage": { section: "runs" },
  "users/{uid}/usageAggregates": { skip: "Monthly per-user totals; the per-call rows are exported under runs." },
  "users/{uid}/jobs": { section: "jobs" },
  "users/{uid}/renderJobs": { section: "jobs" },
  "users/{uid}/storyRevisions": { section: "jobs" },
  "users/{uid}/generationQuotes": { section: "jobs" },
  "users/{uid}/wasteCarry": { section: "jobs" },
  priceChecks: { section: "jobs" },
  jobHeartbeats: { skip: "Liveness pings for the job runner, not per book." },
  adminAlerts: { section: "alerts" },
  "users/{uid}/quotaCounters": { skip: "Per-user rate limits." },

  // ── Commerce ──
  payments: { section: "orders" },
  "users/{uid}/payments": { section: "orders" },
  orders: { section: "orders" },
  "users/{uid}/orders": { section: "orders" },
  printOrders: { section: "orders" },
  events: { section: "orders" },
  printPrep: { section: "orders" },
  images: { section: "orders" },
  printPrepUpscales: { section: "orders" },
  printTestPackages: { section: "orders" },
  orderSnapshots: { section: "orders" },
  "users/{uid}/downloads": { section: "orders" },
  "users/{uid}/printPrepSlots": { section: "orders" },
  "users/{uid}/addresses": { skip: "Saved shipping addresses; the order carries the one it used." },
  checkoutQuotes: { skip: "Pre-checkout price quotes keyed by session, linked through payments." },
  financeEvents: { section: "money" },
  sparksLedger: { section: "money" },
  "users/{uid}/sparksLedger": { section: "money" },
  "users/{uid}/sparkLots": { skip: "The user's Sparks balance lots, not per book." },
  "users/{uid}/sparks": { skip: "The user's Sparks balance, not per book." },
  "users/{uid}/subscriptions": { skip: "Subscription state is per user." },
  subscriptions: { skip: "Subscription state is per user." },
  sparkGifts: { skip: "Gifted Sparks between users." },
  couponAccountUsage: { skip: "Per-account coupon counters." },
  couponCounters: { skip: "Coupon totals." },
  couponStats: { skip: "Coupon totals." },
  referralCodes: { skip: "Referral codes, per user." },
  referralSuppression: { skip: "Referral email opt-outs." },
  referralInviteIndex: { skip: "Referral invitation lookup." },
  "users/{uid}/export": { skip: "GDPR data-export jobs, per user." },
  "users/{uid}/reveal": { skip: "Gift-reveal pages, per user." },

  // ── Everything else: not about one book ──
  users: { skip: "User profile root; the export is per book." },
  admins: { skip: "Admin accounts." },
  adminAudit: { skip: "Admin audit trail." },
  adminAuditLog: { skip: "Admin audit trail." },
  secretAudit: { skip: "Secret-management audit trail." },
  analyticsEvents: { skip: "Product analytics carry a uid but no book id; use the user's studio timeline." },
  checkoutSessions: { skip: "Payment-step tracking per Stripe checkout session; no book id." },
  days: { skip: "Daily aggregates." },
  arrivalCounters: { skip: "Traffic counters." },
  deviceStats: { skip: "Aggregate device stats." },
  adSpend: { skip: "Marketing spend." },
  customCosts: { skip: "Manual cost entries." },
  modelCheckRuns: { skip: "Model health probes." },
  printHealth: { skip: "Print-provider health." },
  printPrepStats: { skip: "Aggregate print-prep stats." },
  slackNotified: { skip: "Notification de-duplication." },
  emailLog: { skip: "Email de-duplication; emails are listed on orders." },
  emailMessages: { skip: "Outbound email queue." },
  blog: { skip: "Marketing content." },
  blogStats: { skip: "Marketing content." },
  landingPages: { skip: "Marketing content." },
  customerStoryTranslations: { skip: "Marketing customer stories, not user books." },
  trackedLinks: { skip: "Marketing links." },
  trackedLinkClicks: { skip: "Marketing link clicks, anonymous." },
  linkVisitorSeen: { skip: "Click de-duplication." },
  qrScans: { skip: "QR-code scans, anonymous acquisition data." },
  arrivalEvents: { skip: "Anonymous arrival/acquisition data." },
  campaignCounters: { skip: "Marketing campaigns." },
  contactMessages: { skip: "Contact-form messages, per user not per book." },
  contactRateLimits: { skip: "Rate limits." },
  contactSubmitKeys: { skip: "Rate limits." },
  surveyResponses: { skip: "Survey answers, per user." },
  couponCodes: { skip: "Coupon catalog." },
  couponGrants: { skip: "Coupon grants, per user." },
  couponRedemptions: { skip: "Coupon use; the payment carries the coupon it used." },
  campaignEnrollments: { skip: "Marketing campaigns." },
  campaignEvents: { skip: "Marketing campaigns." },
  campaignRedemptions: { skip: "Marketing campaigns." },
  referralInvitations: { skip: "Referrals, per user." },
  referralRewards: { skip: "Referrals, per user." },
  affiliateApplications: { skip: "Affiliate program." },
  affiliateCampaigns: { skip: "Affiliate program." },
  affiliateCommissions: { skip: "Affiliate program." },
  affiliatePartners: { skip: "Affiliate program." },
  affiliatePayouts: { skip: "Affiliate program." },
  affiliateWebhookEvents: { skip: "Affiliate program." },
};

// ---------------------------------------------------------------------------
// Sanitizing
// ---------------------------------------------------------------------------

export interface SanitizeOptions {
  /** Longest string kept whole. */
  maxString?: number;
  /** Deepest nesting kept. */
  maxDepth?: number;
  /** Longest array kept whole. */
  maxArray?: number;
}

const EPOCH_MS_MIN = Date.UTC(2015, 0, 1);
const EPOCH_MS_MAX = Date.UTC(2100, 0, 1);

/** `true` for a key whose number is a millisecond timestamp by this codebase's naming (`at`, `createdAt`…). */
function isTimeKey(key: string): boolean {
  return key === "at" || /At$/.test(key);
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * Make any stored value JSON-safe and readable:
 *   - Firestore Timestamps and Dates become ISO strings.
 *   - Millisecond numbers under `at` / `*At` keys gain an ISO twin (`createdAt` → `createdAt_iso`).
 *   - `data:` URLs and long base64 runs are replaced by their size (pictures never belong in a paste).
 *   - Strings, arrays and depth are capped, with the cut stated in place.
 *   - Collapsed version trees are left as they are; see `compactVersionTrees`.
 */
export function sanitizeForExport(value: unknown, opts: SanitizeOptions = {}): unknown {
  const maxString = opts.maxString ?? 8000;
  const maxDepth = opts.maxDepth ?? 24;
  const maxArray = opts.maxArray ?? 500;

  const walk = (v: unknown, depth: number): unknown => {
    if (v === null || v === undefined) return v ?? null;
    if (typeof v === "string") {
      if (/^data:[^;,]+;base64,/.test(v)) return `[data URL, ${v.length} chars omitted]`;
      // A long unbroken run of base64 characters with digits or +/ in it: an inlined file.
      if (v.length > 400 && /^[A-Za-z0-9+/=]+$/.test(v) && /[0-9+/]/.test(v)) return `[base64, ${v.length} chars omitted]`;
      if (v.length > maxString) return `${v.slice(0, maxString)}… [${v.length - maxString} more chars cut]`;
      return v;
    }
    if (typeof v === "number" || typeof v === "boolean") return v;
    if (typeof v === "bigint") return v.toString();
    if (typeof v === "function" || typeof v === "symbol") return undefined;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
    if (typeof v === "object") {
      const o = v as Record<string, unknown> & { toDate?: () => Date; _seconds?: number; _nanoseconds?: number };
      // Firestore Timestamp (admin SDK instance, or one that went through JSON).
      if (typeof o.toDate === "function") {
        try {
          return o.toDate().toISOString();
        } catch {
          return null;
        }
      }
      if (typeof o._seconds === "number" && typeof o._nanoseconds === "number" && Object.keys(o).length === 2) {
        return isoOf(o._seconds * 1000 + Math.floor(o._nanoseconds / 1e6));
      }
      // Firestore DocumentReference: its path is the useful part.
      if (typeof (o as { path?: unknown }).path === "string" && typeof (o as { firestore?: unknown }).firestore === "object") {
        return `ref:${(o as { path: string }).path}`;
      }
      if (typeof Buffer !== "undefined" && Buffer.isBuffer?.(v)) return `[binary, ${(v as Buffer).length} bytes omitted]`;
      if (depth >= maxDepth) return "[nested too deep, cut]";
      if (Array.isArray(v)) {
        const items = v.slice(0, maxArray).map((x) => walk(x, depth + 1));
        if (v.length > maxArray) items.push(`[${v.length - maxArray} more items cut]`);
        return items;
      }
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(o)) {
        const w = walk(x, depth + 1);
        if (w === undefined) continue;
        out[k] = w;
        if (typeof x === "number" && isTimeKey(k) && x >= EPOCH_MS_MIN && x <= EPOCH_MS_MAX) {
          out[`${k}_iso`] = isoOf(x);
        }
      }
      return out;
    }
    return String(v);
  };
  return walk(value, 0);
}

interface VersionTreeLike {
  nodes: Record<string, { content?: unknown; createdAt?: number; seq?: number; [k: string]: unknown }>;
  rootId: string;
  cursorId: string;
}

export function isVersionTree(v: unknown): v is VersionTreeLike {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const t = v as Partial<VersionTreeLike>;
  return (
    typeof t.rootId === "string" &&
    typeof t.cursorId === "string" &&
    !!t.nodes &&
    typeof t.nodes === "object" &&
    !Array.isArray(t.nodes)
  );
}

/**
 * Collapse every version tree (anywhere in the value) to the version that is
 * selected now, plus how many exist. Found structurally, so a new versioned
 * field is collapsed without being registered anywhere.
 */
export function compactVersionTrees(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compactVersionTrees);
  if (!value || typeof value !== "object") return value;
  if (isVersionTree(value)) {
    const nodes = Object.values(value.nodes);
    const cursor = value.nodes[value.cursorId];
    const { content, ...meta } = cursor ?? {};
    return {
      versions: nodes.length,
      currentVersionId: value.cursorId,
      currentVersionMeta: meta,
      current: compactVersionTrees(content),
    };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = compactVersionTrees(v);
  return out;
}

export interface BlobReference {
  blobId: string;
  /** JSON paths in the book document that point at this blob. */
  refs: string[];
}

/**
 * Every blob id the book references, found by walking the document for keys
 * named `blobId` / `*BlobId` (string) or `blobIds` / `*BlobIds` (string[]).
 * Structural on purpose: a new kind of picture is found without registering it.
 */
export function findBlobReferences(doc: unknown, maxRefsPerBlob = 6): BlobReference[] {
  const byId = new Map<string, string[]>();
  const add = (id: string, path: string) => {
    if (!id) return;
    const refs = byId.get(id) ?? [];
    if (refs.length < maxRefsPerBlob) refs.push(path);
    byId.set(id, refs);
  };
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`));
      return;
    }
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      const p = path ? `${path}.${k}` : k;
      if (/(^b|B)lobId$/.test(k) && typeof x === "string") add(x, p);
      else if (/(^b|B)lobIds$/.test(k) && Array.isArray(x)) x.forEach((id, i) => typeof id === "string" && add(id, `${p}[${i}]`));
      else walk(x, p);
    }
  };
  walk(doc, "");
  return [...byId.entries()].map(([blobId, refs]) => ({ blobId, refs }));
}

// ---------------------------------------------------------------------------
// Book summary (Markdown)
// ---------------------------------------------------------------------------

function oneLine(s: unknown, max = 140): string {
  const t = String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function cell(s: unknown, max = 80): string {
  return oneLine(s, max).replace(/\|/g, "\\|") || "—";
}

/** Fence a block safely even when it contains backticks. */
export function fence(body: string, lang = ""): string {
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks}${lang}\n${body}\n${ticks}`;
}

/**
 * The human-readable part of the book section: settings, the story text and a
 * page table joining the plan with each page's current picture. Works on the raw
 * (un-collapsed) project and tolerates any missing part.
 */
export function summarizeBook(project: Partial<Project> | null | undefined): string[] {
  if (!project || typeof project !== "object") return ["_No book document stored._"];
  const lines: string[] = [];
  const cfg = (project.config ?? {}) as unknown as Record<string, unknown>;
  const settings: [string, unknown][] = [
    ["Title", project.title],
    ["Stage", project.stage],
    ["Furthest stage", project.furthestStage],
    ["Rev", project.rev],
    ["Created", project.createdAt ? isoOf(project.createdAt) : null],
    ["Updated", project.updatedAt ? isoOf(project.updatedAt) : null],
    ["Book language", cfg.contentLocale],
    ["Age range", cfg.ageRangeId],
    ["Reading mode", cfg.readingModeId],
    ["Product SKU", cfg.productSku],
    ["Book size", cfg.bookSize],
    ["Layout", cfg.layoutId],
    ["Page target", cfg.pageTarget],
    ["Art style", cfg.artStyle],
    ["Text model", cfg.textModel],
    ["Image model", cfg.imageModel],
    ["Chat entry", project.authoringState?.entry],
    ["Locked (pages started)", project.authoringState?.lockedAt ? isoOf(project.authoringState.lockedAt) : null],
  ];
  lines.push("| Setting | Value |", "|---|---|");
  for (const [k, v] of settings) {
    if (v === undefined || v === null || v === "") continue;
    lines.push(`| ${k} | ${cell(typeof v === "object" ? JSON.stringify(v) : v, 120)} |`);
  }

  const story = typeof cfg.storyText === "string" ? cfg.storyText : "";
  lines.push("", `**Story text** (${story.length} chars):`, story ? fence(story, "text") : "_empty_");

  const anchors = Array.isArray(project.anchors) ? project.anchors : [];
  if (anchors.length) {
    lines.push("", `**Cast & anchors** (${anchors.length}):`, "", "| id | name | type | mode | included | age | reference versions |", "|---|---|---|---|---|---|---|");
    for (const a of anchors as unknown as Record<string, unknown>[]) {
      const versions = isVersionTree(a.versions) ? Object.keys(a.versions.nodes).length : 0;
      lines.push(
        `| ${cell(a.id, 30)} | ${cell(a.name, 40)} | ${cell(a.type, 16)} | ${cell(a.mode, 16)} | ${a.include === false ? "no" : "yes"} | ${cell(a.ageYears, 6)} | ${versions} |`,
      );
    }
  }

  const sp = project.screenplay;
  if (sp && isVersionTree(sp)) {
    const doc = sp.nodes[sp.cursorId]?.content as unknown as { spreads?: Record<string, unknown>[] } | undefined;
    const spreads = Array.isArray(doc?.spreads) ? doc!.spreads : [];
    lines.push(
      "",
      `**Page plan** (screenplay version ${sp.cursorId} of ${Object.keys(sp.nodes).length}, ${spreads.length} spreads):`,
      "",
      "| # | spread id | kind | text | picture (current blob) | picture versions |",
      "|---|---|---|---|---|---|",
    );
    const ill = (project.illustrations ?? {}) as Record<string, unknown>;
    spreads.forEach((s, i) => {
      const tree = ill[String(s.id)];
      let blob = "—";
      let versions = 0;
      if (isVersionTree(tree)) {
        versions = Object.keys(tree.nodes).length;
        const c = tree.nodes[tree.cursorId]?.content as { blobId?: string } | undefined;
        blob = c?.blobId ?? "—";
      }
      lines.push(`| ${i + 1} | ${cell(s.id, 24)} | ${cell(s.kind, 12)} | ${cell(s.text, 70)} | ${cell(blob, 40)} | ${versions} |`);
    });
    const covers = Object.keys(ill).filter((k) => !spreads.some((s) => String(s.id) === k));
    if (covers.length) lines.push("", `Other illustration slots: ${covers.join(", ")}`);
  } else {
    lines.push("", "_No page plan yet._");
  }

  const removed = Array.isArray(project.removedPages) ? project.removedPages.length : 0;
  if (removed) lines.push("", `Removed pages kept for restore: ${removed}`);
  const langs = project.storyLanguages ? Object.keys(project.storyLanguages) : [];
  if (langs.length) lines.push(`Story languages stored: ${langs.join(", ")}`);
  return lines;
}

/** The chat as a readable script. Works on stored (raw) messages. */
export function summarizeTranscript(messages: Partial<GuideMessage>[]): string[] {
  if (!messages.length) return ["_No chat messages stored._"];
  const lines: string[] = [];
  for (const m of messages) {
    const at = typeof m.at === "number" ? isoOf(m.at) : "?";
    const who = m.role === "reader" ? "USER" : m.role === "guide" ? "GUIDE" : String(m.role ?? "?").toUpperCase();
    const flags = [
      m.failed ? "FAILED TO SEND" : null,
      m.applied?.length ? `applied: ${m.applied.join(", ")}` : null,
      m.skipped?.length ? `skipped: ${m.skipped.join(", ")}` : null,
      m.about ? `about: ${m.about}` : null,
      m.well ? `well: ${m.well}` : null,
      m.pageRefs?.length ? `pages: ${m.pageRefs.join(", ")}` : null,
      m.changeId ? `change: ${m.changeId}` : null,
    ].filter(Boolean);
    lines.push(`**[${at}] ${who}**${flags.length ? ` _(${flags.join(" · ")})_` : ""}`);
    if (m.quote) lines.push(`> marked passage: ${oneLine(m.quote, 400)}`);
    lines.push(String(m.text ?? "").trim() || "_(empty)_");
    if (m.localized && m.localized.text && m.localized.text !== m.text) {
      lines.push(`_shown in ${m.localized.locale}:_ ${m.localized.text}`);
    }
    lines.push("");
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

export interface MarkdownOptions {
  /** What the admin is trying to find out. Leads the document. */
  problem?: string;
  /** Leave out the JSON blocks (summaries only). Much smaller. */
  summariesOnly?: boolean;
}

/**
 * The paste-ready document: an instruction for the AI, the problem statement,
 * then every section with its reading note, summary and data.
 */
export function renderDebugMarkdown(bundle: DebugExportBundle, opts: MarkdownOptions = {}): string {
  const out: string[] = [];
  out.push(
    `# Debug export: book "${bundle.title ?? "Untitled"}"`,
    "",
    "You are helping debug a production issue in a web app where parents create personalized, illustrated children's books by chatting with an AI guide (or step by step), then buy them as ebooks or printed books. Below is everything the app stores about ONE book and its owner's activity on it. Use it to work out what the user experienced, what went wrong, and where in the system it went wrong (client save, chat interpretation, generation job, provider call, payment, print fulfillment…). Quote the timestamps and ids you rely on. Say what is missing from the data if it prevents a conclusion.",
    "",
  );
  if (opts.problem?.trim()) {
    out.push("## Reported problem", "", opts.problem.trim(), "");
  }
  out.push(
    "## Export metadata",
    "",
    `- Format version: ${bundle.formatVersion}`,
    `- Generated: ${bundle.generatedAt} (env: ${bundle.env})`,
    `- Book key: \`${bundle.key}\` (uid \`${bundle.uid}\`, projectId \`${bundle.projectId}\`)`,
    `- Sections: ${bundle.sectionIds.join(", ")}`,
    `- Options: ${Object.entries(bundle.options)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`,
    `- Sections NOT included: ${DEBUG_SECTION_IDS.filter((id) => !bundle.sectionIds.includes(id)).join(", ") || "none"}`,
    "",
  );

  for (const id of bundle.sectionIds) {
    const def = debugSection(id);
    const r = bundle.sections[id];
    out.push(`## ${def.title}`, "");
    if (def.readingNote) out.push(`_${def.readingNote}_`, "");
    if (!r) {
      out.push("_Not collected._", "");
      continue;
    }
    if (r.status === "denied") {
      out.push(`_Not included: ${r.error ?? "the exporting admin lacks permission"}._`, "");
      continue;
    }
    if (r.status === "error") {
      out.push(`**Collecting this section failed:** ${r.error ?? "unknown error"}`, "");
    }
    for (const n of r.notes ?? []) out.push(`> Note: ${n}`);
    if (r.notes?.length) out.push("");
    if (r.status === "empty") {
      out.push("_Nothing stored._", "");
      continue;
    }
    if (r.summary?.length) out.push(...r.summary, "");
    if (!opts.summariesOnly && r.data !== undefined) {
      out.push(fence(JSON.stringify(r.data, null, 1), "json"), "");
    }
  }
  return out.join("\n");
}

export function debugExportFileName(bundle: DebugExportBundle, ext: "md" | "json"): string {
  const slug = (bundle.title ?? "book")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `debug-${slug || "book"}-${bundle.projectId.slice(0, 12)}-${bundle.generatedAt.slice(0, 10)}.${ext}`;
}

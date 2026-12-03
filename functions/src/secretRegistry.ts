/**
 * The ONE list of every secret the backend uses.
 *
 * Everything secret-related is derived from this table: the runtime store
 * (`secretStore.ts`), the admin Secrets page (`secretsAdmin.ts`), the health
 * report, the IAM bootstrap script (`scripts/secrets-bootstrap.mjs`) and the
 * `yarn check:secrets` invariants. Adding a secret means adding one entry here;
 * the check then fails until something actually reads it and a test proves the
 * value reaches the place it's for.
 *
 * Values live in Cloud Secret Manager under the SAME name (they always have —
 * these are the names `firebase functions:secrets:set` created), so moving from
 * deploy-time binding to runtime reads needs no re-entry of any key.
 *
 * This module is deliberately dependency-free (no Firebase, no Node APIs) so the
 * offline checks and tooling can import it as-is.
 */

/** Which billing environment a secret belongs to (Stripe/Lulu are split). */
export type SecretEnvSlot = "sandbox" | "live";

export type SecretGroup = "ai" | "payments" | "print" | "email" | "slack" | "affiliates" | "internal";

/** How a value is checked against the real provider before it's saved. */
export type SecretTestKind =
  | "openai"
  | "gemini"
  | "stripe_secret_key"
  | "lulu_client_key"
  | "lulu_client_secret"
  | "rewardful_api"
  | "slack_webhook"
  /** No safe provider call exists — format check only. */
  | "none";

export interface SecretDef {
  group: SecretGroup;
  label: string;
  /** One line for the admin page: where to find / how to make the value. */
  hint: string;
  /**
   * `true` when a feature is broken without it (health shows a failure);
   * `false` when its feature is a best-effort layer that no-ops when unset.
   */
  required: boolean;
  /** Set for per-environment credentials; only required while that env is active. */
  envSlot?: SecretEnvSlot;
  /** Values must match this to be saved (cheap guard against pasting the wrong thing). */
  format?: RegExp;
  formatHint?: string;
  test: SecretTestKind;
  /** Ours, not a provider's: the admin page can generate a strong random value. */
  generatable?: boolean;
  /** Changing it has a side effect the admin must see before saving. */
  warning?: string;
  /** Also stored outside Secret Manager; the dashboard can't update that copy. */
  alsoStoredIn?: "github_actions" | "app_hosting";
}

const RANDOM_TOKEN = /^[A-Za-z0-9_\-]{32,256}$/;
const RANDOM_TOKEN_HINT = "At least 32 letters, digits, '-' or '_' (use Generate).";

export const SECRET_DEFS = {
  // ── AI providers ─────────────────────────────────────────────────────────
  OPENAI_API_KEY: {
    group: "ai",
    label: "OpenAI API key",
    hint: "platform.openai.com → API keys.",
    required: true,
    // Loose on purpose: OpenAI has changed key shapes before (sk-proj-…, sk-svcacct-…).
    // The live call to /v1/models before saving is the real check.
    format: /^sk-\S{20,}$/,
    formatHint: "Starts with “sk-”",
    test: "openai",
  },
  GOOGLE_API_KEY: {
    group: "ai",
    label: "Google Gemini API key",
    hint: "aistudio.google.com → Get API key. Checked with a live call to Gemini before saving.",
    required: true,
    // No prefix check: Google issues Gemini keys in more than one shape, and a
    // prefix rule rejected a valid key in production. The live call to the
    // Gemini models endpoint before saving is the real check.
    format: /^\S{20,}$/,
    formatHint: "The whole key: at least 20 characters, no spaces",
    test: "gemini",
  },

  // ── Payments (Stripe) ────────────────────────────────────────────────────
  STRIPE_SANDBOX_SECRET_KEY: {
    group: "payments",
    label: "Stripe sandbox secret key",
    hint: "Stripe dashboard (test mode / sandbox) → Developers → API keys.",
    required: true,
    envSlot: "sandbox",
    format: /^(sk|rk)_test_[A-Za-z0-9]{10,}$/,
    formatHint: "Starts with sk_test_ or rk_test_",
    test: "stripe_secret_key",
  },
  STRIPE_SANDBOX_WEBHOOK_SECRET: {
    group: "payments",
    label: "Stripe sandbox webhook signing secret",
    hint: "Stripe (sandbox) → Developers → Webhooks → your endpoint → Signing secret.",
    required: true,
    envSlot: "sandbox",
    format: /^whsec_[A-Za-z0-9+/=]{10,}$/,
    formatHint: "Starts with whsec_",
    test: "none",
  },
  STRIPE_LIVE_SECRET_KEY: {
    group: "payments",
    label: "Stripe live secret key",
    hint: "Stripe dashboard (live mode) → Developers → API keys.",
    required: true,
    envSlot: "live",
    format: /^(sk|rk)_live_[A-Za-z0-9]{10,}$/,
    formatHint: "Starts with sk_live_ or rk_live_",
    test: "stripe_secret_key",
    warning: "Every live payment is charged to the Stripe account this key belongs to.",
  },
  STRIPE_LIVE_WEBHOOK_SECRET: {
    group: "payments",
    label: "Stripe live webhook signing secret",
    hint: "Stripe (live) → Developers → Webhooks → your endpoint → Signing secret.",
    required: true,
    envSlot: "live",
    format: /^whsec_[A-Za-z0-9+/=]{10,}$/,
    formatHint: "Starts with whsec_",
    test: "none",
  },

  // ── Print (Lulu) ─────────────────────────────────────────────────────────
  LULU_SANDBOX_CLIENT_KEY: {
    group: "print",
    label: "Lulu sandbox client key",
    hint: "developers.sandbox.lulu.com → API keys.",
    required: true,
    envSlot: "sandbox",
    format: /^\S{8,}$/,
    test: "lulu_client_key",
  },
  LULU_SANDBOX_CLIENT_SECRET: {
    group: "print",
    label: "Lulu sandbox client secret",
    hint: "developers.sandbox.lulu.com → API keys.",
    required: true,
    envSlot: "sandbox",
    format: /^\S{8,}$/,
    test: "lulu_client_secret",
  },
  LULU_LIVE_CLIENT_KEY: {
    group: "print",
    label: "Lulu live client key",
    hint: "developers.lulu.com → API keys.",
    required: true,
    envSlot: "live",
    format: /^\S{8,}$/,
    test: "lulu_client_key",
  },
  LULU_LIVE_CLIENT_SECRET: {
    group: "print",
    label: "Lulu live client secret",
    hint: "developers.lulu.com → API keys.",
    required: true,
    envSlot: "live",
    format: /^\S{8,}$/,
    test: "lulu_client_secret",
  },

  // ── Email (ZeptoMail) ────────────────────────────────────────────────────
  ZEPTOMAIL_TOKEN: {
    group: "email",
    label: "ZeptoMail send token",
    hint: "ZeptoMail → Mail Agents → SMTP/API → Send Mail Token (without the 'Zoho-enczapikey' prefix).",
    required: false,
    format: /^(?!Zoho-enczapikey)\S{20,}$/,
    formatHint: "Paste the token only, without 'Zoho-enczapikey '",
    test: "none",
  },
  ZEPTOMAIL_WEBHOOK_SECRET: {
    group: "email",
    label: "ZeptoMail webhook secret",
    hint: "The secret configured on the ZeptoMail webhook (Mail Agents → Webhooks).",
    required: false,
    format: /^\S{8,}$/,
    test: "none",
  },

  // ── Slack ────────────────────────────────────────────────────────────────
  SLACK_WEBHOOK_URL: {
    group: "slack",
    label: "Slack #growth webhook",
    hint: "Slack app → Incoming Webhooks. Every other channel falls back to this one.",
    required: false,
    format: /^https:\/\/hooks\.slack\.com\/services\/\S+$/,
    formatHint: "https://hooks.slack.com/services/…",
    test: "slack_webhook",
  },
  SLACK_OPS_WEBHOOK_URL: {
    group: "slack",
    label: "Slack #ops webhook",
    hint: "Slack app → Incoming Webhooks. Optional (falls back to #growth).",
    required: false,
    format: /^https:\/\/hooks\.slack\.com\/services\/\S+$/,
    formatHint: "https://hooks.slack.com/services/…",
    test: "slack_webhook",
  },
  SLACK_CONTACT_WEBHOOK_URL: {
    group: "slack",
    label: "Slack #contact webhook",
    hint: "Slack app → Incoming Webhooks. Optional (falls back to #growth).",
    required: false,
    format: /^https:\/\/hooks\.slack\.com\/services\/\S+$/,
    formatHint: "https://hooks.slack.com/services/…",
    test: "slack_webhook",
  },
  SLACK_RELEASE_WEBHOOK_URL: {
    group: "slack",
    label: "Slack #releases webhook",
    hint: "Slack app → Incoming Webhooks. Optional (falls back to #growth).",
    required: false,
    format: /^https:\/\/hooks\.slack\.com\/services\/\S+$/,
    formatHint: "https://hooks.slack.com/services/…",
    test: "slack_webhook",
  },

  // ── Affiliates (Rewardful) ───────────────────────────────────────────────
  REWARDFUL_API_SECRET: {
    group: "affiliates",
    label: "Rewardful API secret",
    hint: "Rewardful → Company settings → API secret.",
    required: false,
    format: /^\S{16,}$/,
    test: "rewardful_api",
  },
  REWARDFUL_WEBHOOK_TOKEN: {
    group: "affiliates",
    label: "Rewardful webhook token",
    hint: "Ours: the token in the webhook URL registered with Rewardful. Re-register the URL after changing it.",
    required: false,
    format: RANDOM_TOKEN,
    formatHint: RANDOM_TOKEN_HINT,
    test: "none",
    generatable: true,
    warning: "The webhook URL registered in Rewardful contains this token — update it there too.",
  },

  // ── Internal shared tokens ───────────────────────────────────────────────
  RELEASE_NOTES_TOKEN: {
    group: "internal",
    label: "Release-notes CI token",
    hint: "Bearer token the rollout-watch workflow sends to /internal/release-notes.",
    required: false,
    format: RANDOM_TOKEN,
    formatHint: RANDOM_TOKEN_HINT,
    test: "none",
    generatable: true,
    alsoStoredIn: "github_actions",
    warning: "The GitHub Actions copy isn't updated from here — change it with `yarn setSecrets` instead.",
  },
  REVALIDATE_SECRET: {
    group: "internal",
    label: "Frontend revalidate secret",
    hint: "Shared with the web app's /api/revalidate route; lets blog edits show up instantly.",
    required: false,
    format: RANDOM_TOKEN,
    formatHint: RANDOM_TOKEN_HINT,
    test: "none",
    generatable: true,
    alsoStoredIn: "app_hosting",
    warning: "The web app reads its copy at rollout — it only matches after the next frontend rollout.",
  },
  ANALYTICS_SALT: {
    group: "internal",
    label: "Blog analytics salt",
    hint: "Pepper for the daily visitor hash. Optional — a built-in default is used when unset.",
    required: false,
    format: /^\S{16,256}$/,
    formatHint: "At least 16 characters (use Generate).",
    test: "none",
    generatable: true,
    warning: "Today's visitors are counted again after a change (the hash already resets daily).",
  },
} as const satisfies Record<string, SecretDef>;

export type SecretName = keyof typeof SECRET_DEFS;

export const SECRET_NAMES = Object.keys(SECRET_DEFS) as SecretName[];

export function isSecretName(name: unknown): name is SecretName {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(SECRET_DEFS, name);
}

export function secretDef(name: SecretName): SecretDef {
  return SECRET_DEFS[name];
}

/** Secret names that must exist for `env` to work (required, and in that env's slot or env-agnostic). */
export function requiredFor(env: SecretEnvSlot): SecretName[] {
  return SECRET_NAMES.filter((n) => {
    const d: SecretDef = SECRET_DEFS[n];
    return d.required && (!d.envSlot || d.envSlot === env);
  });
}

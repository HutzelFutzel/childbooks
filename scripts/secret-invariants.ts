/**
 * Secret-handling invariants, run by `yarn check:secrets` (see check-secrets.mjs).
 *
 * Offline and deterministic: no Secret Manager, no Firestore, no provider, no
 * credentials. Every network call is answered by a stub. It proves, against the
 * SHIPPED modules:
 *
 *   A. The store: where values come from, caching, reload on change, failure
 *      handling — and that no status, error or log line ever carries a value.
 *   B. The source: nobody reads a secret except through the store, and every
 *      registered secret is actually used somewhere.
 *   C. The features: each secret is given a unique sentinel value, the real
 *      code path runs, and the sentinel must show up exactly where that secret
 *      belongs (header, URL, signature, hash). Afterwards every registered
 *      secret must have been read at least once — a new secret without a test
 *      here fails the check.
 *   D. The Secret Manager REST backend, against a fake API.
 *   E. The admin API: every gate refuses before anything is written.
 */
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  SECRET_DEFS,
  SECRET_NAMES,
  type SecretName,
} from "../functions/src/secretRegistry";
import {
  createSecretStore,
  fingerprint,
  setSecretStore,
  type SecretBackend,
  type SecretStore,
} from "../functions/src/secretStore";
import { createSecretManagerBackend } from "../functions/src/secretManager";
import { serverConfig } from "../functions/src/config";
import { webhookFor, CHANNEL_WEBHOOK_SECRET } from "../functions/src/notify";
import { sendEmail, emailConfigured } from "../functions/src/email/sender";
import { signatureAcceptable } from "../functions/src/email/webhook";
import { authorized as releaseNotesAuthorized } from "../functions/src/releaseNotes";
import { triggerRevalidate } from "../functions/src/blog";
import { dailyHash } from "../functions/src/blogStats";
import { primeIntegrationSettings, resolveIntegrations, missingIntegrations } from "../functions/src/integrationSettings";
import { testSecret } from "../functions/src/secretTests";
import { secretHealthChecks } from "../functions/src/secretHealth";
import {
  REAUTH_WINDOW_MS,
  SecretAdminError,
  listSecrets,
  restoreSecretVersion,
  setSecretValue,
  testStoredSecret,
  validateValue,
  type SecretActor,
  type SecretAuditEntry,
  type SecretsAdminDeps,
} from "../functions/src/secretsAdmin";

const ROOT = process.env.SECRETS_CHECK_ROOT ?? process.cwd();

// ---- Harness ----------------------------------------------------------------

const checks: string[] = [];
const failures: string[] = [];

function check(name: string, ok: boolean, detail?: string): void {
  checks.push(name);
  if (!ok) failures.push(detail ? `${name} — ${detail}` : name);
}

async function rejects(name: string, fn: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await fn();
    check(name, false, "did not throw");
  } catch (err) {
    const got = err instanceof SecretAdminError ? err.code : (err as Error)?.message;
    check(name, got === code, `expected ${code}, got ${got}`);
  }
}

/** A unique, recognisable value per secret that also passes the registry format. */
function sentinel(name: SecretName, tag = "A"): string {
  const id = createHash("sha256").update(`${name}:${tag}`).digest("hex").slice(0, 24);
  switch (name) {
    case "OPENAI_API_KEY":
      return `sk-sentinel${id}`;
    case "GOOGLE_API_KEY":
      return `AIza${id}sentinelsentinel`;
    case "STRIPE_SANDBOX_SECRET_KEY":
      return `sk_test_${id}`;
    case "STRIPE_LIVE_SECRET_KEY":
      return `sk_live_${id}`;
    case "STRIPE_SANDBOX_WEBHOOK_SECRET":
    case "STRIPE_LIVE_WEBHOOK_SECRET":
      return `whsec_${id}`;
    case "SLACK_WEBHOOK_URL":
    case "SLACK_OPS_WEBHOOK_URL":
    case "SLACK_CONTACT_WEBHOOK_URL":
    case "SLACK_RELEASE_WEBHOOK_URL":
      return `https://hooks.slack.com/services/${id}`;
    default:
      return `sentinel_${name.toLowerCase()}_${id}`.slice(0, 120);
  }
}

const ALL_SENTINELS = SECRET_NAMES.map((n) => sentinel(n));
function leaks(text: string): string[] {
  return ALL_SENTINELS.filter((v) => text.includes(v));
}

/** In-memory Secret Manager: versions per name, call counters, optional failure. */
function fakeBackend(initial: Partial<Record<SecretName, string>>) {
  const versions = new Map<SecretName, string[]>();
  for (const [k, v] of Object.entries(initial)) versions.set(k as SecretName, [v as string]);
  const calls = { access: 0, add: 0 };
  let failWith: Error | null = null;
  const backend: SecretBackend = {
    async access(name) {
      calls.access++;
      if (failWith) throw failWith;
      const list = versions.get(name);
      if (!list?.length) return null;
      return { value: list[list.length - 1], version: String(list.length) };
    },
    async accessVersion(name, version) {
      return versions.get(name)?.[Number(version) - 1] ?? null;
    },
    async addVersion(name, value) {
      calls.add++;
      const list = versions.get(name) ?? [];
      list.push(value);
      versions.set(name, list);
      return { version: String(list.length) };
    },
  };
  return {
    backend,
    calls,
    versions,
    fail(err: Error | null) {
      failWith = err;
    },
  };
}

function fakeGeneration() {
  let g = 0;
  let reads = 0;
  return {
    gen: {
      async read() {
        reads++;
        return g;
      },
      async bump() {
        g++;
      },
    },
    bumpExternally() {
      g++;
    },
    get reads() {
      return reads;
    },
  };
}

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
let captured: Captured[] = [];
let fetchReply: (req: Captured) => { status: number; json?: unknown } = () => ({ status: 200, json: {} });

const stubFetch: typeof fetch = async (input, init) => {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
  const req: Captured = {
    url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    method: (init?.method ?? "GET").toUpperCase(),
    headers,
    body: typeof init?.body === "string" ? init.body : "",
  };
  captured.push(req);
  const reply = fetchReply(req);
  return new Response(JSON.stringify(reply.json ?? {}), {
    status: reply.status,
    headers: { "Content-Type": "application/json" },
  });
};
globalThis.fetch = stubFetch;

// ===========================================================================
// A. The store
// ===========================================================================

async function storeInvariants(): Promise<void> {
  // Emulator: env only, never Secret Manager, never writable.
  {
    const fb = fakeBackend({ OPENAI_API_KEY: "from-sm" });
    const store = createSecretStore({ mode: "emulator", env: { OPENAI_API_KEY: "from-env" }, backend: fb.backend });
    await store.refresh({ force: true });
    check("emulator: value comes from env", store.get("OPENAI_API_KEY") === "from-env");
    check("emulator: Secret Manager is never called", fb.calls.access === 0);
    let threw = false;
    try {
      await store.set("OPENAI_API_KEY", "x");
    } catch {
      threw = true;
    }
    check("emulator: set() refuses", threw && fb.calls.add === 0);
  }

  // Cloud: Secret Manager wins; env is only a fallback.
  {
    const fb = fakeBackend({ OPENAI_API_KEY: "from-sm" });
    const store = createSecretStore({
      mode: "cloud",
      env: { OPENAI_API_KEY: "from-env", GOOGLE_API_KEY: "env-only" },
      backend: fb.backend,
    });
    check("cloud: before loading, env is served", store.get("OPENAI_API_KEY") === "from-env");
    await store.refresh();
    check("cloud: Secret Manager value wins over env", store.get("OPENAI_API_KEY") === "from-sm");
    check("cloud: env fills a secret Secret Manager lacks", store.get("GOOGLE_API_KEY") === "env-only");
    check("cloud: unset secret reads as empty", store.get("ZEPTOMAIL_TOKEN") === "");
    const st = new Map(store.status().map((s) => [s.name, s]));
    check("status: SM-served secret reports its version", st.get("OPENAI_API_KEY")?.source === "secret_manager" && st.get("OPENAI_API_KEY")?.version === "1");
    check("status: parity 'differs' when env and SM disagree", st.get("OPENAI_API_KEY")?.parity === "differs");
    check("status: parity 'env_only' when only the binding has it", st.get("GOOGLE_API_KEY")?.parity === "env_only");
    check("status: parity 'neither' when unset everywhere", st.get("ZEPTOMAIL_TOKEN")?.parity === "neither");
  }

  // Caching and cross-instance reload.
  {
    let t = 1_000_000;
    const fb = fakeBackend({ OPENAI_API_KEY: "v1" });
    const g = fakeGeneration();
    const store = createSecretStore({
      mode: "cloud",
      env: {},
      backend: fb.backend,
      generation: g.gen,
      now: () => t,
      checkMs: 60_000,
      maxAgeMs: 30 * 60_000,
    });
    await store.refresh();
    const afterFirst = fb.calls.access;
    check("cache: first refresh loads every registered secret", afterFirst === SECRET_NAMES.length);
    t += 10_000;
    await store.refresh();
    check("cache: a refresh inside the check window does nothing", fb.calls.access === afterFirst && g.reads === 1);
    t += 60_000;
    await store.refresh();
    check("cache: an unchanged generation only costs one counter read", fb.calls.access === afterFirst && g.reads === 2);
    fb.versions.set("OPENAI_API_KEY", ["v1", "v2"]);
    g.bumpExternally();
    t += 60_000;
    await store.refresh();
    check("cache: another instance's change is picked up on the next check", store.get("OPENAI_API_KEY") === "v2");
    const reloaded = fb.calls.access;
    t += 31 * 60_000;
    await store.refresh();
    check("cache: values are reloaded after max age even without a signal", fb.calls.access === reloaded + SECRET_NAMES.length);

    // set(): served immediately on this instance, and signals the others.
    const before = g.reads;
    await store.set("OPENAI_API_KEY", "  v3  ");
    check("set: new value is served immediately (trimmed)", store.get("OPENAI_API_KEY") === "v3");
    check("set: adds exactly one version", fb.versions.get("OPENAI_API_KEY")?.length === 3);
    t += 60_000;
    await store.refresh();
    check("set: bumps the generation so other instances reload", g.reads === before + 1 && fb.calls.access > reloaded + SECRET_NAMES.length);

    // restore(): re-serves an old version as a new one.
    await store.restore("OPENAI_API_KEY", "1");
    check("restore: old value is served again", store.get("OPENAI_API_KEY") === "v1");
    check("restore: as a new version (history stays linear)", fb.versions.get("OPENAI_API_KEY")?.length === 4);
  }

  // Single flight: concurrent refreshes share one load.
  {
    const fb = fakeBackend({});
    const store = createSecretStore({ mode: "cloud", env: {}, backend: fb.backend });
    await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
    check("single flight: concurrent refreshes load once", fb.calls.access === SECRET_NAMES.length);
  }

  // Failures keep the last good value and never leak a value.
  {
    const secret = sentinel("STRIPE_LIVE_SECRET_KEY");
    const fb = fakeBackend({ STRIPE_LIVE_SECRET_KEY: secret });
    const logged: string[] = [];
    const store = createSecretStore({
      mode: "cloud",
      env: {},
      backend: fb.backend,
      maxAgeMs: 0,
      onError: (m) => logged.push(m),
    });
    await store.refresh();
    fb.fail(new Error("Secret Manager 503 UNAVAILABLE"));
    await store.refresh();
    check("failure: last good value keeps being served", store.get("STRIPE_LIVE_SECRET_KEY") === secret);
    const st = store.status().find((s) => s.name === "STRIPE_LIVE_SECRET_KEY");
    check("failure: error is reported on the status", Boolean(st?.error?.includes("503")));
    check("failure: logs carry no value", leaks(logged.join("\n")).length === 0);
    check("status: never contains a value", leaks(JSON.stringify(store.status())).length === 0);
    check("status: fingerprint identifies the value", st?.fingerprint === fingerprint(secret));
    check("status: refresh() never throws", true);
  }

  // Health: a read failure is never reported as merely "not set".
  {
    const fb = fakeBackend({});
    fb.fail(new Error("Secret Manager 403 PERMISSION_DENIED"));
    const store = createSecretStore({ mode: "cloud", env: {}, backend: fb.backend, onError: () => {} });
    await store.refresh();
    setSecretStore(store);
    const byId = new Map(secretHealthChecks("sandbox").map((c) => [c.id, c]));
    check("health: unreadable required secret fails with the read error", byId.get("secret-OPENAI_API_KEY")?.status === "fail" && /403/.test(byId.get("secret-OPENAI_API_KEY")?.message ?? ""));
    check("health: unreadable optional secret warns instead of passing", byId.get("secret-ZEPTOMAIL_TOKEN")?.status === "warn");
    check("health: the fix points at the IAM bootstrap", /secrets:bootstrap/.test(byId.get("secret-OPENAI_API_KEY")?.fix ?? ""));
    setSecretStore(null);
  }
}

// ===========================================================================
// B. The source
// ===========================================================================

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(entry)) out.push(p);
  }
  return out;
}

function sourceInvariants(): void {
  const files = [...walk(join(ROOT, "functions/src")), ...walk(join(ROOT, "books-frontend/src"))];
  const rel = (p: string) => relative(ROOT, p).split("\\").join("/");
  const src = new Map(files.map((f) => [rel(f), readFileSync(f, "utf8")]));

  // The web app is a separate runtime (App Hosting) with its own copy of this one.
  const ENV_READ_ALLOWED: Record<string, string[]> = {
    REVALIDATE_SECRET: ["books-frontend/src/app/api/revalidate/route.ts"],
  };

  for (const name of SECRET_NAMES) {
    const direct = new RegExp(`process\\.env(\\.${name}\\b|\\[\\s*["'\`]${name}["'\`]\\s*\\])`);
    const offenders = [...src].filter(([f, text]) => direct.test(text) && !(ENV_READ_ALLOWED[name] ?? []).includes(f)).map(([f]) => f);
    check(`${name} is never read from process.env directly`, offenders.length === 0, offenders.join(", "));

    const users = [...src].filter(
      ([f, text]) => f !== "functions/src/secretRegistry.ts" && text.includes(`"${name}"`),
    );
    check(`${name} is used by some code (not a dead registry entry)`, users.length > 0);
  }

  // No dynamic process.env lookups in the backend (that's how secrets used to slip past).
  const dynamic = [...src]
    .filter(([f]) => f.startsWith("functions/src/"))
    .filter(([, text]) => /process\.env\[(?!\s*["'`])/.test(text))
    .map(([f]) => f);
  check("functions never index process.env with a variable", dynamic.length === 0, dynamic.join(", "));

  // No Firebase secret params at all: they bind at deploy, pin a version until
  // the next deploy and make every deploy require every secret to exist.
  const defineSecretUsers = [...src].filter(([, text]) => /defineSecret\s*\(/.test(text)).map(([f]) => f);
  check("defineSecret is not used anywhere", defineSecretUsers.length === 0, defineSecretUsers.join(", "));

  // The committed env file is shared by everyone: it must parse, and it must
  // never hold a secret (those live in Secret Manager / the gitignored .env.local).
  const committedEnv = readFileSync(join(ROOT, "functions/.env.childbook-60f89"), "utf8");
  const badLines = committedEnv
    .split("\n")
    .map((l, i) => [i + 1, l] as const)
    .filter(([, l]) => !/^\s*(#|$)/.test(l) && (/^(<<<<<<<|=======|>>>>>>>)/.test(l) || !/^\s*[\w.-]+\s*=/.test(l)));
  check("committed functions/.env file parses (no conflict markers)", badLines.length === 0, badLines.map(([n]) => `line ${n}`).join(", "));
  const committedSecrets = SECRET_NAMES.filter((n) => new RegExp(`^\\s*${n}\\s*=\\s*\\S`, "m").test(committedEnv));
  check("committed functions/.env file holds no secret values", committedSecrets.length === 0, committedSecrets.join(", "));
  const bindings = [...src]
    .filter(([f]) => f.startsWith("functions/src/"))
    .filter(([, text]) => /\bsecrets:\s*\[/.test(text) || /\bsecrets:\s*[A-Z_]+\b/.test(text))
    .map(([f]) => f);
  check("no function binds secrets at deploy time", bindings.length === 0, bindings.join(", "));

  // getSecret("…") only with registered names.
  const unknown = new Set<string>();
  for (const text of src.values()) {
    for (const m of text.matchAll(/getSecret\(\s*["']([A-Z0-9_]+)["']\s*\)/g)) {
      if (!(m[1] in SECRET_DEFS)) unknown.add(m[1]);
    }
  }
  check("getSecret is only called with registered names", unknown.size === 0, [...unknown].join(", "));

  // Every non-HTTP trigger loads secrets first: they all go through runtimeTriggers.
  const rawTriggers = [...src]
    .filter(([f]) => f.startsWith("functions/src/") && f !== "functions/src/runtimeTriggers.ts")
    .filter(([, text]) => /from\s+["']firebase-functions\/v2\/(scheduler|tasks)["']/.test(text) && /\b(onSchedule|onTaskDispatched)\b/.test(text))
    .filter(([, text]) => !/import\s+type/.test(text.match(/import[^;]*firebase-functions\/v2\/(scheduler|tasks)[^;]*;/)?.[0] ?? ""))
    .map(([f]) => f);
  check("scheduled/task functions use the runtimeTriggers wrappers (which load secrets)", rawTriggers.length === 0, rawTriggers.join(", "));
  const docTriggers = [...src]
    .filter(([f, text]) => f.startsWith("functions/src/") && /onDocument(Created|Written|Updated|Deleted)\(/.test(text))
    .filter(([, text]) => !/loadRuntimeEnv\(\)/.test(text))
    .map(([f]) => f);
  check("Firestore triggers call loadRuntimeEnv() (which loads secrets)", docTriggers.length === 0, docTriggers.join(", "));
  check("attachUser loads secrets for every HTTP request", /loadSecrets\(\)/.test(src.get("functions/src/auth.ts") ?? ""));
  check("loadRuntimeEnv loads secrets", /loadSecrets\(\)/.test(src.get("functions/src/runtimeTriggers.ts") ?? ""));
}

// ===========================================================================
// C. Each secret reaches the place it's for
// ===========================================================================

async function featureInvariants(): Promise<void> {
  const values = Object.fromEntries(SECRET_NAMES.map((n) => [n, sentinel(n)])) as Record<SecretName, string>;
  const fb = fakeBackend(values);
  const store = createSecretStore({ mode: "cloud", env: {}, backend: fb.backend });
  await store.refresh();
  store.resetAccessLog();
  setSecretStore(store);
  const S = (n: SecretName) => values[n];

  // serverConfig — sandbox, then live.
  const savedEnv = { LULU_ENV: process.env.LULU_ENV, STRIPE_ENV: process.env.STRIPE_ENV };
  delete process.env.LULU_ENV;
  delete process.env.STRIPE_ENV;
  const sandbox = serverConfig();
  check("serverConfig: OpenAI key", sandbox.openaiApiKey === S("OPENAI_API_KEY"));
  check("serverConfig: Gemini key", sandbox.googleApiKey === S("GOOGLE_API_KEY"));
  check("serverConfig sandbox: Stripe secret key", sandbox.stripe.secretKey === S("STRIPE_SANDBOX_SECRET_KEY"));
  check("serverConfig sandbox: Stripe webhook secret", sandbox.stripe.webhookSecret === S("STRIPE_SANDBOX_WEBHOOK_SECRET"));
  check("serverConfig sandbox: Lulu key", sandbox.fulfillment.lulu.clientKey === S("LULU_SANDBOX_CLIENT_KEY"));
  check("serverConfig sandbox: Lulu secret", sandbox.fulfillment.lulu.clientSecret === S("LULU_SANDBOX_CLIENT_SECRET"));
  check("serverConfig: Rewardful API secret", sandbox.rewardful.apiSecret === S("REWARDFUL_API_SECRET"));
  check("serverConfig: Rewardful webhook token", sandbox.rewardful.webhookToken === S("REWARDFUL_WEBHOOK_TOKEN"));
  const sandboxJson = JSON.stringify(sandbox);
  check(
    "serverConfig sandbox: carries no live credential",
    !["STRIPE_LIVE_SECRET_KEY", "STRIPE_LIVE_WEBHOOK_SECRET", "LULU_LIVE_CLIENT_KEY", "LULU_LIVE_CLIENT_SECRET"].some((n) =>
      sandboxJson.includes(S(n as SecretName)),
    ),
  );
  process.env.LULU_ENV = "live";
  process.env.STRIPE_ENV = "live";
  const live = serverConfig();
  check("serverConfig live: Stripe secret key", live.stripe.secretKey === S("STRIPE_LIVE_SECRET_KEY"));
  check("serverConfig live: Stripe webhook secret", live.stripe.webhookSecret === S("STRIPE_LIVE_WEBHOOK_SECRET"));
  check("serverConfig live: Lulu key", live.fulfillment.lulu.clientKey === S("LULU_LIVE_CLIENT_KEY"));
  check("serverConfig live: Lulu secret", live.fulfillment.lulu.clientSecret === S("LULU_LIVE_CLIENT_SECRET"));
  const liveJson = JSON.stringify(live);
  check(
    "serverConfig live: carries no sandbox credential",
    !["STRIPE_SANDBOX_SECRET_KEY", "STRIPE_SANDBOX_WEBHOOK_SECRET", "LULU_SANDBOX_CLIENT_KEY", "LULU_SANDBOX_CLIENT_SECRET"].some((n) =>
      liveJson.includes(S(n as SecretName)),
    ),
  );
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }

  // Slack: each channel posts to its own webhook…
  for (const [channel, name] of Object.entries(CHANNEL_WEBHOOK_SECRET)) {
    check(`Slack #${channel} uses ${name}`, webhookFor(channel as never) === S(name));
  }
  // …and falls back to #growth when its own is unset.
  {
    const fb2 = fakeBackend({ SLACK_WEBHOOK_URL: S("SLACK_WEBHOOK_URL") });
    const s2 = createSecretStore({ mode: "cloud", env: {}, backend: fb2.backend });
    await s2.refresh();
    setSecretStore(s2);
    check("Slack: an unset channel falls back to #growth", webhookFor("ops") === S("SLACK_WEBHOOK_URL"));
    setSecretStore(store);
  }

  // Email: the send token is the ZeptoMail Authorization header.
  primeIntegrationSettings({});
  captured = [];
  fetchReply = () => ({ status: 200, json: { request_id: "r1" } });
  check("email: configured when the token is set", emailConfigured());
  await sendEmail({
    from: "Studio <noreply@example.test>",
    toAddress: "a@example.test",
    subject: "s",
    html: "<p>h</p>",
    text: "t",
    templateId: "tpl",
  });
  check(
    "email: ZEPTOMAIL_TOKEN is sent as the Authorization header",
    captured[0]?.headers.authorization === `Zoho-enczapikey ${S("ZEPTOMAIL_TOKEN")}`,
    captured[0]?.headers.authorization,
  );

  // Email webhook: HMAC with ZEPTOMAIL_WEBHOOK_SECRET.
  const raw = Buffer.from('{"event_name":"delivered"}');
  const goodSig = createHmac("sha256", S("ZEPTOMAIL_WEBHOOK_SECRET")).update(raw).digest("hex");
  check("email webhook: signature made with the secret is accepted", signatureAcceptable(raw, goodSig));
  check("email webhook: a wrong signature is refused", !signatureAcceptable(raw, "deadbeef"));

  // Release notes: bearer token.
  const call = (authz: string | undefined) => {
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json() {
        return res;
      },
    };
    const ok = releaseNotesAuthorized({ get: () => authz } as never, res as never);
    return { ok, status };
  };
  check("release notes: RELEASE_NOTES_TOKEN is accepted", call(`Bearer ${S("RELEASE_NOTES_TOKEN")}`).ok);
  check("release notes: a wrong token gets 401", call("Bearer nope").status === 401);

  // Blog revalidation: secret goes in the header to the resolved URL.
  primeIntegrationSettings({ revalidateUrl: "https://app.example.test/api/revalidate" });
  captured = [];
  await triggerRevalidate(["/blog"]);
  check(
    "revalidate: REVALIDATE_SECRET is sent as x-revalidate-secret",
    captured[0]?.headers["x-revalidate-secret"] === S("REVALIDATE_SECRET") &&
      captured[0]?.url === "https://app.example.test/api/revalidate",
  );

  // Analytics: the salt is the pepper of the daily hash.
  const expected = createHash("sha256")
    .update(`2026-01-01|${S("ANALYTICS_SALT")}|1.2.3.4|ua`)
    .digest("hex")
    .slice(0, 24);
  check("analytics: ANALYTICS_SALT peppers the visitor hash", dailyHash("1.2.3.4", "ua", "2026-01-01") === expected);

  // Coverage: every registered secret was read by some feature above.
  const missed = SECRET_NAMES.filter((n) => !store.accessed().has(n));
  check("coverage: every registered secret is read by a tested feature", missed.length === 0, missed.join(", "));

  // Connection tests send the candidate value where the provider expects it.
  const testCtx = { get: (n: SecretName) => S(n), fetch: stubFetch };
  const expectations: Array<[SecretName, (r: Captured) => boolean]> = [
    ["OPENAI_API_KEY", (r) => r.headers.authorization === `Bearer ${S("OPENAI_API_KEY")}` && r.url.startsWith("https://api.openai.com/")],
    ["GOOGLE_API_KEY", (r) => r.headers["x-goog-api-key"] === S("GOOGLE_API_KEY")],
    ["STRIPE_LIVE_SECRET_KEY", (r) => r.headers.authorization === `Bearer ${S("STRIPE_LIVE_SECRET_KEY")}`],
    [
      "LULU_LIVE_CLIENT_KEY",
      (r) =>
        r.url.startsWith("https://api.lulu.com/") &&
        r.headers.authorization === `Basic ${Buffer.from(`${S("LULU_LIVE_CLIENT_KEY")}:${S("LULU_LIVE_CLIENT_SECRET")}`).toString("base64")}`,
    ],
    [
      "LULU_SANDBOX_CLIENT_SECRET",
      (r) =>
        r.url.startsWith("https://api.sandbox.lulu.com/") &&
        r.headers.authorization ===
          `Basic ${Buffer.from(`${S("LULU_SANDBOX_CLIENT_KEY")}:${S("LULU_SANDBOX_CLIENT_SECRET")}`).toString("base64")}`,
    ],
    ["REWARDFUL_API_SECRET", (r) => r.headers.authorization === `Basic ${Buffer.from(`${S("REWARDFUL_API_SECRET")}:`).toString("base64")}`],
    ["SLACK_OPS_WEBHOOK_URL", (r) => r.url === S("SLACK_OPS_WEBHOOK_URL") && r.method === "POST"],
  ];
  for (const [name, ok] of expectations) {
    captured = [];
    fetchReply = () => ({ status: 200, json: { livemode: name.includes("LIVE") } });
    const result = await testSecret(name, S(name), testCtx);
    check(`connection test: ${name} is sent where the provider expects it`, result.status === "passed" && ok(captured[0]), result.message);
    check(`connection test: ${name} result carries no value`, leaks(result.message).length === 0);
  }
  fetchReply = () => ({ status: 200, json: { livemode: false } });
  check(
    "connection test: a test-mode key is refused for the live Stripe slot",
    (await testSecret("STRIPE_LIVE_SECRET_KEY", S("STRIPE_LIVE_SECRET_KEY"), testCtx)).status === "failed",
  );
  fetchReply = () => ({ status: 401 });
  check("connection test: a rejected key fails", (await testSecret("OPENAI_API_KEY", "sk-wrongwrongwrongwrongwrong", testCtx)).status === "failed");
  check(
    "connection test: Lulu half without its pair is skipped, not passed",
    (await testSecret("LULU_LIVE_CLIENT_KEY", "k", { get: () => "", fetch: stubFetch })).status === "skipped",
  );

  // Integration settings resolve setting → env → default.
  const r0 = resolveIntegrations({}, { PUBLIC_APP_URL: "https://shop.example.test/" });
  check("integrations: revalidate URL defaults to PUBLIC_APP_URL/api/revalidate", r0.revalidateUrl === "https://shop.example.test/api/revalidate");
  check("integrations: ZeptoMail defaults to the US endpoint", r0.zeptomailApiUrl === "https://api.zeptomail.com/v1.1/email");
  check("integrations: guest cleanup defaults to 30 days", r0.anonCleanupMaxAgeDays === 30);
  const r1 = resolveIntegrations({ anonCleanupMaxAgeDays: 7 }, { ANON_CLEANUP_MAX_AGE_DAYS: "14" });
  check("integrations: a dashboard setting beats the env var", r1.anonCleanupMaxAgeDays === 7);
  const pkEnv = { STRIPE_SANDBOX_PUBLISHABLE_KEY: "pk_test_fromenv0000", STRIPE_LIVE_PUBLISHABLE_KEY: "" };
  const r2 = resolveIntegrations({ stripeSandboxPublishableKey: "pk_test_fromdash000" }, pkEnv);
  check("integrations: publishable key setting beats the env var", r2.stripeSandboxPublishableKey === "pk_test_fromdash000");
  check("integrations: publishable key falls back to the env var", resolveIntegrations({}, pkEnv).stripeSandboxPublishableKey === "pk_test_fromenv0000");
  check("integrations: a missing key for the ACTIVE env is reported", missingIntegrations(r2, "live").some((m) => m.field === "stripeLivePublishableKey"));
  check("integrations: the other env's missing key is not", !missingIntegrations(r2, "sandbox").some((m) => m.field === "stripeLivePublishableKey"));

  setSecretStore(null);
}

// ===========================================================================
// D. Secret Manager REST backend (fake API)
// ===========================================================================

async function backendInvariants(): Promise<void> {
  const value = sentinel("STRIPE_LIVE_SECRET_KEY");
  const b64 = Buffer.from(value).toString("base64");
  const base = "https://secretmanager.googleapis.com/v1/projects/p1/secrets";
  const route = (r: Captured): { status: number; json?: unknown } => {
    if (r.url === `${base}/OPENAI_API_KEY/versions/latest:access`) {
      return { status: 200, json: { name: "projects/1/secrets/OPENAI_API_KEY/versions/7", payload: { data: b64 } } };
    }
    if (r.url === `${base}/GOOGLE_API_KEY/versions/latest:access`) return { status: 404, json: { error: { status: "NOT_FOUND" } } };
    if (r.url === `${base}/ZEPTOMAIL_TOKEN/versions/latest:access`) {
      return { status: 400, json: { error: { status: "FAILED_PRECONDITION", message: "is in DISABLED state" } } };
    }
    if (r.url.startsWith(`${base}/ZEPTOMAIL_TOKEN/versions?`)) {
      return { status: 200, json: { versions: [{ name: ".../versions/2" }, { name: ".../versions/5" }, { name: ".../versions/3" }] } };
    }
    if (r.url === `${base}/ZEPTOMAIL_TOKEN/versions/5:access`) return { status: 200, json: { name: ".../versions/5", payload: { data: b64 } } };
    if (r.url === `${base}/SLACK_WEBHOOK_URL/versions/latest:access`) {
      return { status: 403, json: { error: { status: "PERMISSION_DENIED", message: "Permission denied on secret" } } };
    }
    if (r.url === `${base}/ANALYTICS_SALT:addVersion` && !created) return { status: 404, json: { error: { status: "NOT_FOUND" } } };
    if (r.url === `${base}?secretId=ANALYTICS_SALT`) {
      created = true;
      return { status: 200, json: {} };
    }
    if (r.url === `${base}/ANALYTICS_SALT:addVersion`) return { status: 200, json: { name: ".../versions/1" } };
    return { status: 500, json: { error: { status: "INTERNAL" } } };
  };
  let created = false;
  captured = [];
  fetchReply = route;
  const sm = createSecretManagerBackend({ projectId: "p1", accessToken: async () => "tok", fetch: stubFetch });

  const got = await sm.access("OPENAI_API_KEY");
  check("SM backend: decodes latest and reports its version", got?.value === value && got?.version === "7");
  check("SM backend: authenticates with the runtime token", captured[0]?.headers.authorization === "Bearer tok");
  check("SM backend: a missing secret is null, not an error", (await sm.access("GOOGLE_API_KEY")) === null);
  const fallback = await sm.access("ZEPTOMAIL_TOKEN");
  check("SM backend: a disabled 'latest' falls back to the newest enabled version", fallback?.version === "5" && fallback.value === value);
  let msg = "";
  try {
    await sm.access("SLACK_WEBHOOK_URL");
  } catch (err) {
    msg = (err as Error).message;
  }
  check("SM backend: permission errors throw with the bootstrap hint", msg.includes("403") && msg.includes("secrets:bootstrap"));
  const added = await sm.addVersion("ANALYTICS_SALT", value);
  check("SM backend: adding to a missing secret creates it first", created && added.version === "1");
  const addReq = captured.filter((c) => c.url.endsWith("ANALYTICS_SALT:addVersion")).pop();
  check("SM backend: the value is sent base64-encoded", addReq?.body.includes(b64) === true && !addReq.body.includes(value));
}

// ===========================================================================
// E. Admin API gates
// ===========================================================================

async function adminInvariants(): Promise<void> {
  const NOW = 10_000_000_000;
  const fresh: SecretActor = { uid: "u1", email: "owner@example.test", role: "t1", authTimeSec: (NOW - 60_000) / 1000 };
  const liveKey = sentinel("STRIPE_LIVE_SECRET_KEY", "B");

  function harness(opts: { testStatus?: "passed" | "failed" | "skipped"; mode?: "cloud" | "emulator" } = {}) {
    const fb = fakeBackend({ STRIPE_LIVE_SECRET_KEY: sentinel("STRIPE_LIVE_SECRET_KEY") });
    const store: SecretStore = createSecretStore({ mode: opts.mode ?? "cloud", env: {}, backend: fb.backend });
    const audits: SecretAuditEntry[] = [];
    const announced: string[] = [];
    const tested: string[] = [];
    const deps: SecretsAdminDeps = {
      store,
      test: async (name) => {
        tested.push(name);
        return { status: opts.testStatus ?? "passed", message: "provider says ok" };
      },
      audit: async (e) => {
        audits.push(e);
      },
      announce: async (t) => {
        announced.push(t);
      },
      now: () => NOW,
    };
    return { fb, store, deps, audits, announced, tested };
  }

  {
    const h = harness();
    await h.store.refresh();
    const listed = JSON.stringify(listSecrets(h.store));
    check("admin list: contains no value", leaks(listed).length === 0);

    await rejects("admin set: a T2 owner is refused", () => setSecretValue({ ...fresh, role: "t2" }, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps), "forbidden");
    await rejects("admin set: a plain admin is refused", () => setSecretValue({ ...fresh, role: "admin" }, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps), "forbidden");
    await rejects(
      "admin set: a sign-in older than the re-auth window is refused",
      () => setSecretValue({ ...fresh, authTimeSec: (NOW - REAUTH_WINDOW_MS - 1000) / 1000 }, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps),
      "reauth_required",
    );
    await rejects("admin set: a token without auth_time is refused", () => setSecretValue({ ...fresh, authTimeSec: null }, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps), "reauth_required");
    await rejects("admin set: an unregistered name is refused", () => setSecretValue(fresh, "GCP_SERVICE_ACCOUNT_KEY", "x", h.deps), "unknown_secret");
    await rejects("admin set: a prototype key is not a secret name", () => setSecretValue(fresh, "__proto__", "x", h.deps), "unknown_secret");
    await rejects("admin set: an empty value is refused", () => setSecretValue(fresh, "OPENAI_API_KEY", "   ", h.deps), "invalid_value");
    await rejects("admin set: a zero-width space pasted with the key is refused", () => setSecretValue(fresh, "OPENAI_API_KEY", "sk-aaaaaaaaaaaaaaaaaaaaaa\u200b", h.deps), "invalid_value");
    check("format: a Gemini key in the newer AQ. shape is accepted", validateValue("GOOGLE_API_KEY", "AQ.Ab8RN6Example_Example-Example") === "AQ.Ab8RN6Example_Example-Example");
    check("format: an OpenAI project key (sk-proj-…) is accepted", validateValue("OPENAI_API_KEY", "sk-proj-Ab_cd-EF12345678901234567890") === "sk-proj-Ab_cd-EF12345678901234567890");
    check(
      "format: keys with a live provider test have no format rule (the provider decides)",
      SECRET_NAMES.every((n) => {
        const d: { test: string; format?: RegExp } = SECRET_DEFS[n];
        return d.test === "none" || d.test === "slack_webhook" || !d.format;
      }),
    );
    await rejects("admin set: a multi-line value is refused", () => setSecretValue(fresh, "OPENAI_API_KEY", "sk-aaaaaaaaaaaaaaaaaaaaaa\nsk-b", h.deps), "invalid_value");
    await rejects(
      "admin set: re-saving the current value is refused",
      () => setSecretValue(fresh, "STRIPE_LIVE_SECRET_KEY", sentinel("STRIPE_LIVE_SECRET_KEY"), h.deps),
      "unchanged",
    );
    check("admin set: refused writes never reach Secret Manager", h.fb.calls.add === 0 && h.audits.length === 0 && h.announced.length === 0);
    check("admin set: refused writes never run the provider test before the gates", h.tested.length === 0);

    try {
      await setSecretValue(fresh, "STRIPE_LIVE_WEBHOOK_SECRET", "nothook_abcdefghijklmnop", h.deps);
    } catch (err) {
      check("admin set: format errors don't echo the value", !(err as Error).message.includes("abcdefghijklmnop"));
    }

    const ok = await setSecretValue(fresh, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps);
    check("admin set: a valid value is saved as one new version", ok.version === "2" && h.fb.calls.add === 1);
    check("admin set: the new value is served at once", h.store.get("STRIPE_LIVE_SECRET_KEY") === liveKey);
    check("admin set: one audit entry, with a fingerprint and no value", h.audits.length === 1 && h.audits[0].fingerprint === fingerprint(liveKey) && leaks(JSON.stringify(h.audits)).length === 0 && !JSON.stringify(h.audits).includes(liveKey));
    check("admin set: announced once, without the value", h.announced.length === 1 && !h.announced[0].includes(liveKey));

    const rolled = await restoreSecretVersion(fresh, "STRIPE_LIVE_SECRET_KEY", "1", h.deps);
    check("admin restore: serves the old version again", rolled.version === "3" && h.store.get("STRIPE_LIVE_SECRET_KEY") === sentinel("STRIPE_LIVE_SECRET_KEY"));
    await rejects("admin restore: needs a fresh sign-in too", () => restoreSecretVersion({ ...fresh, authTimeSec: 1 }, "STRIPE_LIVE_SECRET_KEY", "1", h.deps), "reauth_required");
    await rejects("admin restore: needs a numeric version", () => restoreSecretVersion(fresh, "STRIPE_LIVE_SECRET_KEY", "latest", h.deps), "invalid_value");
  }

  {
    const h = harness({ testStatus: "failed" });
    await rejects("admin set: a value the provider rejects is not saved", () => setSecretValue(fresh, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps), "test_failed");
    check("admin set: …and nothing was written or announced", h.fb.calls.add === 0 && h.audits.length === 0 && h.announced.length === 0);
  }
  {
    const h = harness({ testStatus: "skipped" });
    const out = await setSecretValue(fresh, "STRIPE_LIVE_WEBHOOK_SECRET", sentinel("STRIPE_LIVE_WEBHOOK_SECRET", "B"), h.deps);
    check("admin set: a secret with no provider test still saves after the format check", out.test.status === "skipped" && h.fb.calls.add === 1);
  }
  {
    const h = harness({ mode: "emulator" });
    await rejects("admin set: the emulator refuses writes", () => setSecretValue(fresh, "STRIPE_LIVE_SECRET_KEY", liveKey, h.deps), "emulator");
  }
  {
    const h = harness();
    const r = await testStoredSecret("OPENAI_API_KEY", h.deps);
    check("admin test: an unset secret is skipped, not passed", r.status === "skipped");
  }
}

// ---- Run ----------------------------------------------------------------------

async function main(): Promise<void> {
  await storeInvariants();
  sourceInvariants();
  await featureInvariants();
  await backendInvariants();
  await adminInvariants();

  console.log(`${checks.length} invariant(s) checked.`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} invariant(s) FAILED:`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exitCode = 1;
  } else {
    console.log("All secret invariants hold.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

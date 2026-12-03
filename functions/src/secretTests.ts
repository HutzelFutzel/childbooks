/**
 * Live "does this key actually work?" checks, run before a secret is saved
 * from the admin page (and on demand for the stored value).
 *
 * Each check makes ONE cheap, read-only call (Slack: one visible test message)
 * and reports passed / failed / skipped. Results never include the value.
 */
import { SECRET_DEFS, type SecretName } from "./secretRegistry";

export type SecretTestStatus = "passed" | "failed" | "skipped";

export interface SecretTestResult {
  status: SecretTestStatus;
  message: string;
}

export interface SecretTestContext {
  /** Current value of another secret (for pairs such as Lulu key + secret). */
  get: (name: SecretName) => string;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 10_000;

const LULU_PAIR: Partial<Record<SecretName, SecretName>> = {
  LULU_SANDBOX_CLIENT_KEY: "LULU_SANDBOX_CLIENT_SECRET",
  LULU_SANDBOX_CLIENT_SECRET: "LULU_SANDBOX_CLIENT_KEY",
  LULU_LIVE_CLIENT_KEY: "LULU_LIVE_CLIENT_SECRET",
  LULU_LIVE_CLIENT_SECRET: "LULU_LIVE_CLIENT_KEY",
};

const LULU_BASE = { sandbox: "https://api.sandbox.lulu.com", live: "https://api.lulu.com" } as const;
const LULU_TOKEN_PATH = "/auth/realms/glasstree/protocol/openid-connect/token";

function b64(s: string): string {
  return Buffer.from(s, "utf8").toString("base64");
}

function httpFail(provider: string, status: number): SecretTestResult {
  const why =
    status === 401 || status === 403
      ? "rejected the key (unauthorized)"
      : status === 429
        ? "rate-limited the check — try again in a minute"
        : `answered HTTP ${status}`;
  return { status: "failed", message: `${provider} ${why}.` };
}

export async function testSecret(name: SecretName, value: string, ctx: SecretTestContext): Promise<SecretTestResult> {
  const doFetch = ctx.fetch ?? fetch;
  const def = SECRET_DEFS[name] as { test: string; envSlot?: "sandbox" | "live" };
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  try {
    switch (def.test) {
      case "openai": {
        const res = await doFetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${value}` },
          signal,
        });
        return res.ok ? { status: "passed", message: "OpenAI accepted the key." } : httpFail("OpenAI", res.status);
      }

      case "gemini": {
        const res = await doFetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
          headers: { "x-goog-api-key": value },
          signal,
        });
        return res.ok ? { status: "passed", message: "Gemini accepted the key." } : httpFail("Gemini", res.status);
      }

      case "stripe_secret_key": {
        const res = await doFetch("https://api.stripe.com/v1/balance", {
          headers: { Authorization: `Bearer ${value}` },
          signal,
        });
        if (!res.ok) return httpFail("Stripe", res.status);
        const body = (await res.json().catch(() => ({}))) as { livemode?: boolean };
        const wantLive = def.envSlot === "live";
        if (typeof body.livemode === "boolean" && body.livemode !== wantLive) {
          return {
            status: "failed",
            message: `That is a ${body.livemode ? "live" : "test"} key, but this slot is for ${def.envSlot}.`,
          };
        }
        return { status: "passed", message: `Stripe accepted the ${wantLive ? "live" : "test"} key.` };
      }

      case "lulu_client_key":
      case "lulu_client_secret": {
        const other = LULU_PAIR[name];
        const otherValue = other ? ctx.get(other) : "";
        if (!other || !otherValue) {
          return {
            status: "skipped",
            message: "Lulu checks the key and secret together — set the other half, then use Test.",
          };
        }
        const [key, secret] = def.test === "lulu_client_key" ? [value, otherValue] : [otherValue, value];
        const base = LULU_BASE[def.envSlot ?? "sandbox"];
        const res = await doFetch(`${base}${LULU_TOKEN_PATH}`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${b64(`${key}:${secret}`)}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: "grant_type=client_credentials",
          signal,
        });
        return res.ok
          ? { status: "passed", message: `Lulu (${def.envSlot}) issued a token for this key pair.` }
          : httpFail("Lulu", res.status);
      }

      case "rewardful_api": {
        const res = await doFetch("https://api.getrewardful.com/v1/campaigns", {
          headers: { Authorization: `Basic ${b64(`${value}:`)}` },
          signal,
        });
        return res.ok ? { status: "passed", message: "Rewardful accepted the secret." } : httpFail("Rewardful", res.status);
      }

      case "slack_webhook": {
        const res = await doFetch(value, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: `:white_check_mark: ${name} was connected from the admin dashboard.` }),
          signal,
        });
        return res.ok
          ? { status: "passed", message: "Slack accepted a test message in the channel." }
          : httpFail("Slack", res.status);
      }

      default:
        return { status: "skipped", message: "This provider has no safe test call — the format was checked." };
    }
  } catch (err) {
    const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      status: "failed",
      message: timeout ? "The provider didn't answer within 10 seconds." : "Could not reach the provider.",
    };
  }
}

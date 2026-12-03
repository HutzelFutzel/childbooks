/**
 * Secret status for System Health and go-live readiness, derived from the
 * registry + the runtime store. Names, sources and fingerprints only — never
 * values.
 */
import type { HealthCheck } from "./health";
import { SECRET_DEFS, SECRET_NAMES, type SecretEnvSlot, type SecretName } from "./secretRegistry";
import { secretStore, type SecretStatus } from "./secretStore";

function statusMap(): Map<SecretName, SecretStatus> {
  return new Map(secretStore().status().map((s) => [s.name, s]));
}

/** Required secrets for `env` that currently have no value. */
export function missingSecrets(env: SecretEnvSlot): SecretName[] {
  const status = statusMap();
  return SECRET_NAMES.filter((n) => {
    const d = SECRET_DEFS[n] as { required: boolean; envSlot?: SecretEnvSlot };
    return d.required && (!d.envSlot || d.envSlot === env) && !status.get(n)?.set;
  });
}

/** Whether every live-only credential (Stripe + Lulu live) has a value. Replaces the old LIVE_ENABLED flag. */
export function liveSecretsPresent(): boolean {
  const status = statusMap();
  return SECRET_NAMES.filter((n) => (SECRET_DEFS[n] as { envSlot?: SecretEnvSlot }).envSlot === "live").every(
    (n) => status.get(n)?.set,
  );
}

const FIX_SET = "Set it in Admin → System → Secrets.";

/** One check per secret, for the "Secrets" group of System Health. */
export function secretHealthChecks(activeEnv: SecretEnvSlot): HealthCheck[] {
  const cloud = secretStore().mode === "cloud";
  return secretStore()
    .status()
    .map((s): HealthCheck => {
      const d = SECRET_DEFS[s.name] as { label: string; required: boolean; envSlot?: SecretEnvSlot };
      const id = `secret-${s.name}`;
      const neededNow = d.required && (!d.envSlot || d.envSlot === activeEnv);

      // A read error comes first: otherwise "not set" would hide that the value
      // may well exist but can't be read (e.g. a missing IAM grant).
      if (s.error) {
        const serving = !s.set
          ? "no value is available"
          : `serving the ${s.source === "env" ? "deploy-time" : "last loaded"} value`;
        return {
          id,
          label: d.label,
          status: !s.set && neededNow ? "fail" : "warn",
          message: `Secret Manager read failed (${s.error}); ${serving}.`,
          fix: "Run `yarn secrets:bootstrap` so the functions' service account can read secrets.",
        };
      }
      if (!s.set) {
        if (neededNow) return { id, label: d.label, status: "fail", message: `${s.name} is not set.`, fix: FIX_SET };
        const why = d.required ? `only needed in ${d.envSlot} mode` : "optional — its feature stays off";
        return { id, label: d.label, status: "pass", message: `Not set (${why}).` };
      }
      if (cloud && s.parity === "env_only") {
        return {
          id,
          label: d.label,
          status: "warn",
          message: `${s.name} only exists as a deploy-time binding, not readable from Secret Manager.`,
          fix: "Run `yarn secrets:bootstrap`, then re-run this check.",
        };
      }
      const where = s.source === "secret_manager" ? `Secret Manager v${s.version}` : "functions/.env.local";
      const tail = s.last4 ? ` · …${s.last4}` : "";
      return { id, label: d.label, status: "pass", message: `Set (${where}${tail}).` };
    });
}

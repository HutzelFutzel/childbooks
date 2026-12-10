/**
 * The env files of this repo, and how to read, check and edit them safely.
 *
 * Which file holds what:
 *   functions/.env.local          YOUR local backend values (secrets, keys, flags).
 *                                 Gitignored: never conflicts. Edit with `yarn env:set`.
 *   books-frontend/.env.local     YOUR local web-app values (NEXT_PUBLIC_*). Gitignored.
 *   functions/.env.<projectId>    Committed, shared, deploy-time settings only
 *                                 (PUBLIC_APP_URL, STRIPE_ENV, …). No secrets and no
 *                                 personal values: everyone pulls this file.
 *   functions/.env.example        Committed documentation of every variable.
 *
 * Deployed environments don't read .env.local: secrets are set in Admin → System →
 * Secrets (Secret Manager), non-secret runtime settings in Integration settings.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const NAME_RE = /^[A-Z_][A-Z0-9_]*$/;

/**
 * Lines Firebase's env loader (and Next) would choke on. Firebase reports only
 * "Failed to load environment variables from <file>", so we name the line.
 */
export function envFileProblems(text) {
  const out = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\r$/, "");
    if (/^\s*(#|$)/.test(line)) return;
    if (/^(<<<<<<<|=======|>>>>>>>)/.test(line)) {
      out.push({ line: i + 1, reason: "leftover git merge-conflict marker" });
    } else if (!/^\s*[\w.-]+\s*=/.test(line)) {
      out.push({ line: i + 1, reason: "not a comment and not NAME=value" });
    }
  });
  return out;
}

/** Problems in every env file the dev setup reads, as printable lines. */
export function checkEnvFiles(projectId) {
  // The backend's files: Firebase's loader is the one that fails without saying where.
  const files = [`functions/.env.${projectId}`, "functions/.env.local"];
  const report = [];
  for (const rel of files) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    for (const p of envFileProblems(readFileSync(abs, "utf8"))) report.push(`${rel}:${p.line}  ${p.reason}`);
  }
  return report;
}

export function parseEnv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

/** Set NAME=value in a local env file: replaces the existing line, or appends. */
export function upsertEnv(rel, name, value) {
  if (!NAME_RE.test(name)) throw new Error(`"${name}" is not a valid variable name (A-Z, 0-9, _).`);
  if (/[\r\n]/.test(value)) throw new Error("The value must be on one line.");
  if (!rel.endsWith(".env.local")) throw new Error(`Refusing to write ${rel}: only gitignored .env.local files.`);
  const abs = join(ROOT, rel);
  const lines = existsSync(abs) ? readFileSync(abs, "utf8").split("\n") : [];
  const at = lines.findIndex((l) => l.startsWith(`${name}=`));
  const entry = `${name}=${value}`;
  if (at >= 0) lines[at] = entry;
  else {
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push(entry, "");
  }
  writeFileSync(abs, lines.join("\n"), { mode: 0o600 });
  return at >= 0 ? "updated" : "added";
}

/** For display: never the whole value. */
export function mask(value) {
  if (!value) return "(empty)";
  return value.length <= 8 ? "•".repeat(value.length) : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

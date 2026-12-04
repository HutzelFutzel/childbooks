#!/usr/bin/env node
/**
 * Free TCP ports before a dev server binds them.
 *
 * Usage:
 *   node scripts/free-port.mjs 1420
 *   import { freePorts } from "./free-port.mjs"; await freePorts([9099, 8081], { waitMs: 15000 });
 *
 * Why: a dev server left behind by a closed terminal or a crashed run keeps
 * its port, and the next start dies with EADDRINUSE. This finds whatever is
 * listening, asks it to stop, and only if it is still there after `waitMs`,
 * kills it (SIGKILL). Nothing listening: no-op.
 *
 * A leftover Firebase emulator is asked to stop the way Ctrl-C would (SIGINT
 * to the `firebase emulators:start` process, not to its Java children), so its
 * --export-on-exit handler still saves .emulator-data before it goes.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (err) {
    // lsof exits 1 when ANY of several -i specs matches nothing, yet still
    // prints the pids it did find; ps exits 1 when the pid is gone.
    return typeof err.stdout === "string" ? err.stdout : "";
  }
}

/** Pids listening on any of `ports`. */
function listeners(ports) {
  if (ports.length === 0) return [];
  const out = run("lsof", ["-nP", ...ports.flatMap((p) => ["-iTCP:" + p]), "-sTCP:LISTEN", "-t"]);
  const pids = out.split("\n").map((s) => Number(s.trim())).filter(Boolean);
  return [...new Set(pids)].filter((pid) => !self.has(pid));
}

function info(pid) {
  const line = run("ps", ["-o", "ppid=,command=", "-p", String(pid)]).trim();
  const m = line.match(/^(\d+)\s+(.*)$/);
  return m ? { ppid: Number(m[1]), command: m[2] } : null;
}

/** This process and its parents (yarn, concurrently, the shell): never signal these. */
const self = new Set();
for (let cur = process.pid, depth = 0; cur > 1 && depth < 12; depth++) {
  self.add(cur);
  cur = info(cur)?.ppid ?? 0;
}

/** The `firebase emulators:start` CLI process that owns `pid`, if any. */
function firebaseRoot(pid) {
  for (let cur = pid, depth = 0; cur > 1 && depth < 6; depth++) {
    const p = info(cur);
    if (!p) return null;
    // The CLI itself (…/.bin/firebase emulators:start …), not a shell or
    // runner whose command text merely mentions it.
    if (/(^|[\s/])firebase\s+emulators:start\b/.test(p.command) && !/^\S*(sh|zsh|bash)\s/.test(p.command)) {
      return self.has(cur) ? null : cur;
    }
    cur = p.ppid;
  }
  return null;
}

function signal(pids, sig) {
  for (const pid of pids) {
    try {
      process.kill(pid, sig);
    } catch {
      // already gone
    }
  }
}

/**
 * Stop whatever listens on `ports`. Resolves true when they are all free.
 * @param {number[]} ports
 * @param {{ waitMs?: number, label?: string }} [opts]
 */
export async function freePorts(ports, { waitMs = 3000, label = "Port" } = {}) {
  const pids = listeners(ports);
  if (pids.length === 0) return true;

  const interrupt = new Set(); // firebase CLI roots: SIGINT, like Ctrl-C
  const terminate = new Set();
  for (const pid of pids) {
    const root = firebaseRoot(pid);
    if (root) interrupt.add(root);
    else terminate.add(pid);
  }
  for (const pid of [...interrupt, ...terminate]) {
    console.log(
      `${label} ${ports.join(", ")} in use by pid ${pid} (${info(pid)?.command || "unknown"}), stopping it…`,
    );
  }
  signal(interrupt, "SIGINT");
  signal(terminate, "SIGTERM");

  for (let waited = 0; waited < waitMs; waited += 150) {
    await sleep(150);
    if (listeners(ports).length === 0) {
      console.log(`${label} ${ports.join(", ")} free.`);
      return true;
    }
  }

  signal(listeners(ports), "SIGKILL");
  signal(interrupt, "SIGKILL");
  await sleep(300);
  if (listeners(ports).length > 0) {
    console.error(`Could not free ${label.toLowerCase()} ${ports.join(", ")}.`);
    return false;
  }
  console.log(`${label} ${ports.join(", ")} free (force-killed).`);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ports = process.argv.slice(2).map(Number);
  if (ports.length === 0 || !ports.every((p) => Number.isInteger(p) && p > 0)) {
    console.error("usage: node scripts/free-port.mjs <port> [port…]");
    process.exit(1);
  }
  process.exit((await freePorts(ports)) ? 0 : 1);
}

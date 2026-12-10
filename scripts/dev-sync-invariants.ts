/**
 * Invariants of the develop-only "Pull from production" sync, run by
 * `yarn check:dev-sync` (see check-dev-sync.mjs).
 *
 * Offline and deterministic: no Firestore, no Google sign-in, no network (fetch
 * is stubbed). It proves, against the shipped modules in functions/src/devSync:
 *
 *   A. Scope: personal and financial collections can never be pulled, every
 *      settings doc the code knows about is classified, and the environment
 *      projections (plans, products) are rebuilt rather than copied.
 *   B. Cleaning: live Stripe ids never reach develop.
 *   C. The codec: a doc survives production → emulator → backup → restore with
 *      its types intact, and the preview's comparison ignores noise.
 *   D. Production is only read: the reader's Firestore calls are GETs.
 *   E. The routes don't exist outside the emulator and refuse to write
 *      anywhere but the Firestore emulator.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeApp } from "firebase-admin/app";
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { decodeFields, encodeFields, fingerprintData } from "../functions/src/devSync/codec";
import {
  DERIVED_DOCS,
  KEEP_LOCAL_DOCS,
  NEVER_SYNC_COLLECTIONS,
  SYNC_GROUPS,
  assertSyncable,
  classifyDoc,
  cleanForDevelop,
  collectionsToRead,
  planChanges,
} from "../functions/src/devSync/rules";
import { findCredentials, listProdCollection } from "../functions/src/devSync/prodReader";
import { assertLocalEmulator, registerDevSyncRoutes } from "../functions/src/devSync/routes";

const ROOT = process.env.DEV_SYNC_CHECK_ROOT ?? join(__dirname, "..", "..", "..");
const checks: string[] = [];
const failures: string[] = [];
function check(name: string, ok: boolean): void {
  checks.push(name);
  if (!ok) failures.push(name);
}
function throws(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

// ---- A. Scope ---------------------------------------------------------------

for (const c of ["users", "orders", "payments", "invoices", "subscriptions", "sparksLedger", "couponRedemptions", "printOrders"]) {
  check(`${c} is never synced`, NEVER_SYNC_COLLECTIONS.has(c) && throws(() => assertSyncable(`${c}/x`)));
}
check(
  "no pulled collection is a never-sync collection",
  collectionsToRead().every((c) => !NEVER_SYNC_COLLECTIONS.has(c)),
);
check("sub-collection paths are refused", throws(() => assertSyncable("blog/a/comments/b")));
check("unclassified settings docs are refused", throws(() => assertSyncable("appConfig/somethingNew")));

const allGroupDocs = SYNC_GROUPS.flatMap((g) => g.docs);
check("each doc belongs to one group only", new Set(allGroupDocs).size === allGroupDocs.length);
check(
  "derived and keep-local docs are not in any group",
  [...DERIVED_DOCS, ...Object.keys(KEEP_LOCAL_DOCS)].every((p) => !allGroupDocs.includes(p)),
);
check("appConfig/plans is rebuilt, not copied", classifyDoc("appConfig/plans").kind === "derived");
check("appConfig/products is rebuilt, not copied", classifyDoc("appConfig/products").kind === "derived");
check("the sandbox/live switch stays local", classifyDoc("appConfig/runtime").kind === "keepLocal");
for (const g of SYNC_GROUPS.filter((x) => x.id === "integrations" || x.id === "stats")) {
  check(`"${g.label}" is opt-in`, !g.defaultOn);
}
check(
  "per-locale story translations are pulled with content",
  (() => {
    const c = classifyDoc("appConfig/customerStoryTranslations_de");
    return c.kind === "group" && c.group === "content";
  })(),
);

// Every settings doc the backend names must be classified, so a new one
// can't be silently skipped (or silently pulled) without a decision here.
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}
const referenced = new Set<string>();
for (const file of sourceFiles(join(ROOT, "functions", "src"))) {
  if (file.includes(`${join("src", "devSync")}`)) continue;
  for (const m of readFileSync(file, "utf8").matchAll(/["'`]((?:appConfig|adminSettings)\/[A-Za-z0-9_]+)["'`/]/g)) {
    referenced.add(m[1]);
  }
}
const unknown = [...referenced].filter((p) => classifyDoc(p).kind === "unclassified");
check(
  `every settings doc in functions/src is classified${unknown.length ? ` (missing: ${unknown.join(", ")})` : ""}`,
  referenced.size > 20 && unknown.length === 0,
);

// ---- B. Cleaning ------------------------------------------------------------

const prodPlans = {
  plans: [
    {
      id: "plus",
      billing: {
        stripeProductId: "prod_LIVE",
        stripeProductIds: { sandbox: "prod_TEST", live: "prod_LIVE" },
        prices: {
          EUR: {
            month: {
              amount: 8,
              stripePriceId: "price_LIVE",
              stripePriceIds: { sandbox: "price_TEST", live: "price_LIVE" },
              supersededPriceIds: ["price_OLD"],
              active: true,
            },
            year: { amount: 80, stripePriceId: "price_LIVE_Y", stripePriceIds: { live: "price_LIVE_Y" }, active: true },
          },
        },
      },
    },
  ],
};
const cleaned = cleanForDevelop(prodPlans);
const cleanedJson = JSON.stringify(cleaned.data);
check("no live Stripe id survives cleaning", !/_LIVE/.test(cleanedJson));
check("sandbox Stripe ids are kept", cleanedJson.includes("price_TEST") && cleanedJson.includes("prod_TEST"));
check(
  "legacy single ids point at the sandbox id or nothing",
  (() => {
    const b = (cleaned.data.plans as { billing: Record<string, any> }[])[0].billing;
    return b.stripeProductId === "prod_TEST" && b.prices.EUR.month.stripePriceId === "price_TEST" && b.prices.EUR.year.stripePriceId === null;
  })(),
);
check("cleaning counts every live id it removed", cleaned.removedLiveIds === 6);
check("cleaning leaves the input untouched", JSON.stringify(prodPlans).includes("price_LIVE"));
check("a doc without Stripe ids is unchanged", JSON.stringify(cleanForDevelop({ a: 1, b: [{ c: "x" }] }).data) === '{"a":1,"b":[{"c":"x"}]}');

// ---- C. Codec ---------------------------------------------------------------

initializeApp({ projectId: "demo-dev-sync-check" });
const db = getFirestore();
const restDoc = {
  title: { stringValue: "Hello" },
  count: { integerValue: "3" },
  price: { doubleValue: 8.5 },
  whole: { doubleValue: 8 },
  on: { booleanValue: true },
  none: { nullValue: null },
  at: { timestampValue: "2026-12-01T10:20:30.123456789Z" },
  where: { geoPointValue: { latitude: 52.5, longitude: 13.4 } },
  ref: { referenceValue: "projects/childbook-60f89/databases/(default)/documents/blog/first" },
  raw: { bytesValue: Buffer.from("abc").toString("base64") },
  list: { arrayValue: { values: [{ stringValue: "a" }, { mapValue: { fields: { n: { integerValue: "1" } } } }] } },
  empty: { arrayValue: {} },
  nested: { mapValue: { fields: { deep: { mapValue: {} } } } },
} as const;
const decoded = decodeFields(restDoc as any, db);
check("timestamps decode to Timestamps with nanosecond precision", decoded.at instanceof Timestamp && (decoded.at as Timestamp).nanoseconds === 123456789);
check("geo points decode to GeoPoints", decoded.where instanceof GeoPoint);
check("references point at the same path locally", decoded.ref instanceof DocumentReference && (decoded.ref as DocumentReference).path === "blog/first");
check("bytes decode to bytes", Buffer.isBuffer(decoded.raw) && (decoded.raw as Buffer).toString() === "abc");
check("integers decode to numbers", decoded.count === 3);
const roundTrip = decodeFields(encodeFields(decoded), db);
check("a doc survives encode → decode (backup → restore)", fingerprintData(roundTrip) === fingerprintData(decoded));
check("8 and 8.0 compare equal", fingerprintData({ a: 8 }) === fingerprintData(decodeFields({ a: { doubleValue: 8 } }, db)));
check("key order doesn't count as a change", fingerprintData({ a: 1, b: 2 }) === fingerprintData({ b: 2, a: 1 }));
check("a real change is seen", fingerprintData({ a: 1 }) !== fingerprintData({ a: 2 }));

const plan = planChanges(
  new Map([
    ["blog/new", "1"],
    ["blog/same", "2"],
    ["blog/diff", "3"],
    ["users/u1", "4"],
  ]),
  new Map([
    ["blog/same", "2"],
    ["blog/diff", "x"],
    ["blog/mine", "5"],
  ]),
);
const kind = (p: string) => plan.find((d) => d.path === p)?.change;
check("preview: new, changed, unchanged and develop-only docs", kind("blog/new") === "added" && kind("blog/diff") === "changed" && kind("blog/same") === "unchanged" && kind("blog/mine") === "localOnly");
check("preview never plans a never-sync doc", !plan.some((d) => d.path.startsWith("users/")));

// ---- D. Production is only read ----------------------------------------------

const calls: { url: string; method: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  calls.push({ url, method: init?.method ?? "GET" });
  const page = new URL(url).searchParams.get("pageToken");
  const body = page
    ? { documents: [{ name: "projects/p/databases/(default)/documents/blog/b", fields: {} }] }
    : { documents: [{ name: "projects/p/databases/(default)/documents/blog/a", fields: {} }], nextPageToken: "t" };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

async function readerChecks(): Promise<void> {
  const docs = await listProdCollection({ token: "t", identity: "x" }, "blog", "p");
  check("the reader follows pages", docs.map((d) => d.path).join() === "blog/a,blog/b");
  check(
    "every Firestore call of the reader is a GET",
    calls.filter((c) => c.url.includes("firestore.googleapis.com")).every((c) => c.method === "GET") && calls.length === 2,
  );
  let rejected = false;
  try {
    await listProdCollection({ token: "t", identity: "x" }, "blog/../users", "p");
  } catch {
    rejected = true;
  }
  check("the reader refuses anything but a plain collection id", rejected);
  globalThis.fetch = realFetch;
}

// Credentials: the read-only account wins over a personal sign-in.
const tmp = mkdtempSync(join(tmpdir(), "dev-sync-"));
mkdirSync(join(tmp, ".gcloud"), { recursive: true });
writeFileSync(join(tmp, ".gcloud", "application_default_credentials.json"), "{}");
check("falls back to the dev sign-in", findCredentials(tmp)?.source === "dev-login");
mkdirSync(join(tmp, ".gcloud-prod-reader"), { recursive: true });
writeFileSync(join(tmp, ".gcloud-prod-reader", "application_default_credentials.json"), "{}");
check("prefers the read-only prod-reader account", findCredentials(tmp)?.source === "prod-reader");

// ---- E. Routes --------------------------------------------------------------

function countRoutes(): number {
  let n = 0;
  const fake = { get: () => (n += 1), post: () => (n += 1), use: () => (n += 1) };
  registerDevSyncRoutes(fake as any);
  return n;
}
delete process.env.FUNCTIONS_EMULATOR;
delete process.env.FIRESTORE_EMULATOR_HOST;
check("no routes outside the Functions emulator", countRoutes() === 0);
process.env.FUNCTIONS_EMULATOR = "true";
check("routes exist in the Functions emulator", countRoutes() > 0);
check("refuses to run when Firestore isn't the emulator", throws(assertLocalEmulator));
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8081";
check("runs when both emulators are in use", !throws(assertLocalEmulator));
delete process.env.FUNCTIONS_EMULATOR;
check("refuses again once the Functions emulator is gone", throws(assertLocalEmulator));
delete process.env.FIRESTORE_EMULATOR_HOST;

// ---- Report -----------------------------------------------------------------

void readerChecks().then(() => {
  console.log(`${checks.length} invariant(s) checked.`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} invariant(s) FAILED:`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exitCode = 1;
  } else {
    console.log("All dev sync invariants hold.");
  }
});

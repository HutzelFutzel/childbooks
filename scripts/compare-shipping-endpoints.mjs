/**
 * compare-shipping-endpoints.mjs — do Lulu's two shipping prices agree?
 *
 *   yarn probe:shipping                          # active LULU_ENV
 *   yarn probe:shipping --live                   # the live catalog
 *   yarn probe:shipping --sku <pod_package_id> --pages 32 --copies 2
 *
 * Checkout's delivery-speed picker prices every speed with ONE call to
 * `/shipping-options/`, while the order itself is charged from
 * `/print-job-cost-calculations/` (one call per speed, full address). They
 * must agree, or the picker's rows sit a few cents off the summary again.
 * This asks both, for a handful of real-world destinations, and prints every
 * speed side by side. Read-only: nothing is ordered or charged.
 */
import { readEnvLocal } from "./set-secrets.mjs";

const ARGS = process.argv.slice(2);
const valueOf = (flag) => {
  const i = ARGS.indexOf(flag);
  return i === -1 ? null : ARGS[i + 1];
};

const SKU = valueOf("--sku") ?? "0850X0850FCPRECW080CW444GXX";
const PAGES = Number(valueOf("--pages") ?? 32);
const COPIES = Number(valueOf("--copies") ?? 2);

const LEVELS = ["MAIL", "GROUND", "PRIORITY_MAIL", "EXPEDITED", "EXPRESS"];

const DESTINATIONS = [
  { label: "Berlin, DE", street1: "Karl-Marx-Straße 1", city: "Berlin", postcode: "12043", country_code: "DE" },
  { label: "Munich, DE", street1: "Marienplatz 1", city: "München", postcode: "80331", country_code: "DE" },
  { label: "Vienna, AT", street1: "Stephansplatz 1", city: "Wien", postcode: "1010", country_code: "AT" },
  { label: "London, GB", street1: "10 Downing Street", city: "London", postcode: "SW1A 2AA", country_code: "GB" },
  { label: "New York, US", street1: "350 5th Ave", city: "New York", state_code: "NY", postcode: "10118", country_code: "US" },
  { label: "Anchorage, US", street1: "632 W 6th Ave", city: "Anchorage", state_code: "AK", postcode: "99501", country_code: "US" },
];

const env = readEnvLocal();
const which = ARGS.includes("--live") ? "live" : (env.LULU_ENV || "sandbox").trim();
const base = which === "live" ? "https://api.lulu.com" : "https://api.sandbox.lulu.com";
const key = env[`LULU_${which.toUpperCase()}_CLIENT_KEY`] || env.LULU_CLIENT_KEY;
const secret = env[`LULU_${which.toUpperCase()}_CLIENT_SECRET`] || env.LULU_CLIENT_SECRET;
if (!key || !secret) {
  console.error(`\n❌ No Lulu credentials for LULU_ENV=${which} in functions/.env.local`);
  process.exit(1);
}
const tokenRes = await fetch(`${base}/auth/realms/glasstree/protocol/openid-connect/token`, {
  method: "POST",
  headers: {
    Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`,
    "Content-Type": "application/x-www-form-urlencoded",
  },
  body: "grant_type=client_credentials",
});
if (!tokenRes.ok) {
  console.error(`\n❌ Lulu auth failed (${tokenRes.status}) for LULU_ENV=${which}`);
  process.exit(1);
}
const token = (await tokenRes.json()).access_token;

async function post(path, body) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json };
}

const lineItems = [{ page_count: PAGES, pod_package_id: SKU, quantity: COPIES }];
console.log(`\nLulu ${which} · ${SKU} · ${PAGES} pages · ${COPIES} copies\n`);

let compared = 0;
let differing = 0;
for (const dest of DESTINATIONS) {
  const options = await post("/shipping-options/", {
    line_items: lineItems,
    shipping_address: {
      country: dest.country_code,
      state: dest.state_code,
      city: dest.city,
      postcode: dest.postcode,
    },
  });
  const byLevel = new Map(
    (Array.isArray(options.json) ? options.json : []).map((o) => [o.level, o]),
  );
  console.log(dest.label);
  for (const level of LEVELS) {
    const cost = await post("/print-job-cost-calculations/", {
      line_items: lineItems,
      shipping_level: level,
      shipping_address: {
        name: "Shipping Estimate",
        phone_number: "0000000000",
        street1: dest.street1,
        city: dest.city,
        state_code: dest.state_code,
        postcode: dest.postcode,
        country_code: dest.country_code,
      },
    });
    const a = byLevel.get(level);
    const fromOptions = a ? `${a.cost_excl_tax} ${a.currency ?? ""}`.trim() : "—";
    const sc = cost.json?.shipping_cost;
    const fromCost = cost.ok && sc ? `${sc.total_cost_excl_tax} ${sc.currency ?? cost.json?.currency ?? ""}`.trim() : `refused (${cost.status})`;
    let mark = "";
    if (a && cost.ok && sc) {
      compared++;
      if (Math.abs(Number(a.cost_excl_tax) - Number(sc.total_cost_excl_tax)) >= 0.005) {
        differing++;
        mark = "  ← DIFFERENT";
      }
    } else if (Boolean(a) !== Boolean(cost.ok && sc)) {
      differing++;
      mark = "  ← offered by one endpoint only";
    }
    console.log(`  ${level.padEnd(14)} options ${fromOptions.padEnd(14)} cost-calc ${fromCost}${mark}`);
  }
  console.log("");
}
console.log(
  differing === 0
    ? `✅ ${compared} prices compared, all identical.`
    : `⚠️  ${differing} mismatch(es) across ${compared} compared prices.`,
);

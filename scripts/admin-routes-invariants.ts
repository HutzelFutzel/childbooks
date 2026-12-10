/**
 * Admin route invariants — run with `yarn check:admin-routes`.
 *
 * The admin's URLs, sidebar, tabs, ⌘K index and permission checks are all
 * derived from one registry (`books-frontend/src/ui/admin/adminRoutes.tsx`).
 * These checks make sure a restructure never drops a screen:
 *
 *  - every screen that existed before the registry (each section/tab, each
 *    Catalog segment, the Permissions page) has exactly one home in it,
 *  - every old URL — including renamed tabs and `?segment=` Catalog links —
 *    redirects to that home,
 *  - every new URL is canonical, unique and needs a real permission key,
 *  - `adminHref(section, tab)`, which the screens use for cross-links, lands
 *    on the same view.
 */
import {
  ADMIN_AREAS,
  ADMIN_VIEWS,
  canonicalAdminUrl,
  viewForLegacy,
  viewForPath,
  type LegacyView,
} from "../books-frontend/src/ui/admin/adminRoutes";
import {
  ANALYSIS_GROUPS,
  CATALOG_SEGMENTS,
  CONFIG_GROUPS,
  MARKETING_GROUPS,
  adminHref,
} from "../books-frontend/src/ui/admin/adminTabStore";
import { ALL_PERMISSION_KEYS } from "../books-frontend/src/core/config/permissions";

let failures = 0;
let passes = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passes++;
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Keys that exist but are never granted to plain admins (owners only), exactly as before the registry. */
const NON_GRANTABLE = new Set<string>(["configuration.system"]);

const same = (a: LegacyView, b: LegacyView) => JSON.stringify(a) === JSON.stringify(b);

// ---- Every pre-registry screen has exactly one home ---------------------------
const legacy: { view: LegacyView; oldUrl: string }[] = [];
for (const tab of CONFIG_GROUPS.flatMap((g) => g.tabs)) {
  if (tab === "catalog") {
    for (const segment of CATALOG_SEGMENTS) {
      legacy.push({
        view: { section: "configuration", tab, segment },
        oldUrl: `/admin/configuration/catalog${segment === "print" ? "" : `?segment=${segment}`}`,
      });
    }
  } else legacy.push({ view: { section: "configuration", tab }, oldUrl: `/admin/configuration/${tab}` });
}
for (const tab of ANALYSIS_GROUPS.flatMap((g) => g.tabs)) legacy.push({ view: { section: "analysis", tab }, oldUrl: `/admin/analysis/${tab}` });
for (const tab of MARKETING_GROUPS.flatMap((g) => g.tabs)) legacy.push({ view: { section: "marketing", tab }, oldUrl: `/admin/marketing/${tab}` });
for (const tab of ["contact", "transactional-emails", "admin-slack"] as const) legacy.push({ view: { section: "communication", tab }, oldUrl: `/admin/communication/${tab}` });
for (const tab of ["documents", "cookies", "gdpr"] as const) legacy.push({ view: { section: "legal", tab }, oldUrl: `/admin/legal/${tab}` });
legacy.push({ view: { section: "permissions" }, oldUrl: "/admin/permissions" });

for (const { view, oldUrl } of legacy) {
  const homes = ADMIN_VIEWS.filter((v) => same(v.view.legacy, view));
  check(`${oldUrl} has exactly one home`, homes.length === 1, `found ${homes.length}`);
  const target = viewForLegacy(view);
  const [path, query] = oldUrl.split("?");
  const redirected = canonicalAdminUrl(path!, query ? `?${query}` : "");
  check(`${oldUrl} redirects to its home`, redirected === target?.href, `got ${redirected}, want ${target?.href}`);
  if (view.section !== "permissions" && !(view.section === "configuration" && view.tab === "catalog")) {
    const href = adminHref(view.section as "analysis", view.tab as never);
    check(`adminHref(${view.section}, ${view.tab}) lands on its home`, href === target?.href, `got ${href}`);
  }
}
check("every registry view is a pre-registry screen", ADMIN_VIEWS.every((v) => legacy.some((l) => same(l.view, v.view.legacy))));

// ---- Renamed tabs and partial URLs -------------------------------------------
const aliases: [string, string][] = [
  ["/admin/configuration/modelCosts", viewForLegacy({ section: "configuration", tab: "models" })!.href],
  ["/admin/configuration/ageWriting", viewForLegacy({ section: "configuration", tab: "audience" })!.href],
  ["/admin", "/admin/home"],
  ["/admin/nope/nothing", "/admin/home"],
  ["/admin/analysis/unknown", viewForLegacy({ section: "analysis", tab: "users" })!.href],
  ["/admin/configuration/catalog?segment=bogus", viewForLegacy({ section: "configuration", tab: "catalog", segment: "print" })!.href],
  ["/admin/analysis/orders?order=42", `${viewForLegacy({ section: "analysis", tab: "orders" })!.href}?order=42`],
];
for (const area of ADMIN_AREAS) {
  if (area.id !== "home") aliases.push([`/admin/${area.id}`, ADMIN_VIEWS.find((v) => v.area === area)!.href]);
}
for (const v of ADMIN_VIEWS) {
  if (v.page.views[0] === v.view && v.page.views.length > 1) aliases.push([`${v.pageHref}/${v.view.id}`, v.pageHref]);
}
for (const [from, want] of aliases) {
  const [path, query] = from.split("?");
  const got = canonicalAdminUrl(path!, query ? `?${query}` : "");
  check(`${from} → ${want}`, got === want, `got ${got}`);
}

// ---- New URLs ----------------------------------------------------------------
const hrefs = ADMIN_VIEWS.map((v) => v.href);
check("every view has a unique URL", new Set(hrefs).size === hrefs.length);
for (const v of ADMIN_VIEWS) {
  check(`${v.href} is canonical`, canonicalAdminUrl(v.href) === v.href, canonicalAdminUrl(v.href));
  check(`${v.href} resolves to its view`, viewForPath(v.href) === v);
  check(
    `${v.href} uses a real permission key`,
    v.ownerOnly || (v.key !== undefined && (ALL_PERMISSION_KEYS.includes(v.key) || NON_GRANTABLE.has(v.key))),
    String(v.key),
  );
  check(`${v.href} is a lowercase slug URL`, /^\/admin(\/[a-z0-9-]+)+$/.test(v.href));
}
const ids = ADMIN_AREAS.flatMap((a) => a.pages.map((p) => `${a.id}/${p.id}`));
check("page ids are unique", new Set(ids).size === ids.length);
for (const area of ADMIN_AREAS) {
  check(`area "${area.label}" stays scannable (≤ 9 pages)`, area.pages.length <= 9, `${area.pages.length}`);
  for (const page of area.pages) {
    const viewIds = page.views.map((v) => v.id);
    check(`page "${page.label}" has unique tab ids`, new Set(viewIds).size === viewIds.length);
  }
}
check("the sidebar stays short (≤ 10 areas)", ADMIN_AREAS.length <= 10);

// ---- Settings search ---------------------------------------------------------
// Every page must say which component renders it, so ⌘K can index its settings.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const searchRoots: Record<string, unknown> = require("./admin-search-roots.json");
for (const v of ADMIN_VIEWS) {
  check(`${v.href} has a settings-search root (scripts/admin-search-roots.json)`, v.href in searchRoots);
}
for (const href of Object.keys(searchRoots)) {
  check(`search root ${href} is a registry view`, hrefs.includes(href));
}

// ---- Every admin API route has a permission rule ------------------------------
// `permissionGate` denies an unmapped /admin route for every admin, T1 included,
// so a route added without a rule ships as a feature nobody can open.
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { hasRouteRule } = require("../functions/src/permissions") as typeof import("../functions/src/permissions");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require("node:path") as typeof import("node:path");
  const root = nodePath.resolve(process.cwd(), "functions/src");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = nodePath.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".ts")) files.push(full);
    }
  };
  walk(root);
  const routeRe = /\b(?:app|router)\.(get|post|put|patch|delete)\(\s*["'`](\/admin\/[^"'`]*)["'`]/g;
  let seen = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(routeRe)) {
      seen++;
      const method = m[1].toUpperCase();
      // `:id` and `${…}` segments stand for any value.
      const path = m[2].replace(/:[A-Za-z_]+\??/g, "ab").replace(/\$\{[^}]+\}/g, "x");
      check(
        `${method} ${m[2]} has a permission rule`,
        hasRouteRule(method, path),
        `add one to ROUTE_RULES in functions/src/permissions.ts (${nodePath.relative(root, file)})`,
      );
    }
  }
  check("the admin API route scan found routes", seen > 50, `found ${seen}`);
}

console.log(`  ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;

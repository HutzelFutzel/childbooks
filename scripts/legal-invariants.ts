/**
 * Legal-documents invariants — the rules that decide which legal text a
 * visitor sees, and that stored configs from before hosted texts keep working.
 *
 * Run by `yarn check:legal`, which bundles this against the shipped modules
 * rather than restating the rules.
 */
import {
  LEGAL_DOC_CATALOG,
  LEGAL_ROLES,
  createDefaultLegalConfig,
  legalAbsoluteUrl,
  legalHref,
  legalUrlByRole,
  liveLegalLinkBySlug,
  normalizeLegalConfig,
  toLegalSlug,
  visibleLegalLinks,
  type LegalConfig,
} from "../books-frontend/src/core/config/legal";
import {
  MAX_LEGAL_TEXT_CHARS,
  legalTextSaveSchema,
  legalTextVersionKey,
  normalizeLegalTextsDoc,
  pickLegalTextLocale,
} from "../books-frontend/src/core/config/legalTexts";

const failures: string[] = [];
const checks: string[] = [];

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) checks.push(name);
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

// ---- 1. Configs stored before hosted texts existed --------------------------

const legacy = normalizeLegalConfig({
  version: 1,
  euMode: false,
  links: [
    { id: "terms", label: "Terms", url: "https://childbook.studio/legal/terms", role: "terms", version: "2", showInFooter: true, showAtSignup: true, euOnly: false },
    { id: "imprint", label: "Imprint", url: "https://childbook.studio/legal/imprint", role: "imprint", version: "1", showInFooter: true, euOnly: true },
    { id: "x", label: "Refunds", url: "https://example.com/refunds", role: "refund", version: "1", showInFooter: true },
  ],
});
const [lTerms, lImprint, lRefund] = legacy.links;
check("legacy own /legal URL becomes a hosted page", lTerms.source === "page" && lTerms.slug === "terms" && lTerms.url === "");
check("legacy euOnly becomes region eu", lImprint.region === "eu");
check("legacy foreign URL stays external", lRefund.source === "external" && legalHref(lRefund) === "https://example.com/refunds");
check("legacy config keeps US mode on", legacy.usMode === true);
check("version survives migration", lTerms.version === "2");

// ---- 2. Nothing is linked until it has something to show --------------------

const fresh = createDefaultLegalConfig();
check("fresh install links nothing (no texts yet)", visibleLegalLinks(fresh, "footer").length === 0);
check("legalUrlByRole is empty for a page without text", legalUrlByRole(fresh, "privacy") === "");
check("external links are live straight away", visibleLegalLinks(legacy, "footer").map((l) => l.id).join() === "x");

function withText(config: LegalConfig, id: string, locales: string[]): LegalConfig {
  return { ...config, links: config.links.map((l) => (l.id === id ? { ...l, localesWithText: locales } : l)) };
}

const privacyLive = withText(fresh, "privacy", ["en"]);
check("pasting a text publishes the page", legalUrlByRole(privacyLive, "privacy") === "/legal/privacy");
check("published page resolves by slug", liveLegalLinkBySlug(privacyLive, "privacy")?.id === "privacy");
check(
  "absolute URL for emails",
  legalAbsoluteUrl(privacyLive.links.find((l) => l.id === "privacy")!, "https://childbook.studio/") ===
    "https://childbook.studio/legal/privacy",
);

// ---- 3. Market gating -------------------------------------------------------

const imprintReady = withText(fresh, "imprint", ["de"]);
check("EU document hidden while EU mode is off", !liveLegalLinkBySlug(imprintReady, "imprint"));
check("EU document live once EU mode is on", !!liveLegalLinkBySlug({ ...imprintReady, euMode: true }, "imprint"));
const dmca = normalizeLegalConfig({
  usMode: false,
  links: [{ id: "dmca", label: "DMCA", role: "dmca", region: "us", source: "page", slug: "dmca", localesWithText: ["en"] }],
});
check("US document hidden while US mode is off", visibleLegalLinks(dmca, "footer").length === 0);

// ---- 4. Determinism ---------------------------------------------------------

const dupes = normalizeLegalConfig({
  links: [
    { id: "a", label: "A", role: "terms", source: "page", slug: "terms" },
    { id: "b", label: "B", role: "terms", source: "page", slug: "terms" },
  ],
});
check("a role is claimed by the first document only", dupes.links[0].role === "terms" && dupes.links[1].role === null);
check("slugs are de-duplicated", dupes.links[0].slug === "terms" && dupes.links[1].slug === "terms-2");
check("slugs are URL-safe", toLegalSlug("  Datenschutz & Cookies — Über uns! ") === "datenschutz-cookies-uber-uns");
check(
  "every role has exactly one catalogue entry",
  LEGAL_ROLES.every((r) => LEGAL_DOC_CATALOG.filter((e) => e.role === r).length === 1),
);
check(
  "catalogue slugs are unique and URL-safe",
  new Set(LEGAL_DOC_CATALOG.map((e) => e.slug)).size === LEGAL_DOC_CATALOG.length &&
    LEGAL_DOC_CATALOG.every((e) => toLegalSlug(e.slug) === e.slug),
);

// ---- 5. Texts ---------------------------------------------------------------

check("explicit language wins", pickLegalTextLocale(["en", "de"], ["de", "en"]) === "de");
check("regional tag falls back to its language", pickLegalTextLocale(["en", "de"], ["de-AT"]) === "de");
check("unknown language falls back to English", pickLegalTextLocale(["en", "de"], ["fr"]) === "en");
check("German-only text is served to everyone", pickLegalTextLocale(["de"], ["en-US"]) === "de");
check("no text → null", pickLegalTextLocale([], ["en"]) === null);
const texts = normalizeLegalTextsDoc("terms", {
  texts: { en: { body: "Hello", format: "html", version: "3" }, de: { body: "   " }, "../x": { body: "bad" } },
});
check("empty and malformed texts are dropped", Object.keys(texts.texts).join() === "en" && texts.texts.en.format === "html");
check("version keys are id-safe", legalTextVersionKey("2027/01 v2", "de") === "2027_01_v2__de");
check(
  "oversized texts are rejected",
  !legalTextSaveSchema.safeParse({ locale: "en", format: "markdown", body: "x".repeat(MAX_LEGAL_TEXT_CHARS + 1) }).success,
);
check("path-like locales are rejected", !legalTextSaveSchema.safeParse({ locale: "../en", format: "markdown", body: "x" }).success);

// ---- Report -----------------------------------------------------------------

console.log(`${checks.length} invariant(s) held.`);
if (failures.length > 0) {
  console.error(`\n${failures.length} invariant(s) FAILED:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exitCode = 1;
} else {
  console.log("All legal invariants hold.");
}

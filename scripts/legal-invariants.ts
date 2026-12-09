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
  liveLegalLinkByRole,
  liveLegalLinkBySlug,
  normalizeLegalConfig,
  toLegalSlug,
  visibleLegalLinks,
  type LegalConfig,
} from "../books-frontend/src/core/config/legal";
import {
  MAX_LEGAL_TEXT_CHARS,
  extractLegalHeadings,
  legalTextSaveSchema,
  legalTextVersionKey,
  normalizeLegalTextsDoc,
  pickLegalTextLocale,
} from "../books-frontend/src/core/config/legalTexts";
import {
  DIGITAL_WAIVER_TEXT_VERSION,
  contractDeclarationSchema,
  digitalWaiverInputSchema,
  digitalWaiverMetadata,
  euConsumerRulesApply,
  isEeaCountry,
  withdrawalDeadline,
  withdrawalEligibility,
  type WithdrawalCandidate,
} from "../books-frontend/src/core/config/consumerLaw";
import {
  LEGAL_FACTS,
  checkLegalPlaceholders,
  fillLegalPlaceholders,
  findLegalPlaceholders,
  imprintTemplate,
  missingLegalFacts,
  normalizeLegalFacts,
} from "../books-frontend/src/core/config/legalFacts";
import en from "../books-frontend/messages/en.json";
import de from "../books-frontend/messages/de.json";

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
check("legacy foreign URL stays external", lRefund.source === "external" && legalHref(legacy, lRefund) === "https://example.com/refunds");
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
  legalAbsoluteUrl(privacyLive, privacyLive.links.find((l) => l.id === "privacy")!, "https://childbook.studio/") ===
    "https://childbook.studio/legal/privacy",
);

// ---- 3. Market gating -------------------------------------------------------

const euDoc = normalizeLegalConfig({
  euMode: false,
  links: [{ id: "eu", label: "EU notice", region: "eu", source: "page", slug: "eu-notice", localesWithText: ["de"] }],
});
check("EU document hidden while EU mode is off", !liveLegalLinkBySlug(euDoc, "eu-notice"));
check("EU document live once EU mode is on", !!liveLegalLinkBySlug({ ...euDoc, euMode: true }, "eu-notice"));
const dmca = normalizeLegalConfig({
  usMode: false,
  links: [{ id: "dmca", label: "DMCA", role: "dmca", region: "us", source: "page", slug: "dmca", localesWithText: ["en"] }],
});
check("US document hidden while US mode is off", visibleLegalLinks(dmca, "footer").length === 0);
// German-registered: the Imprint must be there whatever market is switched on.
check("Imprint applies to every market", fresh.links.find((l) => l.role === "imprint")?.region === "all");
check(
  "Imprint is live with EU mode off",
  !!liveLegalLinkBySlug(withText(fresh, "imprint", ["de"]), "imprint"),
);

// ---- 3b. Chapters (documents inside another document) ------------------------

const footerRoles = fresh.links.filter((l) => l.showInFooter).map((l) => l.role).sort().join();
check("default footer is just Imprint, Privacy, Terms", footerRoles === "imprint,privacy,terms", footerRoles);
const wd = fresh.links.find((l) => l.role === "withdrawal")!;
check("withdrawal notice defaults to a chapter of the Terms", wd.source === "section" && wd.parentId === "terms");
check("chapter is not live before its document has a text", !liveLegalLinkByRole(fresh, "withdrawal"));
const termsLive = withText(fresh, "terms", ["de", "en"]);
check("chapter goes live with its document", legalUrlByRole(termsLive, "withdrawal") === "/legal/terms#withdrawal");
check("cookie chapter lives in the privacy policy", legalUrlByRole(withText(fresh, "privacy", ["en"]), "cookies") === "/legal/privacy#cookies");
check("chapter anchors cover both languages", wd.anchors.includes("right-of-withdrawal") && wd.anchors.includes("widerrufsbelehrung"));
check("a chapter is never served as its own page", !liveLegalLinkBySlug(termsLive, "withdrawal"));
const orphan = normalizeLegalConfig({
  links: [{ id: "o", label: "Orphan", source: "section", slug: "o", parentId: "missing", anchors: ["X"] }],
});
check("chapter without its document links nowhere", legalHref(orphan, orphan.links[0]) === "" && visibleLegalLinks(orphan, "footer").length === 0);
const selfParent = normalizeLegalConfig({
  links: [{ id: "s", label: "Self", source: "section", slug: "s", parentId: "s", localesWithText: ["en"] }],
});
check("a chapter can't be its own document", legalHref(selfParent, selfParent.links[0]) === "");
const euTerms = { ...termsLive, links: termsLive.links.map((l) => (l.id === "terms" ? { ...l, region: "eu" as const } : l)) };
check("chapter follows its document's market", !liveLegalLinkByRole(euTerms, "withdrawal"));
check(
  "headings found in Markdown",
  extractLegalHeadings("# Terms\n\nx\n\n## 7. **Right of withdrawal**\n#hashtag", "markdown").join("|") === "Terms|7. Right of withdrawal",
);
check(
  "headings found in generator HTML (entities decoded)",
  extractLegalHeadings('<h2 class="x">Widerrufs<b>belehrung</b></h2><p>a</p><h3>R&uuml;ckgabe &amp; Erstattung</h3>', "html").join("|") ===
    "Widerrufsbelehrung|Rückgabe & Erstattung",
);
check("heading anchor matches the chapter anchor", toLegalSlug("Widerrufsbelehrung") === "widerrufsbelehrung");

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

// ---- Consumer law (core/config/consumerLaw.ts) -------------------------------

check("Germany and Austria are EEA", isEeaCountry("DE") && isEeaCountry("at"));
check("Norway is EEA, the UK and US are not", isEeaCountry("NO") && !isEeaCountry("GB") && !isEeaCountry("US"));
check("EU mode applies the rules to everyone", euConsumerRulesApply({ euMode: true, country: "US" }));
check("an EEA buyer gets the rules before EU mode", euConsumerRulesApply({ euMode: false, country: "FR" }));
check("a US buyer before EU mode does not", !euConsumerRulesApply({ euMode: false, country: "US" }));
check("unknown country before EU mode does not", !euConsumerRulesApply({ euMode: false, country: null }));

check(
  "waiver must be explicitly accepted",
  !digitalWaiverInputSchema.safeParse({ accepted: false, textVersion: "1", locale: "en" }).success &&
    !digitalWaiverInputSchema.safeParse(undefined).success &&
    digitalWaiverInputSchema.safeParse({ accepted: true, textVersion: DIGITAL_WAIVER_TEXT_VERSION, locale: "de" }).success,
);
const waiverMeta = digitalWaiverMetadata({
  accepted: true,
  acceptedAt: Date.UTC(2026, 11, 4, 14, 3),
  textVersion: DIGITAL_WAIVER_TEXT_VERSION,
  locale: "de",
  withdrawalDocId: "withdrawal",
  withdrawalDocVersion: "2",
});
check(
  "waiver metadata fits Stripe's limits",
  Object.entries(waiverMeta).every(([k, v]) => k.length <= 40 && v.length <= 500) &&
    waiverMeta.digital_waiver_at === "2026-12-04T14:03:00.000Z",
);

const DAY = 24 * 60 * 60 * 1000;
const bought = Date.UTC(2026, 11, 1, 23, 30);
const base: WithdrawalCandidate = { kind: "sparkPack", status: "paid", amount: 10, refundedAmount: 0, createdAt: bought };
check("a fresh paid Sparks pack can be withdrawn", withdrawalEligibility(base, bought + DAY).eligible);
check("…until the end of day 14", withdrawalEligibility(base, withdrawalDeadline(bought)).eligible);
check("…but not after", !withdrawalEligibility(base, withdrawalDeadline(bought) + 1).eligible);
check("the deadline is ≥ 14 full days", withdrawalDeadline(bought) - bought >= 14 * DAY);
const reason = (p: Partial<WithdrawalCandidate>) => {
  const v = withdrawalEligibility({ ...base, ...p }, bought + DAY);
  return v.eligible ? "eligible" : v.reason;
};
check("personalised print orders are excluded", reason({ kind: "order" }) === "personalised");
check("an ebook with a recorded waiver is excluded", reason({ kind: "ebook", digitalWaiver: { accepted: true } }) === "waived");
check("an ebook without a waiver can be withdrawn", reason({ kind: "ebook" }) === "eligible");
check("refunded purchases are excluded", reason({ status: "refunded" }) === "refunded" && reason({ refundedAmount: 10 }) === "refunded");
check("unpaid purchases are excluded", reason({ status: "pending" }) === "not_paid");
check("free grants are excluded", reason({ amount: 0 }) === "not_paid");
check("a withdrawal is only filed once", reason({ withdrawal: { requestedAt: bought } }) === "already_withdrawn");
check("test orders are excluded", reason({ testOrder: true }) === "test_order");

const decl = { type: "cancel", name: "A", email: "a@example.com", contract: "Storyteller plan" };
check("an ordinary cancellation needs no reason", contractDeclarationSchema.safeParse(decl).success);
check(
  "an extraordinary cancellation needs a reason",
  !contractDeclarationSchema.safeParse({ ...decl, mode: "extraordinary" }).success &&
    contractDeclarationSchema.safeParse({ ...decl, mode: "extraordinary", reason: "Moved abroad" }).success,
);
check("the end date is 'earliest' or a date", !contractDeclarationSchema.safeParse({ ...decl, endDate: "soon" }).success);

// The statutory wording must exist in every catalogue (a missing key would
// silently fall back to English).
const LEGAL_KEYS = ["buyNow", "buyNowPrice", "subscribeNow", "digitalWaiver", "personalisedNote", "withdrawalLink"] as const;
for (const [name, cat] of [["en", en], ["de", de]] as const) {
  const legalCopy = (cat as { checkout: { legal: Record<string, string> } }).checkout.legal;
  check(`${name}: checkout.legal copy is complete`, LEGAL_KEYS.every((k) => typeof legalCopy[k] === "string" && legalCopy[k].trim()));
}
check("de order button says 'zahlungspflichtig bestellen'", /zahlungspflichtig bestellen/i.test(de.checkout.legal.buyNow));
check("de cancellation link says 'Verträge hier kündigen'", de.contracts.footerLink === "Verträge hier kündigen");
check("de submit says 'Jetzt kündigen'", de.contracts.submitCancel === "Jetzt kündigen");

// ---- Business details (single source of truth for texts) ------------------

const facts = normalizeLegalFacts({
  "business.legalForm": "soleTrader",
  "business.name": "Max *Muster*",
  "address.street": "Musterstraße 1",
  "address.postalCode": "10115",
  "address.city": "Berlin",
  "address.country": "Deutschland",
  "contact.email": "legal@example.com",
  "content.responsible": "Max Muster",
  "not.a.fact": "x",
  "contact.phone": "   ",
});
check("unknown fact keys are dropped", !("not.a.fact" in facts));
check("blank facts are dropped", !("contact.phone" in facts));
check("old configs without facts get none", Object.keys(normalizeLegalConfig({ links: [] }).facts).length === 0);
check("facts survive the config round trip", normalizeLegalConfig({ facts }).facts["contact.email"] === "legal@example.com");
check("a complete sole trader misses nothing", missingLegalFacts(facts).length === 0, missingLegalFacts(facts).map((f) => f.key).join());
check(
  "a GmbH needs a managing director and a register entry",
  ["business.representative", "register.court", "register.number"].every((k) =>
    missingLegalFacts({ ...facts, "business.legalForm": "gmbh" }).some((f) => f.key === k),
  ),
);
check("markdown values are escaped", fillLegalPlaceholders("{{business.name}}", "markdown", facts) === "Max \\*Muster\\*");
check("html values are escaped", fillLegalPlaceholders("{{business.name}}", "html", { ...facts, "business.name": "<b>A&B</b>" }) === "&lt;b&gt;A&amp;B&lt;/b&gt;");
check(
  "the full address breaks lines",
  fillLegalPlaceholders("{{address.full}}", "markdown", facts) === "Musterstraße 1  \n10115 Berlin  \nDeutschland",
);
check("spaces inside braces are allowed", fillLegalPlaceholders("{{ contact.email }}", "markdown", facts) === "legal@example.com");
check("empty placeholders render nothing publicly", fillLegalPlaceholders("a{{contact.phone}}b", "markdown", facts) === "ab");
const check1 = checkLegalPlaceholders("{{contact.emial}} {{contact.phone}} {{contact.email}}", facts);
check("typos and empty facts are reported", check1.unknown.join() === "contact.emial" && check1.empty.join() === "contact.phone");
for (const loc of ["de", "en"]) {
  const tpl = imprintTemplate(loc, facts);
  const used = findLegalPlaceholders(tpl);
  check(`${loc} imprint template uses only known facts`, checkLegalPlaceholders(tpl, facts).unknown.length === 0);
  check(`${loc} imprint template names the email and address`, used.includes("contact.email") && used.includes("address.full"));
  check(`${loc} imprint template has no register for a sole trader`, !used.includes("register.court"));
}
check("every fact key is dotted and unique", new Set(LEGAL_FACTS.map((f) => f.key)).size === LEGAL_FACTS.length && LEGAL_FACTS.every((f) => /^[a-z]+\.[a-zA-Z]+$/.test(f.key)));

// ---- Report -----------------------------------------------------------------

console.log(`${checks.length} invariant(s) held.`);
if (failures.length > 0) {
  console.error(`\n${failures.length} invariant(s) FAILED:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exitCode = 1;
} else {
  console.log("All legal invariants hold.");
}

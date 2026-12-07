import { getSeoConfig } from "../../server/seo";
import { getBrandingConfig } from "../../server/branding";
import { getPublishedPosts } from "../../server/blog";
import { getLandingFooterLinks } from "../../server/landingPages";
import { getPublicPlans } from "../../server/plans";
import { getPricingSettings, getPublicProducts } from "../../server/products";
import { formatSlug, offerablePublicProducts } from "../../core/config/products";
import { truncateAtWord } from "../../core/config/landingPages";
import { buildLandingPrintPricing } from "../../ui/marketing/printOffers";

/**
 * `/llms.txt` — a plain Markdown guide for AI assistants and answer engines
 * (https://llmstxt.org): what the company is, the facts most often asked
 * about (what you get, prices, formats), and the canonical pages to read.
 *
 * Generated from the same sources the site renders — SEO config, FAQ, public
 * plans, the offerable print catalogue, published posts and landing pages — so
 * it cannot drift from the pages it summarises. Hidden (404) while the site is
 * set to noindex, so staging never advertises itself.
 */
export const revalidate = 3600;

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** One Markdown line: no newlines, so admin copy can't break the list. */
function line(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export async function GET() {
  const seo = await getSeoConfig();
  if (!seo.robots.index) return new Response("Not found", { status: 404 });

  const [branding, posts, landingLinks, plans, catalog, settings] = await Promise.all([
    getBrandingConfig(),
    getPublishedPosts(),
    getLandingFooterLinks(),
    getPublicPlans(),
    getPublicProducts(),
    getPricingSettings(),
  ]);
  const base = seo.siteUrl;
  const name = seo.organization.name || branding.brandName;
  const print = buildLandingPrintPricing({ products: catalog.products, settings, plans: plans.plans });
  const paidPlans = plans.plans.filter((p) => !p.isFree && p.status === "active");
  const formats = offerablePublicProducts(catalog.products);

  const out: string[] = [];
  out.push(`# ${name}`, "");
  out.push(`> ${line(seo.organization.description || seo.description)}`, "");

  const facts: string[] = [];
  facts.push(`- Website: ${base}`);
  facts.push("- Creating and previewing a complete illustrated book is free; no account or card is needed");
  if (seo.organization.foundingDate) facts.push(`- Founded: ${seo.organization.foundingDate}`);
  for (const offer of print.print) {
    facts.push(
      `- ${offer.label} printed books from ${money(offer.fromPrice, print.currency)} (${offer.trim}, ${offer.minPages}+ pages; ${print.taxInclusive ? "tax included" : "plus tax"}, shipping extra)`,
    );
  }
  if (formats.length > 0) {
    facts.push("- Printing is priced per copy in page brackets: adding pages within a bracket does not change the price");
  }
  if (print.ebook) facts.push(`- eBook (digital download): ${money(print.ebook.price, print.currency)}`);
  for (const plan of paidPlans) {
    const currency = plan.prices.USD ? "USD" : Object.keys(plan.prices)[0];
    const month = currency ? plan.prices[currency]?.month : undefined;
    if (!currency || !month) continue;
    facts.push(`- ${line(plan.name)} membership: ${money(month.amount, currency)}/month${plan.tagline ? ` — ${line(plan.tagline)}` : ""}`);
  }
  if (seo.organization.email) facts.push(`- Support: ${seo.organization.email}`);
  out.push("## Key facts", "", ...facts, "");

  out.push("## Main pages", "");
  out.push(`- [Home](${base}/): what ${name} is, how it works, examples, prices and FAQ`);
  out.push(`- [Plans & print pricing](${base}/pricing): memberships and the print price calculator`);
  for (const product of formats) {
    out.push(`- [${line(product.name)}](${base}/print-pricing/${formatSlug(product.spec)}): ${truncateAtWord(product.tagline || product.description, 160)}`);
  }
  out.push(`- [Contact](${base}/contact): reach the team by letter or email; a person replies, usually within 2–4 hours on business days`);
  out.push(`- [Affiliate program](${base}/affiliates): commission for creators who refer families; free to join, no minimum audience, hand-approved`);
  out.push("");

  if (landingLinks.length > 0) {
    out.push("## Guides", "");
    for (const link of landingLinks) out.push(`- [${line(link.label)}](${base}${link.href})`);
    out.push("");
  }

  if (seo.faq.length > 0) {
    out.push("## FAQ", "");
    for (const f of seo.faq) out.push(`### ${line(f.question)}`, "", line(f.answer), "");
  }

  if (posts.length > 0) {
    out.push("## Optional", "");
    out.push(`- [Journal](${base}/blog): all articles`);
    for (const post of posts.slice(0, 30)) {
      // The `.md` copy: the same article as clean Markdown, cheaper to read.
      out.push(`- [${line(post.title)}](${base}/blog/${post.slug}.md)${post.excerpt ? `: ${line(post.excerpt)}` : ""}`);
    }
    out.push("");
  }

  return new Response(out.join("\n"), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}

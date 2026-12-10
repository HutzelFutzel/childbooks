import "@fontsource/fraunces/600.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getSeoConfig } from "../../../server/seo";
import { getBrandingConfig } from "../../../server/branding";
import { getLegalConfig, getLegalTexts } from "../../../server/legal";
import { legalSectionsOf, liveLegalLinkBySlug } from "../../../core/config/legal";
import { fillLegalPlaceholders } from "../../../core/config/legalFacts";
import { Nav } from "../../../ui/marketing/Nav";
import { Footer } from "../../../ui/marketing/Footer";
import { LegalProse } from "../../../ui/legal/LegalProse";
import {
  formatLegalDate,
  legalLocaleName,
  resolveLegalTextLocale,
  textHasOwnTitle,
} from "../../../ui/legal/legalPage";

/**
 * A hosted legal document (Terms, Privacy, Imprint, …): the text pasted in
 * Admin → Legal & Privacy → Documents, in the visitor's language when one was
 * pasted for it (`?lang=de` forces a language). Documents that aren't live —
 * no text yet, or their market (EU / US mode) is off — 404. Chapters that
 * are documents of their own (`section`, e.g. the withdrawal notice inside the
 * Terms) are reached at `/legal/{this}#{section}`.
 *
 * Rendered per request (the language depends on the visitor); the underlying
 * Firestore reads are cached and cleared by the backend on every save.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string | string[] }> };

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const [legal, seo] = await Promise.all([getLegalConfig(), getSeoConfig()]);
  const link = liveLegalLinkBySlug(legal, slug);
  if (!link) return { title: "Not found", robots: { index: false, follow: false } };
  const canonical = `${seo.siteUrl}/legal/${link.slug}`;
  const languages = Object.fromEntries(
    link.localesWithText.map((l) => [l, `${canonical}?lang=${l}`]),
  );
  return {
    title: link.label,
    alternates: { canonical: one(lang) ? `${canonical}?lang=${one(lang)}` : canonical, languages },
    robots: { index: seo.robots.index, follow: seo.robots.follow },
  };
}

export default async function LegalDocumentPage({ params, searchParams }: Params) {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const [legal, branding] = await Promise.all([getLegalConfig(), getBrandingConfig()]);
  const link = liveLegalLinkBySlug(legal, slug);
  if (!link) notFound();

  const texts = (await getLegalTexts(link.id)).texts;
  const available = Object.keys(texts);
  const locale = await resolveLegalTextLocale(available, one(lang));
  const text = locale ? texts[locale] : undefined;
  if (!locale || !text) notFound();

  // Chapters that are documents of their own (withdrawal notice inside the
  // Terms, …): their stable anchor replaces the matching heading's id.
  const aliases: Record<string, string> = {};
  for (const section of legalSectionsOf(legal, link)) {
    for (const anchor of section.anchors) aliases[anchor] ??= section.slug;
  }
  const logoUrl = branding.logo?.imageUrl ?? null;
  // `{{contact.email}}` and friends come from the business details, so one
  // change there updates every document in every language.
  const body = fillLegalPlaceholders(text.body, text.format, legal.facts);
  const ownTitle = textHasOwnTitle(body);

  return (
    <>
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-28 sm:pt-32">
        <nav aria-label="Breadcrumb" className="mb-6 text-sm text-ink-500">
          <Link href="/legal" className="hover:text-ink-800">
            Legal
          </Link>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span className="text-ink-700">{link.label}</span>
        </nav>

        <header className="mb-8 border-b border-ink-100 pb-6">
          {!ownTitle && (
            <h1 className="font-editorial text-3xl font-semibold tracking-tight text-ink-900 sm:text-4xl">
              {link.label}
            </h1>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-500">
            <span>Version {text.version}</span>
            {link.effectiveDate && <span>Effective {formatLegalDate(link.effectiveDate, locale)}</span>}
            {available.length > 1 && (
              <span className="flex flex-wrap gap-1.5" aria-label="Language">
                {available.map((l) => (
                  <Link
                    key={l}
                    href={`/legal/${link.slug}?lang=${l}`}
                    hrefLang={l}
                    aria-current={l === locale ? "true" : undefined}
                    className={
                      l === locale
                        ? "rounded-full bg-ink-900 px-2.5 py-0.5 text-xs font-medium text-white"
                        : "rounded-full border border-ink-200 px-2.5 py-0.5 text-xs font-medium text-ink-600 hover:border-ink-400"
                    }
                  >
                    {legalLocaleName(l)}
                  </Link>
                ))}
              </span>
            )}
          </div>
        </header>

        <article lang={locale}>
          <LegalProse body={body} format={text.format} aliases={aliases} />
        </article>
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}

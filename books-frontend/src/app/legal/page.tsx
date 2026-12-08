import "@fontsource/fraunces/600.css";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getSeoConfig } from "../../server/seo";
import { getBrandingConfig } from "../../server/branding";
import { getLegalConfig } from "../../server/legal";
import { isLegalLinkLive, legalHref } from "../../core/config/legal";
import { Nav } from "../../ui/marketing/Nav";
import { Footer } from "../../ui/marketing/Footer";

/** Index of every live legal document — a stable place to link to from anywhere. */
export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoConfig();
  return {
    title: "Legal",
    alternates: { canonical: `${seo.siteUrl}/legal` },
    robots: { index: seo.robots.index, follow: seo.robots.follow },
  };
}

export default async function LegalIndexPage() {
  const [legal, branding] = await Promise.all([getLegalConfig(), getBrandingConfig()]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  // Pages and external documents, each followed by its live chapters.
  const docs = legal.links
    .filter((l) => l.source !== "section" && isLegalLinkLive(legal, l))
    .flatMap((l) => [l, ...legal.links.filter((s) => s.source === "section" && s.parentId === l.id && isLegalLinkLive(legal, s))]);

  return (
    <>
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-28 sm:pt-32">
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-ink-900 sm:text-4xl">Legal</h1>
        {docs.length === 0 ? (
          <p className="mt-8 text-ink-500">No documents published yet.</p>
        ) : (
          <ul className="mt-8 divide-y divide-ink-100 rounded-3xl border border-ink-100 bg-white shadow-soft">
            {docs.map((l) => {
              const external = l.source === "external";
              return (
                <li key={l.id}>
                  <Link
                    href={legalHref(legal, l)}
                    {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className={`flex items-center justify-between gap-4 py-4 pr-6 text-ink-800 transition hover:bg-ink-50/60 ${l.source === "section" ? "pl-10 text-sm text-ink-600" : "pl-6"}`}
                  >
                    <span className={l.source === "section" ? "" : "font-medium"}>{l.label}</span>
                    {external && <ArrowUpRight className="size-4 text-ink-400" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}

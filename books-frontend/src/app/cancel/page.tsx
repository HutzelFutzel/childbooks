import "@fontsource/fraunces/600.css";
import type { Metadata } from "next";
import { getBrandingConfig } from "../../server/branding";
import { getLegalConfig } from "../../server/legal";
import { getSeoConfig } from "../../server/seo";
import { Nav } from "../../ui/marketing/Nav";
import { Footer } from "../../ui/marketing/Footer";
import { CancelPageIntro } from "../../ui/legal/CancelPageIntro";
import { ContractDeclarationForm } from "../../ui/legal/ContractDeclarationForm";

/**
 * "Cancel contracts here" (§ 312k BGB) and "Withdraw from contract" (§ 356a
 * BGB). Public on purpose: neither may depend on signing in. `?type=withdraw`
 * opens the form on withdrawal.
 */
export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoConfig();
  return {
    title: "Cancel contracts here",
    alternates: { canonical: `${seo.siteUrl}/cancel` },
    robots: { index: false, follow: true },
  };
}

type Props = { searchParams: Promise<{ type?: string | string[] }> };

export default async function CancelPage({ searchParams }: Props) {
  const [{ type }, legal, branding] = await Promise.all([searchParams, getLegalConfig(), getBrandingConfig()]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  const initialType = (Array.isArray(type) ? type[0] : type) === "withdraw" ? "withdraw" : "cancel";
  return (
    <>
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <main className="mx-auto max-w-2xl px-6 pb-24 pt-28 sm:pt-32">
        <CancelPageIntro />
        <ContractDeclarationForm initialType={initialType} />
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}

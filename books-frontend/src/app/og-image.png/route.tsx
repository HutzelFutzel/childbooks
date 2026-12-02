import { ImageResponse } from "next/og";
import { getBrandingConfig } from "../../server/branding";
import { getSeoConfig } from "../../server/seo";

/**
 * Fallback social-share image (1200×630) at `/og-image.png`, drawn from the
 * branding kit: brand name, tagline and the primary/accent colors. Pages use it
 * only when no OG image has been uploaded in Marketing → Branding, so a shared
 * link always has a preview instead of a blank card.
 *
 * Revalidated like the landing page, so a rename shows up without a redeploy.
 */
export const revalidate = 3600;

export async function GET() {
  const [branding, seo] = await Promise.all([getBrandingConfig(), getSeoConfig()]);
  const { primary, accent } = branding.colors;
  const logoUrl = branding.icon?.imageUrl ?? null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px 96px",
          background: `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`,
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" width={120} height={120} style={{ borderRadius: 28, marginBottom: 40 }} />
        ) : null}
        <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1.05 }}>{branding.brandName}</div>
        <div style={{ marginTop: 28, fontSize: 40, lineHeight: 1.3, opacity: 0.92, maxWidth: 960 }}>
          {branding.tagline || seo.description}
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}

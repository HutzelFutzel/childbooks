# Landing page & branding graphics

Two kinds of graphics:

1. **Brand assets** (logo, favicon, icon, social image, watermark) are uploaded
   at runtime in **Admin → Marketing → Branding** and stored in
   `appConfig/branding`. No code change needed — upload and they appear
   everywhere (nav, footer, top bar, favicon, OG tags, JSON-LD).
2. **Homepage illustrations & copy** can be edited in two ways:
   - **Dashboard view:** Open **Admin → Marketing → Homepage** (`/admin/marketing/homepage`) to upload/replace all 18 illustrations, edit SEO `alt` text, copy the paste-ready AI generation prompts (with the global Style Bible), restore previous versions, or edit any copy slot across Phases 1–6.
   - **Inline on the live page:** Sign in as an admin, open `/`, click **“Edit page”** (bottom-right, only visible to admins), then **drag an image onto any illustration** (or click any headline/paragraph to edit in place). Files go to public storage (`public/site/…`) and are recorded in `appConfig/siteImages` and `appConfig/siteContent`.

## Brand assets (upload in Admin → Marketing → Branding)

| Slot | Where it's used | Suggested asset | Dimensions / format |
|------|-----------------|-----------------|---------------------|
| `logo` | Landing nav & footer, studio top bar | Horizontal logo, on light | SVG or transparent PNG, ~200×80 |
| `logoDark` | Reserved for dark surfaces (CTA band) | Horizontal logo, on dark | SVG or transparent PNG |
| `icon` | App icon / Apple touch icon, JSON-LD logo | Square mark | 512×512 PNG or SVG |
| `favicon` | Browser tab (site-wide, via metadata) | Simplified square mark | SVG or 512×512 PNG |
| `ogImage` | Open Graph / Twitter share card | Branded card w/ tagline | 1200×630 PNG / WebP |
| `watermark` | Overlay on public shared books | Subtle mark | SVG preferred |

## Homepage illustrations (Admin → Marketing → Homepage or inline “Edit page”)

See [`IMAGE_PROMPTS.md`](./IMAGE_PROMPTS.md) for the full AI generation prompts and responsive layout rules.

| Phase | Slot id | Suggested asset | Export dimensions & format |
|-------|---------|-----------------|----------------------------|
| **Phase 1 — Hero** | `hero.standingBook` | Standing hardcover on oak desk (LCP image) | `1400×1200` WebP (`7:6`, opaque) |
| **Phase 1 — Hero** | `hero.openSpread` | Angled open storybook spread bridge | `1600×900` WebP (`16:9`, transparent or `#FDFBF7`) |
| **Phase 2 — Familiar Face** | `familiar.spread` | Top-down open storybook spread | `1400×1050` WebP (`4:3`, opaque) |
| **Phase 2 — Familiar Face** | `familiar.thumb1..3` | 3 feature card thumbnails (crop from `familiar.spread`) | `640×480` WebP each (`4:3`) |
| **Phase 3 — How It Works** | `how.step1..3` | Transparent mascot cutouts (Pip, Lumen, Bramble) | `900×750` WebP each (`6:5`, alpha) |
| **Phase 4 — Our Books** | `books.cover1..3` | 3 flat square book covers on the wooden shelf | `1000×1000` WebP each (`1:1`, opaque) |
| **Phase 5 — Our Story** | `founder.photo1..2` | 2 real founder portraits (David & Sarah) | `800×1000` WebP each (`4:5`, photo) |
| **Phase 5 — Testimonials** | `testimonials.mascots` | Peeking mascot trio on the divider rule | `900×450` WebP (`2:1`, alpha) |
| **Phase 6 — Pricing & CTA** | `pricing.paperback`, `pricing.hardcover` | Paperback & Hardcover product photos | `1000×700` WebP each (`10:7`, opaque) |
| **Phase 6 — Pricing & CTA** | `cta.mascots` | Peeking mascot trio for closing terracotta band | `900×450` WebP (`2:1`, alpha) |

## Notes
- Until an image is uploaded, each slot renders a labeled `GraphicPlaceholder` with its target aspect ratio locked so uploading real art causes zero layout shift (`CLS = 0`).
- All slot definitions and metadata live in `core/config/siteImages.ts` (`SITE_IMAGE_SLOTS`, `SITE_IMAGE_SLOT_META`) and `core/config/siteContent.ts` (`SITE_TEXT_SLOTS`, `SITE_TEXT_SLOT_META`).

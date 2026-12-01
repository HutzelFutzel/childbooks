/**
 * Global, admin-managed **landing-page copy overrides**.
 *
 * Every editable string on the marketing site keeps its default text hardcoded
 * at the call site (and mirrored in {@link SITE_TEXT_SLOT_META} for the Admin
 * Homepage editor). This config only stores the admin's *overrides*, keyed by
 * a stable slot id — so an absent key means "use the code default". Admins can
 * edit the copy either inline on the landing page (in edit mode) or inside
 * Admin → Marketing → Homepage, and it persists here without a deploy.
 *
 * Stored at the world-readable `appConfig/siteContent` doc. Values are plain
 * text (rendered as text nodes, never as HTML) so there's no XSS surface.
 */
import type { HomepageSectionId } from "./siteImages";

/** The stable ids for every inline-editable string on the landing page. */
export const SITE_TEXT_SLOTS = [
  // Phase 1 — Hero
  "hero.badge",
  "hero.title",
  "hero.subtitle",
  "hero.ctaPrimary",
  "hero.ctaSecondary",
  "hero.note",
  "hero.handwrittenNote",
  "hero.namePlaceholder",
  // Trust strip (legacy / optional)
  "trust.0",
  "trust.1",
  "trust.2",
  "trust.3",
  // Phase 2 — A familiar face
  "familiar.heading",
  "familiar.body",
  "familiar.card1.title",
  "familiar.card1.body",
  "familiar.card2.title",
  "familiar.card2.body",
  "familiar.card3.title",
  "familiar.card3.body",
  // Phase 3 — How it works
  "how.eyebrow",
  "how.heading",
  "how.subhead",
  "how.step1.title",
  "how.step1.body",
  "how.step2.title",
  "how.step2.body",
  "how.step3.title",
  "how.step3.body",
  // Phase 4 — Our books (shelf showcase)
  "books.eyebrow",
  "books.heading",
  "books.subhead",
  "books.cover1.title",
  "books.cover1.subtitle",
  "books.cover2.title",
  "books.cover2.subtitle",
  "books.cover3.title",
  "books.cover3.subtitle",
  "books.pillar1.title",
  "books.pillar1.body",
  "books.pillar2.title",
  "books.pillar2.body",
  "books.pillar3.title",
  "books.pillar3.body",
  // Features (legacy pillars)
  "features.heading",
  "features.subhead",
  "features.0.title",
  "features.0.body",
  "features.1.title",
  "features.1.body",
  "features.2.title",
  "features.2.body",
  "features.3.title",
  "features.3.body",
  "features.4.title",
  "features.4.body",
  "features.5.title",
  "features.5.body",
  // Phase 5 — Our story & Customer stories
  "founder.eyebrow",
  "founder.heading",
  "founder.body",
  "founder.quote",
  "founder.name",
  "founder.role",
  "founder.founder1.name",
  "founder.founder1.role",
  "founder.founder1.quote",
  "founder.founder2.name",
  "founder.founder2.role",
  "founder.founder2.quote",
  "testimonials.eyebrow",
  "testimonials.heading",
  "testimonials.subhead",
  "testimonials.translatedLabel",
  "testimonials.originalLabel",
  // Phase 6 — Pricing, FAQ & Closing CTA
  "pricing.eyebrow",
  "pricing.heading",
  "pricing.subhead",
  "pricing.compareLink",
  "pricing.membershipPrompt",
  "pricing.membershipLink",
  "pricing.paperback.title",
  "pricing.paperback.priceLabel",
  "pricing.paperback.body",
  "pricing.hardcover.title",
  "pricing.hardcover.priceLabel",
  "pricing.hardcover.body",
  "pricing.shippingNote",
  "pricing.ebookTitle",
  "pricing.ebookBody",
  "pricing.ebookBundle",
  "pricing.memberSaving",
  "pricing.note",
  "pricing.ctaPrimary",
  "pricing.ctaSecondary",
  "faq.eyebrow",
  "faq.heading",
  "faq.subhead",
  "faq.supportLink",
  "cta.heading",
  "cta.subhead",
  "cta.button",
  "cta.note",
] as const;

export type SiteTextSlot = (typeof SITE_TEXT_SLOTS)[number];

export interface SiteTextSlotMeta {
  slot: SiteTextSlot;
  section: HomepageSectionId;
  label: string;
  defaultValue: string;
  multiline?: boolean;
  legacy?: boolean;
}

export const SITE_TEXT_SLOT_META: Record<SiteTextSlot, SiteTextSlotMeta> = {
  // Phase 1 — Hero
  "hero.badge": {
    slot: "hero.badge",
    section: "hero",
    label: "Hero badge (optional)",
    defaultValue: "Custom Children's Picture Books",
  },
  "hero.title": {
    slot: "hero.title",
    section: "hero",
    label: "Hero headline (H1)",
    defaultValue: "Their world.\nBound in a book.",
    multiline: true,
  },
  "hero.subtitle": {
    slot: "hero.subtitle",
    section: "hero",
    label: "Hero subtitle",
    defaultValue: "Create a personalized picture book, starring your child.",
    multiline: true,
  },
  "hero.ctaPrimary": {
    slot: "hero.ctaPrimary",
    section: "hero",
    label: "Hero primary CTA button",
    defaultValue: "Create their storybook",
  },
  "hero.ctaSecondary": {
    slot: "hero.ctaSecondary",
    section: "hero",
    label: "Hero secondary link",
    defaultValue: "See how it works",
  },
  "hero.note": {
    slot: "hero.note",
    section: "hero",
    label: "Hero reassurance note",
    defaultValue: "Free to create and preview. No commitment.",
  },
  "hero.handwrittenNote": {
    slot: "hero.handwrittenNote",
    section: "hero",
    label: "Hero handwritten margin note",
    defaultValue: "Big adventures\nfor little people.",
    multiline: true,
  },
  "hero.namePlaceholder": {
    slot: "hero.namePlaceholder",
    section: "hero",
    label: "Hero name input placeholder (legacy)",
    defaultValue: "Who is the story about? (e.g. Maya)",
    legacy: true,
  },
  "trust.0": {
    slot: "trust.0",
    section: "hero",
    label: "Trust badge 1 (legacy)",
    defaultValue: "Heirloom hardcover quality",
    legacy: true,
  },
  "trust.1": {
    slot: "trust.1",
    section: "hero",
    label: "Trust badge 2 (legacy)",
    defaultValue: "Printed & shipped worldwide",
    legacy: true,
  },
  "trust.2": {
    slot: "trust.2",
    section: "hero",
    label: "Trust badge 3 (legacy)",
    defaultValue: "Same character on every page",
    legacy: true,
  },
  "trust.3": {
    slot: "trust.3",
    section: "hero",
    label: "Trust badge 4 (legacy)",
    defaultValue: "Free to preview - no card required",
    legacy: true,
  },

  // Phase 2 — A familiar face
  "familiar.heading": {
    slot: "familiar.heading",
    section: "familiar",
    label: "Section headline (H2)",
    defaultValue: "A familiar face.\nOn every page.",
    multiline: true,
  },
  "familiar.body": {
    slot: "familiar.body",
    section: "familiar",
    label: "Section intro copy",
    defaultValue:
      "Your child becomes the heart of the story, alongside our lovable characters, in a beautifully illustrated adventure made just for them.",
    multiline: true,
  },
  "familiar.card1.title": {
    slot: "familiar.card1.title",
    section: "familiar",
    label: "Feature card 1 title",
    defaultValue: "Your child’s name and appearance",
  },
  "familiar.card1.body": {
    slot: "familiar.card1.body",
    section: "familiar",
    label: "Feature card 1 subtitle",
    defaultValue: "A story that feels truly theirs.",
  },
  "familiar.card2.title": {
    slot: "familiar.card2.title",
    section: "familiar",
    label: "Feature card 2 title",
    defaultValue: "Consistent, professional illustrations",
  },
  "familiar.card2.body": {
    slot: "familiar.card2.body",
    section: "familiar",
    label: "Feature card 2 subtitle",
    defaultValue: "The same beloved characters throughout.",
  },
  "familiar.card3.title": {
    slot: "familiar.card3.title",
    section: "familiar",
    label: "Feature card 3 title",
    defaultValue: "High-quality, storybook print",
  },
  "familiar.card3.body": {
    slot: "familiar.card3.body",
    section: "familiar",
    label: "Feature card 3 subtitle",
    defaultValue: "A keepsake to treasure for years.",
  },

  // Phase 3 — How it works
  "how.eyebrow": {
    slot: "how.eyebrow",
    section: "how",
    label: "Section eyebrow",
    defaultValue: "HOW IT WORKS",
  },
  "how.heading": {
    slot: "how.heading",
    section: "how",
    label: "Section heading (optional / legacy)",
    defaultValue: "From bedtime idea to real book in three steps",
    multiline: true,
    legacy: true,
  },
  "how.subhead": {
    slot: "how.subhead",
    section: "how",
    label: "Section subhead (optional / legacy)",
    defaultValue:
      "A guided journey from your imagination to a finished, printable book - no design skills required.",
    multiline: true,
    legacy: true,
  },
  "how.step1.title": {
    slot: "how.step1.title",
    section: "how",
    label: "Step 01 title",
    defaultValue: "Shape your story",
  },
  "how.step1.body": {
    slot: "how.step1.body",
    section: "how",
    label: "Step 01 body",
    defaultValue:
      "Choose a theme, add a few details about your child, and tell us what makes them special.",
    multiline: true,
  },
  "how.step2.title": {
    slot: "how.step2.title",
    section: "how",
    label: "Step 02 title",
    defaultValue: "Make it yours",
  },
  "how.step2.body": {
    slot: "how.step2.body",
    section: "how",
    label: "Step 02 body",
    defaultValue:
      "Personalize your child’s name, appearance and key details. See a preview before you order.",
    multiline: true,
  },
  "how.step3.title": {
    slot: "how.step3.title",
    section: "how",
    label: "Step 03 title",
    defaultValue: "Print & cherish",
  },
  "how.step3.body": {
    slot: "how.step3.body",
    section: "how",
    label: "Step 03 body",
    defaultValue:
      "We’ll beautifully print and deliver your book, ready for a lifetime of storytime.",
    multiline: true,
  },

  // Phase 4 — Our books
  "books.eyebrow": {
    slot: "books.eyebrow",
    section: "books",
    label: "Section eyebrow",
    defaultValue: "OUR BOOKS",
  },
  "books.heading": {
    slot: "books.heading",
    section: "books",
    label: "Section headline (H2)",
    defaultValue: "Different stories.\nThe same magic ingredients.",
    multiline: true,
  },
  "books.subhead": {
    slot: "books.subhead",
    section: "books",
    label: "Right header lead copy",
    defaultValue:
      "Heart-warming adventures, beautifully illustrated, and personalized for your child.",
    multiline: true,
  },
  "books.cover1.title": {
    slot: "books.cover1.title",
    section: "books",
    label: "Book 1 cover title",
    defaultValue: "Oliver",
  },
  "books.cover1.subtitle": {
    slot: "books.cover1.subtitle",
    section: "books",
    label: "Book 1 cover subtitle",
    defaultValue: "and the Missing Star",
  },
  "books.cover2.title": {
    slot: "books.cover2.title",
    section: "books",
    label: "Book 2 cover title",
    defaultValue: "Sophia’s",
  },
  "books.cover2.subtitle": {
    slot: "books.cover2.subtitle",
    section: "books",
    label: "Book 2 cover subtitle",
    defaultValue: "Big Adventure",
  },
  "books.cover3.title": {
    slot: "books.cover3.title",
    section: "books",
    label: "Book 3 cover title",
    defaultValue: "Noah",
  },
  "books.cover3.subtitle": {
    slot: "books.cover3.subtitle",
    section: "books",
    label: "Book 3 cover subtitle",
    defaultValue: "Makes a Difference",
  },
  "books.pillar1.title": {
    slot: "books.pillar1.title",
    section: "books",
    label: "Pillar 1 title (under Book 1)",
    defaultValue: "Timeless themes",
  },
  "books.pillar1.body": {
    slot: "books.pillar1.body",
    section: "books",
    label: "Pillar 1 body",
    defaultValue: "Bravery, kindness, friendship, and more.",
    multiline: true,
  },
  "books.pillar2.title": {
    slot: "books.pillar2.title",
    section: "books",
    label: "Pillar 2 title (under Book 2)",
    defaultValue: "Personalized for your child",
  },
  "books.pillar2.body": {
    slot: "books.pillar2.body",
    section: "books",
    label: "Pillar 2 body",
    defaultValue: "Their name, appearance, and a story made just for them.",
    multiline: true,
  },
  "books.pillar3.title": {
    slot: "books.pillar3.title",
    section: "books",
    label: "Pillar 3 title (under Book 3)",
    defaultValue: "Beautifully illustrated",
  },
  "books.pillar3.body": {
    slot: "books.pillar3.body",
    section: "books",
    label: "Pillar 3 body",
    defaultValue: "Professional, consistent artwork throughout every page.",
    multiline: true,
  },

  // Legacy features slots
  "features.heading": {
    slot: "features.heading",
    section: "books",
    label: "Features heading (legacy)",
    defaultValue: "Why parents & kids love our books",
    legacy: true,
  },
  "features.subhead": {
    slot: "features.subhead",
    section: "books",
    label: "Features subhead (legacy)",
    defaultValue: "Crafted with love, built for bedtime, and printed to last generations.",
    legacy: true,
  },
  "features.0.title": {
    slot: "features.0.title",
    section: "books",
    label: "Feature 1 title (legacy)",
    defaultValue: "100% customizable stories",
    legacy: true,
  },
  "features.0.body": {
    slot: "features.0.body",
    section: "books",
    label: "Feature 1 body (legacy)",
    defaultValue:
      "Every page is fully yours to shape. Personalize names, choose your art style, and fine-tune every sentence and illustration until it feels just right.",
    legacy: true,
  },
  "features.1.title": {
    slot: "features.1.title",
    section: "books",
    label: "Feature 2 title (legacy)",
    defaultValue: "Digital, print, or both",
    legacy: true,
  },
  "features.1.body": {
    slot: "features.1.body",
    section: "books",
    label: "Feature 2 body (legacy)",
    defaultValue:
      "Read together on your tablet or smartphone right away, order a real physical book delivered to your home, or enjoy both seamlessly.",
    legacy: true,
  },
  "features.2.title": {
    slot: "features.2.title",
    section: "books",
    label: "Feature 3 title (legacy)",
    defaultValue: "Softcover or heirloom hardcover",
    legacy: true,
  },
  "features.2.body": {
    slot: "features.2.body",
    section: "books",
    label: "Feature 3 body (legacy)",
    defaultValue:
      "Select the perfect format for your family: a durable, flexible softcover for everyday reading, or a sturdy library-grade hardcover keepsake.",
    legacy: true,
  },
  "features.3.title": {
    slot: "features.3.title",
    section: "books",
    label: "Feature 4 title (legacy)",
    defaultValue: "Digital edition included",
    legacy: true,
  },
  "features.3.body": {
    slot: "features.3.body",
    section: "books",
    label: "Feature 4 body (legacy)",
    defaultValue:
      "Every book comes with an instant high-resolution digital edition. Read together on your iPad or share with distant grandparents.",
    legacy: true,
  },
  "features.4.title": {
    slot: "features.4.title",
    section: "books",
    label: "Feature 5 title (legacy)",
    defaultValue: "Zero setup, start creating",
    legacy: true,
  },
  "features.4.body": {
    slot: "features.4.body",
    section: "books",
    label: "Feature 5 body (legacy)",
    defaultValue: "Start creating immediately with no sign-up wall. Preview your storybook for free.",
    legacy: true,
  },
  "features.5.title": {
    slot: "features.5.title",
    section: "books",
    label: "Feature 6 title (legacy)",
    defaultValue: "Flexible options",
    legacy: true,
  },
  "features.5.body": {
    slot: "features.5.body",
    section: "books",
    label: "Feature 6 body (legacy)",
    defaultValue: "Order single printed books on demand, or join a membership for monthly savings.",
    legacy: true,
  },

  // Phase 5 — Our story & Customer stories
  "founder.eyebrow": {
    slot: "founder.eyebrow",
    section: "story",
    label: "Our story eyebrow",
    defaultValue: "OUR STORY",
  },
  "founder.heading": {
    slot: "founder.heading",
    section: "story",
    label: "Our story headline (H2)",
    defaultValue: "A small studio.\nA very personal\nbeginning.",
    multiline: true,
  },
  "founder.body": {
    slot: "founder.body",
    section: "story",
    label: "Our story narrative copy",
    defaultValue:
      "We started Childbook Studio because we believe every child’s story matters. Our mission is to create beautiful, meaningful books that celebrate what makes each child unique.",
    multiline: true,
  },
  "founder.quote": {
    slot: "founder.quote",
    section: "story",
    label: "Founder quote (legacy single)",
    defaultValue:
      "When my toddler needed surgery, I couldn't find a single picture book gentle enough to help him understand what was about to happen. So I made one myself - and that book became Childbook Studio.",
    multiline: true,
    legacy: true,
  },
  "founder.name": {
    slot: "founder.name",
    section: "story",
    label: "Founder name (legacy single)",
    defaultValue: "Founder",
    legacy: true,
  },
  "founder.role": {
    slot: "founder.role",
    section: "story",
    label: "Founder role (legacy single)",
    defaultValue: "Childbook Studio",
    legacy: true,
  },
  "founder.founder1.name": {
    slot: "founder.founder1.name",
    section: "story",
    label: "Founder 1 name",
    defaultValue: "David",
  },
  "founder.founder1.role": {
    slot: "founder.founder1.role",
    section: "story",
    label: "Founder 1 role",
    defaultValue: "Co-founder",
  },
  "founder.founder1.quote": {
    slot: "founder.founder1.quote",
    section: "story",
    label: "Founder 1 handwritten quote",
    defaultValue: "“Every child deserves to see themselves inside a story worth keeping.”",
    multiline: true,
  },
  "founder.founder2.name": {
    slot: "founder.founder2.name",
    section: "story",
    label: "Founder 2 name",
    defaultValue: "Sarah",
  },
  "founder.founder2.role": {
    slot: "founder.founder2.role",
    section: "story",
    label: "Founder 2 role",
    defaultValue: "Co-founder",
  },
  "founder.founder2.quote": {
    slot: "founder.founder2.quote",
    section: "story",
    label: "Founder 2 handwritten quote",
    defaultValue: "“Built for quiet bedtimes, curious questions, and years of re-reading.”",
    multiline: true,
  },
  "testimonials.eyebrow": {
    slot: "testimonials.eyebrow",
    section: "story",
    label: "Customer stories eyebrow",
    defaultValue: "CUSTOMER STORIES",
  },
  "testimonials.heading": {
    slot: "testimonials.heading",
    section: "story",
    label: "Customer stories headline (section only appears once a story is published)",
    defaultValue: "What families are saying",
  },
  "testimonials.subhead": {
    slot: "testimonials.subhead",
    section: "story",
    label: "Customer stories subhead",
    defaultValue: "Kind words from families who have made a book with us.",
    multiline: true,
  },
  "testimonials.translatedLabel": {
    slot: "testimonials.translatedLabel",
    section: "story",
    label: "Customer story: translation notice ({language} = the language it was written in)",
    defaultValue: "Translated from {language}",
  },
  "testimonials.originalLabel": {
    slot: "testimonials.originalLabel",
    section: "story",
    label: "Customer story: label over the original wording ({language} = its language)",
    defaultValue: "Original ({language})",
  },

  // Phase 6 — Pricing, FAQ & Closing CTA
  "pricing.eyebrow": {
    slot: "pricing.eyebrow",
    section: "pricing",
    label: "Pricing eyebrow",
    defaultValue: "PRICING",
  },
  "pricing.heading": {
    slot: "pricing.heading",
    section: "pricing",
    label: "Pricing headline (H2)",
    defaultValue: "Two beautiful ways to keep\ntheir story.",
    multiline: true,
  },
  "pricing.subhead": {
    slot: "pricing.subhead",
    section: "pricing",
    label: "Pricing subhead",
    defaultValue: "High-quality print, made to be treasured.",
    multiline: true,
  },
  "pricing.compareLink": {
    slot: "pricing.compareLink",
    section: "pricing",
    label: "Pricing compare options link",
    defaultValue: "Compare options →",
  },
  "pricing.membershipPrompt": {
    slot: "pricing.membershipPrompt",
    section: "pricing",
    label: "Pricing membership prompt",
    defaultValue: "Looking for more stories?",
  },
  "pricing.membershipLink": {
    slot: "pricing.membershipLink",
    section: "pricing",
    label: "Pricing membership link",
    defaultValue: "See our membership options →",
  },
  "pricing.paperback.title": {
    slot: "pricing.paperback.title",
    section: "pricing",
    label: "Paperback card title",
    defaultValue: "Paperback",
  },
  "pricing.paperback.priceLabel": {
    slot: "pricing.paperback.priceLabel",
    section: "pricing",
    label: "Paperback price prefix (the amount itself always comes from the live catalog)",
    defaultValue: "From",
  },
  "pricing.paperback.body": {
    slot: "pricing.paperback.body",
    section: "pricing",
    label: "Paperback card description",
    defaultValue: "A beautiful, lightweight option for everyday reading.",
    multiline: true,
  },
  "pricing.hardcover.title": {
    slot: "pricing.hardcover.title",
    section: "pricing",
    label: "Hardcover card title",
    defaultValue: "Hardcover",
  },
  "pricing.hardcover.priceLabel": {
    slot: "pricing.hardcover.priceLabel",
    section: "pricing",
    label: "Hardcover price prefix (the amount itself always comes from the live catalog)",
    defaultValue: "From",
  },
  "pricing.hardcover.body": {
    slot: "pricing.hardcover.body",
    section: "pricing",
    label: "Hardcover card description",
    defaultValue: "A premium, durable keepsake to treasure for years.",
    multiline: true,
  },
  "pricing.shippingNote": {
    slot: "pricing.shippingNote",
    section: "pricing",
    label: "Pricing shipping footnote",
    defaultValue: "Starting prices · delivery calculated at checkout",
  },
  "pricing.ebookTitle": {
    slot: "pricing.ebookTitle",
    section: "pricing",
    label: "Digital eBook line: title (shown only while eBooks are on sale)",
    defaultValue: "Add the digital eBook",
  },
  "pricing.ebookBody": {
    slot: "pricing.ebookBody",
    section: "pricing",
    label: "Digital eBook line: text ({price} = the live eBook price)",
    defaultValue: "Read it on any device. {price} on its own.",
  },
  "pricing.ebookBundle": {
    slot: "pricing.ebookBundle",
    section: "pricing",
    label: "Digital eBook line: print-bundle offer ({discount} = the live % off; hidden when 0)",
    defaultValue: "{discount}% off when you order a print copy.",
  },
  "pricing.memberSaving": {
    slot: "pricing.memberSaving",
    section: "pricing",
    label: "Membership saving line ({discount} = the best live print discount; hidden when 0)",
    defaultValue: "Members save up to {discount}% on every print order.",
  },
  "pricing.note": {
    slot: "pricing.note",
    section: "pricing",
    label: "Pricing note (legacy)",
    defaultValue: "Reading regularly? Members save on every print order — optional, cancel anytime.",
    legacy: true,
  },
  "pricing.ctaPrimary": {
    slot: "pricing.ctaPrimary",
    section: "pricing",
    label: "Pricing primary CTA (legacy)",
    defaultValue: "Start their story free",
    legacy: true,
  },
  "pricing.ctaSecondary": {
    slot: "pricing.ctaSecondary",
    section: "pricing",
    label: "Pricing secondary CTA (legacy)",
    defaultValue: "See every price and membership",
    legacy: true,
  },
  "faq.eyebrow": {
    slot: "faq.eyebrow",
    section: "pricing",
    label: "FAQ eyebrow",
    defaultValue: "FAQ",
  },
  "faq.heading": {
    slot: "faq.heading",
    section: "pricing",
    label: "FAQ headline (H2)",
    defaultValue: "Your questions,\nanswered.",
    multiline: true,
  },
  "faq.subhead": {
    slot: "faq.subhead",
    section: "pricing",
    label: "FAQ subhead",
    defaultValue: "Quick answers to the most common questions. Can’t find what you need?",
    multiline: true,
  },
  "faq.supportLink": {
    slot: "faq.supportLink",
    section: "pricing",
    label: "FAQ contact support link",
    defaultValue: "Contact our support team →",
  },
  "cta.heading": {
    slot: "cta.heading",
    section: "pricing",
    label: "Closing CTA headline",
    defaultValue: "Ready to create their story?",
    multiline: true,
  },
  "cta.subhead": {
    slot: "cta.subhead",
    section: "pricing",
    label: "Closing CTA subhead",
    defaultValue: "A magical, personalized picture book, made just for them.",
    multiline: true,
  },
  "cta.button": {
    slot: "cta.button",
    section: "pricing",
    label: "Closing CTA button label",
    defaultValue: "Create their storybook",
  },
  "cta.note": {
    slot: "cta.note",
    section: "pricing",
    label: "Closing CTA reassurance note",
    defaultValue: "Free to create and preview",
  },
};

export function isSiteTextSlot(v: unknown): v is SiteTextSlot {
  return typeof v === "string" && (SITE_TEXT_SLOTS as readonly string[]).includes(v);
}

/** Max stored length of a single override (defensive cap). */
export const MAX_TEXT_LEN = 2000;

export interface SiteContentConfig {
  version: 1;
  /** slotId → override text (absent = use the code default). */
  text: Record<string, string>;
}

export function createDefaultSiteContentConfig(): SiteContentConfig {
  return { version: 1, text: {} };
}

export function normalizeSiteContentConfig(input: unknown): SiteContentConfig {
  const out = createDefaultSiteContentConfig();
  if (!input || typeof input !== "object") return out;
  const text = ((input as Partial<SiteContentConfig>).text ?? {}) as Record<string, unknown>;
  for (const slot of SITE_TEXT_SLOTS) {
    const v = text[slot];
    if (typeof v === "string") out.text[slot] = v.slice(0, MAX_TEXT_LEN);
  }
  return out;
}

/**
 * The pricing FAQ as admin-editable templates.
 *
 * Questions and answers are written in Marketing → SEO, but the numbers in
 * them are not typed: an answer says `{fromPrice}` and the page fills in the
 * live price from the catalog, in the reader's currency. So the wording is the
 * admin's and the figures can't go stale — the reason this FAQ used to be
 * generated in code.
 *
 * A sentence that uses a value the page can't fill (no member discount, no
 * published markets…) is left out rather than printed with a hole in it; if
 * that's the question or the first sentence of the answer, the whole entry is
 * left out, since what remains would no longer answer it.
 *
 * Stored in `appConfig/seo.pricingFaq`. A doc without the field gets
 * {@link defaultPricingFaq}; an explicitly empty list means "no pricing FAQ".
 */
import { z } from "zod";

/** Where an entry appears. `pricing` is `/pricing`; `formats` the per-format price pages. */
export type PricingFaqPlacement = "all" | "pricing" | "formats";

export interface PricingFaqTemplate {
  question: string;
  answer: string;
  showOn: PricingFaqPlacement;
}

export const PRICING_FAQ_PLACEMENT_LABELS: Record<PricingFaqPlacement, string> = {
  all: "All pricing pages",
  pricing: "Main pricing page only",
  formats: "Format price pages only",
};

/** The values an entry can use, with what each becomes. Shown in the admin as a legend. */
export const PRICING_FAQ_TOKENS = {
  fromPrice: "Cheapest printed copy, e.g. “€12.99”",
  minPages: "Shortest book that can be printed, e.g. “8”",
  maxPages: "Longest book that can be printed, e.g. “120”",
  bindings: "Bindings on sale, e.g. “paperback and hardcover”",
  countries: "Countries we ship to, e.g. “Germany, Austria and France”",
  maxDiscount: "Best member print discount in %, e.g. “25” (empty when none)",
  membershipFrom: "Cheapest monthly membership, e.g. “€9.99” (empty when there are no paid plans)",
  taxNote: "“Prices include VAT where it applies.” or “Sales tax, where it applies, is added at checkout.”",
} as const;

export type PricingFaqToken = keyof typeof PRICING_FAQ_TOKENS;

/** Values for one render; `null`/empty means "not available here". */
export type PricingFaqValues = Partial<Record<PricingFaqToken, string | null>>;

const TOKEN_RE = /\{(\w+)\}/g;

/** Tokens used in a text that this module doesn't know, for the admin to flag. */
export function unknownPricingFaqTokens(text: string): string[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => m[1]).filter((t) => !(t in PRICING_FAQ_TOKENS));
}

/** Fill `{tokens}`; null when any token in `text` has no value. */
function fill(text: string, values: PricingFaqValues): string | null {
  let missing = false;
  const out = text.replace(TOKEN_RE, (whole, name: string) => {
    if (!(name in PRICING_FAQ_TOKENS)) return whole; // unknown: leave visible, the admin is warned
    const v = values[name as PricingFaqToken];
    if (v == null || v === "") {
      missing = true;
      return "";
    }
    return v;
  });
  return missing ? null : out;
}

/** Split into sentences, keeping each one's closing punctuation. */
function sentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
}

/**
 * Render templates for one page.
 *
 * @param page which kind of page this is, matched against each entry's `showOn`.
 */
export function renderPricingFaq(
  templates: readonly PricingFaqTemplate[],
  values: PricingFaqValues,
  page: Exclude<PricingFaqPlacement, "all">,
): { question: string; answer: string }[] {
  const out: { question: string; answer: string }[] = [];
  for (const t of templates) {
    if (t.showOn !== "all" && t.showOn !== page) continue;
    const question = fill(t.question, values);
    if (!question) continue;
    const parts = sentences(t.answer).map((s) => fill(s, values));
    if (parts.length === 0 || parts[0] == null) continue;
    const answer = parts.filter((s): s is string => s != null).join(" ");
    out.push({ question, answer });
  }
  return out;
}

/** What the pricing FAQ says out of the box (and after "Reset to defaults"). */
export function defaultPricingFaq(): PricingFaqTemplate[] {
  return [
    {
      question: "How do the membership plans work?",
      answer:
        "Memberships start at {membershipFrom} a month and provide a recurring allowance of Sparks to write, illustrate, and revise stories. Members also get up to {maxDiscount}% off printed books. Memberships are optional, can be canceled anytime with one click in your account, and never automatically ship books.",
      showOn: "pricing",
    },
    {
      question: "What are Sparks and do they roll over?",
      answer:
        "Sparks are the creative credits used in the studio to generate stories and custom illustrations. On active membership plans, unused Sparks roll over every billing cycle (up to your plan's rollover cap) so you never lose them.",
      showOn: "pricing",
    },
    {
      question: "Do I need a membership to order printed books?",
      answer:
        "No. You can create books and preview them completely free. When you are ready to order, you can purchase individual copies on demand at standard pricing without any subscription.",
      showOn: "pricing",
    },
    {
      question: "How much does it cost to print a children's book?",
      answer:
        "Printing starts at {fromPrice} per copy for a single book, plus shipping. The exact price depends on the binding, size, page count and how many copies you order — the calculator on this page shows the real figure for any combination.",
      showOn: "all",
    },
    {
      question: "Why does the price stay the same when I add a few pages?",
      answer:
        "Printing is priced in page brackets rather than per page, because the bindery charges by band. Adding pages inside your current bracket costs nothing extra, and crossing into the next one steps the price up. The calculator shows every bracket and its price.",
      showOn: "all",
    },
    {
      question: "Is shipping included in the price?",
      answer:
        "No — shipping is charged separately and depends on where the book is going and how fast you want it. We currently ship to {countries}. The calculator shows the shipping estimate for your destination; the exact amount is confirmed by the carrier at checkout.",
      showOn: "all",
    },
    {
      question: "Are these prices what I actually pay?",
      answer:
        "Yes. The book price shown is the price charged at checkout — it comes from the same price table the order does, not from an estimate. {taxNote} Shipping is the one figure that can move, because it is confirmed against a live carrier quote for your address.",
      showOn: "all",
    },
    {
      question: "Do I need an account to see prices?",
      answer:
        "No. This page is open to everyone, with no sign-up and no card required. You only need an account when you want to save a book or place an order.",
      showOn: "all",
    },
    {
      question: "How long can a book be?",
      answer:
        "Depending on the binding, a book can be between {minPages} and {maxPages} pages. Each binding has its own limits and its own page increment, and the calculator only lets you pick lengths that can actually be made.",
      showOn: "all",
    },
    {
      question: "Do members get a discount on printing?",
      answer:
        "Yes. Active membership plans include up to {maxDiscount}% off printed books, applied automatically at checkout. You do not need a membership to order books at standard prices.",
      showOn: "formats",
    },
  ];
}

const PLACEMENTS: readonly PricingFaqPlacement[] = ["all", "pricing", "formats"];

/** Normalize a stored list; anything but an array (field never saved) means the defaults. */
export function normalizePricingFaq(v: unknown): PricingFaqTemplate[] {
  if (!Array.isArray(v)) return defaultPricingFaq();
  return v
    .map((item) => {
      const it = (item ?? {}) as Partial<PricingFaqTemplate>;
      return {
        question: typeof it.question === "string" ? it.question.slice(0, 300).trim() : "",
        answer: typeof it.answer === "string" ? it.answer.slice(0, 2000).trim() : "",
        showOn: PLACEMENTS.includes(it.showOn as PricingFaqPlacement) ? (it.showOn as PricingFaqPlacement) : "all",
      };
    })
    .filter((it) => it.question.length > 0 && it.answer.length > 0)
    .slice(0, 30);
}

export const pricingFaqSchema = z.array(
  z.object({
    question: z.string().max(300),
    answer: z.string().max(2000),
    showOn: z.enum(["all", "pricing", "formats"]).optional(),
  }),
);

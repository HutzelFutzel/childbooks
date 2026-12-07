/**
 * Static copy for the /affiliates page (pitch, steps, fit lists).
 *
 * Kept next to `faq.ts` and held to the same rule: describe how the program
 * works, never promise numbers (rates, windows, payout minimums) — those are
 * confirmed per partner in Rewardful at approval time.
 */

export type ReferralStepIcon = "link" | "heart" | "book" | "coins";

export interface ReferralStep {
  icon: ReferralStepIcon;
  title: string;
  body: string;
  /** Handwritten margin note beside the step. */
  note: string;
}

export function referralSteps(brand: string): ReferralStep[] {
  return [
    {
      icon: "link",
      title: "You share your link",
      body: `Once you're approved you get a personal ${brand} link. Put it in a post, a gift guide, a newsletter or your bio — wherever your audience already listens to you.`,
      note: "your words, your style",
    },
    {
      icon: "heart",
      title: "A family clicks through",
      body: "A parent, grandparent or teacher follows your link and starts making a book. The visit is credited to you, so they don't need a code.",
      note: "no coupon needed",
    },
    {
      icon: "book",
      title: "A one-of-a-kind book is made",
      body: "They write a story starring their child, pick an illustration style and order it in print or keep it digital — a gift made just for one family.",
      note: "a child sees themselves in a story",
    },
    {
      icon: "coins",
      title: "You earn a commission",
      body: "You earn a share of each qualifying purchase. Clicks, referrals and payouts all show up in your affiliate dashboard, and payouts arrive on a regular schedule.",
      note: "tracked in your dashboard",
    },
  ];
}

export const GOOD_FIT: string[] = [
  "Parenting and family creators",
  "Teachers, librarians and educators",
  "Children's book reviewers and book lovers",
  "Gift guides, blogs and newsletters",
  "Family-friendly shops and brands",
];

export const NOT_A_FIT: string[] = [
  "Coupon and deal-farming sites",
  "Spam, cold DMs or misleading claims",
  "Paid ads on our name without asking first",
  "Channels that aren't safe for families",
];

/** Short, quotable facts about the program (hero chips + summary). */
export const PROGRAM_FACTS: string[] = [
  "Free to join",
  "No minimum audience",
  "Every partner approved by hand",
  "Live dashboard for clicks & payouts",
];

/** What happens after someone applies (beside the application letter). */
export const AFTER_YOU_APPLY: { title: string; body: string }[] = [
  { title: "We read every application", body: "A real person on our team looks at your channels." },
  { title: "You hear back by email", body: "Usually within a few business days, either way." },
  { title: "You get your link", body: "Approved partners get dashboard access and their personal link." },
];

import type { ContactTopicId } from "../../core/contact/topics";

/**
 * Per-topic copy for the /contact "choose your path" desk: a card blurb, and a
 * few self-serve answers shown above the letter once a topic is picked.
 *
 * Only state what is true everywhere (no order-specific promises). Links are
 * site-relative; `privacy` marks the admin-managed privacy policy URL.
 */
export interface TopicQuickAnswer {
  q: string;
  a: string;
  href?: string | "privacy";
  linkLabel?: string;
}

export interface TopicHelp {
  title: string;
  blurb: string;
  answers: TopicQuickAnswer[];
}

export const TOPIC_HELP: Record<ContactTopicId, TopicHelp> = {
  order: {
    title: "Orders & printing",
    blurb: "Tracking, delivery, a damaged or misprinted book.",
    answers: [
      {
        q: "My book arrived damaged or misprinted",
        a: "Send us a photo with your order number. If there's a print defect or shipping damage, we'll reprint and reship it at no cost or refund you.",
      },
      {
        q: "What do print formats and shipping cost?",
        a: "Every format, page count and destination is priced in our print calculator.",
        href: "/print-pricing",
        linkLabel: "Open the print calculator",
      },
    ],
  },
  billing: {
    title: "Billing & refunds",
    blurb: "Receipts, refunds, memberships and sparks.",
    answers: [
      {
        q: "Where is my receipt?",
        a: "Receipts go to the email you used at checkout. Write from that address and we can find your payment faster.",
      },
      {
        q: "How do memberships and sparks work?",
        a: "Plans, monthly sparks and one-off print orders are all explained on the pricing page.",
        href: "/pricing",
        linkLabel: "See plans & pricing",
      },
    ],
  },
  bug: {
    title: "Something broke",
    blurb: "A page won't load, a step is stuck, an image looks wrong.",
    answers: [
      {
        q: "A quick thing to try first",
        a: "Reload the page and make sure your browser is up to date.",
      },
      {
        q: "What helps us fix it fastest",
        a: "Tell us which page or step got stuck, what you expected, and the browser and device you're using.",
      },
    ],
  },
  privacy: {
    title: "Privacy & data",
    blurb: "Access, correct or delete the data we hold about you.",
    answers: [
      {
        q: "How long does a data request take?",
        a: "We answer data-access, correction and deletion requests within one month, as data-protection law requires, and usually much sooner.",
      },
      {
        q: "What do you store and why?",
        a: "Our privacy policy explains what we collect, how we use it and who processes it.",
        href: "privacy",
        linkLabel: "Read the privacy policy",
      },
    ],
  },
  press: {
    title: "Press & partners",
    blurb: "Interviews, collaborations, schools and shops.",
    answers: [
      {
        q: "Are you a creator who wants to recommend us?",
        a: "Our affiliate program pays commission on purchases from families you refer.",
        href: "/affiliates",
        linkLabel: "See the affiliate program",
      },
      {
        q: "Writing about us?",
        a: "Tell us your publication and your deadline, and we'll get back to you quickly.",
      },
    ],
  },
  other: {
    title: "Something else",
    blurb: "Ideas, feedback, kind words — we read everything.",
    answers: [
      {
        q: "How do personalized books work?",
        a: "The short version, with pictures, is on our home page.",
        href: "/#how-it-works",
        linkLabel: "See how it works",
      },
      {
        q: "Common questions",
        a: "Many answers about stories, illustrations and printing are already in our FAQ.",
        href: "/#faq",
        linkLabel: "Read the FAQ",
      },
    ],
  },
};

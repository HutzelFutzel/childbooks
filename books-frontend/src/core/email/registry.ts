/**
 * The email template registry — the single map from a template id to its
 * metadata (label, category, default sender, sample vars) and its renderer.
 *
 * The admin dashboard reads {@link EMAIL_TEMPLATE_REGISTRY} to list templates,
 * preview them with {@link SAMPLE_VARS}, and drive per-template toggles. The
 * backend calls {@link renderEmail} to produce the MIME trio at send time.
 */
import { RENDERERS } from "./templates";
import {
  EMAIL_TEMPLATE_IDS,
  type EmailCategory,
  type EmailSenderKey,
  type EmailTemplateId,
  type EmailTemplateVarsMap,
  type RenderContext,
  type RenderedEmail,
} from "./types";

export interface EmailTemplateMeta<Id extends EmailTemplateId> {
  id: Id;
  label: string;
  description: string;
  category: EmailCategory;
  defaultSenderKey: EmailSenderKey;
  /** Realistic sample vars for the admin preview + "send test" action. */
  sample: EmailTemplateVarsMap[Id];
}

type Registry = { [Id in EmailTemplateId]: EmailTemplateMeta<Id> };

export const EMAIL_TEMPLATE_REGISTRY: Registry = {
  welcome: {
    id: "welcome",
    label: "Welcome",
    description: "Sent after a new account is created — introduces the product.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex" },
  },
  order_confirmation: {
    id: "order_confirmation",
    label: "Order confirmation",
    description: "Sent when a print order is paid and queued for printing.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", orderRef: "CB-10428", itemLabel: "Hardcover picture book · 24 pages" },
  },
  order_shipped: {
    id: "order_shipped",
    label: "Order shipped",
    description: "Sent when the print provider ships the book.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", orderRef: "CB-10428", carrier: "DHL", trackingUrl: "https://example.com/track/123" },
  },
  order_failed: {
    id: "order_failed",
    label: "Order problem",
    description: "Sent if a paid order fails to reach the printer after retries.",
    category: "transactional",
    defaultSenderKey: "support",
    sample: { name: "Alex", orderRef: "CB-10428", fix: "phone number" },
  },
  order_cancelled: {
    id: "order_cancelled",
    label: "Order canceled",
    description: "Sent when a print order is canceled, with the refund if one was issued.",
    category: "transactional",
    defaultSenderKey: "support",
    sample: { name: "Alex", orderRef: "CB-10428", refunded: true, amount: "$34.99" },
  },
  ebook_purchase_confirmation: {
    id: "ebook_purchase_confirmation",
    label: "Ebook purchase confirmation",
    description:
      "Sent when an ebook is paid for. Confirms the contract and restates the buyer's consent to immediate delivery (loss of the right of withdrawal, § 356(5) BGB).",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      title: "Mia and the Moon Kite",
      amount: "€9.99",
      paymentRef: "3f2c9a1e",
      waiverAt: "4 Dec 2026, 14:03 UTC",
      waiverTextVersion: "2026-12-1",
      withdrawalUrl: "https://childbook.studio/legal/withdrawal",
    },
  },
  contract_declaration_received: {
    id: "contract_declaration_received",
    label: "Cancellation / withdrawal received",
    description:
      "Sent when someone cancels a contract (§ 312k BGB) or withdraws from one (§ 356a BGB). Confirms the declaration's content and when it was received. Keep this on: the confirmation is a legal requirement.",
    category: "transactional",
    defaultSenderKey: "support",
    sample: {
      name: "Alex",
      type: "cancel",
      ref: "CX-7KQ2",
      receivedAt: "4 Dec 2026, 14:03 UTC",
      contract: "Storyteller plan",
      mode: "ordinary",
      endDate: "At the earliest possible date",
      effectiveOn: "31 Dec 2026",
    },
  },
  subscription_started: {
    id: "subscription_started",
    label: "Subscription started",
    description: "Sent when a subscription becomes active.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", planName: "Storyteller", sparks: 500 },
  },
  subscription_cancelled: {
    id: "subscription_cancelled",
    label: "Subscription canceled",
    description: "Sent when a subscription is set to cancel.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", planName: "Storyteller", endDate: "August 1, 2026" },
  },
  membership_invoice: {
    id: "membership_invoice",
    label: "Membership invoice",
    description:
      "Sent with the PDF attached when a membership payment (the first or a renewal) is invoiced, and with the credit note when one is refunded.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      documentType: "invoice",
      number: "INV-2027-00042",
      planName: "Storyteller",
      amount: "€9.99",
      period: "1 Jan 2027 – 1 Feb 2027",
    },
  },
  sparks_purchased: {
    id: "sparks_purchased",
    label: "Sparks purchased",
    description: "Sent after a one-time Spark pack purchase.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", sparks: 300, balance: 420 },
  },
  book_drawn: {
    id: "book_drawn",
    label: "Book drawn",
    description: "Sent when Draw the book finishes, if the reader asked to be told.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      bookTitle: "Mila and the Moon Kite",
      bookUrl: "https://example.com/studio/abc123/pages",
      drawn: 16,
      missing: 0,
    },
  },
  ebook_purchased: {
    id: "ebook_purchased",
    label: "Digital edition purchased",
    description: "Sent when a paid digital edition is ready in the buyer's Downloads, with where to find the invoice.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", title: "Luna and the Lighthouse" },
  },
  gift_purchased: {
    id: "gift_purchased",
    label: "Gift purchased",
    description: "Sent to the buyer of a Spark gift with the claim code.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", sparks: 300, code: "K3ZQ-8MHW-P2XA", recipientEmail: "jamie@example.com" },
  },
  gift_received: {
    id: "gift_received",
    label: "Gift received",
    description: "Sent to a gift recipient when an email address was provided.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { sparks: 300, code: "K3ZQ-8MHW-P2XA", senderName: "Alex", message: "Have fun making a book!" },
  },
  gift_claimed: {
    id: "gift_claimed",
    label: "Gift claimed",
    description: "Sent to the person who redeems a gift code.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Jamie", sparks: 300, balance: 300 },
  },
  referral_invite: {
    id: "referral_invite",
    label: "Referral invitation",
    description:
      "The invitation itself, sent to an address a user typed. Carries the frozen benefit and a decline link that " +
      "suppresses the address for good.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      inviterName: "Alex",
      benefit: "50 Sparks when you make your first purchase",
      acceptUrl: "https://childbook.studio/studio?ref=k7m2qxbd",
      declineUrl: "https://childbook.studio/invite/decline?code=k7m2qxbd",
      message: "You have to try this — the illustrations are gorgeous.",
      expiresOn: "September 12, 2026",
    },
  },
  referral_invite_sent: {
    id: "referral_invite_sent",
    label: "Referral invitation sent",
    description: "Receipt for the inviter: who was invited and what they'll both get.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      recipientEmail: "jamie@example.com",
      benefit: "100 Sparks when they make their first purchase",
      inviteUrl: "https://childbook.studio/studio?ref=k7m2qxbd",
    },
  },
  referral_invite_accepted: {
    id: "referral_invite_accepted",
    label: "Referral invitation accepted",
    description: "Sent to the inviter when someone joins through their invitation.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      friendName: "Jamie",
      benefit: "100 Sparks when they make their first purchase",
      pending: "their first purchase",
    },
  },
  referral_reminder: {
    id: "referral_reminder",
    label: "Referral invitation reminder",
    description: "A single nudge for an invitation that was never opened. Never sent more than once per invitation.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      inviterName: "Alex",
      benefit: "50 Sparks when you make your first purchase",
      acceptUrl: "https://childbook.studio/studio?ref=k7m2qxbd",
      declineUrl: "https://childbook.studio/invite/decline?code=k7m2qxbd",
      expiresOn: "September 12, 2026",
    },
  },
  referral_reward: {
    id: "referral_reward",
    label: "Referral reward",
    description: "Sent to referrer/referred when a referral reward is granted.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: { name: "Alex", kind: "referrer", benefit: "100 Sparks", sparks: 100, balance: 220 },
  },
  coupon_granted: {
    id: "coupon_granted",
    label: "Coupon added to account",
    description:
      "Sent when a coupon is attached to an account without the customer typing anything (an auto-grant from a QR or link arrival). Without this, an auto-granted discount is invisible until checkout — which wastes the acquisition that earned it.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      summary: "20% off print books",
      notes: ["on your first order only", "one use per account"],
      expiresOn: "October 1, 2026",
    },
  },
  coupon_redeemed: {
    id: "coupon_redeemed",
    label: "Coupon used",
    description:
      "Sent when a coupon actually comes off a settled payment. Separate from the order receipt on purpose: the receipt says what they paid, this says the discount worked.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      summary: "20% off print books",
      savedAmount: "€8.40",
      itemLabel: "Hardcover picture book · 24 pages",
      orderRef: "CB-10428",
      code: "WELCOME20",
    },
  },
  contact_form: {
    id: "contact_form",
    label: "Contact form submission",
    description:
      "Delivered to the support inbox when a visitor submits the public contact form (reply-to is set to the sender).",
    category: "transactional",
    defaultSenderKey: "support",
    sample: {
      fromName: "Jamie Rivera",
      fromEmail: "jamie@example.com",
      topic: "Question about printing",
      message: "Hi! I'd love to know how long shipping takes to Germany. Thanks!",
    },
  },
  contact_form_ack: {
    id: "contact_form_ack",
    label: "Contact form received (to sender)",
    description:
      "Sent to the visitor right after their contact-form message is accepted — the trust signal that makes the " +
      "form a credible replacement for a published email address. Includes their reference.",
    category: "transactional",
    defaultSenderKey: "support",
    sample: {
      name: "Jamie",
      ref: "CB-7F2A9C",
      topic: "Question about printing",
      message: "Hi! I'd love to know how long shipping takes to Germany. Thanks!",
    },
  },
  affiliate_application_ack: {
    id: "affiliate_application_ack",
    label: "Affiliate application received (to applicant)",
    description:
      "Sent to the applicant after they submit the public affiliate form — confirms we received it and " +
      "sets the expectation that applications are reviewed before joining.",
    category: "transactional",
    defaultSenderKey: "support",
    sample: {
      name: "Jordan",
      ref: "AFF-3K8P2M",
      channel: "Instagram",
      channelUrl: "https://instagram.com/example",
      audience: "10,000 – 50,000",
      pitch: "I share personalized gift ideas with parents of young kids.",
    },
  },
  policy_update: {
    id: "policy_update",
    label: "Policy update notice",
    description:
      "Sent to users when a legal document changes materially. Transactional (a service notice), not gated on marketing opt-in.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      policyName: "Privacy Policy",
      effectiveDate: "August 1, 2026",
      documentUrl: "https://childbook.studio/legal/privacy",
    },
  },
  admin_invite: {
    id: "admin_invite",
    label: "Admin invitation",
    description:
      "Sent when an owner invites a new admin who has no account yet. Carries a one-time password-set link.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      inviterName: "Alex",
      setPasswordUrl: "https://childbook.studio/studio?mode=resetPassword&oobCode=example",
    },
  },
  password_reset: {
    id: "password_reset",
    label: "Password reset",
    description:
      "Sent when someone taps \"Forgot password?\" in the sign-in dialog. Carries a one-time link to the " +
      "branded reset page. If this is disabled, the studio falls back to Firebase's plain reset email.",
    category: "transactional",
    defaultSenderKey: "default",
    sample: {
      name: "Alex",
      resetUrl: "https://childbook.studio/reset-password?oobCode=example",
    },
  },
};

/** Ordered list of template metadata (drives the admin list). */
export const EMAIL_TEMPLATES: EmailTemplateMeta<EmailTemplateId>[] = EMAIL_TEMPLATE_IDS.map(
  (id) => EMAIL_TEMPLATE_REGISTRY[id] as EmailTemplateMeta<EmailTemplateId>,
);

/** Render a template to its subject/html/text trio. */
export function renderEmail<Id extends EmailTemplateId>(
  id: Id,
  vars: EmailTemplateVarsMap[Id],
  ctx: RenderContext,
): RenderedEmail {
  const renderer = RENDERERS[id];
  return renderer(vars, ctx);
}

/** Convenience: render a template with its built-in sample vars (previews/tests). */
export function renderSample<Id extends EmailTemplateId>(id: Id, ctx: RenderContext): RenderedEmail {
  return renderEmail(id, EMAIL_TEMPLATE_REGISTRY[id].sample, ctx);
}

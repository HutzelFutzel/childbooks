/**
 * "What's new" release notes — the shape we ask the model for, and how that
 * becomes a Slack message.
 *
 * Pure: no Firebase, no Node APIs, no React. The backend half (resolving the
 * admin-selected model, rendering the prompt, posting) lives in
 * `functions/src/releaseNotes.ts`.
 *
 * The split matters for one reason: THE MODEL NEVER FORMATS. It returns fields
 * and this module renders them, so a bad generation can produce a wrong note
 * but never a broken-looking message. Slack's mrkdwn is also not markdown
 * (`*bold*`, not `**bold**`), which a model gets wrong roughly as often as it
 * gets it right.
 */
import { z } from "zod";

/** Items below this are dropped: a guess posted confidently is worse than silence. */
const MIN_CONFIDENCE: Confidence[] = ["high", "medium"];

/** Most items we render; the rest collapse into a "+N smaller changes" line. */
const MAX_ITEMS = 8;

/** Slack's per-section text cap (a longer section is rejected outright). */
const SECTION_LIMIT = 3000;

/**
 * How much of each field we show. The message is meant to be skimmed in a few
 * seconds, so anything longer is cut at a word boundary with an ellipsis.
 */
const CLIP = { headline: 140, title: 70, detail: 120 } as const;

export const CONFIDENCE = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCE)[number];

/** The kinds of change a release note can contain (drives the emoji). */
export const RELEASE_KINDS = [
  "new_feature",
  "improvement",
  "fix",
  "ui_change",
  "performance",
  "reliability",
  "admin",
] as const;
export type ReleaseKind = (typeof RELEASE_KINDS)[number];

/** How each kind reads in Slack. The model picks the kind; we own the look. */
const KIND_EMOJI: Record<ReleaseKind, string> = {
  new_feature: "✨",
  improvement: "🛠",
  fix: "🐛",
  ui_change: "🎨",
  performance: "⚡",
  reliability: "🔒",
  admin: "⚙️",
};

/**
 * NO length limits here, on purpose. Gemini's response schema can't carry
 * `maxLength`/`maxItems` (providers/google/schema.ts strips them), so a `.max()`
 * here is only checked AFTER generation — and one over-long string then fails
 * the whole release with "Model JSON failed schema validation" and nothing gets
 * posted. Lengths are asked for in the prompt and enforced by clipping in
 * {@link renderReleaseBlocks} instead, which can never lose a release.
 *
 * Deliberately no unions or literals: Gemini's response-schema subset drops
 * `const` and can't express them.
 */
export const releaseItemSchema = z.object({
  kind: z.enum(RELEASE_KINDS),
  audience: z.enum(["customer", "admin"]),
  title: z.string(),
  detail: z.string(),
  confidence: z.enum(CONFIDENCE),
});

export const releaseNotesSchema = z.object({
  headline: z.string(),
  internalOnly: z.boolean(),
  items: z.array(releaseItemSchema),
  uncertain: z.array(z.string()),
});

export type ReleaseNotes = z.infer<typeof releaseNotesSchema>;
export type ReleaseItem = z.infer<typeof releaseItemSchema>;

/** Which release a summary describes — the footer's "receipt". */
export interface ReleaseMeta {
  repo: string;
  sha: string;
  previousSha: string;
  runUrl: string;
  commitCount: number;
}

/** Slack mrkdwn is not markdown: escape what it would otherwise interpret. */
function mrkdwn(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Cut to `max` characters at a word boundary, adding an ellipsis when cut. */
export function clip(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** One item as a single bullet: emoji, bold title, then a short "what it means". */
function itemLine(item: ReleaseItem): string {
  const emoji = KIND_EMOJI[item.kind] ?? "•";
  const title = mrkdwn(clip(item.title, CLIP.title).replace(/\.$/, ""));
  const detail = clip(item.detail, CLIP.detail);
  return `${emoji}  *${title}*${detail ? ` — ${mrkdwn(detail)}` : ""}`;
}

/** Section blocks for one audience group, split to respect Slack's text cap. */
function groupBlocks(heading: string, items: ReleaseItem[]): unknown[] {
  if (items.length === 0) return [];
  const blocks: unknown[] = [];
  let buffer: string[] = [`*${heading}*`];
  const flush = () => {
    if (buffer.length === 0) return;
    blocks.push({ type: "section", text: { type: "mrkdwn", text: buffer.join("\n") } });
    buffer = [];
  };
  for (const item of items) {
    const text = itemLine(item);
    if (buffer.length > 0 && [...buffer, text].join("\n").length > SECTION_LIMIT) flush();
    buffer.push(text);
  }
  flush();
  return blocks;
}

const short = (sha: string) => sha.slice(0, 7);

/**
 * Render the notes as Block Kit. Returns null when there is nothing worth
 * posting — either the model said the release is invisible to everyone, or
 * nothing survived the confidence filter. Callers treat null as "stay quiet",
 * which is the expected outcome for a backend-only release.
 */
export function renderReleaseBlocks(
  notes: ReleaseNotes,
  meta: ReleaseMeta,
  now = new Date(),
): { text: string; blocks: unknown[] } | null {
  const keep = notes.items.filter(
    (i) => MIN_CONFIDENCE.includes(i.confidence) && i.title.trim().length > 0,
  );
  if (notes.internalOnly || keep.length === 0) return null;

  const shown = keep.slice(0, MAX_ITEMS);
  const hidden = keep.length - shown.length;

  const blocks: unknown[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `🚀 What's new — ${now.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`,
      },
    },
  ];
  const headline = clip(notes.headline, CLIP.headline);
  if (headline) {
    blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: mrkdwn(headline) }] });
  }
  blocks.push(...groupBlocks("For customers", shown.filter((i) => i.audience === "customer")));
  blocks.push(...groupBlocks("For the admin team", shown.filter((i) => i.audience === "admin")));
  if (hidden > 0) {
    blocks.push({
      type: "context",
      elements: [
        { type: "mrkdwn", text: `_+${hidden} smaller change${hidden === 1 ? "" : "s"} not listed._` },
      ],
    });
  }

  // The receipt. Nobody reviews these before the whole company reads them, so
  // every message carries the commit range and the CI run it came from —
  // "is this real?" should be ten seconds of checking, not a conversation.
  const provenance =
    `${mrkdwn(meta.repo)} · ${short(meta.previousSha)}…${short(meta.sha)} · ` +
    `${meta.commitCount} commit${meta.commitCount === 1 ? "" : "s"}` +
    (meta.runUrl ? ` · <${meta.runUrl}|CI run>` : "") +
    " · written by AI from the code diff";
  blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: provenance }] });

  // The fallback is what mobile push notifications and the channel preview show,
  // so it has to carry the point on its own.
  return { text: `What's new — ${headline || "this release"}`, blocks };
}

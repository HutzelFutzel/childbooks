/**
 * The side check: does a drawn page keep its place the right way round?
 *
 * A vision model says where the fixed things of a place stand, from left to
 * right, in a reference picture and in the page; a pure judge finds the pairs
 * that changed sides. Kept apart so the rule can be tested without a model.
 */
import { z } from "zod";
import type { ProviderId } from "../config/options";
import { resolvePromptsConfig, type PromptContext } from "../prompts/context";
import { renderTextPrompt } from "../prompts/render";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import { withRetry } from "./retry";

export interface PlacedThing {
  name: string;
  /** Horizontal centre, 0 (left edge) to 1, in the reference; null when not seen. */
  reference: number | null;
  /** The same in the page. */
  page: number | null;
}

/** Two things closer than this in the reference have no clear order to keep. */
const CLEAR_GAP = 0.12;
/**
 * How far the wrong way round they must stand on the page. Less than the gap
 * above: a mirrored page can leave them overlapping, an armchair just right of
 * the window it belongs left of.
 */
const CLEAR_SWAP = 0.04;

/** Pairs that stand in one order in the reference and clearly in the other on the page. */
export function swappedPairs(things: readonly PlacedThing[]): { left: string; right: string }[] {
  const seen = things.filter(
    (t): t is PlacedThing & { reference: number; page: number } => t.reference !== null && t.page !== null,
  );
  const out: { left: string; right: string }[] = [];
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i]!;
      const b = seen[j]!;
      const inReference = b.reference - a.reference;
      const onPage = b.page - a.page;
      if (Math.abs(inReference) < CLEAR_GAP || Math.abs(onPage) < CLEAR_SWAP) continue;
      if (Math.sign(inReference) === Math.sign(onPage)) continue;
      out.push(inReference > 0 ? { left: a.name, right: b.name } : { left: b.name, right: a.name });
    }
  }
  return out;
}

/** What to tell the illustrator about a page whose place came out the wrong way round. */
export function sidesNote(place: string, pairs: readonly { left: string; right: string }[]): string {
  const rules = pairs.slice(0, 4).map((p) => `the ${p.left} stands to the LEFT of the ${p.right}`);
  return (
    `The last attempt at this page drew ${place} the wrong way round. In ${place}, ${rules.join("; ")}. ` +
    "Draw the page again with everything on its own side, and fit the characters and the empty space for the words around that."
  );
}

const readingSchema = z.object({
  things: z.array(z.object({ name: z.string(), reference: z.number().nullable(), page: z.number().nullable() })),
});

type Picture = { base64: string; mimeType: string };

/** Read where things stand. Null when the check could not run: the page is then kept as drawn. */
export async function readPlaceSides(input: {
  place: string;
  layout: string;
  reference: Picture;
  /** The reference is the place's sheet (four views) rather than a page. */
  isSheet: boolean;
  page: Picture;
  creds: ProviderCredentials;
  model: string;
  providerId: ProviderId;
  prompts?: PromptContext;
  signal?: AbortSignal;
}): Promise<PlacedThing[] | null> {
  const provider = getTextProvider(input.providerId);
  const { system, user } = renderTextPrompt(resolvePromptsConfig(input.prompts), "bindingPass/placeSides", {
    vars: { place: input.place, layout: input.layout },
    flags: { isSheet: input.isSheet, hasLayout: Boolean(input.layout) },
  });
  try {
    const res = await withRetry(
      () =>
        provider.generateStructured(input.creds, {
          model: input.model,
          messages: [
            { role: "system" as const, content: system },
            { role: "user" as const, content: user },
          ],
          schema: readingSchema,
          temperature: 0,
          images: [input.reference, input.page],
          signal: input.signal,
        }),
      { signal: input.signal, retries: 1 },
    );
    const at = (v: number | null) => (v !== null && v >= 0 && v <= 1 ? v : null);
    return res.things
      .map((t) => ({ name: t.name.trim().replace(/^the\s+/i, ""), reference: at(t.reference), page: at(t.page) }))
      .filter((t) => t.name);
  } catch (error) {
    if (input.signal?.aborted) throw error;
    return null;
  }
}

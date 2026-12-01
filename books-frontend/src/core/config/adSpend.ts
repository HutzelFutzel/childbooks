/**
 * Ad spend an admin enters per channel (optionally per campaign), so the
 * Channels report can show cost per account and whether a channel pays back.
 *
 * Entered by hand on purpose: ad platforms report spend in their own
 * dashboards, and a number typed once a month is more honest than an
 * integration that silently breaks. Amounts are in USD like every other money
 * figure in the reports.
 */
import { z } from "zod";
import type { AdSpendEntry } from "../analytics/channels";

export type { AdSpendEntry };

export const MAX_AD_SPEND_ENTRIES = 1_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const adSpendInputSchema = z
  .object({
    channel: z.string().regex(/^[a-z0-9][a-z0-9_-]{1,31}$/, "Pick a channel."),
    campaign: z.string().trim().max(60).nullable().optional(),
    fromDay: z.string().regex(DAY_RE, "Pick a start date."),
    toDay: z.string().regex(DAY_RE, "Pick an end date."),
    amountUsd: z.number().positive("Enter an amount above zero.").max(10_000_000),
    note: z.string().trim().max(200).optional(),
  })
  .refine((v) => v.toDay >= v.fromDay, { message: "The end date is before the start date." });
export type AdSpendInput = z.infer<typeof adSpendInputSchema>;

export function normalizeAdSpendEntry(raw: unknown, id: string): AdSpendEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = adSpendInputSchema.safeParse(raw);
  if (!parsed.success) return null;
  const v = parsed.data;
  return {
    id,
    channel: v.channel,
    campaign: v.campaign?.trim() || null,
    fromDay: v.fromDay,
    toDay: v.toDay,
    amountUsd: Math.round(v.amountUsd * 100) / 100,
    note: v.note || undefined,
  };
}

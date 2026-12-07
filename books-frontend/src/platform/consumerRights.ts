/**
 * Client for the consumer-rights declarations (`functions/src/consumerRights.ts`):
 * the public "Cancel contracts here" form and the in-account withdrawal button.
 */
import { backendFetch } from "./backend";
import type { ContractDeclarationInput } from "../core/config/consumerLaw";

async function errorFrom(res: Response, fallback: string): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: string; code?: string } };
    const err = new Error(body?.error?.message ?? fallback);
    return body?.error?.code ? Object.assign(err, { code: body.error.code }) : err;
  } catch {
    return new Error(fallback);
  }
}

export interface DeclarationReceipt {
  ref: string;
  /** Server time the declaration was received (ms). */
  receivedAt: number;
  /** When a cancellation was applied automatically: the date it takes effect. */
  effectiveOn?: number | null;
}

/** Submit the public cancellation / withdrawal form. Works signed out. */
export async function submitContractDeclaration(input: ContractDeclarationInput): Promise<DeclarationReceipt> {
  const res = await backendFetch("/contracts/declare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await errorFrom(res, "We couldn't send your declaration.");
  return (await res.json()) as DeclarationReceipt;
}

/** Withdraw from one of the signed-in user's purchases (§ 356a BGB). */
export async function withdrawFromPayment(paymentId: string, locale: string): Promise<DeclarationReceipt> {
  const res = await backendFetch(`/account/payments/${encodeURIComponent(paymentId)}/withdraw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ locale }),
  });
  if (!res.ok) throw await errorFrom(res, "We couldn't record your withdrawal.");
  return (await res.json()) as DeclarationReceipt;
}

/**
 * Provider registry. Maps a ProviderId to its text/image implementations.
 * This is the single place to register a new provider.
 */
import type { ProviderId } from "../config/options";
import { googleImageProvider, googleTextProvider } from "./google";
import { googleDecisionProvider } from "./google/decision";
import { openaiImageProvider, openaiTextProvider } from "./openai";
import type { DecisionProvider, ImageProvider, TextProvider } from "./types";

const TEXT_PROVIDERS: Record<ProviderId, TextProvider> = {
  openai: openaiTextProvider,
  google: googleTextProvider,
};

const IMAGE_PROVIDERS: Record<ProviderId, ImageProvider> = {
  openai: openaiImageProvider,
  google: googleImageProvider,
};

export function getTextProvider(provider: ProviderId): TextProvider {
  return TEXT_PROVIDERS[provider];
}

export function getImageProvider(provider: ProviderId): ImageProvider {
  return IMAGE_PROVIDERS[provider];
}

/** Providers with a decision endpoint. OpenAI has none: its decisions run on a text model. */
const DECISION_PROVIDERS: Partial<Record<ProviderId, DecisionProvider>> = {
  google: googleDecisionProvider,
};

/** The provider's decision endpoint, or null when it has none. */
export function getDecisionProvider(provider: ProviderId): DecisionProvider | null {
  return DECISION_PROVIDERS[provider] ?? null;
}

/** Whether a provider can serve decision models at all. */
export function providerHasDecisions(provider: ProviderId): boolean {
  return Boolean(DECISION_PROVIDERS[provider]);
}

export const ALL_PROVIDERS: ProviderId[] = ["openai", "google"];

export * from "./types";

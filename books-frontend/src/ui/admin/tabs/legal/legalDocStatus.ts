import {
  isLegalLinkPublished,
  isLegalRegionActive,
  legalSectionParent,
  type LegalConfig,
  type LegalLink,
} from "../../../../core/config/legal";

export type DocTone = "live" | "todo" | "idle";

export interface DocStatus {
  /** Short label for the list ("Live", "Needs text"). */
  label: string;
  /** One sentence for the detail header: what to do next. */
  detail: string;
  tone: DocTone;
}

/** Dot / badge colors per tone. */
export const TONE_DOT: Record<DocTone, string> = {
  live: "bg-success-500",
  todo: "bg-accent-500",
  idle: "bg-ink-300",
};

export const TONE_BADGE: Record<DocTone, "success" | "accent" | "neutral"> = {
  live: "success",
  todo: "accent",
  idle: "neutral",
};

/**
 * Where a document stands. `config` must carry the SAVED text languages
 * (`localesWithText` is server-owned); `saved` is false for a document that
 * only exists in the unsaved draft.
 */
export function legalDocStatus(config: LegalConfig, link: LegalLink, saved: boolean): DocStatus {
  if (!saved) {
    return { label: "Unsaved", detail: "Save your changes to start writing its text.", tone: "idle" };
  }
  if (!isLegalLinkPublished(config, link)) {
    if (link.source === "page") {
      return { label: "Needs text", detail: "Add its text in at least one language to publish it.", tone: "todo" };
    }
    if (link.source === "external") {
      return { label: "Needs URL", detail: "Enter the URL where this document lives.", tone: "todo" };
    }
    const parent = legalSectionParent(config, link);
    return parent
      ? {
          label: "Waiting",
          detail: `Goes live with ${parent.label || "its document"}, which has no text yet.`,
          tone: "todo",
        }
      : { label: "No document", detail: "Pick the document this is a chapter of.", tone: "todo" };
  }
  const parent = legalSectionParent(config, link);
  if (!isLegalRegionActive(config, link) || (parent && !isLegalRegionActive(config, parent))) {
    const market = (parent && !isLegalRegionActive(config, parent) ? parent : link).region === "eu" ? "EU" : "US";
    return {
      label: "Hidden",
      detail: `Ready, but hidden until the ${market} market is switched on.`,
      tone: "idle",
    };
  }
  return { label: "Live", detail: "Published and linked on the site.", tone: "live" };
}

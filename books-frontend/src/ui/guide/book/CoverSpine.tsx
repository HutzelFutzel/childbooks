"use client";

/**
 * The spine beside a closed cover in the book view: as wide as this book's
 * spine prints, for its format and its printed page count, with its title
 * where the print carries one. Left of the front cover, right of the back.
 *
 * A wraparound's own painted spine is shown when the covers still match it
 * (`printableCoverWrap`); otherwise a plain band, as the print paints the
 * spine from the covers' edges. A book with no spine (stapled, coiled) shows
 * none. It is a preview of the width and the words: the print sets the title
 * with its own contrast treatment (`spineTitleTreatment`).
 */
import { useMemo } from "react";
import { bookProductForConfig } from "../../../core/book";
import { spineTextOf } from "../../../core/book/coverLines";
import { MIN_TITLED_SPINE_IN, spineWidthIn } from "../../../core/book/format";
import { bindingNoun } from "../../../core/fulfillment";
import { printableCoverWrap } from "../../../core/print/coverWrap";
import { printedPageCount } from "../../../core/print/pageCountPlan";
import { physicalPageCount } from "../../../core/print/pagePlan";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../core/types";
import { getCursor } from "../../../core/versioning";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { fontStack } from "../../typography/fonts";
import { useGuideT } from "../intl";

/** The spine this book prints with today, in inches, and what decides it. */
export function previewSpine(project: Project): { widthIn: number; trimWidthIn: number; pages: number; binding: string } {
  const product = bookProductForConfig(project.config);
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const pages = printedPageCount(physicalPageCount(doc), {
    min: product.minPages,
    max: product.maxPages,
    step: product.pageStep,
  });
  return { widthIn: spineWidthIn(product.binding, pages), trimWidthIn: product.trim.widthIn, pages, binding: product.binding };
}

function currentBlobId(project: Project, id: string): string | undefined {
  const tree = project.illustrations?.[id];
  return tree ? getCursor(tree).content.blobId : undefined;
}

export function CoverSpine({ project, side }: { project: Project; side: "front" | "back" }) {
  const t = useGuideT("chrome");
  const spine = useMemo(() => previewSpine(project), [project]);
  const wrap = printableCoverWrap(project, currentBlobId(project, COVER_FRONT_ID), currentBlobId(project, COVER_BACK_ID));
  const art = useBlobUrl(wrap?.spineBlobId || undefined);
  if (!(spine.widthIn > 0) || !(spine.trimWidthIn > 0)) return null;
  const title = spine.widthIn >= MIN_TITLED_SPINE_IN ? spineTextOf(project) : "";
  const design = project.design;
  const font = design?.defaultTitleFontFamily ?? design?.defaultFontFamily;
  const inches = Math.round(spine.widthIn * 100) / 100;
  const hint = t("spineHint", { width: inches, pages: spine.pages, binding: bindingNoun(spine.binding as Parameters<typeof bindingNoun>[0]) });
  return (
    <div
      className={`absolute inset-y-0 ${side === "front" ? "right-full mr-1" : "left-full ml-1"}`}
      style={{ width: `${(spine.widthIn / spine.trimWidthIn) * 100}%`, containerType: "inline-size" }}
      title={hint}
    >
      <div
        className="absolute inset-0 overflow-hidden rounded-[2px] bg-linear-to-b from-ink-700 to-ink-900 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.15)]"
        style={art ? { backgroundImage: `url(${art})`, backgroundSize: "100% 100%" } : undefined}
      >
        {title && (
          <span
            className="absolute inset-0 flex items-center justify-center font-bold whitespace-nowrap text-white"
            style={{
              writingMode: "vertical-rl",
              fontSize: "45cqw",
              fontFamily: font ? fontStack(font) : undefined,
              textShadow: "0 0 0.15em rgba(0,0,0,0.55)",
            }}
          >
            {title}
          </span>
        )}
      </div>
      {/* Toward the cover, so it never runs off the edge of the view. */}
      <span
        className={`absolute top-full mt-1.5 text-xs whitespace-nowrap text-ink-500 ${side === "front" ? "left-0" : "right-0"}`}
      >
        {t("spineLabel", { width: inches })}
      </span>
    </div>
  );
}

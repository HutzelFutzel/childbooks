/**
 * One line on the Story tab when the words need more room than the book's
 * pages give them, with the same choices the chat offers (`bookFit`: the one
 * verdict both read). Choosing here answers the chat too. Nothing shows while
 * the words fit, or for a question that is not a problem (a short story's
 * hardcover).
 */
import { Info } from "lucide-react";
import type { Project } from "../../../core/types";
import { bookFitFor } from "../../../state/chatPipeline";
import { Button } from "../../components/Button";
import { chooseFitOption } from "../bookActions";
import { useGuideT } from "../intl";

export function BookFitNotice({ project }: { project: Project }) {
  const t = useGuideT("chrome");
  const fit = bookFitFor(project);
  const ask = fit?.ask;
  if (!fit || !ask || ask.reason !== "room") return null;
  const pt = (value: number) => String(Math.round(value * 2) / 2);
  return (
    <div role="status" className="flex items-start gap-2 border-b border-ink-100 px-5 py-3 text-sm sm:px-8">
      <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-600" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-ink-700">
          {ask.pagesAtReading === null ? t("fitNoticeSentences") : t("fitNotice", { count: fit.pages, need: ask.pagesAtReading })}
        </span>
        <span className="flex flex-wrap gap-2">
          {ask.options.map((option) => {
            const title = t("fitTitle", { pages: option.pages, cover: t(option.cover === "hardcover" ? "fitHardcover" : "fitSoftcover") });
            const text = option.pt < fit.readingPt - 0.01 ? t("fitTextSmaller", { pt: pt(option.pt) }) : t("fitTextUsual", { pt: pt(option.pt) });
            return (
              <Button key={option.id} size="xs" variant="secondary" title={text} onClick={() => void chooseFitOption(option)}>
                {title}
              </Button>
            );
          })}
        </span>
      </div>
    </div>
  );
}

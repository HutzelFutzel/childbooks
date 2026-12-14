/**
 * One line on the Story tab when the story's words need more room, with the
 * same choices the chat offers (`bookFit`: the one verdict both read).
 * Choosing here answers the chat too. Nothing shows while the words fit, when
 * the guide took the only book that fits by itself, or for a question that is
 * not a problem (a short story's hardcover).
 */
import { Info } from "lucide-react";
import type { Project } from "../../../core/types";
import { fitAsksParent } from "../../../core/guide/bookFit";
import { bookFitFor } from "../../../state/chatPipeline";
import { Button } from "../../components/Button";
import { chooseFitOption } from "../bookActions";
import { fitOptionText } from "../fitOptionText";
import { useGuideT } from "../intl";

export function BookFitNotice({ project }: { project: Project }) {
  const t = useGuideT("chrome");
  const fit = bookFitFor(project);
  if (!fit?.ask || fit.ask.reason !== "room" || !fitAsksParent(fit)) return null;
  const options = [...fit.ask.options].sort((a, b) => b.pt - a.pt || b.pages - a.pages);
  return (
    <div role="status" className="flex items-start gap-2 border-b border-ink-100 px-5 py-3 text-sm sm:px-8">
      <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-600" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-ink-700">{t("fitNotice")}</span>
        <span className="flex flex-wrap gap-2">
          {options.map((option) => {
            const { title, hint } = fitOptionText(option, t);
            return (
              <Button key={option.id} size="xs" variant="secondary" title={hint} onClick={() => void chooseFitOption(option)}>
                {title}
              </Button>
            );
          })}
        </span>
      </div>
    </div>
  );
}

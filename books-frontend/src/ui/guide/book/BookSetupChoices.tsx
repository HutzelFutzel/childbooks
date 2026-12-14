"use client";

import { useMemo } from "react";
import { Lock } from "lucide-react";
import { bookProductForConfig } from "../../../core/book";
import {
  layoutAvailability,
  resolveLayoutById,
  resolvedLayouts,
} from "../../../core/book/layoutCatalog";
import { bookSizeFromAspect } from "../../../core/config/options";
import { authoringOf } from "../../../core/guide/projectState";
import { coverCardLines, coverWordsSettled } from "../../../core/guide/coverWords";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useChatStudio } from "../../../state/chatStudio";
import { useOfferableFormats, trimKey } from "../../hooks/useOfferableFormats";
import { useProductAccess } from "../../hooks/useProductAccess";
import { LayoutSchematic } from "../../design/LayoutSchematic";
import { cn } from "../../lib/cn";
import { chooseBookFormat, chooseBookLayout } from "../bookActions";
import { WellTile, WellTileGroup } from "../chat/wellKit";
import { useGuideT } from "../intl";

/** How a pick is carried out. The chat records it as the reader's answer; the book pane applies it. */
type ChooseHandler = (label: string, apply: () => Promise<void>) => void;

const applyNow: ChooseHandler = (_label, apply) => void apply();

export function BookFormatChoice({
  project,
  showPrompt = true,
  onChoose = applyNow,
}: {
  project: Project;
  showPrompt?: boolean;
  onChoose?: ChooseHandler;
}) {
  const t = useGuideT("chrome");
  const { sizes, offerable } = useOfferableFormats();
  // A size every binding of which needs a membership is marked here, where it is
  // chosen, rather than first refused at checkout after the book is drawn.
  const accessFor = useProductAccess();
  const current = bookProductForConfig(project.config);
  const selected = trimKey(current);
  const confirmed = Boolean(authoringOf(project).bookSetup?.formatConfirmedAt);
  return (
    <section className="flex w-full flex-col gap-3">
      {showPrompt && (
        <p className="text-sm leading-relaxed text-ink-600">
          {t("chooseBookFormatPrompt")}
        </p>
      )}
      <WellTileGroup
        label={t("bookFormat")}
        className={cn("grid grid-cols-1 gap-2", sizes.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}
      >
        {sizes.map((size) => {
          const active = confirmed && size.key === selected;
          const keep =
            size.formats.find(
              (product) => product.binding === current.binding,
            ) ?? size.rep;
          const width =
            size.rep.aspect >= 1 ? 54 : 54 * size.rep.aspect;
          const height =
            size.rep.aspect >= 1 ? 54 / size.rep.aspect : 54;
          const shape = bookSizeFromAspect(size.rep.aspect);
          const shapeName = shape === "square" ? t("square") : shape === "landscape" ? t("landscape") : t("portrait");
          const dimensions = `${Math.round(size.rep.trim.widthIn * 10) / 10} × ${Math.round(size.rep.trim.heightIn * 10) / 10}″`;
          const membersOnly =
            size.formats.length > 0 && !size.formats.some((format) => accessFor(offerable.get(format.sku)).ok);
          return (
            <WellTile
              key={size.key}
              pressed={active}
              onClick={() => onChoose(`${shapeName}, ${dimensions}`, () => chooseBookFormat(keep.sku, keep.aspect))}
              title={shapeName}
              hint={
                <span className="flex flex-col">
                  <span className="whitespace-nowrap">{dimensions}</span>
                  {membersOnly && (
                    <span className="inline-flex items-center gap-1 text-accent-700">
                      <Lock className="size-3" aria-hidden />
                      {t("membersOnlySize")}
                    </span>
                  )}
                </span>
              }
              mediaClassName="h-16 sm:h-24"
              media={
                <span
                  className={cn(
                    "block rounded-r-[3px] rounded-l-[1px] border-[1.5px] bg-linear-to-br from-white to-paper-200 shadow-[2px_3px_0_rgba(20,22,58,0.08)] transition",
                    active ? "border-magic-600" : "border-ink-400 group-hover:border-magic-400",
                  )}
                  style={{ width, height }}
                />
              }
            />
          );
        })}
      </WellTileGroup>
    </section>
  );
}

export function PageLayoutChoice({
  project,
  showPrompt = true,
  onChoose = applyNow,
}: {
  project: Project;
  showPrompt?: boolean;
  onChoose?: ChooseHandler;
}) {
  const t = useGuideT("chrome");
  const layoutsConfig = useAppConfigStore((state) => state.layouts);
  const product = bookProductForConfig(project.config);
  const shape = bookSizeFromAspect(product.aspect);
  const options = useMemo(
    () => resolvedLayouts(layoutsConfig, shape),
    [layoutsConfig, shape],
  );
  const confirmed = Boolean(authoringOf(project).bookSetup?.layoutConfirmedAt);
  return (
    <section className="flex w-full flex-col gap-3">
      {showPrompt && (
        <p className="text-sm leading-relaxed text-ink-600">
          {t("choosePageLayoutPrompt")}
        </p>
      )}
      <WellTileGroup label={t("pageLayout")} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const availability = layoutAvailability(option, {
            product,
            config: layoutsConfig,
          });
          const selected =
            confirmed && project.config.layoutId === option.id;
          const example = option.examples[0];
          return (
            <WellTile
              key={option.id}
              disabled={!availability.ok}
              pressed={selected}
              onClick={() =>
                onChoose(option.label, () => chooseBookLayout(option.id, option.defaultMode))
              }
              title={option.label}
              hint={
                availability.ok
                  ? option.description
                  : (availability as { reason: string }).reason
              }
              media={
                example ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={example.imageUrl}
                    alt={example.alt ?? ""}
                    className="size-full object-cover"
                  />
                ) : (
                  <LayoutSchematic
                    layout={option.layout}
                    product={product}
                    mode={option.defaultMode}
                    textBand={project.config.textBand}
                    className="size-full rounded-none p-3"
                  />
                )
              }
            />
          );
        })}
      </WellTileGroup>
    </section>
  );
}

/** The chosen shape and layout. Each can be asked again until the pages start. */
export function BookSetupSummary({ project }: { project: Project }) {
  const t = useGuideT("chrome");
  const layoutsConfig = useAppConfigStore((state) => state.layouts);
  const tap = useChatStudio((s) => s.tap);
  const runSkill = useChatStudio((s) => s.runSkill);
  const product = bookProductForConfig(project.config);
  const layout = resolveLayoutById(project.config.layoutId, layoutsConfig);
  const editable = !project.authoringState?.lockedAt;
  const change = (part: "format" | "layout", text: string) =>
    void tap(text, () => runSkill({ id: "changeBookSetup", args: { part } }));
  const words = coverCardLines(project);
  const settled = coverWordsSettled(project);
  return (
    <div className="w-full divide-y divide-ink-900/6">
      <div className="grid w-full grid-cols-1 divide-y divide-ink-900/6 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <SetupRow
          label={t("bookFormat")}
          value={`${Math.round(product.trim.widthIn * 10) / 10} × ${Math.round(product.trim.heightIn * 10) / 10}″`}
          change={editable ? t("changeFormat") : null}
          onChange={() => change("format", t("changeBookFormat"))}
        />
        <SetupRow
          label={t("pageLayout")}
          value={layout.label}
          change={editable ? t("changeFormat") : null}
          onChange={() => change("layout", t("changePageLayout"))}
        />
      </div>
      {settled && words.title && (
        <SetupRow
          label={t("coverWords")}
          value={[words.title, words.subtitle, words.author].filter(Boolean).join(" · ")}
          change={editable ? t("changeFormat") : null}
          onChange={() => void tap(t("changeCoverWords"), () => runSkill({ id: "changeCoverWords", args: {} }))}
        />
      )}
    </div>
  );
}

function SetupRow({
  label,
  value,
  change,
  onChange,
  className,
}: {
  label: string;
  value: string;
  change: string | null;
  onChange: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center justify-between gap-2 px-3 py-2", className)}>
      <span className="min-w-0">
        <span className="block text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">{label}</span>
        <span className="mt-0.5 block truncate text-sm font-medium text-ink-900">{value}</span>
      </span>
      {change && (
        <button
          type="button"
          onClick={onChange}
          className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-magic-700 ring-1 ring-magic-200 transition hover:bg-magic-50 hover:ring-magic-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
        >
          {change}
        </button>
      )}
    </div>
  );
}

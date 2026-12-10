"use client";

/**
 * Wells for things the reader asked the chat to do: a confirmation card that
 * says exactly what changes, the options for a missing detail, the missing
 * step behind a request, and the Sparks packs. Every word here is trusted,
 * localized UI copy — the card lists the impact the code computed, never a
 * model's description of it.
 */
import { useEffect, useRef, useState } from "react";
import type { CommandArgs, ImpactEffect } from "../../../core/guide/agent/types";
import type { SparkPack } from "../../../core/config/sparks";
import type { BookViewId } from "../../../core/guide/journey";
import { buySparkPack } from "../../../platform/payments";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSparkPackCurrency } from "../../hooks/useBuyerCurrency";
import { useAuthStore } from "../../../state/authStore";
import { useChatStudio } from "../../../state/chatStudio";
import type { AgentWell } from "../../../state/guideAgent";
import { useProjectsStore } from "../../../state/projectsStore";
import { useSparksStore } from "../../../state/sparksStore";
import { useSparksUiStore } from "../../../state/sparksUiStore";
import { useImageActionRange } from "../../layout/SparkCost";
import { cn } from "../../lib/cn";
import { notify } from "../../lib/notify";
import { useGuideLabel, useGuideT } from "../intl";
import { SparkPackPicker } from "./SparkPackPicker";
import { WellButton, WellNote } from "./wellKit";
import { beginPayment } from "../../checkout/payment/beginPayment";

export type AgentWellItem = Extract<AgentWell, { kind: "agentConfirm" | "agentAsk" | "agentBlocked" | "sparksOffer" | "undoConflict" }>;

export function isAgentWellItem(well: { kind: string }): well is AgentWellItem {
  return ["agentConfirm", "agentAsk", "agentBlocked", "sparksOffer", "undoConflict"].includes(well.kind);
}

function Choice({
  onClick,
  children,
  subtle,
  primary,
  disabled,
  onDefault,
}: {
  onClick: () => void;
  children: React.ReactNode;
  subtle?: boolean;
  /** The committing choice on a confirmation card. Never coral: that color is reserved for spending. */
  primary?: boolean;
  disabled?: boolean;
  onDefault?: (run: (() => void) | null) => void;
}) {
  const latest = useRef(onClick);
  latest.current = onClick;
  useEffect(() => {
    if (!onDefault) return;
    onDefault(() => latest.current());
    return () => onDefault(null);
  }, [onDefault]);
  return (
    <WellButton
      kind={subtle ? "quiet" : primary ? "commit" : "option"}
      onClick={onClick}
      disabled={disabled}
      className="disabled:opacity-60"
    >
      {children}
    </WellButton>
  );
}

function ImpactLine({ effect }: { effect: ImpactEffect }) {
  const t = useGuideT("agent");
  switch (effect.kind) {
    case "removesPerson":
      return (
        <>
          <li>{t("impactRemovesPerson", { name: effect.name })}</li>
          {effect.hasPortrait && <li>{t("impactPortraitKept", { name: effect.name })}</li>}
        </>
      );
    case "storyMentions":
      return <li>{t("impactStoryMentions", { name: effect.name, count: effect.count })}</li>;
    case "deletesPhoto":
      return <li>{t("impactDeletesPhoto", { name: effect.name })}</li>;
    case "replacesStory":
      return <li>{t("impactReplacesStory", { words: effect.words })}</li>;
    case "renamesInStory":
      return <li>{t("impactRenamesInStory", { from: effect.from, to: effect.to, count: effect.count })}</li>;
    case "outdatesPortraits":
      return <li>{t("impactOutdatesPortraits", { names: effect.names.join(", ") })}</li>;
    case "retiresArtwork":
      return (
        <li>
          {effect.names.length > 0
            ? t("impactRetiresArtwork", { names: effect.names.join(", "), preset: effect.preset })
            : t("impactRetiresArtworkAny", { preset: effect.preset })}
        </li>
      );
    case "removesPlace":
      return <li>{t("impactRemovesPlace", { name: effect.name })}</li>;
    case "removesPage":
      return (
        <li>
          {effect.hasPicture && effect.hasWords
            ? t("impactRemovesPageBoth", { page: effect.page })
            : effect.hasPicture
              ? t("impactRemovesPagePicture", { page: effect.page })
              : effect.hasWords
                ? t("impactRemovesPageWords", { page: effect.page })
                : t("impactRemovesPageEmpty", { page: effect.page })}
        </li>
      );
  }
}

export function agentWellTitle(well: AgentWellItem, t: ReturnType<typeof useGuideT>): string {
  switch (well.kind) {
    case "agentConfirm":
    case "undoConflict":
      return t("taskConfirm");
    case "agentAsk":
      return t("taskChoose");
    case "sparksOffer":
      return t("taskSparks");
    case "agentBlocked":
      return "";
  }
}

export function AgentWellBody({
  well,
  onView,
  onDefault,
}: {
  well: AgentWellItem;
  onView: (view: BookViewId) => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  switch (well.kind) {
    case "agentConfirm":
      return <ConfirmCard well={well} onDefault={onDefault} />;
    case "agentAsk":
      return <AskOptions well={well} onView={onView} />;
    case "agentBlocked":
      return <BlockedRemedy well={well} onView={onView} onDefault={onDefault} />;
    case "sparksOffer":
      return <SparksOffer />;
    case "undoConflict":
      return <UndoConflictCard well={well} />;
  }
}

/** An older change was touched again: take back only it, or the newer ones too. */
function UndoConflictCard({ well }: { well: Extract<AgentWell, { kind: "undoConflict" }> }) {
  const t = useGuideT("agent");
  const label = useGuideLabel();
  const undo = useChatStudio((s) => s.undo);
  const tap = useChatStudio((s) => s.tap);
  const clear = useChatStudio((s) => s.clearAgentWell);
  const sending = useChatStudio((s) => s.sending);
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <ul className="w-full list-disc space-y-1 rounded-xl bg-paper-100/70 py-2.5 pr-3.5 pl-8 text-sm leading-snug text-ink-700 ring-1 ring-inset ring-accent-900/8 marker:text-accent-500">
        <li>{t("impactOverwritesNewer", { pages: well.pages, count: well.count })}</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Choice
          primary
          disabled={sending}
          onClick={() => void tap(label("undoBoth"), () => undo(well.messageId, { mode: "through" }))}
        >
          {label("undoBoth")}
        </Choice>
        <Choice
          disabled={sending}
          onClick={() => void tap(label("undoOnlyThis"), () => undo(well.messageId, { mode: "force" }))}
        >
          {label("undoOnlyThis")}
        </Choice>
        <Choice subtle onClick={() => clear()}>
          {label("cancel")}
        </Choice>
      </div>
    </div>
  );
}

function ConfirmCard({
  well,
  onDefault,
}: {
  well: Extract<AgentWell, { kind: "agentConfirm" }>;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("agent");
  const label = useGuideLabel();
  const confirm = useChatStudio((s) => s.confirmAgent);
  const cancel = useChatStudio((s) => s.cancelAgent);
  const tap = useChatStudio((s) => s.tap);
  const sending = useChatStudio((s) => s.sending);
  const { impact, choices, expiresAt } = well.confirm;
  const confirmAgent = (args: CommandArgs | null, text: string) => void tap(text, () => confirm(args));
  const cancelAgent = () => void tap(label("cancel"), async () => cancel());
  const minutes = Math.max(1, Math.round((expiresAt - Date.now()) / 60_000));
  return (
    <div className="flex w-full flex-col items-start gap-3">
      {impact.effects.length > 0 && (
        <ul className="w-full list-disc space-y-1 rounded-xl bg-paper-100/70 py-2.5 pr-3.5 pl-8 text-sm leading-snug text-ink-700 ring-1 ring-inset ring-accent-900/8 marker:text-accent-500">
          {impact.effects.map((effect, index) => (
            <ImpactLine key={`${effect.kind}:${index}`} effect={effect} />
          ))}
          {impact.level === "irreversible" && <li className="font-medium text-danger-700 marker:text-danger-500">{t("cannotUndo")}</li>}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {choices ? (
          choices.map((choice, index) => (
            <Choice
              key={choice.label}
              disabled={sending}
              primary={index === 0}
              onClick={() => confirmAgent(choice.args, label(choice.label))}
            >
              {label(choice.label)}
            </Choice>
          ))
        ) : (
          <Choice
            disabled={sending}
            primary
            onClick={() => confirmAgent(null, label(impact.level === "irreversible" ? "deletePhoto" : "confirmYes"))}
            onDefault={impact.level === "irreversible" ? undefined : onDefault}
          >
            {label(impact.level === "irreversible" ? "deletePhoto" : "confirmYes")}
          </Choice>
        )}
        <Choice subtle onClick={cancelAgent}>
          {label("cancel")}
        </Choice>
      </div>
      <p className="px-0.5 text-xs text-ink-400">{t("expires", { minutes })}</p>
    </div>
  );
}

function AskOptions({
  well,
  onView,
}: {
  well: Extract<AgentWell, { kind: "agentAsk" }>;
  onView: (view: BookViewId) => void;
}) {
  const t = useGuideT("agent");
  const answer = useChatStudio((s) => s.answerAgentAsk);
  const sending = useChatStudio((s) => s.sending);
  return (
    <div className="flex flex-wrap gap-2">
      {well.options.map((option) => (
        <Choice key={option.id} disabled={sending} onClick={() => void answer(option)}>
          {option.label}
        </Choice>
      ))}
      {well.arg === "style" && (
        <Choice subtle onClick={() => onView("style")}>
          {t("remedyShow")}
        </Choice>
      )}
    </div>
  );
}

function BlockedRemedy({
  well,
  onView,
  onDefault,
}: {
  well: Extract<AgentWell, { kind: "agentBlocked" }>;
  onView: (view: BookViewId) => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("agent");
  const label = useGuideLabel();
  const runSkill = useChatStudio((s) => s.runSkill);
  const tap = useChatStudio((s) => s.tap);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const { remedy } = well;
  if (remedy.command === "offerSparks") return <SparksOffer />;
  return (
    <div className="flex flex-wrap gap-2">
      {remedy.command === "signIn" ? (
        <Choice onClick={() => openAuthDialog("drawBook")} onDefault={onDefault}>
          {label("createAccount")}
        </Choice>
      ) : remedy.command === "drawPortraits" ? (
        <Choice
          onClick={() => void tap(t("remedyPortraits"), () => runSkill({ id: "drawPortraits", args: {} }))}
          onDefault={onDefault}
        >
          {t("remedyPortraits")}
        </Choice>
      ) : remedy.view ? (
        <Choice onClick={() => onView(remedy.view!)} onDefault={onDefault}>
          {t("remedyShow")}
        </Choice>
      ) : null}
    </div>
  );
}

function SparksOffer() {
  const t = useGuideT("agent");
  const label = useGuideLabel();
  const packs = useAppConfigStore((s) => s.sparks.packs);
  const currency = useSparkPackCurrency();
  const projectId = useProjectsStore((s) => s.currentId);
  const balance = useSparksStore((s) => s.balance);
  const perPicture = useImageActionRange("pageIllustration")?.maxSparks;
  const openWallet = useSparksUiStore((s) => s.openWallet);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const [busy, setBusy] = useState(false);
  const buy = async (pack: SparkPack) => {
    setBusy(true);
    try {
      const start = await buySparkPack(pack.id, currency, undefined, projectId ?? undefined);
      const paying = beginPayment(start, {
        kind: "sparks",
        title: `${(pack.sparks + pack.bonusSparks).toLocaleString()} Sparks`,
        detail: pack.label,
      });
      if (paying === "sheet") setBusy(false);
    } catch (err) {
      setBusy(false);
      notify.error(err, "Couldn't start checkout. Please try again.");
    }
  };
  if (accessLevel === "guest") {
    return (
      <Choice primary onClick={() => openAuthDialog("drawBook")}>
        {label("createAccount")}
      </Choice>
    );
  }
  if (!packs.some((p) => p.active)) {
    return <WellNote className="px-1">{t("noPacks")}</WellNote>;
  }
  return (
    <SparkPackPicker
      packs={packs}
      currency={currency}
      balance={balance}
      perPicture={perPicture && perPicture > 0 ? perPicture : undefined}
      busy={busy}
      onBuy={(pack) => void buy(pack)}
      footer={
        <div className="flex justify-center">
          <Choice subtle onClick={() => openWallet()}>
            {t("seeAllPacks")}
          </Choice>
        </div>
      }
    />
  );
}

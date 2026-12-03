"use client";

/**
 * Who the looks card is about, and a way to go to anyone else.
 *
 * The chat asks one person's look at a time, but the reader is never held to
 * that order: tapping a name opens that person's choices in place (a settled
 * look opens on what was chosen, and changing it touches nobody else). The
 * person the card is about is marked, and a check says whose look is settled.
 * Shown only when there is more than one person and something to go back to.
 */
import { lookDecided, portraitSubjects } from "../../../core/guide/portrait";
import type { Project } from "../../../core/types";
import { useChatStudio } from "../../../state/chatStudio";
import { CharacterAvatar } from "../book/CharacterAvatar";
import { useGuideT } from "../intl";
import { WellChip } from "./wellKit";

export function CastSwitcher({
  project,
  currentId,
  offeredId,
}: {
  project: Project;
  /** The person whose choices are showing now. */
  currentId: string;
  /** The person the chat asked about; selecting them again drops the chip. */
  offeredId: string;
}) {
  const t = useGuideT("looks");
  const setChip = useChatStudio((s) => s.setChip);
  const people = portraitSubjects(project);
  if (people.length < 2 || !people.some((member) => lookDecided(project, member))) return null;

  return (
    <div role="group" aria-label={t("switchLabel")} className="flex flex-wrap items-center gap-1.5">
      <span className="px-0.5 text-xs font-medium text-ink-500">{t("switchLabel")}</span>
      {people.map((member) => {
        const name = member.name.trim();
        const decided = lookDecided(project, member);
        const current = member.id === currentId;
        return (
          <WellChip
            key={member.id}
            pressed={current}
            done={decided}
            aria-label={t(decided ? "switchDone" : "switchOpen", { name })}
            onClick={() => setChip(member.id === offeredId ? null : { kind: "person", castId: member.id, name })}
            leading={<CharacterAvatar project={project} characterId={member.id} name={name} className="size-6 text-[10px]" />}
          >
            <span className="max-w-[8rem] truncate">{name}</span>
          </WellChip>
        );
      })}
    </div>
  );
}

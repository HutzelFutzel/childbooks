"use client";

/**
 * Everyone's age for the pictures, asked before any portrait. Estimates are
 * filled in and can be changed; whoever has none is left blank and asked.
 * Twins move together: changing one changes the other until the reader types
 * a different age for them. Nothing is saved until the reader agrees.
 */
import { useChatStudio } from "../../../state/chatStudio";
import { useWellDraft } from "../../../state/wellDrafts";
import { useGuideT } from "../intl";
import { WellButton, WellField, WellPanel } from "./wellKit";

export function CastAgesWell({
  people,
}: {
  people: { id: string; name: string; years?: number; mates?: string[] }[];
}) {
  const t = useGuideT("chrome");
  const tap = useChatStudio((s) => s.tap);
  const confirmCastAges = useChatStudio((s) => s.confirmCastAges);
  const [drafts, setDrafts, clearDrafts] = useWellDraft<Record<string, string>>("castAges", {});

  const firstBlank = people.find((person) => person.years === undefined)?.id;
  const valueOf = (person: (typeof people)[number]): string =>
    drafts[person.id] ?? (person.years !== undefined ? String(person.years) : "");
  const parsed = people.map((person) => {
    const years = Number.parseInt(valueOf(person), 10);
    const ok = Number.isInteger(years) && years >= 0 && years <= 120;
    return { id: person.id, name: person.name, years, ok };
  });
  const ready = parsed.every((person) => person.ok);

  const edit = (id: string, value: string) => {
    const mates = people.find((person) => person.id === id)?.mates ?? [];
    const next = { ...drafts, [id]: value };
    for (const mate of mates) if (drafts[mate] === undefined || drafts[mate] === drafts[id]) next[mate] = value;
    setDrafts(next);
  };

  const confirm = () => {
    if (!ready) return;
    const label = parsed.length === 1 ? t("ageSetOne", { name: parsed[0]!.name, n: parsed[0]!.years }) : t("useTheseAges");
    void tap(
      label,
      async () => {
        await confirmCastAges(parsed.map((person) => ({ id: person.id, years: person.years })));
        clearDrafts();
      },
      { undoable: true },
    );
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <WellPanel>
      {parsed.map((person, index) => (
        <div key={person.id} className="flex items-center gap-3 px-3 py-2">
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-100 font-display text-[12px] font-semibold text-accent-900 ring-1 ring-accent-900/10"
          >
            {person.name.trim().charAt(0).toLocaleUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-800">{person.name}</span>
            <WellField
              label={t("ageFor", { name: person.name })}
              suffix={t("yearsShort")}
              type="number"
              min={0}
              max={120}
              inputMode="numeric"
              value={valueOf(people[index]!)}
              placeholder="?"
              autoFocus={person.id === firstBlank}
              onChange={(event) => edit(person.id, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  confirm();
                }
              }}
              className="w-9 text-right font-semibold tabular-nums"
            />
        </div>
      ))}
      </WellPanel>
      <WellButton kind="commit" disabled={!ready} onClick={confirm} className="self-start">
        {t("useTheseAges")}
      </WellButton>
    </div>
  );
}

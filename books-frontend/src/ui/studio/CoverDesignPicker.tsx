/**
 * The cover's design idea and lettering (`core/book/coverConcepts.ts`), as a
 * row of concept tiles, a lettering choice and "Surprise me". Changing them
 * changes nothing drawn: the next cover render follows them.
 */
import { Shuffle } from "lucide-react";
import {
  COVER_CONCEPTS,
  COVER_LETTERINGS,
  coverConceptById,
  pickCoverDesign,
  type CoverDesign,
} from "../../core/book/coverConcepts";
import { Button } from "../components/Button";
import { Field } from "../components/Input";
import { Select } from "../components/Select";
import { cn } from "../lib/cn";

export function CoverDesignPicker({
  bookId,
  ageRangeId,
  design,
  showLettering,
  disabled,
  onChange,
}: {
  bookId: string;
  ageRangeId?: string;
  design: Partial<CoverDesign>;
  /** Lettering only matters when the title is painted into the art. */
  showLettering: boolean;
  disabled?: boolean;
  onChange: (next: CoverDesign) => void;
}) {
  const concept = coverConceptById(design.conceptId);

  function chooseConcept(conceptId: string) {
    const next = coverConceptById(conceptId);
    if (!next) return;
    // Keep the lettering when the new idea suits it, else take the idea's favorite.
    const letteringId =
      design.letteringId && next.letterings.includes(design.letteringId) ? design.letteringId : next.letterings[0]!;
    onChange({ conceptId, letteringId });
  }

  function surprise() {
    onChange(
      pickCoverDesign({
        seed: `${bookId}:${Date.now()}:${Math.random()}`,
        ageRangeId,
        recent: design.conceptId ? [design] : [],
        exclude: design.conceptId,
      }),
    );
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-700">Cover design</p>
          <p className="text-xs text-ink-400">{concept ? concept.blurb : "Pick an idea for the cover"}</p>
        </div>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          leftIcon={<Shuffle className="size-3.5" />}
          onClick={surprise}
        >
          Surprise me
        </Button>
      </div>
      <div role="radiogroup" aria-label="Cover design" className="grid grid-cols-2 gap-1.5">
        {COVER_CONCEPTS.map((c) => {
          const active = c.id === design.conceptId;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={active}
              title={c.blurb}
              disabled={disabled}
              onClick={() => chooseConcept(c.id)}
              className={cn(
                "min-h-9 rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium transition pointer-coarse:min-h-11",
                "disabled:cursor-not-allowed disabled:opacity-50",
                active
                  ? "border-brand-400 bg-brand-50 text-brand-800"
                  : "border-ink-100 bg-white text-ink-600 hover:border-brand-200 hover:text-ink-800",
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {showLettering && concept && (
        <Field label="Title lettering">
          <Select
            value={design.letteringId ?? concept.letterings[0]}
            disabled={disabled}
            onChange={(e) => onChange({ conceptId: concept.id, letteringId: e.target.value })}
            options={COVER_LETTERINGS.map((l) => ({
              value: l.id,
              label: concept.letterings.includes(l.id) ? `${l.label} · suits this idea` : l.label,
            }))}
          />
        </Field>
      )}
      <p className="text-xs leading-snug text-ink-400">Takes effect the next time the cover is created.</p>
    </section>
  );
}

/**
 * The cover's design (`core/book/coverConcepts.ts`): the idea as a grid of
 * tiles, "Another take" (same idea, another scene, title place and color),
 * "Surprise me" (another idea), and the lettering and lead color. Changing
 * them redraws nothing: the next cover render follows them.
 */
import { RefreshCw, Shuffle } from "lucide-react";
import {
  COVER_COLORS,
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

/** A seed no earlier click had, so every tap gives a new pick. */
const freshSeed = (bookId: string) => `${bookId}:${Date.now()}:${Math.random()}`;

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
  design?: CoverDesign;
  /** Lettering only matters when the title is painted into the art. */
  showLettering: boolean;
  disabled?: boolean;
  onChange: (next: CoverDesign) => void;
}) {
  const concept = coverConceptById(design?.conceptId);
  const recent = design ? [design] : [];

  function chooseConcept(conceptId: string) {
    const next = coverConceptById(conceptId);
    if (!next) return;
    // Keep the lettering when the new idea suits it.
    const keep = design?.letteringId && next.letterings.includes(design.letteringId) ? design.letteringId : null;
    onChange(pickCoverDesign({ seed: freshSeed(bookId), ageRangeId, conceptId, letteringId: keep, recent }));
  }

  return (
    <section className="space-y-2">
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-700">Cover design</p>
        <p className="text-xs text-ink-400">{concept ? concept.blurb : "Pick an idea for the cover"}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled || !concept}
          leftIcon={<RefreshCw className="size-3.5" />}
          onClick={() =>
            concept &&
            onChange(pickCoverDesign({ seed: freshSeed(bookId), ageRangeId, conceptId: concept.id, recent }))
          }
        >
          Another take
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          leftIcon={<Shuffle className="size-3.5" />}
          onClick={() =>
            onChange(pickCoverDesign({ seed: freshSeed(bookId), ageRangeId, recent, exclude: design?.conceptId }))
          }
        >
          Surprise me
        </Button>
      </div>
      <div role="radiogroup" aria-label="Cover idea" className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto">
        {COVER_CONCEPTS.map((c) => {
          const active = c.id === design?.conceptId;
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
      {concept && design && (
        <div className="grid grid-cols-2 gap-2">
          {showLettering && (
            <Field label="Title lettering">
              <Select
                value={design.letteringId}
                disabled={disabled}
                onChange={(e) => onChange({ ...design, letteringId: e.target.value })}
                options={COVER_LETTERINGS.map((l) => ({
                  value: l.id,
                  label: concept.letterings.includes(l.id) ? `${l.label} ★` : l.label,
                }))}
              />
            </Field>
          )}
          <Field label="Lead color">
            <Select
              value={design.colorId ?? ""}
              disabled={disabled}
              onChange={(e) => onChange({ ...design, colorId: e.target.value || undefined })}
              options={[
                { value: "", label: "From the story" },
                ...COVER_COLORS.map((c) => ({ value: c.id, label: c.label })),
              ]}
            />
          </Field>
        </div>
      )}
      <p className="text-xs leading-snug text-ink-400">Takes effect the next time the cover is created.</p>
    </section>
  );
}

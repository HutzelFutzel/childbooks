/** Quality-control work that is measured but never charged as another action. */
export const NON_BILLABLE_GENERATION_STEPS = new Set([
  // The review of a freshly written story draft is our quality check, not
  // something the reader asked for (`pipeline/storyReview.ts`).
  "storyReview",
  // The line edit of a fresh draft, the same kind of quality work (`pipeline/storyLineEdit.ts`).
  "storyLineEdit",
  // The premise pitched inside a draft (`pipeline/storyPremises.ts`): part of writing it, not a second action.
  "storyPremise",
  // The editor's critique of a fresh draft and the revision it asks for (`pipeline/storyCritique.ts`): our quality work.
  "storyCritique",
  // The verse editor's fixes to a rhyming draft (`pipeline/storyVerse.ts`): our quality work.
  "storyVerse",
  // The draft written once more with the editor's notes: booked on its own step so its cost shows apart from the critique's.
  "storyRevision",
  // The writer's thinking line translated for the reader (`pipeline/storyThought.ts`): ours.
  "storyThought",
  // A translated language's checks (`pipeline/lineTranslate.ts`): the repair of a page that
  // missed a check, the verse editor on its rhymes, and the style read of own words. Ours.
  "bookRepair",
  "bookVerse",
  "bookStyle",
  // Whether an edit in one language reaches the others: our check, not the parent's request.
  "bookScope",
  "gridCheck",
  "imageRepair",
  "dedupe",
  "embedded",
  "layoutRetry",
  // A page asked for as a transparent cutout that came back with a painted
  // backdrop is drawn once more; the second drawing is ours.
  "cutoutRetry",
  // A page that turned its place around is drawn once more; the redraw and the
  // vision read that found it are ours.
  "sidesRetry",
  "placeSides",
  // A cover whose painted words came back wrong is drawn again, and the vision
  // read that found the fault is part of the same check. The reader is quoted
  // one cover; the redraws and the reading are ours.
  "letteringRetry",
  "lettering",
  "portraitCheck",
  "portraitRepair",
  // The neutral sample drawn for a saved custom style: ours to make, never the reader's to pay for.
  "styleReference",
]);

export interface BillableUsageEvent {
  modality: "text" | "image";
  step?: string;
  stepId?: number;
}

/**
 * Split provider calls into requested work and internal retries/repairs.
 * Only the first image call in one step invocation is customer-billable.
 */
/** A step without its language ("bookTranslate@de-DE" → "bookTranslate"). */
export function stepBase(step: string): string {
  const at = step.indexOf("@");
  return at < 0 ? step : step.slice(0, at);
}

/** The language a step was booked for, if any ("bookTranslate@de-DE" → "de-DE"). */
export function stepLanguage(step: string): string | null {
  const at = step.indexOf("@");
  return at < 0 ? null : step.slice(at + 1) || null;
}

export function splitBillableUsage<T extends BillableUsageEvent>(
  events: readonly T[],
): { billable: T[]; unbilled: T[] } {
  const billable: T[] = [];
  const unbilled: T[] = [];
  const imageCallsByScope = new Map<number | string, number>();

  for (const event of events) {
    const step = event.step ?? "";
    // A step booked per language ("bookVerse@fr-FR") is billed as its step.
    if (NON_BILLABLE_GENERATION_STEPS.has(stepBase(step))) {
      unbilled.push(event);
      continue;
    }
    if (event.modality === "image") {
      const scope = event.stepId ?? `${step}:unscoped`;
      const seen = (imageCallsByScope.get(scope) ?? 0) + 1;
      imageCallsByScope.set(scope, seen);
      if (seen > 1) {
        unbilled.push(event);
        continue;
      }
    }
    billable.push(event);
  }

  return { billable, unbilled };
}

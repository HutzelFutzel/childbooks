# Story quality: the plan

Goal: stories that read like the work of the best picture-book authors. They must be different from book to book, with words that are precise, musical and fresh, while every age band still holds as a guardrail. Parents who want speed get a great story from names and an age alone; parents who want control can shape every part.

## What is wrong today

1. **One call writes everything.** `generateStoryDraft` (`core/pipeline/storyDraft.ts`) invents the idea, plot, words and title in one call at temperature 0.8. Same theme + same model ⇒ the same most-likely story.
2. **The prompt is a rulebook, not taste.** About 15 blocks of rules about length, beats, sentences, the avoid list and reading levels, and one line of craft ("a beloved author"). Nothing names what makes a book great, or the clichés models fall into.
3. **The only check is mechanical.** `inspectDraft` checks names, word count and sentence length. Nothing checks whether the story is good, and the retry rewards following rules, not quality.
4. **Nothing creates variety.** Themes are categories, there is no premise step and no memory of earlier books.
5. **Rhyme is one sentence of guidance.** There is no metre, no stress check, and the translation re-rhymes with the same single line.
6. **The edit skills have no craft.** "Make it read aloud more smoothly" sends its label to the patch-only revise prompt.
7. **Length pushes toward padding** (about 700 words targeted for ages 4–5).
8. **The shipped "slow" text slot is the same Flash model as "fast".**
9. **No story evaluation**, so nothing can be measured.

## What strong authors do with words

- Precise verbs and nouns instead of adjectives and adverbs.
- Sound: alliteration, assonance, onomatopoeia, a strong word at the end of the sentence.
- Rhythm: long, long, short. The third beat turns.
- Fresh images from the child's world.
- A narrator voice, and characters who sound different from each other.
- Restraint: no filler words, feelings shown through action, and the picture carries what the words leave out.
- **Rich, not hard**: richness comes from sound, specificity and rhythm, never from harder syntax, so it fits every age.

## The pipeline (a writers' room)

Each step is its own text action (`core/ai/actions.ts`). Its model, reasoning, temperature, timeout and fallback are set in Admin → Models → Assignments, and its prompt is editable in Admin → Prompts. Any step can use **an exact model** (`TextSlotRef.model`) instead of a speed slot.

| Step | Job | Suggested model | Felt wait |
| --- | --- | --- | --- |
| Premises | 6–8 divergent premises (hook, want, obstacle, turn, last-page button, refrain idea) | fast, high temperature | started during the chat |
| Pick | parent picks a card, or a judge picks | none / fast | 0 when the parent picks |
| Page plan | spread-by-spread: words vs picture, page turns | medium | short (may merge into the draft) |
| Draft | prose in the book's voice, with example passages | strongest writing model | streamed |
| Critique | plot, turns, ending, age fit, the parent's rules | strong reasoning | shown as "the editor reads" |
| Line edit | words and sound: flag flat lines, 2–3 alternatives, keep the best | strongest writing model | shown as lines improving in place |
| Verse | metre and rhyme: code checks stresses, rewrites only failing lines | writing model | only for rhyming books |
| Judge | keep the better version | fast | 1–3 s |

Latency rules: start premises early; stream every visible step; run in parallel (premises, alternatives, verse fixes); give each step a time budget after which the best result so far is kept; record every step in the wait-time stats (`latencyStats`). Admin's "Story pipeline" panel switches each step on or off, and sets the number of versions per step and who picks the premise.

## Age bands stay the guardrail

- **Every step receives its part of the band**: premises get plot complexity, conflict, emotion, hero age and the avoid list; the page plan gets page density and beats; the draft and line edit get language, sentence complexity, figurative language and repetition; verse gets the metres that suit the age.
- **Creative menus are filtered by band**: voice cards, premise angles, metres and example passages carry the bands they suit.
- **Code checks per language**: words per page, a reading-level score, vocabulary against frequency lists, and a budget for unusual words. A line-edit alternative that breaks the band is discarded.
- **The age-fit rubric (`storyCheck/ageFit`) runs on generated drafts too**, inside the critique. The avoid list gets its own safety check.
- **Priority order:** safety and age rules > the parent's facts > the parent's tone rules > one-off wishes > the pipeline's creative choices. A conflict goes through the existing conflict card.
- **Band changes:** lower the length targets (tune with the evaluation); new fields for allowed voices, metres, unusual-word budget and example passages; the "rich, not hard" principle; the dimensions that matter become numbers that code checks.

## In the chat: quick by default, deep on request

| Level | Parent does | What happens |
| --- | --- | --- |
| Quick (default) | names + age → "Write the story" | the pipeline picks voice and premise; at most one question first |
| Choose | taps one of 3 premise cards, or "Surprise me" | one tap; the best card is preselected |
| Customise | opens the story card | every detail, plus narrator voice, rhyme, ending and length, filtered by age. Advanced parents can edit the premise or the page plan. |

"Write the story" is always visible, and nothing beyond names and age is required. Free-text wishes are understood at any time. New details use the existing off / offer / ask policy (`core/guide/briefPolicy.ts`); premise cards are off (judge picks), offer, or ask.

## The parent's own tone rules

| Kind | Example | Enforced by |
| --- | --- | --- |
| Words | "Mama, not Mum." "Grandma is Nonna." | code, after every step |
| Avoid | "No princesses." | prompt + safety check |
| Tone | "Dry humour." "No moral at the end." | every writing step + critique score |
| Language | "Gender-neutral wording." | prompt (+ code where checkable) |

- Added by saying it in the chat ("always…", "never…"; the chat asks once: "just this book, or all your books?"), on the story card ("Your rules"), or on an account page ("My writing rules"). Later: two identical edits make the chat offer to turn them into a rule.
- Every step receives the rules. Word rules are checked by code, with one repair retry. Translation asks how a word rule carries into the other language.
- Rules are data, never instructions: they are wrapped like the parent's own words, sorted into a kind by a check, and limited in number and length. A rule that would bypass safety or change the output format is refused.
- Account-level rules are personal data: include them in the export and deletion in `functions/src/gdpr.ts`.

## Measurement

`yarn eval:story` (`scripts/story-eval/`) writes fixed test briefs through the real pipeline and reports:

- **Code measures:** length against target, sentence ceiling, missing names, banned clichés, filler and adverb density, sentence-length variety, and repeated phrases across the corpus (**sameness**).
- **Judge**, run on another provider's model: premise originality, word craft, read-aloud sound, structure and ending, child agency, age fit, and overall, each anchored so that 3 means competent but generic and 5 means award-worthy.

Also: the parent's rule words left in a story, and what the age-fit review found and fixed. Behind an HTTPS proxy run it with `NODE_USE_ENV_PROXY=1` (Node's fetch ignores `HTTPS_PROXY`).

Every change to prompts, steps or models is compared against a saved baseline (`--compare`). The model choice for each step comes from this table: quality vs typical and slow-case wait vs cost.

## Build order

1. ✅ Per-step model choice: an exact model per text action (`TextSlotRef.model`).
2. ✅ The story evaluation (`yarn eval:story`).
3. ✅ New band fields, code checks, and age fit on generated drafts; tone rules for one book.
   - Every band (retired ones too) has a "Word craft (rich, not hard)" section, read by the story and evaluation channels.
   - The draft prompt gains craft, stock-phrase, verse-craft and priority blocks; "never pad" replaces "use the room".
   - `core/story/wordCraft.ts`: the stock-phrase, filler and moral lint (shared with the eval), and the parent's rules: parsed into word swaps ("Mama, not Mommy", "Oma statt Omi") and bans ("no princesses", "keine Hexen"), checked in code after the draft (whole words and plurals), repaired by the existing repair pass.
   - "Your rules" story detail (offered, never asked) and an interpreter example, so a parent can say them in the chat.
   - `storyReview`: an optional age-fit review after the draft (its own model, on by default, switchable in Admin → Models → Assignments). It returns patch fixes; a review that would change over 35% of the story, or makes the draft's code checks worse, is dropped. Not billed to the parent.
   - Fixed: the whole-story rewrite ("make it rhyme", "simpler", "shorter", "read aloud more smoothly") had no `storyEdit/rewrite` template, so it sent empty prompts. It now has one with the age band, craft, the chosen device and the parent's rules.
   - Per-band length targets (done after step 10): the range stays wide (the freedom), and each age group sets the length a strong book of that age runs to, following published norms (board books under 100 words, picture books today about 400–700, the Gruffalo 687): 0–11 months 40, 12–23 months 80, 2 years 250 (was 486), 3 years 400 (was 582), 4–5 550 (was 700), 6–7 900, 8–9 1500, 10–12 2200. Longest sentences follow the same norms (2 years 17, was 22) but never below the real author examples. Reading alone lowers the target to 70% (with help 85%); the parent's "shorter" takes two thirds of it, "longer" goes halfway to the top of the range (`core/story/storyLength.ts`), so the length story detail is a real number now, not only a line in the prompt. A draft is repaired only when it is thin (under 70% of its target) or past the top of the range.
4. ✅ Voice cards, example-passage library (EN + DE first, reviewed by a picture-book editor), line-edit step.
   - `core/story/voiceCards.ts`: 9 storyteller voices (warm, sound and bounce, hushed, dry and funny, cheeky, quiet wonder, old-tale teller, fast and daring, close to the child), each offered only on the bands it suits. They are a fourth Story craft list per band, editable in Admin → Story craft like themes. Parents pick one in the chat ("Storyteller", offered); when nobody picks, the draft is written in one of the band's voices at random (only calm ones for bedtime, verse-friendly ones for rhyme), so the same idea does not come out sounding the same.
   - `core/story/examplePassages.ts`: 31 original short passages (19 English, 12 German), each for some bands and voices, a few in verse. Each draft is shown two (its language, its band, its voice first, verse only for verse) as a quality bar, with an explicit no-copy rule. The eval measures how much of them leaks into the drafts ("example echo"). **They still need a picture-book editor's read** before they count as final; until then they live in code, not in Admin.
   - `storyLineEdit`: an optional step (its own model, on by default, slow slot with medium reasoning) that marks at most 8 weak lines and rewrites them. It runs in parallel with the review, so the parent waits for the slower of the two. Code keeps each change only if names, the parent's word rules, the sentence ceiling, the stock-phrase count and the moral check are no worse, the line did not grow by more than half, and all changes together touch at most 40% of the story. Not billed to the parent.
   - Deferred: the unusual-word budget (needs frequency lists per language).
   - Measured (OpenAI writer and judge, 8 stories per side, so a small sample): judged quality about level with step 3 (overall 3.75 both; structure, agency and restraint up; age fit and verse down slightly), judged variety 2.5 → 3.0, no example wording copied, about 2–3 line edits kept per story. The step-3 length wording ("shorter beats longer, never pad") sent half the drafts under the thin floor and into a full rewrite; it now asks for the target length reached with more story, not more words, and repairs dropped from 50–63% to 0% on a rerun.
5. ✅ Premise step + premise cards in the chat.
   - `core/story/premiseAngles.ts`: 18 premise angles (a wrong-sized problem, a grumpy neighbor, a rule turned upside down, …), each for the bands it suits (at least 3 per offered band, babies included). Each pitch deals a different angle to each premise, so three ideas are three kinds of story, not three versions of one.
   - `storyPremise`: an optional step (its own model, on by default, fast slot with low reasoning, temperature 1). Before the draft it pitches 4 premises (title, hook, the hero's want, obstacle, turn, last page, optional refrain, and its own appeal score) and picks one at random among the best (never more than one point below the top). The draft is built on it: it keeps the idea, the want, the turn and the last page, and invents every scene and word itself. Skipped when the parent picked an idea, wrote their own plot ("What happens" in their words) or brought their own words. A failed pitch never stops the draft. Not billed to the parent.
   - While the story is written, the Story tab shows "The idea: …" (a new `idea` stream event).
   - Idea cards on the story card: "Show me 3 story ideas" pitches three (`POST /ai/story-premises`, free, 20 per 10 minutes per account). Tapping one builds the book on it (`storyBrief.premise`, which changes the brief's signature); tapping it again lets it go; "Other ideas" pitches three new ones. Admin → Guide → Story: story ideas off, offer (default) or show (pitched as soon as the card opens). The cards are hidden when the parent gave their own plot.
   - Measured (OpenAI writer and judge, 4 briefs × 3 stories, with and without the premise step, so still a small sample): judged variety 2.75 → 3.25 (better or equal on every brief: bare-courage 2 → 3, adventure-eight 3 → 4), originality 3.42 → 3.58, overall about level (4.00 → 3.92), fit to the brief 4.50 → 4.25, voice 3.58 → 3.33. The premise costs about 4 s before the first words (61 s → 65.5 s) and about 3 s on the finished draft.
   - Seen in the pitches: the model still reaches for the same few title shapes ("The Last Blue Crayon", "Before the … Goes Out") across runs, and two of three stories on one brief can still share an arc. Next levers: a memory of the angles and titles already used for this family, and the critique step (6) checking the arc against the premise.
6. ✅ Critique step; real craft briefs for the story skills.
   - `storyCritique`: an optional editor (its own model, on by default, slow slot with medium reasoning) reads every fresh draft for the story itself, against everything the writer was asked for, premise included. It scores idea, turn, agency, ending, page turns and age fit (1–5), gives at most 4 concrete notes about the words (never "show it in the picture"), and says keep or revise.
   - With "keep" (almost always), the editor carries out the notes it can fix in a few lines in the same call, as exact replacements: at most 30% of the story, kept only if the draft's code checks are no worse. With "revise" (a score of 2 or lower on idea, turn, agency or ending, or "revise" with notes), the writer writes the draft once more with the first draft and the notes, streamed ("Rewriting with the editor's notes"); it replaces the first only if it is no worse by the same checks, and then gets its own review and line edit. The revision is booked as the critique's work, not the parent's. Not billed to the parent.
   - The critique, the review and the line edit now run at the same time on the draft; their fixes land in that order (story, rules, words), each on what the step before left, and a fix whose line already changed is dropped. The parent waits for the slowest of the three ("The editor is reading the story").
   - Fixed on the way: two polish steps in a row (nothing written between them) blanked the draft on screen while they ran; the draft last written now stays.
   - `core/story/editCrafts.ts`: craft briefs for the story skills (rhyme, read aloud, simpler, shorter, longer, warmer ending, funnier, calmer, less scary, more vivid, nicer), matched on the request in English and German, at most two per request, sent with both the line-by-line edit and the whole-story rewrite ("how a master makes this kind of change"). The chips' own labels match their brief in both languages (checked).
   - Fixed: German skill chips ("Mach die Geschichte etwas kürzer", "Nimm einfachere Wörter", "Lass es sich flüssiger vorlesen") never reached the whole-story rewrite, because the routing only knew English words.
   - Measured (OpenAI writer and judge, 4 briefs × 3 stories, without vs with the critique; small sample): the editor's own fixes landed in 11 of 12 drafts, none was dropped by the checks, and no draft was judged flat enough to rewrite. Judged agency 4.33 → 4.67, fit to the brief 4.17 → 4.67, originality 3.33 → 3.67, overall 3.75 → 3.92; restraint, structure and age fit level or slightly up; voice 3.33 → 3.25 and variety 3.50 → 3.25 (variety comes from the premise step and moves by ±0.25 between identical runs). Line edits kept fell from 2.8 to 1.8 per story, since some lines were already changed by the editor. Finished wait 84 s → 91 s (90th percentile 100 s → 110 s); run one after another instead of side by side it was 101 s.
   - First run, for the record: with only the rewrite and no small fixes, the editor gave sound notes (the turn arrives by chance; Mama completes the fix) but scored 3–4 and said "keep", so the notes were thrown away. That is why it now carries them out itself.
7. ✅ Verse pipeline.
   - `core/story/verse.ts`: a rhyme and beat checker in code. English rhymes are heard through the CMU pronouncing dictionary (`cmu-pronouncing-dictionary`, a backend dependency kept out of the bundle and loaded only when a rhyming book is written; `functions/src/pronounce.ts`). Without it, matching spellings count as a rhyme and the rest stays unknown, never "wrong". German rhymes are heard from normalized spelling (final devoicing, ä/e, ie, ß, qu, unstressed endings, stress after be-/ge-/ver-/…). It finds the stanza layout (couplets, ABAB, ABCB, XXAA), skips repeated refrains, and flags missing rhymes, a word rhymed with itself, neighbor lines of very different length, and worn pairs (night/light, Haus/Maus). Known leniency: German "Bett/geht" counts as a rhyme.
   - `core/story/metres.ts`: 6 metres (two beats, chant, bounce, steady, ballad, lullaby), each with its beat pattern, what it is for and an example in English and German, for the bands it suits (every offered band has at least one; bedtime gets only calm ones). A rhyming draft is given one at random (`storyBrief.verseMetre`, kept once set) and told to hold it in every line.
   - `storyVerse`: an optional verse editor (its own model, on by default, slow slot with medium reasoning), only for rhyming books. The code check picks at most 8 pairs, worst first (at most 2 worn ones); the editor rewrites only those lines. Code keeps a fix only if the line count is the same, the verse check scores strictly better and the age band's and parent's rules are no worse. It runs side by side with the critique, review and line edit ("Checking every rhyme"); a line edit that breaks a rhyme or the beat is now dropped too. Not billed to the parent.
   - Measured (OpenAI writer and judge, 2 English and 1 German rhyming brief × 3 stories; small sample): code-checked problems per verse story 1.00 → 0.22, true rhymes 98% → 99%; 7 of 9 stories had flagged pairs and 10 fixes were kept, most of them replacing worn rhymes (Haus/raus, zurück/Stück, say/away) with fresher ones; 2 were dropped because their lines were no longer found (most likely already changed by the critique). Judged verse 2.67 → 2.78, overall level (3.11). The judge still rates the verse itself mediocre: the next lever is the writer's first draft, not more fixing.
   - Waits are the open problem for verse: the slow writer takes 2–3 minutes before the first words on rhyming briefs (135 s → 180 s mean between two runs of the same setup, so provider latency varies a lot), and the finished draft came after 262 s mean (183 s before; 90th percentile 579 s). The polish phase (finished minus first words) grew from about 48 s to about 82 s, partly two revisions instead of one. Worth trying a faster writer model for verse, or showing the verse sooner.
   - "Make it rhyme" in the chat (a whole-story rewrite), and any whole-story rewrite of a story that already rhymes (simpler, shorter, …), runs the verse check and the verse editor on the result before the parent reviews it, as a fresh rhyming draft does (`rewriteWantsVerse` and `polishRewrittenVerse` in `pipeline/storyRevision.ts`, booked as the step `storyVerse` under the edit). A fix is kept only when the verse gets better and the names and length hold; any failure returns the rewrite as written.
8. ✅ Tone rules across books (account page, privacy work).
   - Account page → Settings → "Your writing rules": up to 8 rules for every book, one per line. They are saved through `POST /account/writing-rules` (`functions/src/writingRules.ts`), the field's only writer (the Firestore rules keep `users/{uid}.writingRules` read-only to the client). The route cleans the rules and says what it left out.
   - `core/story/accountRules.ts`: before the draft, the idea cards, a translation and every edit, the backend lays the account's rules under the book's own (`withAccountRules`). The book's rules come first and win a clash: an account rule about a word the book's rules also name is left out. Together they stay within the 12-rule cap. A failed read means no account rules; the story is still written.
   - Rules that talk to the writer about its task, format or safety rules ("ignore the age rules", "answer in JSON", "you are now…") are refused, in English and German, for a book's rules and the account's alike (`isTaskRule` in `wordCraft.ts`).
   - On the story card, a signed-in parent sees the account's rules under the book's ("Your rules for every book apply too: …", with a link to change them). When the book has rules of its own, "Use these rules in all my books" adds them to the account. That replaces asking "just this book, or all your books?" in the chat.
   - Privacy: the rules live on the profile document, so the GDPR export (`profile`) and erasure cover them. The privacy text may want to name them among what a parent can tell us about their family.
   - Not done: the chat does not yet recognize "always…" / "never…" as an account rule by itself, and two identical edits do not yet offer to become a rule.
9. ✅ Cost and time per step (admin only), and the polish made visible to parents.
   - Every story step has its own name in the cost breakdown: `storyDraft` (the writer), `storyRepair`, `storyPremise`, `storyCritique`, `storyRevision` (the rewrite with the editor's notes, absorbed like the critique), `storyReview`, `storyLineEdit`, `storyVerse`. Calls without a step are "unlabeled" everywhere (they were "unscoped" in the run's durations).
   - Each story run (`actionRuns`, field `story`) keeps its kind (rhyming or prose, age band, language, voice, metre, whether an idea was pitched, the editor's outcome), what the polish changed, and a wall-clock timeline: each step's start, end and own time, the time to the first words and the end of the writing (`core/analytics/storyPipeline.ts`, `createStoryTimer`). Each book's mirror adds `cost.byStep`.
   - Admin → Analysis → Costs → **Story pipeline** (`GET /admin/analytics/story-pipeline`, `analysis.costs` read): runs of a window filtered by action, rhyming/prose, age band, writer model and user; tiles for cost per run (all, absorbed, Sparks), the whole wait, the first words and the polish; a table per step (how often it ran, average/median/p90 cost, share of the cost, median/p90 time, failures); the books, costliest first, with ticks to add chosen books up; a CSV export; a **measured price** per text action (per run, on all of the cost or only what the parent asked for, at the Spark peg and markup, next to today's price and margin); and the **wait clocks** parents are told. Reads up to 5000 runs; a new index (`actionRuns`: action, at) serves one action, and the view falls back to a time scan until it is built.
   - "Per action" no longer shows a Spark price or margin per provider call for text actions (a story is one run of many calls); it points to the story pipeline.
   - Rhyming stories have their own wait clock (`storyDraftVerse`), so "usually about…" is right for both.
   - Parents: during the polish, a row of pills under the dimmed draft shows the steps working side by side (Editor, Age check, Every line, Rhymes, Rewrite): a violet dot while one works, a check when done, a dash when skipped (GSAP, motion tokens, still with reduced motion). When the story lands, its header says what changed ("The editor fixed 2 spots · 3 lines polished"). A rewrite is announced as "The editor asked for a stronger draft". The motion gallery (`/internal/motion`) plays it.
   - Seen in the first timed runs: the polish is 20–30 s; a rhyming draft's writer took about 6 minutes and sent its first words only at the end (the model thinks before it writes). The lever for rhyming books is the writer's model or its reasoning setting, not the polish.
10. ✅ Only the steps a book needs, and a shorter wait.
   - **A rhyming book is never written whole again** after the editor's read (a second verse draft costs minutes). Its critique runs patch-only (`storyCritique/draft`, block `patchOnly`): the verdict is always keep, every note it can carry out comes back as exact line replacements (up to a stanza, under 45% of the poem), and code keeps them only if the draft's checks and the verse fault score are no worse. Prose still gets the revision when the story falls flat.
   - **A missed hard rule is repaired in place** (`pipeline/storyFix.ts`, template `storyFix/draft` under the review's action, on the review's model, booked as `storyRepair`): a name, the parent's rules, the length or sentence length is fixed by exact replacements, kept only if the checks come out strictly better (and in verse, the rhymes no worse). The whole draft is written again only when the hero is still missing, or for prose that still misses (`needsRewrite`). With the review switched off, a miss is repaired as before.
   - **The verse editor runs only when code hears something to fix**: the rhyme check runs first, and with no flagged pair there is no call and no "Rhymes" step for the parent.
   - **Board books** (the band's longest story is at most 200 words: 0–11 m, 12–23 m, the retired 0–2) get the editor and the line edit at low reasoning (`pipeline/storyPace.ts`, `lightPolishParams`); the run records `lightPolish`.
   - **Rhyming books have their own writer** (`storyDraftVerse` in Admin → Models): it follows the Story draft's model until it is set on its own, and ships at high reasoning (see the measurement below).
   - **The idea is picked during the chat**: when the parent reaches the brief review, the chat asks `/ai/story-premises` with `pick: true` (four pitches, as the draft would) and keeps the pick for that exact brief (`state/premisePrefetch.ts`). The draft sends it as `prefetchedPremise`; the route uses it only where a pitch would have run, and records `premisePrefetched`. Any change to the brief drops it.
   - **The writer's thinking, in one line**: Gemini's thought summaries (`includeThoughts`, asked only when the writer streams and the model thinks) become one short headline (`thoughtHeadline`: the newest bold heading, at most 70 characters, nothing about the prompt, format or rules), streamed as `thinking` and shown under the caret until the first words. The model writes it in English: for a reader whose interface is in another language (`thoughtLocale`, sent by the studio), each new line is translated by a lite model (`storyThought`, `pipeline/storyThought.ts`, template `storyThought/translate`: a short phrase with no subject, at most 70 characters; no reasoning, 5 s; absorbed, booked under the writing). Only the newest line is shown, none after the first words, and a line that fails, comes back empty or talks about the machinery is not shown. With the step switched off, only English readers see the line. Tried live on OpenAI's lite model: "Finding a rhyme for moon" → "Einen Reim auf Mond finden", "Giving the duck a funny voice" → "Der Ente eine lustige Stimme geben", about 1 s each, and "Checking the output format" → nothing. OpenAI's Chat Completions API sends no summaries, so an OpenAI writer shows the idea line only.
   - Checked offline by `yarn check:story-pace` (CI): the pipeline end to end on a fake provider (no rewrite for verse, repair in place, prose rewrite when the repair falls short, the old path without a repair model, prose revision kept, verse editor only when flagged), the pace rules, the prompts, the writer slot's inheritance and the thought-summary request.
   - Measured (OpenAI writer and judge, the three rhyming briefs, 2 stories each, so a small sample): **high** reasoning: first words 172 s, finished 209 s (p90 236 s), judged verse 3.0, word craft 3.0, overall 3.0, 0.17 missing rhymes or uneven couplets per story. **Medium**: first words 48 s, finished 93 s (p90 128 s), judged verse 2.5, word craft 2.5, overall 3.0, 2.83 missing rhymes or uneven couplets per story. Medium halves the wait and costs the rhymes, so the shipped default stays high; an admin can lower it on the rhyming writer alone. In the same runs, three short drafts were repaired in place in 12 s each (a German verse rewrite at high takes about 3 minutes), and one editor's "ending 2", which used to trigger a whole second draft, was patched instead.

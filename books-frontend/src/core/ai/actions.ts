/**
 * The registry of LLM actions the app performs. This is the single, extensible
 * list that drives the admin model-config UI, the action→model resolver, and
 * cost attribution. Adding a new action = add one entry here (+ a default
 * binding in `createDefaultModelConfig`) and it flows everywhere.
 */
import type { Modality } from "../config/options";

export type TextActionId =
  | "storyDraft" // generateStoryDraft — write the story (guided / co-write modes)
  | "storyThought" // translateThought — the writer's thinking line in the reader's language
  | "storyDraftVerse" // generateStoryDraft — write a rhyming story (its own model and reasoning: verse is where the wait is)
  | "storyEdit" // reviseStory — surgical author-requested manuscript changes
  | "storyCheck" // checkStoryFit — advisory age-fit read of the author's own text
  | "storyPremise" // generateStoryPremises — pitches story ideas, for the chat's idea cards and for the draft
  | "storyLineEdit" // proposeLineEdits — rewrites the weakest lines of a generated draft
  | "storyVerse" // proposeVerseFixes — rewrites the rhyme pairs of a rhyming draft that code flagged
  | "storyCritique" // critiqueStoryDraft — an editor reads a generated draft for the story itself, and may ask for one revision
  | "storyReview" // reviewStoryDraft — fixes a generated draft's breaches of the age band and the parent's rules
  | "storyAnalysis" // analyzeStory — extract anchors from the story
  | "anchorDescription" // generateAnchorDescription — suggest one anchor's look
  | "screenplay" // generateScreenplay — page-by-page plan + covers
  | "localize" // locateSubject(s) — vision call placing subjects on a page
  | "bindingPass" // bindDepictedSubjects — vision call binding anchors to regions in a freshly rendered page
  | "editIntent" // resolveEditIntent — classify user edits into structured operations
  | "guideInterpret" // interpretGuideTurn — turn a reader's message into a slot patch
  | "guideSpeak" // speakGuideLine — write a configured guide line in the chat language
  | "guideCompose" // composeGuideMessage — one chat message in the persona, from the turn's beats
  | "guideAnswer" // answerGuideQuestion — answer a how-to question from the help articles and the book
  | "guideExtractCast" // extractManuscriptCast — names and ages from a pasted manuscript, no rewrite
  | "guideReadOpening" // readOpeningText — is a first long message the finished story or a request for one
  | "pageScene" // suggestPageScene — a short description of what happens on one page, from its words
  | "extractArtStyle" // extractArtStyleFromImages — vision call: style-only prompt from character artwork
  | "extractArtLook" // extractArtLookFromImages — vision call: who is in the uploaded character artwork
  | "releaseNotes" // summarizeRelease — turn a deploy's code diff into plain-language release notes
  | "logAnalysis" // analyzeDiagnosticLogs — root-cause analysis over filtered diagnostic logs
  | "bookTranslate" // translateBookLines — a book's other languages, line by line, from its lead
  | "bookStyle" // readStoryStyle — does a parent's own story rhyme, and its tone (for translating it)
  | "bookScope" // askChangeScope — does an edit in one language change what happens, so the others follow
  | "bookBackTranslate" // backTranslateLines — "What it says": a language the parent may not read, in theirs
  | "marketingTranslate"; // translateCustomerStory — a customer quote into a site language (landing page)

export type ImageActionId =
  | "anchorImage" // renderAnchor — anchor reference sheet
  | "pageIllustration" // runIllustration — a page/spread illustration
  | "coverIllustration" // cover illustration
  | "portrait"; // renderPortrait — one Chat studio portrait of a cast member in the saved style

export interface ActionInfo<Id extends string> {
  id: Id;
  label: string;
  modality: Modality;
  help: string;
}

export const TEXT_ACTIONS: ActionInfo<TextActionId>[] = [
  { id: "storyDraft", label: "Story draft", modality: "text", help: "Writes the story — either from a name + theme (guided) or from the real cast, occasion and place (co-write)." },
  { id: "storyDraftVerse", label: "Story draft (rhyming books)", modality: "text", help: "Writes rhyming stories. Verse is where the wait is: a strong model thinking at high reasoning can take minutes before the first line appears, while prose takes about one. Until it is set here it uses the Story draft's model. Compare quality and wait in Analysis → Costs → Story pipeline (filter: rhyming) before lowering the reasoning; the verse check and the verse editor still fix rhymes after it." },
  { id: "storyThought", label: "Writer's thinking line (translation)", modality: "text", help: "While the writer thinks before its first words (minutes, for a rhyming book), the parent sees one short line about what it is working on, from the model's own summary of its thinking (Gemini writers only). The model writes it in English; for readers in another language, this translates each line, a handful per story. A short, faithful job: a lite model with no reasoning. A line that fails or is late is not shown. Not billed to the parent. Optional: switch it off to show the line to English readers only." },
  { id: "storyEdit", label: "Story refinement", modality: "text", help: "Makes a precise requested change while preserving the rest of the manuscript and its voice." },
  { id: "storyPremise", label: "Story ideas (premises)", modality: "text", help: "Pitches a few different story ideas before a word is written, each from a different angle dealt by code, so two books from the same brief do not tell the same story. Shown as idea cards in the chat; when the parent picks none (and did not tell us the plot), the draft pitches four and builds on one of the best. While the parent reviews the brief in the chat, the idea is pitched and picked in the background, so the writer starts at once when they say go; otherwise it runs before the draft and adds its time to the wait for the first words. A fast model with low reasoning is right here. Optional: switch it off and the writer invents the idea itself." },
  { id: "storyCritique", label: "Story critique (generated drafts)", modality: "text", help: "An editor reads every freshly written draft for the story itself: a fresh idea, a real turn, a hero who makes it happen, an ending that lands, page turns, age fit. When the story falls flat, the writer writes the draft once more with the editor's notes (on the story draft's model), and the new draft is kept only if it breaks no rule the first one kept. The read adds its time after the draft (\"The editor is reading the story\"); a revision adds a whole draft more. A rhyming book is never revised (a second verse draft costs minutes): its editor carries out the notes as line fixes, kept only if the rhymes and the beat are no worse. Board books (at most 200 words) are read at low reasoning. Strong reasoning matters here, not speed. Optional: switch it off to return drafts as written." },
  { id: "storyVerse", label: "Verse editor (rhyming drafts)", modality: "text", help: "Rhyming drafts only. Code checks every rhyme pair by the book language's own rules (English from a pronouncing dictionary, every other language from its spelling, core/languages), whether paired lines carry the same weight aloud, and worn rhymes; when something fails, the verse editor rewrites only those pairs, and code keeps a fix only if the verse comes out better and every other rule holds. A draft that passes costs no call and shows no step to the parent. Runs at the same time as the other polish steps. It also runs after a whole-story rewrite in the chat that asks for rhyme (\"make it rhyme\") or keeps a rhyming story rhyming (simpler, shorter, …), booked under that edit. Rhyme is hard: the strongest writing model, medium reasoning. Optional: switch it off to return rhyming drafts as written." },
  { id: "storyLineEdit", label: "Line edit (generated drafts)", modality: "text", help: "Marks the weakest lines of every freshly written draft (flat verbs, named feelings, stock phrases, lines that trip aloud) and rewrites only those; code keeps a change only if the story still keeps every rule. Runs at the same time as the review, so the parent waits for the slower of the two (\"Polishing every line\"). Word quality lives here: the strongest writing model, medium reasoning (low for board books of at most 200 words). Optional: switch it off to save the wait." },
  { id: "storyReview", label: "Story review (generated drafts)", modality: "text", help: "Reads every freshly written draft before the family sees it and fixes, line by line, only what breaks the age band, its never-include list, the parent's leave-outs and house rules, or spells out a moral. Adds a few seconds after the draft; the parent watches it as \"Checking every line is right for this age\". It also repairs a fresh draft that missed a hard rule (a name, the parent's rules, the length, sentence length) by fixing only those lines, in seconds, instead of writing the whole draft again; the whole draft is written again only for a missing hero, or for prose that still misses. A fast model with low reasoning is right here. Optional: switch it off to return drafts unreviewed (a miss is then repaired by writing the draft again)." },
  { id: "storyCheck", label: "Story age-fit check", modality: "text", help: "Advisory read of a story the author wrote themselves: does it suit the age band they picked?" },
  { id: "storyAnalysis", label: "Story analysis", modality: "text", help: "Extracts only the characters, places and objects that must stay visually consistent." },
  { id: "anchorDescription", label: "Anchor description", modality: "text", help: "Suggests a single character/place/object's visual description." },
  { id: "screenplay", label: "Screenplay", modality: "text", help: "Turns the story into a page-by-page plan with covers." },
  { id: "localize", label: "Subject localization (vision)", modality: "text", help: "Finds where a subject sits inside a rendered page (used for in-place edits)." },
  { id: "bindingPass", label: "Anchor binding (vision)", modality: "text", help: "After a page is rendered, binds each anchor to its region in the image (records what's depicted where)." },
  { id: "editIntent", label: "Edit intent resolution", modality: "text", help: "Classifies a user's free-text illustration edit into structured remove/replace/refresh operations over known anchors." },
  { id: "guideInterpret", label: "Guide turn interpretation", modality: "text", help: "Reads what the reader typed in the Chat studio and turns it into facts about the book (names, ages, theme, reading age…), the skills to run (rename, redraw, add a person…) and the message's language. Runs on every message and decides what changes, so accuracy matters: keep it on a strong fast model with low reasoning." },
  { id: "guideSpeak", label: "Guide speech (legacy)", modality: "text", help: "Writes a configured guide line in the chat language, and the next question after a turn. Used only when the persona composer is turned off." },
  { id: "guideCompose", label: "Guide persona composer", modality: "text", help: "Writes each chat message in the guide's persona and the reader's language, from what the app decided to say. Code checks every message (names, numbers, length, casual address) and falls back to the configured wording, so a lite model with no reasoning is right here. Latency is felt on every turn." },
  { id: "guideAnswer", label: "Guide help answers", modality: "text", help: "Answers how-to questions (\"What are Sparks?\", \"Why can't I draw the pages yet?\") from the help articles and the book's current state, in the language of the question. Never states prices; those come from the app." },
  { id: "guideExtractCast", label: "Own-words cast extraction", modality: "text", help: "Reads a manuscript the reader typed or pasted and returns the named people and their stated ages, without rewriting the story." },
  { id: "guideReadOpening", label: "Story or idea (LLM fallback)", modality: "text", help: "The LLM that answers \"Story or idea\" when the decision model is off, unavailable, fails or is unsure. Reads the parent's first longer message and decides whether it is the finished story (kept word for word) or a description of the story they want written, in any language. Unsure or failed readings are asked about, so a lite model with no reasoning is right here. The parent waits on it once per book." },
  { id: "pageScene", label: "Page description", modality: "text", help: "Suggests or tidies what happens on one page from its words and the pages around it. Free for the reader, so it should be a fast, inexpensive model. It never writes a style: the look belongs to the book." },
  { id: "extractArtStyle", label: "Art-style extraction (vision)", modality: "text", help: "Reads uploaded character artwork and writes a style-only prompt (no characters, clothes or scenes) for the rest of the book." },
  { id: "extractArtLook", label: "Character-look extraction (vision)", modality: "text", help: "Reads uploaded character artwork and writes who is in the drawing (species, body, clothes actually shown) so later steps do not invent a different character." },
  { id: "releaseNotes", label: "Release notes (CI/CD)", modality: "text", help: "Reads the code diff between the last shipped commit and the new one, and writes what changed in plain language for the sales/marketing team. Runs once per deploy, not per user — pick a model with a large context window." },
  { id: "logAnalysis", label: "Log & incident analysis (Admin)", modality: "text", help: "Reads a filtered slice of frontend/backend diagnostic logs and user session context to explain root causes, suspected files, user impact, and recommended fixes." },
  { id: "bookTranslate", label: "Book translation (other languages)", modality: "text", help: "Writes a book's other languages (up to two) from its lead language: line by line, page by page once the pages exist, every language at the same time, so two or three languages take about as long as one. Keeps the style (verse, rhyme, refrains, sound words, voice, tone) and never changes what a page shows. Each language is then checked in parallel: its rhymes (the verse editor fixes flagged lines on the Verse editor's model), the age group's sentence length, and that everyone in the pictures is named. Writing quality matters: a strong model, medium reasoning." },
  { id: "bookStyle", label: "Style read (own words, for translation)", modality: "text", help: "Only for a story the parent wrote themselves, before it is translated: code reads the verse, refrains and sound words; this short call says whether it rhymes when the language's own check cannot tell, and its tone. Read once and kept until the words change. A lite model with no reasoning. Optional: switched off, an undecided story is translated as not rhyming and with no tone given." },
  { id: "bookScope", label: "Edit scope (several languages)", modality: "text", help: "Books in several languages only. When a parent swaps a word or two on a page (no name or number), this answers one question in about a second: does it change what happens or what is shown? Yes: the page is rewritten in the other languages. No: the edit stays in that language. Spelling fixes and bigger changes are decided by code and never ask. A lite model with no reasoning. Optional: switched off, every such edit is carried to the other languages." },
  { id: "bookBackTranslate", label: "What it says (back-translation)", modality: "text", help: "On request only, one tap per language: what each line of a book language the parent may not read says, in the parent's own language, under the line. Kept until the line changes, so it costs nothing unless used. A fast model with no reasoning." },
  { id: "marketingTranslate", label: "Customer-story translation (landing page)", modality: "text", help: "Translates a customer's quote and detail line from the language it was written in into each site language, once per story and language (the result is cached in Firestore). Short texts, run in the background: a fast, inexpensive model with no reasoning is right. The original wording is always shown next to the translation." },
];

export const IMAGE_ACTIONS: ActionInfo<ImageActionId>[] = [
  { id: "anchorImage", label: "Anchor reference images", modality: "image", help: "Reference sheets for characters/places/objects." },
  { id: "pageIllustration", label: "Page illustrations", modality: "image", help: "The illustration for each page or spread." },
  { id: "coverIllustration", label: "Cover illustrations", modality: "image", help: "Front/back cover artwork." },
  { id: "portrait", label: "Portraits (Chat studio)", modality: "image", help: "One picture of a person in the saved style, from a photo, a drawing, a description or the name alone. Quoted and charged only in the scoped portrait batch that names that person." },
];

export const ALL_TEXT_ACTION_IDS = TEXT_ACTIONS.map((a) => a.id);

/**
 * Steps an admin may switch off: quality passes the pipeline works without.
 * Every other text action is the work itself and always runs.
 */
export const OPTIONAL_TEXT_ACTIONS: readonly TextActionId[] = ["storyPremise", "storyCritique", "storyReview", "storyLineEdit", "storyVerse", "storyThought", "bookStyle", "bookScope"];
export const ALL_IMAGE_ACTION_IDS = IMAGE_ACTIONS.map((a) => a.id);

/**
 * Actions answered by a decision model (`core/ai/decision.ts`): a typed question
 * with calibrated probabilities instead of generated text. Each one names the
 * text action that answers it when the decision model is off, unavailable,
 * fails or is not sure enough: that text action's own binding is the fallback LLM.
 */
export type DecisionActionId =
  | "guideReadOpening"; // readOpeningText — is a first long message the finished story or a request for one

export interface DecisionActionInfo {
  id: DecisionActionId;
  label: string;
  help: string;
  /** The text action that answers when the decision model can't. */
  fallback: TextActionId;
}

export const DECISION_ACTIONS: DecisionActionInfo[] = [
  {
    id: "guideReadOpening",
    label: "Story or idea",
    help: "Decides whether the parent's first longer message is the finished story (kept word for word) or a description of the story they want written, in any language. A choice between story, request and unclear; below the confidence threshold the LLM reads it instead, and whatever stays unsure is asked about.",
    fallback: "guideReadOpening",
  },
];

export const ALL_DECISION_ACTION_IDS = DECISION_ACTIONS.map((a) => a.id);

export function decisionActionInfo(id: DecisionActionId): DecisionActionInfo {
  return DECISION_ACTIONS.find((a) => a.id === id)!;
}

export function isImageAction(action: string): action is ImageActionId {
  return (ALL_IMAGE_ACTION_IDS as string[]).includes(action);
}

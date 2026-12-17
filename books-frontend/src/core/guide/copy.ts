/**
 * The Chat's configured wording.
 *
 * Two kinds of text live here and are treated differently:
 *
 *   - **Lines** are what the guide says. The configured sentence is the meaning;
 *     in a chat language other than the configured one the model phrases it
 *     (`guideSpeak`), keeping names exactly as typed.
 *   - **Labels** are trusted controls. They never depend on model output; an
 *     admin override applies to the configured language and every other
 *     language reads the application's localization catalog.
 *
 * `{names}`, `{n}`, `{sparks}`, `{price}`, `{count}`, `{shape}`, `{min}`,
 * `{language}` and `{what}` are the only placeholders, filled by
 * {@link fillGuideCopy}.
 */
import { z } from "zod";

export const GUIDE_LINE_KEYS = [
  "sparksNotice",
  "opening",
  "broadQuestion",
  "drawThem",
  "storyStarting",
  "storyReady",
  "storyFailed",
  "storyFailedAgain",
  "storyStopped",
  "storyRewriting",
  "firstPortrait",
  "portraitsReady",
  "portraitsAllReady",
  "portraitsFailed",
  "portraitOutpaced",
  "lookReady",
  "languageNote",
  "readingAgeNote",
  "missingNames",
  "missingAges",
  "missingAgesMany",
  "missingAgesWhy",
  "missingAgesWhyMany",
  "heardStory",
  "turnUnread",
  "turnUnreadKept",
  "turnUnreadLong",
  "peopleAdded",
  "peopleAddedStory",
  "peopleAddedAge",
  "storyAddingPeople",
  "peopleNotOnPages",
  "storyHasPeople",
  "storyPeopleFailed",
  "storyPeopleMissing",
  "confirmPeople",
  "lookPending",
  "lookPlaced",
  "lookPendingAsk",
  "missingKind",
  "kindSet",
  "relationSet",
  "askLookAlike",
  "hardcoverSpread",
  "hardcoverShort",
  "fitAutoPages",
  "fitAutoSmaller",
  "fitAutoMorePages",
  "fitPagesShrunk",
  "ownWordsOpen",
  "askStoryDone",
  "storyHandedOver",
  "pagesStarted",
  "pagesDone",
  "pagesPlanned",
  "coversStarted",
  "askPagesLater",
  "welcomeBack",
  "whichName",
  "castFix",
  "pageAttention",
  "coverAttention",
  "pageKeepFailed",
  "pageFileMissing",
  "printReady",
  "accountFirst",
  "topUp",
  "awayStory",
  "awayPortraits",
  "awayPages",
  "redrawReady",
  "redrawStarting",
  "redrawNeedSparks",
  "pictureBack",
  "noEarlierPicture",
  "reply",
  "keptStory",
  "manuscriptAsk",
  "askPersonDetail",
  "personAdded",
  "personRemoved",
  "personRenamed",
  "done",
  "confirmAsk",
  "confirmCancelled",
  "confirmExpired",
  "blocked",
  "lockedBlocked",
  "styleLockedBlocked",
  "storyLockedBlocked",
  "styleIsBookWide",
  "styleKeptForBook",
  "askNewPageScene",
  "quoteReady",
  "sparksOffer",
  "notUnderstood",
  "tooMany",
  "answerFallback",
  "storyRevising",
  "storyRevisingLong",
  "languageRevising",
  "languageRevised",
  "languageReviseFailed",
  "languageWriteFailed",
  "languagesFollowed",
  "languagesExplained",
  "revisionReady",
  "revisionKept",
  "revisionDiscarded",
  "revisionFailed",
  "revisionOutside",
  "markedScope",
  "markStale",
  "revisionStillOpen",
  "storyChangeQueued",
  "formatChangedAtCheckout",
  "storyRedraft",
  "styleChanged",
  "undone",
  "nothingToUndo",
  "redone",
  "nothingToRedo",
  "undoConflict",
  "redoBlocked",
  "noSuchPage",
  "pageColorContrast",
  "pagesSkipped",
  "askWhichPage",
  "askWhichPageOf",
  "personNotInBook",
  "personNotOnPage",
  "leftAsIs",
  "openedView",
  "removeMentionsAsk",
  "cannotDoThat",
  "photoDeleted",
  "skipped",
  "askWhichStyle",
  "storyFit",
  "askName",
  "askNewName",
  "askWhatChange",
  "askText",
  "alreadyThat",
  "ageSet",
  "ageSetStory",
  "lookNoted",
  "placeExcluded",
  "castConfirmed",
  "languageTranslating",
  "languageTranslated",
  "languageRestored",
  "languageTranslateFailed",
  "askWhich",
  "briefOffer",
  "briefAsk",
  "briefMore",
  "ideaNotKept",
  "briefRewriteOffer",
  "askLook",
  "askBookSetup",
  "askFormat",
  "askLayout",
  "askCoverWords",
  "askPictureNotes",
  "pictureNotesSaved",
  "askCoverWordsOwn",
  "askCoverWordsFound",
  "coverWordsSet",
  "askDrawBook",
  "askDrawingOwner",
  "readFailed",
  "readFailedAgain",
  "planFailed",
  "planFailedAgain",
  "askBookUpdate",
  "askBookFinish",
  "bookUnfinished",
  "askBookPrepFix",
  "askPrintFix",
  "askPersonLook",
  "lookChoose",
  "lookPhotoAdded",
  "lookDrawingAdded",
  "lookDrawingStyle",
  "lookFromStory",
  "looksFromStory",
  "lookOnPlate",
  "portraitsStarting",
  "portraitsNeedSparks",
  "portraitsPriceChanged",
  "portraitsNotStarted",
  "portraitsRestyle",
  "portraitsStale",
  "oldLookKept",
  "readingAgeAsk",
  "readingAgeAskMonths",
  "readingAgeKept",
  "readingAgeChanged",
  "readingAgeAskOwn",
  "readingAgeAskOwnEarly",
  "readingAgeAskOwnFromAge",
  "readingAgeAskOwnDiffer",
  "readingAgeSkipOwn",
  "readingAgeKeptOwn",
  "readingAgeSetOwn",
  "castAgesAsk",
  "castAgesAskMany",
  "agesSet",
] as const;

export const GUIDE_LABEL_KEYS = [
  "guideMe",
  "ownWords",
  "foundCast",
  "foundPlaces",
  "editPeople",
  "drawPortraits",
  "drawBook",
  "createIllustratedBook",
  "tryStoryAgain",
  "redrawPage",
  "redrawTarget",
  "orderBook",
  "createAccount",
  "buyPack",
  "seeAll",
  "skip",
  "tryAgain",
  "deletePhoto",
  "useMyStory",
  "useAsIdea",
  "reviewPeople",
  "confirmYes",
  "cancel",
  "undoBoth",
  "undoOnlyThis",
  "rewriteWithout",
  "keepStoryAsIs",
  "showMe",
  "tryThis",
  "writeStory",
  "lookAlikeYes",
  "lookAlikeNo",
  "coverLooksGood",
  "storyIsReady",
  "keepPictureNotes",
] as const;

export type GuideLineKey = (typeof GUIDE_LINE_KEYS)[number];
export type GuideLabelKey = (typeof GUIDE_LABEL_KEYS)[number];
export type GuideCopyKey = GuideLineKey | GuideLabelKey;

export const DEFAULT_GUIDE_COPY: Record<GuideCopyKey, string> = {
  sparksNotice: "Image generation uses Sparks. You'll see the exact price before anything is drawn.",
  opening: "Hi! Let's make a storybook together. Should I help you write the story, or did you already write one?",
  broadQuestion: "Who should be in the story, and what should happen?",
  drawThem: "Next, I'll draw {names} in this look. Tap the button when you're ready.",
  storyStarting: "That's everything I need—I'm drafting the story now.",
  storyReady: "Your story is ready. Have a read.",
  storyFailed: "The draft didn't come through. The page is as it was.",
  storyStopped: "Stopped. The page is as it was. Tell me what you'd like instead and I'll write it again.",
  storyRewriting: "Something about the story changed while I was writing, so I'm starting it again with that in.",
  storyFailedAgain:
    "Still no draft, sorry. Writing seems busy on my side right now. The page is as it was; give it a moment and try again.",
  firstPortrait: "{names}'s portrait is ready.",
  portraitsReady: "The portraits of {names} are ready.",
  portraitsAllReady: "Everyone's portraits are ready.",
  portraitsFailed: "{names} didn't come out this time.",
  portraitOutpaced:
    "{names}'s portrait finished after their look had changed, so I left it out: it showed the old look.",
  lookReady: "This drawing now sets the look of the whole book.",
  languageNote: "I'll write the story in {language}.",
  readingAgeNote: "{names} is {n}, so I'll pitch the words at that age.",
  missingNames: "Who should be in the story?",
  missingAges: "How old is {names}?",
  missingAgesMany: "How old are {names}?",
  missingAgesWhy: "How old is {names}? Ages help me draw them right and pick the reading level.",
  missingAgesWhyMany:
    "How old are {names}? Ages help me draw everyone right and pick the reading level. For grown-ups, a rough age like \"mid-30s\" or \"around 55\" is fine.",
  heardStory: "Got it, I've noted your story.",
  turnUnread: "Sorry, I couldn't read that just now. Could you say it again?",
  turnUnreadKept: "I couldn't read all of that just now, but I've kept your words.",
  turnUnreadLong:
    "That was a lot in one message and I couldn't read it all just now. Could you send it in smaller parts, one change at a time?",
  peopleAdded: "I've added {names} to your book.",
  peopleAddedStory: "I've added {names} to your book and I'm working them into the story.",
  peopleAddedAge: "I've added {names} to your book. Once I know how old they are, I'll work them into the story.",
  storyAddingPeople: "I'm working {names} into the story.",
  peopleNotOnPages: "{names} are in your book, but the story doesn't mention them, so they won't be on any page.",
  storyHasPeople: "Your story now includes {names}.",
  storyPeopleFailed: "I couldn't work {names} into the story just now. Tell me when you'd like me to try again.",
  storyPeopleMissing: "{names} still aren't in the story. Tell me where they should come in.",
  confirmPeople: "Is the book about {names}? Say yes, or tell me who it's about.",
  lookPending: "Noted: {what}. I'll add it as soon as I know who it is.",
  lookPlaced: "Added to {names}: {what}.",
  lookPendingAsk: "You mentioned {what}. Who is that? Just tell me their name.",
  missingKind: "What kind of {what} is {names}?",
  kindSet: "Got it—{names} is {what}.",
  relationSet: "Got it—{what}",
  askLookAlike: "Are {names} identical twins? Identical twins are drawn with the same face.",
  hardcoverSpread: "I'll spread it over {count} pages, so a hardcover is possible.",
  fitAutoPages:
    "Your story has a lot of words, so I'm giving it a few more pages. That way every word fits at an easy-to-read size.",
  fitAutoSmaller:
    "A few sentences are long, so I'm setting the text a little smaller. It's still easy to read, and every word fits.",
  fitAutoMorePages:
    "Some pages turned out fuller than I planned, so I'm adding a page or two. You can keep going while I plan them again.",
  fitPagesShrunk:
    "The words on {what} were a little too long for their space, so I set them a touch smaller. Every word fits now.",
  hardcoverShort:
    "Your story is a little short for a hardcover, which needs a few more pages. Should I spread it over more pages? Then you can order it as a hardcover, and every page gets more room for big, easy-to-read text. Or I keep it short, with fewer pages to draw, and it prints as a softcover. You pick the cover itself when you order.",
  ownWordsOpen: "Write or paste your story on the page. Take your time, and tap My story is ready when it's done.",
  askStoryDone: "Tap My story is ready when it's done, and I'll take it from there.",
  storyHandedOver: "Thanks! I'm reading it now.",
  pagesStarted: "I'm drawing your book now. It usually takes {what}. I'll email you when it's done.",
  pagesPlanned: "The pages are planned: {count} pages.",
  askPagesLater: "Your cover is ready. The pages are next, whenever you are.",
  coversStarted:
    "I'm drawing the cover now. The {count} pages keep their price of {sparks} Sparks until {what}: draw them whenever you're ready.",
  pagesDone: "Every page is drawn. Flip through it: if a picture looks wrong, click it and tell me what's wrong.",
  welcomeBack: "Welcome back.",
  whichName: "Which one should change?",
  castFix: "A couple of names need a quick look before I draw anyone.",
  pageAttention: "Page {n} needs another go.",
  coverAttention: "The cover needs another go.",
  pageKeepFailed:
    "I couldn't change just that on page {n} without touching the rest, so I left the page as it was. I can draw it again from scratch instead.",
  pageFileMissing:
    "The saved picture for page {n} is missing, so I couldn't change it. I can draw the page again from scratch instead.",
  printReady: "When every page looks right, you can order it.",
  accountFirst: "Create an account first so this book is saved to you. You'll come straight back here.",
  topUp: "That needs a few more Sparks than you have.",
  awayStory: "Your story is ready.",
  awayPortraits: "While you were away, I finished drawing {names}.",
  awayPages: "{count} pages need attention.",
  redrawReady: "Got it. Tap redraw when you're ready.",
  redrawStarting: "Redrawing {names} now. The earlier picture stays, so you can go back to it.",
  redrawNeedSparks: "Redrawing {names} needs more Sparks than you have right now. Get more, then tap the button below.",
  pictureBack: "Okay, {names} is back to the earlier picture.",
  noEarlierPicture: "There's no earlier picture to go back to.",
  reply: "Okay.",
  keptStory: "I'll use this as your story.",
  manuscriptAsk: "Is this the finished story, or the idea for one?",
  askPersonDetail: "Anything I should know about {names}—who they are in the story? You can skip this.",
  personAdded: "{names} is in the book now.",
  personRemoved: "{names} is out of the book.",
  personRenamed: "Done—it's {names} now.",
  done: "Done.",
  confirmAsk: "Before I do that, here's what changes. Should I go ahead?",
  confirmCancelled: "Okay, I left everything as it is.",
  confirmExpired: "That's changed since you asked, so I didn't do it. Ask again if you still want it.",
  blocked: "That needs something first: {what}",
  lockedBlocked:
    "The pages are already drawn, so the people, the story and the look are fixed now. To change a picture, select its page (or name it) and tell me what should look different.",
  styleLockedBlocked:
    "The pages are already drawn in this look, so it stays the same for the whole book. To change a page, select it (or name it) and tell me what should look different there.",
  storyLockedBlocked:
    "The pages are already drawn from this story, so I can't rewrite it as a whole now. Name a page and tell me what should change on it: its words, what happens there, or its picture.",
  styleIsBookWide:
    "The whole book keeps one look, so a single page can't have its own. Tell me what happens on the page and I'll draw it in the book's look.",
  styleKeptForBook: "The book's look stays the same on every page, so I left the style part out and kept the rest.",
  askNewPageScene: "What happens on this page, what should it say, or should it stay blank?",
  quoteReady: "Ready when you are—tap the button to start.",
  sparksOffer: "Here's where you can get more Sparks.",
  notUnderstood: "I didn't quite catch that. Could you say it another way?",
  tooMany: "I took care of the first {count}. Send me the rest one at a time.",
  answerFallback: "I'm not sure about that one. Could you ask it another way?",
  storyRevising: "I'm reworking the story. You'll get to keep or drop each change.",
  storyRevisingLong:
    "That's a long request, so I'm working from the first part of it. If something is missing afterwards, send it as its own message. You'll get to keep or drop each change.",
  languageRevising: "I'm changing the {language} only. The other languages stay as they are.",
  languageRevised: "Done. I changed the {language} on {what}; the other languages are as they were.",
  languageReviseFailed: "I couldn't change the {language}, and the book is untouched. Try asking a different way.",
  languageWriteFailed:
    "Writing the {language} didn't work this time, so its words aren't in the book yet. You can try again: choose “Write it again” in the {language} menu on the Story tab.",
  languagesFollowed: "I updated the other languages to match.",
  languagesExplained:
    "Your book is in {language} and {what} now. {language} leads: what you change there carries over to the others. On the pages, the softer words are the other languages.",
  revisionReady: "The changes are marked in the story. Keep the ones you like and drop the rest.",
  revisionKept: "Done. The story has the changes you kept.",
  revisionDiscarded: "Okay, the story stays as it was.",
  revisionFailed: "I couldn't prepare those changes, and the story is untouched. Try asking a different way, or say what to add and where.",
  revisionOutside: "That needs text outside the part you marked, so I left the story as it is. Clear the mark, or ask for something inside it.",
  markedScope: "You've marked part of the story, so I only change that part. Clear the mark to change the rest.",
  markStale: "The part you marked has changed since, so I left the story alone. Mark it again and tell me once more.",
  revisionStillOpen:
    "The last changes are still waiting for you in the story. Keep or drop them first, then tell me this again.",
  formatChangedAtCheckout: "Your book is set to {what} now, as you picked at checkout. Change it back there anytime.",
  storyChangeQueued: "Got it. I'll make that change as soon as the draft is ready, and show it to you to keep or drop.",
  storyRedraft: "Writing a fresh draft now.",
  styleChanged: "The book now uses the {what} look.",
  undone: "Undone.",
  nothingToUndo: "There's nothing to undo right now.",
  redone: "Back in place.",
  nothingToRedo: "There's nothing to redo right now.",
  pageColorContrast: "Done, but the words may be hard to read on that color. You can ask me to change the text color too.",
  noSuchPage: "The book doesn't have {what}. It has {count} pages.",
  pagesSkipped: "The book doesn't have {what}, so I left it out.",
  askWhichPage: "Which page should I change?",
  askWhichPageOf: "Which page should I {what}?",
  personNotInBook: "I don't see {names} in your book, so I can't copy how they look. Should I draw them anyway, as a new face?",
  personNotOnPage: "{names} isn't drawn on page {n} yet. Should I add them there first?",
  leftAsIs: "Okay, I left it as it is.",
  redoBlocked: "That can't be put back on its own: {what} changed again since. You can ask for it again.",
  undoConflict: "{what} changed again after that, so undoing it could take newer changes back too. How should I handle it?",
  openedView: "It's open on the right.",
  removeMentionsAsk: "{names} is part of the story. Should I rewrite the story without them, or keep the story as it is?",
  cannotDoThat: "I can't do that one yet.",
  photoDeleted: "The photo is deleted.",
  skipped: "No problem, we'll skip that.",
  askWhichStyle: "Which look should the book have?",
  storyFit: "{what}",
  askName: "What's their name?",
  askNewName: "What should the new name be?",
  askWhatChange: "What should change?",
  askText: "What should it say?",
  alreadyThat: "It's already that way.",
  ageSet: "Got it—{names} is {n}.",
  ageSetStory: "Got it—{names} is {n}. The story said something different, so I'm updating it to match. You'll see each change before it lands.",
  lookNoted: "Got it—I'll draw {names} that way.",
  placeExcluded: "{names} won't be drawn.",
  castConfirmed: "Great, that's everyone.",
  languageTranslating: "I'm translating the story into {language}. Everyone and everything in it stays the same.",
  languageTranslated: "The story is now in {language}. The people, the plot and the tone are the same.",
  languageRestored: "The story is back in {language}, the way it was written. Nothing needed translating.",
  languageTranslateFailed: "The translation didn't come through, and the story is as it was. Try again in a moment.",
  askWhich: "Which one do you mean?",
  briefOffer:
    "Anything else I should know first, like a nickname or something funny from home? Tell me, pick something below, or just say go and I'll start writing.",
  briefAsk: "{what}",
  briefMore: "Anything else, or should I start writing?",
  ideaNotKept: "I couldn't quite keep that idea for the story. Could you say it again in a few words?",
  briefRewriteOffer: "Noted. Want me to rewrite the story with that? It replaces the current draft.",
  askLook: "How should the book look? Pick the style you like best.",
  askBookSetup: "I've set up the book the way most families like it. Have a look: change anything, or keep it as it is.",
  askFormat: "What shape and size should the book be?",
  askLayout: "How should the words and pictures share each page?",
  askPictureNotes:
    "Anything the pictures should know that the story doesn't say? The season, a place, a favorite toy. You can skip this.",
  agesSet: "Got it—I'll draw {names} at those ages.",
  castAgesAsk: "How old is {names}? I need that before I draw them.",
  castAgesAskMany: "How old are {names}? I need that before I draw them.",
  pictureNotesSaved: "Thanks, I'll keep that in mind for the pictures. It won't be printed.",
  askCoverWords: "Here's what the cover will say. Want a subtitle or an author's name on it too?",
  askCoverWordsOwn: "Here's what the cover will say. It's your story: want your name on it, or a subtitle?",
  askCoverWordsFound: "I took the cover's words from the top of your story. Is that how it should read?",
  coverWordsSet: "Lovely, that's what the cover will say.",
  askDrawBook: "Everything's ready. Here's what goes into the book. Tap the button to draw it.",
  askDrawingOwner: "Who is shown in this drawing?",
  readFailed: "I couldn't finish reading the story. Your words are safe. Want me to try again?",
  readFailedAgain:
    "Still no luck reading it, sorry. Something seems busy on my side. Your words are safe: try again in a moment, or add the characters yourself.",
  planFailed: "I couldn't finish planning the pages. Your story is safe. Want me to try again?",
  planFailedAgain:
    "Planning the pages didn't work again, sorry. Something seems busy on my side. Your story is safe: try again in a moment.",
  askBookUpdate: "Some pictures no longer match the book. Want me to update them?",
  askBookFinish: "A few pictures still need drawing. Want me to finish them?",
  bookUnfinished: "I couldn't finish every picture. Nothing was charged for the ones that didn't come out.",
  askBookPrepFix: "Something went wrong while getting the book ready. Want me to try again?",
  askPrintFix: "One thing needs fixing before the book can print.",
  askPersonLook: "How should {names} look in the book?",
  lookChoose: "Sure. Choose it below, and I'll draw {names} from it.",
  lookPhotoAdded: "Thanks. I'll draw {names} from the photo, then delete it.",
  lookDrawingAdded: "Lovely. I'll draw {names} like the drawing.",
  lookDrawingStyle:
    "Lovely. I'll draw {names} like the drawing, and the whole book in the same style. That style is {names}'s drawing now. Choosing another style on the Style tab takes the drawing off the book.",
  lookFromStory: "Okay, I'll imagine {names} from the story.",
  looksFromStory: "Okay, I'll imagine everyone from the story.",
  lookOnPlate: "Select {names} in the cast. The choices open in the chat.",
  portraitsStarting: "I'm drawing {names} now. It takes a minute or two.",
  portraitsNeedSparks: "Drawing {names} needs more Sparks than you have right now. Get more, then tap the button below.",
  portraitsPriceChanged: "The price for {names} came out different from what I showed, so I didn't start. The button below has the exact price.",
  portraitsNotStarted: "I couldn't start {names} just now. Tap the button below to try again.",
  portraitsRestyle:
    "The look changed, so {names} no longer match it. Redraw them in the new look, or keep the old one.",
  portraitsStale: "{names} no longer match the book. Redraw them to bring the pictures up to date.",
  oldLookKept: "Okay, the old look is back. {names} stay as they are.",
  readingAgeAsk:
    "{names} is {n}, so I'll write the story for children aged {what}. Is that right, or should it be for another age?",
  readingAgeAskMonths:
    "{names} is {n} months old, so I'll write the story for children aged {what}. Is that right, or should it be for another age?",
  readingAgeKept: "Great, I'll write it for children aged {what}.",
  readingAgeChanged: "Got it, I'll write it for children aged {what}.",
  readingAgeAskOwn:
    "Who's the book for? I'd set the pages for children aged {what}: how many words go on each page, and how big. Is that right, or is it for another age?",
  readingAgeAskOwnEarly:
    "Who's this book for? I'll set the pages for children aged {what}: how many words go on each page, and how big. Pick another age, or skip. You can change it on the story.",
  readingAgeAskOwnFromAge:
    "{names} is {n}, so I'll set the pages for children aged {what}. Is that right, or is it for another age?",
  readingAgeAskOwnDiffer:
    "{names} is {n}, so I'd set the pages for children aged {what} instead. Should I?",
  readingAgeSkipOwn: "Okay, I'll set the pages for children aged {what}. You can change that on the story.",
  readingAgeKeptOwn: "I'll keep the pages for children aged {what}.",
  readingAgeSetOwn:
    "Got it, I'll set the pages for children aged {what}. Your words stay exactly as you wrote them. If you'd like a second opinion on how it reads at that age, there's a check on the Story tab.",

  guideMe: "Guide me",
  ownWords: "I'll use my own words",
  foundCast: "Found {names}",
  foundPlaces: "Places: {names}",
  editPeople: "Edit characters",
  drawPortraits: "Draw {names} in this look",
  drawBook: "Draw the book",
  createIllustratedBook: "Create illustrated book",
  tryStoryAgain: "Try the story again",
  redrawPage: "Redraw this page",
  redrawTarget: "Redraw {names}",
  orderBook: "Order the book",
  createAccount: "Create an account",
  buyPack: "Get Sparks",
  seeAll: "See all",
  skip: "Skip",
  tryAgain: "Try again",
  deletePhoto: "Delete now",
  useMyStory: "Use my story",
  useAsIdea: "Use it as the idea",
  reviewPeople: "Review",
  confirmYes: "Yes, do it",
  cancel: "Cancel",
  undoBoth: "Undo both",
  undoOnlyThis: "Undo only that one",
  rewriteWithout: "Rewrite the story without them",
  keepStoryAsIs: "Keep the story as it is",
  showMe: "Show me",
  tryThis: "Try this",
  writeStory: "Write the story",
  lookAlikeYes: "Yes, identical",
  lookAlikeNo: "No, not identical",
  coverLooksGood: "Looks good",
  storyIsReady: "My story is ready",
  keepPictureNotes: "Keep for the pictures",
};

/** Keys whose text the admin may override, with a short description for the editor. */
export const GUIDE_COPY_HELP: Partial<Record<GuideCopyKey, string>> = {
  sparksNotice: "Shown once, before the opening line of a new book. Information, not approval.",
  opening: "The opening invitation before the parent chooses between guided and their own words.",
  broadQuestion: "The first question after the parent chooses Guide me.",
  drawThem:
    "Said right before the portrait button, which only appears when portraits couldn't start on their own (a new price, too few Sparks, a failed portrait, or a style chosen by typing). {names} are the people it draws.",
  storyStarting: "Said when the last fact lands and the draft is queued.",
  storyReady: "Said when the draft is on the page.",
  storyStopped: "Said when the reader presses Stop while the draft is being written. Nothing of it is kept.",
  guideMe: "Opening choice.",
  ownWords: "Opening choice.",
  foundCast: "Receipt after own-words extraction.",
  ownWordsOpen:
    "Said when the parent chooses to use their own words. Nothing is read or asked until they tap My story is ready, so keep it about writing at their own pace.",
  askStoryDone: "Said right before the My story is ready button, when the conversation moved on while the parent was still writing.",
  storyHandedOver: "Said after the parent taps My story is ready, while the guide reads who is in it.",
  storyIsReady: "The button that hands an own-words story over. It waits in the conversation until the parent stops writing.",
  keepPictureNotes: "The button under the optional note for the pictures, after the guide read a story the reader wrote.",
  drawBook: "The Continue button after the story.",
  askPagesLater: "Said with the pages card after the reader started with the cover: the pages were left for later on purpose.",
  coversStarted: "Said when the reader taps Start with the cover: {count} pages, their frozen {sparks} Sparks, and {what}, when the freeze ends.",
  pagesPlanned: "Said once when the page plan finishes while the reader was doing something else (the planning card was not on screen).",
  askPersonDetail:
    "Optional follow-up after a person is added, asking who they are. How they look is the character card, not this question.",
  confirmAsk: "Said above a confirmation card. The card itself lists exactly what changes, in trusted text.",
  blocked: "Said when a request needs something first. {what} is the missing step, written by the app.",
  lockedBlocked: "Said when the reader asks for a change to the people, the story or the look after the pages are drawn.",
  styleLockedBlocked: "Said when the reader asks for another look after the pages are drawn.",
  storyLockedBlocked: "Said when the reader asks to rewrite the whole story after the pages are drawn. It points to changing one page.",
  styleIsBookWide: "Said when a page's description asks for another art style. The look belongs to the whole book.",
  styleKeptForBook: "Said when a request mixed a style change with a real change: the style part was left out, the rest was kept.",
  askNewPageScene: "Asked after the reader adds a page or puts a picture on one and has not said what happens on it.",
  notUnderstood: "Said when nothing in a message could be read safely.",
  answerFallback: "Said when a question can't be answered from the help articles or the book.",
  removeMentionsAsk: "Asked when a removed person still appears in the story text.",
  confirmYes: "Button on a confirmation card.",
  redone: "Said after a change that was undone is put back.",
  nothingToRedo: "Said when the parent asks to redo but nothing was undone.",
  pageColorContrast: "Said after a page color change that leaves the printed words with weak contrast.",
  noSuchPage: "Said when the parent names a page the book does not have (and no other page). {what} is the page, {count} is how many pages the book has.",
  pagesSkipped: "Added after a change when some of the pages the parent named do not exist. {what} names them.",
  askWhichPage: "Said right before the page buttons when a picture change was meant for the pages in view but not for one of them in particular.",
  askWhichPageOf: "Said right before the page buttons when a change to one page (move, copy, remove, add next to) named more than one page. {what} is what will be done, such as \"move\".",
  personNotInBook: "Said right before the button that draws a picture anyway when the parent asked to add somebody the book does not have. {names} is who.",
  personNotOnPage:
    "Said right before three buttons (add them, they're already there, leave it) when a change speaks of somebody's hand, hair or the like and that person is not on the page. {names} is who, {n} the page. Keep it a question.",
  leftAsIs: "Said when the parent chose to leave a picture as it is instead of changing it.",
  redoBlocked: "Said when a change that was undone can't be put back because the same place changed since. {what} names the pages.",
  undoConflict: "Said above the card that appears when an older change is undone but something newer touched the same page. {what} names the pages.",
  undoBoth: "Button on the undo-conflict card: take back the newer change too.",
  undoOnlyThis: "Button on the undo-conflict card: take back only the older change.",
  cancel: "Button on a confirmation card.",
  tryThis: "Accessible label for suggestion chips.",
  storyFit: "Said after a story check, above its card. {what} is the check's own headline, written by the story checker.",
  revisionReady: "Said when the changes the guide prepared for the story are ready to review in the story.",
  revisionKept: "Said after the parent keeps some or all of the prepared changes.",
  revisionDiscarded: "Said after the parent discards all of the prepared changes.",
  languageRevising:
    "Said when the parent asked to rework one of the book's other languages ('make the German funnier'). {language} is its name. Only that language changes, straight away (no keep-or-drop).",
  languageRevised: "Said when one other language was reworked. {language} is its name, {what} the pages that changed ('pages 3 and 5').",
  languageReviseFailed: "Said when reworking one other language failed. Nothing changed.",
  languageWriteFailed:
    "Said when writing one of the book's languages (after adding it, or switching its rhyme) did not work: every attempt failed and no words were written. {language} is its name. The language itself stays in the book; say plainly that it can be tried again with “Write it again” in that language's menu.",
  languagesExplained:
    "Said once ever, the first time the parent adds a second language to any book. {language} is the main language, {what} the others. Three short sentences: which leads, that changes flow from it, that the softer words are the other languages.",
  languagesFollowed:
    "Said by itself after the parent edited the words and the book's other languages were rewritten to match. The app gives the exact pages and languages; this is the fallback.",
  revisionFailed: "Said when preparing a change to the story failed, so the parent is not left waiting. The story is untouched.",
  revisionOutside: "Said when a request about a marked passage needed text outside it. Nothing changed.",
  markedScope: "Said when the parent has a passage marked but asks about the whole story. Nothing changes; the mark stays until they clear it.",
  markStale: "Said when the marked passage was edited between marking and sending, so the request was not run. Never widened to the whole story.",
  storyRewriting: "Said when a fact changed outside the chat (an age or kind on the cast) while the first draft was being written, so the draft starts again from the latest facts.",
  formatChangedAtCheckout: "Said when the parent leaves checkout after picking another binding there, which changed the book's format. {what} is the binding, like \"hardcover\".",
  storyChangeQueued: "Said when the parent asks for a story change while the first draft is still being written. The change is made on the draft once it lands.",
  revisionStillOpen: "Said when the parent asks for a story change while earlier prepared changes still wait for their keep-or-drop. Nothing was started.",
  portraitOutpaced: "Said when a portrait finished after the person's look changed, so it was left out instead of shown. {names} is the person.",
  ageSet: "Said after an age is set in chat. {names} is the person, {n} the age.",
  ageSetStory: "Said after an age is set in chat when the story stated another age for that person, so the story is being revised to match. {names} is the person, {n} the age.",
  missingKind: "Asked when an animal, toy or creature has no kind yet. {what} is animal, toy or creature; {names} the character.",
  kindSet: "Said after the parent says what a character is. {what} is what they are, like \"a golden retriever\".",
  relationSet: "Said after the parent says how characters belong together. {what} is the sentence the app wrote, like \"Myla and Shilo are twins.\"",
  askLookAlike: "Asked with two buttons (identical, not identical) when twins are in the book and nothing said whether they are. Identical twins are drawn from the same face, so it is asked before their portraits. {names} are the twins.",
  lookNoted: "Said when a look change is saved before any portrait exists.",
  languageTranslating: "Said when the story is being translated into another language after it was written. The people, plot and tone do not change.",
  languageTranslated: "Said when the translated story is in place. The reader can take it back with Undo.",
  languageRestored: "Said when the story is put back into a language it was already written in, with no translation needed. The reader can take it back with Undo.",
  languageTranslateFailed: "Said when translating the story failed. The story is untouched.",
  tooMany: "Said when a message asked for more than the per-message limit. {count} is how many were done.",
  personAdded: "Said after a person is added in chat.",
  styleChanged: "Said after the look changes in chat. {what} is the style's name.",
  briefOffer:
    "Said once when the story card appears, before anything is written. Only used when Story options is set to wait for the parent.",
  briefAsk: "A story question set to Ask in Story options. {what} is that detail's question, written by the app.",
  briefMore: "Said after the parent adds a story detail while the story card is open.",
  ideaNotKept: "Said when the parent told the guide what the story is about but it could not be saved. Nothing is written until they answer.",
  briefRewriteOffer: "Said with a confirmation card when the parent adds a story detail, or changes the reading age, after the story is written.",
  writeStory: "The button on the story card that starts the draft.",
  askLook: "Said right before the style picker, once the story is written and everyone's look is settled.",
  askPersonLook:
    "Said right before the card that asks where one person's look comes from (photo, drawing, description or the story). {names} is that person.",
  lookChoose: "Said when the parent asks in words to use a photo or drawing: the card below opens that option. {names} is the person.",
  lookPhotoAdded: "Said after a photo is added from the chat. {names} is the person.",
  lookDrawingAdded: "Said after a drawing is added from the chat while the book already has a style. {names} is the person.",
  lookDrawingStyle: "Said after a person's drawing also set the whole book's style, so the style picker is skipped. {names} is the person; the Style tab names them as the style's source.",
  lookFromStory: "Said after the parent lets the story decide how one person looks. {names} is the person.",
  looksFromStory: "Said after the parent lets the story decide for everyone.",
  lookOnPlate: "Said when someone's look is already settled and the parent wants a different source. {names} is the person. The choices open in the chat when that person is selected.",
  portraitsStarting:
    "Said when choosing a style or someone's look started their portraits at the price shown on that choice. {names} are the people drawn.",
  askBookSetup:
    "Said right before the book setup card (shape and size, page layout and cover words together, each already suggested).",
  askFormat: "Said right before the book shape and size choice.",
  askLayout: "Said right before the page layout choice.",
  askPictureNotes:
    "Said once after the guide read a story the reader wrote, right before an optional note for the pictures (with Skip). Season, place and toys — not how someone looks; that is the character card.",
  agesSet: "Said after the reader confirms ages the story never stated. {names} are those people.",
  missingAgesWhy:
    "The first time the guide asks for one person's age before the story, with the reason: ages shape the pictures and the reading level. Later asks use the plain question. {names} is that person.",
  missingAgesWhyMany:
    "The same first ask for several people. It also tells the parent that a rough age is fine for a grown-up, because a 35-year-old and a 55-year-old look different. {names} are those people.",
  heardStory:
    "Said once, before the next question, when the parent told the story in their own words and the guide kept them. Short on purpose: the receipt carries the detail.",
  turnUnread:
    "Said when the guide could not read a message at all (a technical problem, not unclear words) and kept nothing from it.",
  peopleAdded:
    "Said when the parent named somebody (a friend, a pet) who was not in the book and the guide added them without being asked in so many words. The story already speaks of them, or there is no story yet. {names} are the people added.",
  peopleAddedStory:
    "The same, when the story is already written and does not speak of them: it is being rewritten to include them. {names} are the people added.",
  peopleAddedAge:
    "The same, when the story is already written and does not speak of them, and the story waits for how old they are: the next question asks it. {names} are the people added.",
  peopleNotOnPages:
    "Said once, when the book is already being drawn and somebody in the cast is not in the story: they have no character, so no page is drawn with them. {names} are those people.",
  storyAddingPeople:
    "Said when somebody joined the book by a road other than the guide adding them (a fact, a skill) and the written story does not speak of them: it is being rewritten to include them. {names} are those people.",
  storyHasPeople:
    "Said when the story has been rewritten to include people who were just added. {names} are those people.",
  storyPeopleFailed:
    "Said when the story could not be rewritten to include people who were just added (a technical problem, or too few Sparks). They are in the book; the story is unchanged. {names} are those people.",
  storyPeopleMissing:
    "Said when the story was rewritten for people who were just added and still does not mention some of them. {names} are those people.",
  turnUnreadLong:
    "Said instead of turnUnread when the guide could not read a very long message: the one case where the parent can help, by sending it in smaller parts. Never blames them and claims nothing was understood.",
  turnUnreadKept:
    "Said instead of the usual 'noted' line when the guide could not read a message at all but the parent's own words were kept for the story. Never claims anything was understood.",
  confirmPeople:
    "Asked instead of the plain \"who is in the story?\" when the parent clearly named people but none could be saved. {names} are the people the guide thinks they named; a yes saves them.",
  lookPending:
    "Said when a parent describes how someone looks before that person is in the book. The look is kept and attached when they are added. {what} is the look, in their words.",
  lookPlaced:
    "Said when a look the parent gave earlier, before the person was in the book, is attached now that they are. {names} is the person, {what} the look.",
  lookPendingAsk:
    "Asked when a described look still has no person, so it is never lost and never given to the wrong one. {what} is the look, in the parent's words.",
  castAgesAsk: "Asked before any portrait when nobody has given or estimated one person's age. {names} is that person.",
  castAgesAskMany: "The same question for several people. {names} are those people.",
  pictureNotesSaved: "Said after the reader gave notes for the pictures. The notes steer the page plan and are never printed.",
  askCoverWords:
    "Said right before the cover card, after the book's size and layout: the story's title with subtitle and author ideas. Both are optional; the card has Looks good.",
  askCoverWordsOwn:
    "Said right before the cover card when the reader wrote the story themselves: their own name is the first author idea.",
  askCoverWordsFound:
    "Said right before the cover card when the title (and maybe subtitle and author) were read from the top of the reader's own story.",
  coverWordsSet: "Said when the reader settles the cover's words by typing instead of tapping Looks good.",
  accountFirst: "Said right before the sign-in card, when a paid step needs an account.",
  castFix: "Said right before the card for fixing names the guide couldn't sort out.",
  manuscriptAsk: "Said right before the buttons that ask whether pasted text is the story or an idea.",
  whichName: "Said right before the buttons for picking which person a change is about.",
  redrawReady: "Said right before the redraw button, after the parent described a change to a picture.",
  redrawStarting:
    "Said when a picture change the parent typed started drawing on its own. {names} is the person, page or cover. Never state a price.",
  redrawNeedSparks:
    "Said right before the redraw button when the parent's picture change couldn't start because the balance is too low. {names} is the person, page or cover. Never state a price.",
  pictureBack:
    "Said after the parent went back to an earlier picture of {names} (a person, page or cover) from the history.",
  noEarlierPicture:
    "Said when the parent asked to go back to an earlier picture but there is none (only one version exists, or this is already the earliest).",
  sparksOffer: "Said right before the card for getting more Sparks.",
  pagesStarted:
    "Said when drawing the book starts. {what} is how long it usually takes. The email goes out on its own.",
  askDrawBook: "Said right before the summary and the Create illustrated book button.",
  askDrawingOwner: "Said right before the buttons that assign an uploaded drawing to a person.",
  readFailed: "Said right before the retry button when reading a pasted story failed.",
  readFailedAgain:
    "Said instead of readFailed when the retry failed too (the last card the guide asked about was this one), so it never repeats itself word for word.",
  planFailed: "Said right before the retry button when planning the book's pages failed (the story was read fine).",
  planFailedAgain: "Said instead of planFailed when the retry failed too, so it never repeats itself word for word.",
  askBookUpdate: "Said right before the button that redraws pictures that no longer match the book.",
  askBookFinish: "Said right before the button that draws the pictures a run left undrawn.",
  bookUnfinished:
    "Said when the book job has finished and some pictures still could not be drawn. There is no button: the server already retried, and nothing was charged for them.",
  askBookPrepFix: "Said right before the retry button when preparing people or places failed.",
  askPrintFix: "Said right before the button that opens a page with a print problem.",
  pageAttention: "Said right before the retry button for a page that failed. {n} is the page.",
  coverAttention: "Said right before the retry button when a redraw of a cover failed.",
  pageKeepFailed:
    "Said instead of the line above when a small change could not be made in place and the page was left as it was. {n} is the page. The button then draws the page again from scratch.",
  pageFileMissing:
    "Said instead of the line above when the page's saved picture file is gone, so no change could be made to it. {n} is the page. The button then draws the page again from scratch.",
  printReady: "Said right before the order button, after every page is drawn.",
  fitAutoPages:
    "Said when the words need more room and the cover is settled (or there is no choice of cover), so the guide added pages without asking. No page counts.",
  fitAutoMorePages:
    "Said instead of fitAutoPages when the guide already added pages once for this story and a later check (the real pages, a translation that came in longer) needs more. The pages are planned again in the background. No page counts.",
  fitPagesShrunk:
    "Said after drawing, when the words on some pages ran past their space and the guide set those pages' text a little smaller by itself. {what} names the pages (\"page 3\", \"pages 3 and 7\"). No point sizes.",
  fitAutoSmaller:
    "Said when only slightly smaller text fits (some sentences are too long for a page at the usual size), so the guide set it without asking. No point sizes.",
  hardcoverShort:
    "Said right before the card asking whether to spread a short story over more pages, the one question about the book's pages: asked while the story is too short for a hardcover's minimum. It decides the pages, not the cover: more pages let the book be ordered as a hardcover and give the words room; keeping it short means fewer pages to draw and a softcover. Say that the cover itself is picked when ordering. No page counts or point sizes. Keep it a question: the two choices sit directly under it.",
  portraitsNeedSparks:
    "Said with the portrait button when choosing a style or look didn't start the portraits because the balance is too low. {names} are the people. Never state a price.",
  portraitsPriceChanged:
    "Said with the portrait button when the real price came out above the one shown on the choice, so nothing started. {names} are the people.",
  portraitsNotStarted:
    "Said with the portrait button when the portraits couldn't be started from a choice (no price, or the start failed). {names} are the people.",
  portraitsRestyle:
    "Said with the redraw card right after the book's look changed while portraits were already drawn. The card has Redraw and Keep the old look. {names} are the people whose portraits are out of date. Never state a price.",
  portraitsStale:
    "Said with the redraw card when portraits are out of date for a reason other than the look (an age or a description changed). {names} are the people. Never state a price.",
  oldLookKept:
    "Said after the reader chose to keep the old look: the portraits are current again at no cost. {names} are the people whose portraits stay.",
  readingAgeAsk:
    "Asked before the story is written, with a Yes button and the other age groups. {names} is the first child, {n} their age, {what} the age group the story is written for.",
  readingAgeAskMonths: "The same question for a child under two, with {n} in months.",
  readingAgeKept: "Said when the parent confirms the suggested age group. {what} is the age group.",
  readingAgeChanged: "Said when the parent picks or types another age group. {what} is the age group.",
  readingAgeAskOwn:
    "Own words fallback when no child and no age group can be named. {what} is the book's current group.",
  readingAgeAskOwnEarly:
    "Own words, before the story is finished, or when it states no age. Optional: Skip keeps the current group. {what} is that group. The story toolbar can change it later.",
  readingAgeAskOwnFromAge:
    "Own words, once a child's age was stated and the reader has not picked a group yet. {names} is the child, {n} their age, {what} the group that age falls in.",
  readingAgeAskOwnDiffer:
    "Own words, once, when a stated age falls in a different group from the one already chosen. {names} is the child, {n} their age, {what} the group the story points at.",
  readingAgeSkipOwn: "Said when the reader skips the optional age-group question. {what} is the group kept.",
  readingAgeKeptOwn: "Said when the reader keeps their chosen group instead of switching to the story's age. {what} is the group kept.",
  readingAgeSetOwn:
    "Own words: said once, when the parent picks the age group. {what} is the age group. Also points to the optional reading check on the Story tab, the only time it is mentioned.",
  storyFailed: "Said right before the retry button when the draft failed.",
  storyFailedAgain:
    "Said instead of storyFailed when the retry failed too (the last card the guide asked about was this one).",
};

export type GuideCopyOverrides = Partial<Record<GuideCopyKey, string>>;

export const guideCopySchema = z
  .record(z.string(), z.string().max(400))
  .transform((value) => normalizeGuideCopy(value));

const LEGACY_OPENING_WORDING =
  "Tell me who should be in this book and what you have in mind—or paste a story you've already written.";

export function normalizeGuideCopy(input: unknown): GuideCopyOverrides {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: GuideCopyOverrides = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(key in DEFAULT_GUIDE_COPY) || typeof value !== "string") continue;
    const text = value.trim().slice(0, 400);
    if (key === "opening" && text === LEGACY_OPENING_WORDING) continue;
    if (text && text !== DEFAULT_GUIDE_COPY[key as GuideCopyKey]) out[key as GuideCopyKey] = text;
  }
  return out;
}

export interface GuideCopyVars {
  names?: readonly string[] | string;
  n?: number | string;
  sparks?: string;
  price?: string;
  count?: number;
  shape?: string;
  min?: number;
  language?: string;
  what?: string;
}

/** "Maya", "Maya and Leo", "Maya, Leo and Sam". */
export function joinGuideNames(names: readonly string[], and = "and"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
}

export function fillGuideCopy(text: string, vars: GuideCopyVars = {}): string {
  const names = Array.isArray(vars.names) ? joinGuideNames(vars.names) : (vars.names as string | undefined);
  return text.replace(/\{(names|n|sparks|price|count|shape|min|language|what)\}/g, (match, key: string) => {
    const value =
      key === "names" ? names : (vars as Record<string, unknown>)[key];
    return value === undefined || value === null || value === "" ? match : String(value);
  });
}

/** The configured meaning of one key, filled. */
export function guideCopy(
  overrides: GuideCopyOverrides | undefined,
  key: GuideCopyKey,
  vars?: GuideCopyVars,
): string {
  return fillGuideCopy(overrides?.[key] ?? DEFAULT_GUIDE_COPY[key], vars);
}

export function isGuideLineKey(key: string): key is GuideLineKey {
  return (GUIDE_LINE_KEYS as readonly string[]).includes(key);
}

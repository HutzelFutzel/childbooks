/**
 * Admin Library invariants — the properties that make "an admin can see a user's
 * book" safe to ship, checked against the real code.
 *
 * Run by `yarn check:library`, which bundles this with esbuild first.
 *
 * What is covered, and why it is these:
 *
 *   1. The paging cursor round-trips and rejects junk. A cursor that loses its key
 *      skips or repeats books at a page boundary.
 *   2. The book preview shows the CURRENT picture of each page and nothing else:
 *      no earlier versions, no uploaded reference art, no likeness photos, no
 *      design layer. That set is also the allow-list for the image endpoint, so
 *      anything it leaks is something an admin can download.
 *   3. A half-built book still opens (it must not 500 on a missing screenplay).
 *   4. The route table sends opening a book and its pictures to the personal-data
 *      grant, sends listing to the projects grant, and leaves everything else
 *      under `/admin/library` unmapped (the gate fails closed). It is the first-match
 *      table, so the order of these rules against `/admin/projects` is checked too.
 *
 * Not covered here, because they need Firestore: `listProjectDirectory` paging and
 * `setProjectDeleted`. They are small and read straight from the mirror docs.
 *
 * Offline and deterministic. `functions/src/permissions.ts` reaches Firebase on
 * load, so the route table is read as text, the way the other admin checks do.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  encodeLibraryCursor,
  parseLibraryCursor,
} from "../books-frontend/src/core/analytics/library";
import { bookViewBlobIds, buildBookView } from "../books-frontend/src/core/book/bookView";
import { bookPreviewBlobIds, buildBookPreview, previewOfStoredBook } from "../books-frontend/src/core/book/bookPreview";
import { createDefaultConfig, COVER_BACK_ID, COVER_FRONT_ID } from "../books-frontend/src/core/types";
import type {
  Anchor,
  IllustrationImage,
  Project,
  ScreenplayDoc,
  ScreenplaySpread,
} from "../books-frontend/src/core/types";
import { addVersion, createVersionTree } from "../books-frontend/src/core/versioning";

const failures: string[] = [];
const checks: string[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) checks.push(name);
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

// ---- 1. Cursor ----------------------------------------------------------------

{
  const key = "user_abc__2f6c1b7e-0000-4000-8000-123456789abc";
  const encoded = encodeLibraryCursor({ lastActionAt: 1_800_000_000_123, key });
  const back = parseLibraryCursor(encoded);
  check("a cursor round-trips its time and its key", back?.lastActionAt === 1_800_000_000_123 && back.key === key);

  const withColon = parseLibraryCursor(encodeLibraryCursor({ lastActionAt: 5, key: "a:b__c" }));
  check("a key containing a colon survives the cursor", withColon?.key === "a:b__c");

  for (const junk of ["", "abc", "123", "123:", ":key", "-5:key", "12.5:key", "1e9:key", `1:${"k".repeat(401)}`]) {
    check(`cursor "${junk.slice(0, 12)}" is refused`, parseLibraryCursor(junk) === null);
  }
  check("a non-string cursor is refused", parseLibraryCursor(undefined) === null && parseLibraryCursor(42) === null);
}

// ---- 2. Preview content -------------------------------------------------------

const SECRET = {
  oldCover: "secret-older-cover-version",
  oldPage: "secret-older-page-version",
  referenceArt: "secret-reference-art",
  sourceArt: "secret-source-art",
  styleSource: "secret-style-source",
  designAsset: "secret-design-asset",
  likeness: "secret-likeness-photo",
  removedPage: "secret-removed-page",
  analysis: "SECRET-ANALYSIS-TEXT",
};

const PLACED_ASSET = "placed-asset-on-page-1";

const image = (blobId: string, extra: Partial<IllustrationImage> = {}): IllustrationImage => ({
  blobId,
  mimeType: "image/png",
  ...extra,
});

function spread(id: string, text: string, extra: Partial<ScreenplaySpread> = {}): ScreenplaySpread {
  return {
    id,
    kind: "single",
    text,
    illustration: "a scene",
    layoutNote: "",
    anchorIds: [],
    ...extra,
  } as ScreenplaySpread;
}

function buildProject(): Project {
  const config = createDefaultConfig("en-US");
  config.storyText = "Once upon a time, Mia found a shell.";
  config.ageRangeId = "4-5";
  config.contentLocale = "en-US";
  config.artStyle = { presetId: "watercolor", referenceArt: [{ blobId: SECRET.referenceArt } as never] } as never;
  config.storyBrief = {
    mode: "cowrite",
    cast: [
      { id: "c1", name: "Mia", role: "the hero", age: 5 },
      { id: "c2", name: "Bo", species: "dog" },
    ],
  } as never;

  const doc: ScreenplayDoc = {
    notes: "",
    frontCover: { title: "Mia's Shell", subtitle: "A beach story", illustration: "cover", anchorIds: [] } as never,
    backCover: { title: "", illustration: "back", anchorIds: [] } as never,
    spreads: [
      spread("s1", "Mia walked down the beach."),
      spread("s2", "She found a shell."),
      spread("s3", "", { placeholder: true }),
      spread("s4", "The end.", { wordless: true }),
    ],
  };

  // Each illustration has an OLDER version first, then the current one.
  const withHistory = (oldId: string, currentId: string) =>
    addVersion(createVersionTree(image(oldId)), image(currentId));

  const anchors: Anchor[] = [
    {
      id: "a1",
      name: "Mia",
      type: "character",
      castId: "c1",
      description: "a girl",
      importance: "high",
      mode: "creative",
      include: true,
      likenessPhoto: { id: SECRET.likeness } as never,
      sourceArt: [{ blobId: SECRET.sourceArt }] as never,
      versions: addVersion(createVersionTree({ blobId: "anchor-old", mimeType: "image/png" }), {
        blobId: "anchor-mia-sheet",
        thumbBlobId: "anchor-mia-thumb",
        mimeType: "image/png",
      }),
    },
  ];

  return {
    id: "p-1",
    title: "Mia's Shell",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_500_000,
    stage: "illustrations",
    furthestStage: "illustrations",
    config,
    anchors,
    screenplay: createVersionTree(doc),
    illustrations: {
      [COVER_FRONT_ID]: withHistory(SECRET.oldCover, "cover-front-now"),
      [COVER_BACK_ID]: createVersionTree(image("cover-back-now")),
      s1: withHistory(SECRET.oldPage, "page-1-now"),
      // s2 has never been drawn.
    },
    design: {
      version: 6,
      defaultFontFamily: "Itim",
      defaultFontSizePct: 0.04,
      pages: {
        // A picture the owner placed on page 1: part of the book, so it is shown.
        s1: { textBoxes: [], images: [{ kind: "asset", blobId: PLACED_ASSET }] },
        // A page that is no longer in the book (it is in `removedPages`).
        gone: { textBoxes: [], images: [{ kind: "asset", blobId: SECRET.designAsset }] },
      },
    } as never,
    removedPages: [
      { illustration: createVersionTree(image(SECRET.removedPage)) } as never,
    ],
    analysis: { summary: SECRET.analysis, generatedAt: 0 },
    authoringState: {
      version: 1,
      portraits: {
        c1: createVersionTree({ blobId: "portrait-mia", mimeType: "image/png" } as never),
      },
      styleSourceArt: [{ blobId: SECRET.styleSource }],
    } as never,
  } as Project;
}

{
  const preview = buildBookPreview(buildProject(), { key: "u1__p-1", uid: "u1", savedAt: 1_700_000_400_000 });
  const ids = bookPreviewBlobIds(preview);
  const wire = JSON.stringify(preview);

  check("the preview names the book and where it was saved", preview.title === "Mia's Shell" && preview.savedAt === 1_700_000_400_000);
  check("the story text is carried", preview.story.startsWith("Once upon a time"));
  check("the cover subtitle is carried", preview.subtitle === "A beach story");

  check(
    "pages read front cover, pages, then back cover",
    preview.pages.map((p) => p.id).join(",") === `${COVER_FRONT_ID},s1,s2,s4,${COVER_BACK_ID}`,
    preview.pages.map((p) => p.id).join(","),
  );
  check(
    "pages are numbered from 1 and covers are named",
    preview.pages.map((p) => p.label).join("|") === "Front cover|Page 1|Page 2|Page 3|Back cover",
    preview.pages.map((p) => p.label).join("|"),
  );
  check("a placeholder spread is not a page", !preview.pages.some((p) => p.id === "s3"));
  check("a page that was never drawn has no picture", preview.pages.find((p) => p.id === "s2")?.blobId === null);
  check("a page shows its CURRENT picture, not an earlier one", preview.pages.find((p) => p.id === "s1")?.blobId === "page-1-now");
  check("the cover shows its current picture", preview.pages.find((p) => p.id === COVER_FRONT_ID)?.blobId === "cover-front-now");

  check("the cast comes from the story brief, in order", preview.cast.map((c) => c.name).join(",") === "Mia,Bo");
  check("a cast portrait is the current one from the studio", preview.cast[0]?.portraitBlobId === "portrait-mia");
  check("a person with no portrait has none", preview.cast[1]?.portraitBlobId === undefined);

  const expected = new Set(["cover-front-now", "cover-back-now", "page-1-now", "portrait-mia", PLACED_ASSET]);
  check(
    "the allow-list is exactly the pictures the preview shows",
    ids.size === expected.size && [...expected].every((id) => ids.has(id)),
    [...ids].join(","),
  );

  for (const [label, secret] of Object.entries(SECRET)) {
    check(`nothing from "${label}" reaches the wire`, !wire.includes(secret));
    check(`"${label}" is not an allowed picture`, !ids.has(secret));
  }
  check("an earlier anchor version is not allowed", !wire.includes("anchor-old"));
  check("a removed page's design is not in the preview", !wire.includes(SECRET.designAsset));
  check("the preview carries the book view", Boolean(preview.view));
}

// ---- 2b. The book view -------------------------------------------------------

{
  const project = buildProject();
  const view = buildBookView(project);
  check("a book with a page plan has a view", view !== null);
  if (view) {
    const wire = JSON.stringify(view);
    const ids = bookViewBlobIds(view);

    check("the view keeps one version of each picture", Object.values(view.illustrations ?? {}).every((t) => Object.keys(t.nodes).length === 1));
    check("the view's pictures are the current ones", ids.has("page-1-now") && ids.has("cover-front-now") && !ids.has(SECRET.oldPage));
    check("a picture placed on a page is part of the view", ids.has(PLACED_ASSET));
    check("the view keeps the pages' design", Boolean(view.design?.pages.s1));
    check("the view drops the design of a page that is gone", view.design?.pages.gone === undefined);
    check("the view has the same spreads, covers included", view.screenplay ? Object.values(view.screenplay.nodes)[0]!.content.spreads.length === 4 : false);
    check("the cover's lines survive", view.screenplay ? Object.values(view.screenplay.nodes)[0]!.content.frontCover?.subtitle === "A beach story" : false);
    check("the art-direction prompts are not in the view", !wire.includes("a scene") && !wire.includes('"cover"') );

    for (const [label, secret] of Object.entries(SECRET)) {
      check(`nothing from "${label}" is in the view`, !wire.includes(secret));
    }
    for (const word of ["analysis", "anchors", "removedPages", "likeness", "referenceArt", "storyBrief", "portraits"]) {
      check(`"${word}" is not in the view`, !wire.includes(`"${word}"`));
    }
    check("the story text is not repeated in the view's config", !wire.includes("Once upon a time"));
    check("the view survives a round trip through JSON", JSON.stringify(JSON.parse(wire)) === wire);
  }

  const noPlan = { ...buildProject(), screenplay: undefined } as Project;
  check("a book with no page plan has no view", buildBookView(noPlan) === null);

  const brokenPlan = { ...buildProject(), screenplay: { nodes: {}, rootId: "x", cursorId: "missing" } } as never as Project;
  let threw = false;
  let broken: Project | null = null;
  try {
    broken = buildBookView(brokenPlan);
  } catch {
    threw = true;
  }
  check("a page plan pointing nowhere gives no view, not a crash", !threw && broken === null);
}

{
  // Older books have no story brief: the characters the analysis found are the cast.
  const project = buildProject();
  project.config.storyBrief = undefined;
  const preview = buildBookPreview(project, { key: "k", uid: "u", savedAt: 0 });
  check("without a story brief the cast is the book's characters", preview.cast.map((c) => c.name).join(",") === "Mia");
  check("…and their portrait is the head crop of the current sheet", preview.cast[0]?.portraitBlobId === "anchor-mia-thumb");
}

// ---- 3. A half-built book still opens ----------------------------------------

{
  const empty = { ...buildProject(), screenplay: undefined, illustrations: undefined, anchors: undefined } as Project;
  let preview: ReturnType<typeof buildBookPreview> | null = null;
  let threw = false;
  try {
    preview = buildBookPreview(empty, { key: "k", uid: "u", savedAt: 0 });
  } catch {
    threw = true;
  }
  check("a book with no page plan still builds", !threw && preview !== null && preview.pages.length === 0);

  const brokenScreenplay = buildProject();
  brokenScreenplay.screenplay = { nodes: {}, rootId: "x", cursorId: "missing" } as never;
  let threwBroken = false;
  let pages = -1;
  try {
    pages = buildBookPreview(brokenScreenplay, { key: "k", uid: "u", savedAt: 0 }).pages.length;
  } catch {
    threwBroken = true;
  }
  check("a screenplay whose cursor points nowhere does not throw", !threwBroken && pages === 0);

  const brokenTree = buildProject();
  brokenTree.illustrations = { s1: { nodes: {}, rootId: "x", cursorId: "gone" } } as never;
  let treeThrew = false;
  let blob: string | null | undefined;
  try {
    blob = buildBookPreview(brokenTree, { key: "k", uid: "u", savedAt: 0 }).pages.find((p) => p.id === "s1")?.blobId;
  } catch {
    treeThrew = true;
  }
  check("an illustration tree with a dangling cursor has no picture, not a crash", !treeThrew && blob === null);

  const long = buildProject();
  long.config.storyText = "x".repeat(200_000);
  const clipped = buildBookPreview(long, { key: "k", uid: "u", savedAt: 0 });
  check("a huge story is clipped rather than sent whole", clipped.story.length <= 30_000);
}

// ---- 3b. Books this viewer cannot show ----------------------------------------

{
  const ctx = { key: "k", uid: "u", savedAt: 0 };
  const attempt = (value: unknown): { threw: boolean; result: ReturnType<typeof previewOfStoredBook> } => {
    try {
      return { threw: false, result: previewOfStoredBook(value, ctx) };
    } catch {
      return { threw: true, result: null };
    }
  };

  for (const [label, value] of [
    ["null", null],
    ["a string", "hello"],
    ["a number", 42],
    ["an array", []],
    ["an empty object", {}],
    ["no id", { config: {} }],
    ["an empty id", { id: "", config: {} }],
    ["no config", { id: "p1" }],
    ["a config that is not an object", { id: "p1", config: "old" }],
  ] as const) {
    const r = attempt(value);
    check(`${label} is incompatible, not a crash`, !r.threw && r.result === null);
  }

  check("a current book is previewed", attempt(buildProject()).result?.title === "Mia's Shell");
  check("a current book is not flagged partial", attempt(buildProject()).result?.partial === undefined);

  // A brand-new book has nothing yet — that is empty, not incompatible.
  const fresh = { ...buildProject(), screenplay: undefined, illustrations: undefined, anchors: undefined } as Project;
  fresh.config.storyText = "";
  fresh.config.storyBrief = undefined;
  const freshResult = attempt(fresh).result;
  check("a book with nothing yet still opens", freshResult !== null && freshResult.pages.length === 0);
  check("…and is not called an older version", freshResult?.partial === undefined);

  // An old page plan: the pages cannot be read, but the words can.
  const oldPlan = buildProject();
  oldPlan.screenplay = { nodes: {}, rootId: "x", cursorId: "missing" } as never;
  const oldResult = attempt(oldPlan).result;
  check("an unreadable page plan with a story still opens", oldResult !== null && oldResult.story.length > 0);
  check("…flagged partial so the viewer can say pages are missing", oldResult?.partial === true);
  check("…with no pages shown", oldResult?.pages.length === 0);

  // Nothing readable at all: incompatible.
  const hollow = buildProject();
  hollow.screenplay = { nodes: {}, rootId: "x", cursorId: "missing" } as never;
  hollow.config.storyText = "";
  hollow.config.storyBrief = undefined;
  hollow.anchors = [];
  check("a plan that cannot be read and no story or cast is incompatible", attempt(hollow).result === null);
}

// ---- 4. Route table ----------------------------------------------------------

{
  // The bundle runs from a cache folder, so the repo root is found by walking up from
  // the working directory, the way the other admin checks do.
  const root = (() => {
    let dir = process.cwd();
    for (let i = 0; i < 8; i += 1) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string };
        if (pkg.name === "childbooks") return dir;
      } catch {
        // Not this one — keep walking.
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return process.cwd();
  })();
  const source = readFileSync(join(root, "functions", "src", "permissions.ts"), "utf8");

  type Rule = { test: RegExp; gate: string };
  const rules: Rule[] = [];
  for (const line of source.split("\n")) {
    const match = /^\s*\{\s*test:\s*\/(\^.+?)\/,\s*(?:methods:\s*\[[^\]]*\],\s*)?gate:\s*(.+?)\s*\},?\s*$/.exec(line);
    if (match) rules.push({ test: new RegExp(match[1]!), gate: match[2]! });
  }
  check("the route table could be read", rules.length > 50, `${rules.length} rules`);

  const gateOf = (path: string): string | null => rules.find((r) => r.test.test(path))?.gate ?? null;

  check("listing the library needs the projects grant", gateOf("/admin/library") === 'key("analysis.projects", "read")', String(gateOf("/admin/library")));
  check(
    "opening a book needs the personal-data grant",
    gateOf("/admin/library/u1__p1/book") === 'key("analysis.users.pii", "read")',
    String(gateOf("/admin/library/u1__p1/book")),
  );
  check(
    "a book's pictures need the personal-data grant",
    gateOf("/admin/library/u1__p1/images/abc-123") === 'key("analysis.users.pii", "read")',
    String(gateOf("/admin/library/u1__p1/images/abc-123")),
  );

  for (const stray of [
    "/admin/library/u1__p1",
    "/admin/library/u1__p1/",
    "/admin/library/u1__p1/book/extra",
    "/admin/library/u1__p1/images",
    "/admin/library/a/b/book",
    "/admin/library/",
    "/admin/libraryx",
  ]) {
    check(`${stray} is left unmapped, so the gate refuses it`, gateOf(stray) === null, String(gateOf(stray)));
  }

  // The reason the Library has its own prefix: this rule would grant any sub-route
  // under /admin/projects with only the projects grant.
  check(
    "/admin/projects/... stays a projects read (it is why the Library does not live there)",
    gateOf("/admin/projects/u1__p1") === 'key("analysis.projects", "read")',
  );
  check("the audit action for opening a book exists", /\|\s*"book_view"/.test(source));

  // The route must answer an old book with the code the viewer keys off, and must
  // only write the audit entry once it actually has something to show.
  const library = readFileSync(join(root, "functions", "src", "library.ts"), "utf8");
  const incompatibleAt = library.indexOf('"book_incompatible"');
  const auditAt = library.indexOf('logAudit(actorUid, "book_view"');
  check("draft or ready comes from the mirror's ordered stamp", /milestones\?\.ordered/.test(library));
  check("the list row carries draft/ready without any extra read", /ordered: orderedAtOf\(m\) !== null/.test(library));
  check("opening a book falls back to the payment records", /hasPaidPrintOrder/.test(library) && /ownsEbook/.test(library));
  check("an old book is answered with book_incompatible", incompatibleAt > 0);
  check("…before anything is audited as viewed", incompatibleAt > 0 && auditAt > incompatibleAt);
}

// ---- Report -------------------------------------------------------------------

if (failures.length > 0) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${checks.length} passed.`);
  process.exitCode = 1;
} else {
  for (const c of checks) console.log(`  ✓ ${c}`);
  console.log(`\n${checks.length} checks passed.`);
}

/**
 * Project asset download: every file that belongs to one book, labelled and
 * grouped, so an admin can tick what they want and get a ZIP whose names say
 * what each file is ("pages/03 Page 3 (current).png").
 *
 * Shared and pure. Used by:
 *   - the server (`functions/src/projectAssets.ts`), which adds the files only it
 *     can see (likeness photos, print PDFs), sizes, and serves the bytes,
 *   - the admin UI (`ui/admin/analysis/AssetDownloadModal.tsx`), which zips,
 *   - `yarn check:debug-export`, which checks nothing the book references is lost.
 *
 * Kept complete without upkeep: pictures are found by walking the WHOLE book
 * (see `findBlobReferences`). Known places get a precise label; anything else the
 * book points at lands in "Other files" with the JSON path that references it,
 * so a new kind of picture is downloadable on the day it ships.
 */
import { COVER_BACK_ID, COVER_FRONT_ID, SPINE_ID } from "../types";
import { findBlobReferences, isVersionTree } from "./projectDebugExport";

export type AssetGroupId =
  | "pages"
  | "pageVersions"
  | "cast"
  | "castVersions"
  | "uploads"
  | "likeness"
  | "print"
  | "other";

export interface AssetGroupDef {
  id: AssetGroupId;
  title: string;
  description: string;
  defaultOn: boolean;
  /** Real photos of real people: off by default and called out in the dialog. */
  sensitive?: boolean;
  /** Folder inside the ZIP. */
  folder: string;
}

export const ASSET_GROUPS: AssetGroupDef[] = [
  { id: "pages", title: "Page & cover pictures (current)", description: "The picture each page and cover shows now.", defaultOn: true, folder: "pages" },
  { id: "pageVersions", title: "Earlier page versions", description: "Every other version kept for each page (redraws, edits).", defaultOn: false, folder: "page-versions" },
  { id: "cast", title: "Cast & portraits (current)", description: "Character sheets, portraits and place/object references in use.", defaultOn: true, folder: "cast" },
  { id: "castVersions", title: "Earlier cast versions", description: "Other versions of each character or reference.", defaultOn: false, folder: "cast-versions" },
  { id: "uploads", title: "Uploaded artwork", description: "Drawings and art the user uploaded as a style or look source.", defaultOn: true, folder: "uploads" },
  { id: "likeness", title: "Likeness photos", description: "Real photos the user uploaded of a person. Deleted after the first portrait, so usually none.", defaultOn: false, sensitive: true, folder: "likeness" },
  { id: "print", title: "Print & ebook files", description: "Rendered PDFs (ebook, interior, cover) and print-ready upscales.", defaultOn: true, folder: "print" },
  { id: "other", title: "Other files", description: "Anything else the book references, with where it is referenced.", defaultOn: true, folder: "other" },
];

export function assetGroup(id: AssetGroupId): AssetGroupDef {
  return ASSET_GROUPS.find((g) => g.id === id)!;
}

export interface AssetItem {
  /** Stable id, the only thing the file endpoint accepts: `blob:…`, `likeness:…`, `render:…`. */
  id: string;
  group: AssetGroupId;
  /** Human label: "Page 3 · current (v4 of 4)", "Page 3 · v2 of 4". */
  label: string;
  /** Object path in the bucket. */
  path: string;
  /** Path inside the ZIP, extension included. */
  zipName: string;
  contentType: string | null;
  bytes: number | null;
  /** False when the book points at a file that is not in the bucket. Null when not checked. */
  exists: boolean | null;
  /** Where the book references it (JSON paths), for the manifest. */
  refs: string[];
  createdAt: number | null;
}

export interface AssetCatalog {
  key: string;
  title: string | null;
  bucket: string;
  generatedAt: string;
  items: AssetItem[];
  notes: string[];
}

/** File extension for a content type; `bin` when unknown. */
export function extensionFor(contentType: string | null | undefined): string {
  const t = String(contentType ?? "").toLowerCase().split(";")[0].trim();
  const known: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "image/avif": "avif",
    "application/pdf": "pdf",
    "application/json": "json",
  };
  return known[t] ?? (t.startsWith("image/") ? t.slice(6).replace(/[^a-z0-9]/g, "") || "img" : "bin");
}

/** A file-name-safe version of a label. */
export function safeFileName(s: string, max = 80): string {
  return (
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9 ._()#-]+/g, "-")
      .replace(/\s+/g, " ")
      .replace(/-+/g, "-")
      .trim()
      .slice(0, max)
      .trim() || "file"
  );
}

interface Classified {
  group: AssetGroupId;
  label: string;
  /** For ordering inside a group (page number, then version). */
  order: number;
  mimeType?: string;
  createdAt?: number;
}

const COVER_LABELS: Record<string, [string, number]> = {
  [COVER_FRONT_ID]: ["Front cover", 0],
  [COVER_BACK_ID]: ["Back cover", 9998],
  [SPINE_ID]: ["Spine", 9999],
};

type TreeLike = { nodes: Record<string, { content?: unknown; seq?: number; createdAt?: number }>; cursorId: string };

/** Version nodes oldest first, so "version 2 of 4" means the same thing every time. */
function orderedNodes(tree: TreeLike): [string, { content?: unknown; seq?: number; createdAt?: number }][] {
  return Object.entries(tree.nodes).sort(
    ([, a], [, b]) => (a.seq ?? 0) - (b.seq ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0),
  );
}

/**
 * Label every picture the book references. Precise for the places the book is
 * known to keep pictures; everything else is "other" (never dropped).
 */
export function classifyProjectBlobs(project: unknown): Map<string, Classified & { refs: string[] }> {
  const out = new Map<string, Classified & { refs: string[] }>();
  if (!project || typeof project !== "object") return out;
  const p = project as Record<string, unknown>;

  const put = (blobId: unknown, c: Classified) => {
    if (typeof blobId !== "string" || !blobId) return;
    // First (most specific, current-first) classification wins.
    if (!out.has(blobId)) out.set(blobId, { ...c, refs: [] });
  };

  // Page numbers come from the current page plan.
  const pageNo = new Map<string, number>();
  const sp = p.screenplay;
  if (isVersionTree(sp)) {
    const spreads = (sp.nodes[sp.cursorId]?.content as { spreads?: { id?: unknown }[] } | undefined)?.spreads;
    (Array.isArray(spreads) ? spreads : []).forEach((s, i) => pageNo.set(String(s.id), i + 1));
  }
  const slotLabel = (slot: string): [string, number] =>
    COVER_LABELS[slot] ?? (pageNo.has(slot) ? [`Page ${pageNo.get(slot)}`, pageNo.get(slot)!] : [`Removed or unplaced page ${slot}`, 9000]);

  const versionedTree = (tree: unknown, base: string, order: number, current: AssetGroupId, older: AssetGroupId) => {
    if (!isVersionTree(tree)) return;
    const nodes = orderedNodes(tree as TreeLike);
    // Current first, so a blob shared by the current and an old version counts as current.
    const cur = nodes.find(([id]) => id === tree.cursorId);
    const rest = nodes.filter(([id]) => id !== tree.cursorId);
    for (const [id, node] of cur ? [cur, ...rest] : rest) {
      const c = node.content as { blobId?: unknown; mimeType?: string } | undefined;
      const n = nodes.findIndex(([nid]) => nid === id) + 1;
      const isCurrent = id === tree.cursorId;
      put(c?.blobId, {
        group: isCurrent ? current : older,
        label: isCurrent ? `${base} · current (v${n} of ${nodes.length})` : `${base} · v${n} of ${nodes.length}`,
        order: order * 1000 + n,
        mimeType: c?.mimeType,
        createdAt: node.createdAt,
      });
    }
  };

  const ill = p.illustrations && typeof p.illustrations === "object" ? (p.illustrations as Record<string, unknown>) : {};
  for (const [slot, tree] of Object.entries(ill)) {
    const [label, order] = slotLabel(slot);
    versionedTree(tree, label, order, "pages", "pageVersions");
  }

  const anchors = Array.isArray(p.anchors) ? (p.anchors as Record<string, unknown>[]) : [];
  const nameOfCast = new Map<string, string>();
  anchors.forEach((a, i) => {
    const name = String(a.name ?? a.id ?? `reference ${i + 1}`);
    if (typeof a.castId === "string") nameOfCast.set(a.castId, name);
    versionedTree(a.versions, `${name} (${a.type ?? "reference"})`, i + 1, "cast", "castVersions");
  });

  const auth = p.authoringState && typeof p.authoringState === "object" ? (p.authoringState as Record<string, unknown>) : {};
  const portraits = auth.portraits && typeof auth.portraits === "object" ? (auth.portraits as Record<string, unknown>) : {};
  Object.entries(portraits).forEach(([castId, tree], i) => {
    versionedTree(tree, `${nameOfCast.get(castId) ?? castId} portrait`, 500 + i, "cast", "castVersions");
  });

  // Everything else the book points at: uploads by their field name, the rest as "other".
  for (const ref of findBlobReferences(project, 20)) {
    const known = out.get(ref.blobId);
    if (known) {
      known.refs.push(...ref.refs);
      continue;
    }
    const upload = ref.refs.some((r) => /sourceArt|SourceArt|upload/i.test(r));
    const where = ref.refs[0] ?? "";
    out.set(ref.blobId, {
      group: upload ? "uploads" : "other",
      label: upload ? `Upload · ${uploadLabel(where)}` : `Referenced at ${where}`,
      order: 0,
      refs: ref.refs,
    });
  }
  return out;
}

/** `anchors[2].sourceArt[0].blobId` → "anchors 3, source art 1". */
function uploadLabel(path: string): string {
  return path
    .replace(/\.blobId$/, "")
    .replace(/^authoringState\./, "")
    .replace(/\[(\d+)\]/g, (_, n: string) => ` ${Number(n) + 1}`)
    .replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/\./g, ", ");
}

/** Give every item a unique ZIP path: `<folder>/<NN> <label>.<ext>`. */
export function assignZipNames(items: Omit<AssetItem, "zipName">[]): AssetItem[] {
  const used = new Set<string>();
  const counters = new Map<AssetGroupId, number>();
  return items.map((it) => {
    const n = (counters.get(it.group) ?? 0) + 1;
    counters.set(it.group, n);
    const ext = extensionFor(it.contentType);
    const base = `${assetGroup(it.group).folder}/${String(n).padStart(3, "0")} ${safeFileName(it.label)}`;
    let name = `${base}.${ext}`;
    for (let i = 2; used.has(name); i += 1) name = `${base} (${i}).${ext}`;
    used.add(name);
    return { ...it, zipName: name };
  });
}

/** Sort for display and ZIP numbering: by group (registry order), then the classifier's order. */
export function groupOrder(id: AssetGroupId): number {
  return ASSET_GROUPS.findIndex((g) => g.id === id);
}

/** The README that goes in the ZIP. */
export function assetReadme(catalog: AssetCatalog, chosen: AssetItem[], failed: { item: AssetItem; error: string }[]): string {
  const lines = [
    `Assets of book "${catalog.title ?? "Untitled"}" (${catalog.key})`,
    `Exported ${new Date().toISOString()} from bucket ${catalog.bucket}.`,
    "",
    "Folders:",
    ...ASSET_GROUPS.filter((g) => chosen.some((c) => c.group === g.id)).map(
      (g) => `  ${g.folder}/  ${g.title}: ${g.description}`,
    ),
    "",
    "manifest.json lists every file with its storage path and the place in the book",
    "document that references it (the same paths as the debug export uses).",
  ];
  if (failed.length) {
    lines.push("", `${failed.length} file(s) could not be downloaded:`, ...failed.map((f) => `  ${f.item.zipName}: ${f.error}`));
  }
  const missing = chosen.filter((c) => c.exists === false);
  if (missing.length) {
    lines.push("", `${missing.length} file(s) are referenced by the book but missing from storage:`, ...missing.map((m) => `  ${m.path} (${m.label})`));
  }
  return lines.join("\n");
}

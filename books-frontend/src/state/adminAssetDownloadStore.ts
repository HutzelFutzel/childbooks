/**
 * Client store for a book's "Download assets" dialog.
 *
 * Lists the book's files (`GET /admin/projects/:key/assets`), keeps the admin's
 * ticks, then fetches the ticked files one by one and zips them here in the
 * browser, so no single backend response has to carry the whole book. The ZIP
 * holds a `manifest.json` (each file's storage path and where the book
 * references it) and a README with what could not be fetched.
 */
import { create } from "zustand";
import { zipSync, strToU8 } from "fflate";
import { backendFetch } from "../platform/backend";
import {
  ASSET_GROUPS,
  assetReadme,
  safeFileName,
  type AssetCatalog,
  type AssetGroupId,
  type AssetItem,
} from "../core/analytics/projectAssets";

export interface AssetDownloadTarget {
  key: string;
  title: string | null;
}

export type PictureSize = "original" | "web";

interface Progress {
  done: number;
  total: number;
  bytes: number;
}

interface State {
  target: AssetDownloadTarget | null;
  catalog: AssetCatalog | null;
  loading: boolean;
  error: string | null;
  selected: Set<string>;
  size: PictureSize;
  progress: Progress | null;
  open: (target: AssetDownloadTarget) => void;
  close: () => void;
  load: () => Promise<void>;
  toggle: (id: string) => void;
  setGroup: (group: AssetGroupId, on: boolean) => void;
  setSize: (size: PictureSize) => void;
  download: () => Promise<void>;
}

/** Files fetched at once. */
const PARALLEL = 4;

function defaults(catalog: AssetCatalog): Set<string> {
  const on = new Set(ASSET_GROUPS.filter((g) => g.defaultOn).map((g) => g.id));
  return new Set(catalog.items.filter((i) => on.has(i.group) && i.exists !== false).map((i) => i.id));
}

async function errorOf(res: Response, fallback: string): Promise<string> {
  try {
    return ((await res.json()) as { error?: { message?: string } }).error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

export const useAdminAssetDownload = create<State>((set, get) => ({
  target: null,
  catalog: null,
  loading: false,
  error: null,
  selected: new Set(),
  size: "original",
  progress: null,

  open(target) {
    if (get().target?.key !== target.key) set({ catalog: null, selected: new Set(), progress: null });
    set({ target, error: null });
    if (!get().catalog) void get().load();
  },
  close() {
    // A download in flight finishes in the background; only the dialog closes.
    set({ target: null });
  },

  async load() {
    const target = get().target;
    if (!target) return;
    set({ loading: true, error: null });
    try {
      const res = await backendFetch(`/admin/projects/${encodeURIComponent(target.key)}/assets`);
      if (!res.ok) throw new Error(await errorOf(res, `Could not list files (${res.status}).`));
      const catalog = (await res.json()) as AssetCatalog;
      if (get().target?.key !== target.key) return;
      set({ catalog, selected: defaults(catalog), loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : "Could not list files." });
    }
  },

  toggle(id) {
    const selected = new Set(get().selected);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    set({ selected });
  },
  setGroup(group, on) {
    const selected = new Set(get().selected);
    for (const item of get().catalog?.items ?? []) {
      if (item.group !== group || item.exists === false) continue;
      if (on) selected.add(item.id);
      else selected.delete(item.id);
    }
    set({ selected });
  },
  setSize(size) {
    set({ size });
  },

  async download() {
    const { target, catalog, selected, size } = get();
    if (!target || !catalog || get().progress) return;
    const chosen = catalog.items.filter((i) => selected.has(i.id));
    if (!chosen.length) return;
    const base = `/admin/projects/${encodeURIComponent(target.key)}/assets`;
    set({ error: null, progress: { done: 0, total: chosen.length, bytes: 0 } });
    try {
      const audit = await backendFetch(`${base}/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: chosen.map((c) => c.id), groups: [...new Set(chosen.map((c) => c.group))] }),
      });
      if (!audit.ok) throw new Error(await errorOf(audit, "The download was refused."));

      const files: Record<string, Uint8Array> = {};
      const failed: { item: AssetItem; error: string }[] = [];
      let next = 0;
      const worker = async () => {
        while (next < chosen.length) {
          const item = chosen[next++];
          try {
            const res = await backendFetch(`${base}/file?id=${encodeURIComponent(item.id)}&size=${size}`);
            if (!res.ok) throw new Error(await errorOf(res, `HTTP ${res.status}`));
            const bytes = new Uint8Array(await res.arrayBuffer());
            files[item.zipName] = bytes;
            const p = get().progress!;
            set({ progress: { ...p, done: p.done + 1, bytes: p.bytes + bytes.length } });
          } catch (err) {
            failed.push({ item, error: err instanceof Error ? err.message : String(err) });
            const p = get().progress!;
            set({ progress: { ...p, done: p.done + 1 } });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, chosen.length) }, worker));

      const manifest = {
        book: { key: catalog.key, title: catalog.title, bucket: catalog.bucket },
        exportedAt: new Date().toISOString(),
        pictureSize: size,
        files: chosen.map((c) => ({
          file: files[c.zipName] ? c.zipName : null,
          label: c.label,
          group: c.group,
          storagePath: c.path,
          contentType: c.contentType,
          bytes: c.bytes,
          existsInStorage: c.exists,
          referencedAt: c.refs,
          createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
          error: failed.find((f) => f.item.id === c.id)?.error ?? null,
        })),
      };
      files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
      files["README.txt"] = strToU8(assetReadme(catalog, chosen, failed));

      // Pictures and PDFs are already compressed: store them, which is instant.
      const zipped = zipSync(files, { level: 0 });
      const url = URL.createObjectURL(new Blob([zipped as BlobPart], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `assets-${safeFileName(catalog.title ?? "book", 40).replace(/\s+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      set({
        progress: null,
        error: failed.length ? `${failed.length} of ${chosen.length} file(s) could not be fetched; see README.txt in the ZIP.` : null,
      });
    } catch (err) {
      set({ progress: null, error: err instanceof Error ? err.message : "Download failed." });
    }
  },
}));

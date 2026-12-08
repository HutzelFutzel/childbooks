/**
 * Repositories: typed persistence on top of the platform storage backend.
 * Pure orchestration over the KeyValueStore — no React.
 */
import { createDefaultSettings, type AppSettings } from "../settings";
import { mergeGuideSessions, normalizeGuideSession, type GuideSession } from "../guide/session";
import type { ProviderId } from "../config/options";
import type { RawModel } from "../providers/types";
import type { Project } from "../types";
import type { StorageBackend } from "./types";

const SETTINGS_KEY = "settings";
/** Legacy key: ALL projects packed into one document (pre-split). */
const LEGACY_PROJECTS_KEY = "projects";
/** Per-project key prefix — each project is now its own KV document. */
const PROJECT_KEY_PREFIX = "project:";
const MODELS_KEY = (provider: ProviderId) => `models:${provider}`;
/** Per-project guide conversation. Sits beside the project, never inside it. */
const GUIDE_KEY_PREFIX = "guide:";

const projectKey = (id: string) => `${PROJECT_KEY_PREFIX}${id}`;
const isProjectKey = (key: string) => key.startsWith(PROJECT_KEY_PREFIX);
const guideKey = (projectId: string) => `${GUIDE_KEY_PREFIX}${projectId}`;

export interface CachedDiscovery {
  models: RawModel[];
  fetchedAt: number;
}

/**
 * Thrown by {@link ProjectRepository.save} when the stored project has advanced
 * past the generation the caller edited from — i.e. another tab/device saved in
 * the meantime. The caller's write is rejected (never applied) so it can prompt
 * the user to reload instead of silently overwriting the newer state.
 */
export class ProjectConflictError extends Error {
  constructor(
    public projectId: string,
    public storedRev: number,
    public baseRev: number,
  ) {
    super("This book was changed somewhere else.");
    this.name = "ProjectConflictError";
  }
}

export class SettingsRepository {
  constructor(private backend: StorageBackend) {}

  async load(): Promise<AppSettings> {
    const stored = await this.backend.kv.get<AppSettings>(SETTINGS_KEY);
    if (!stored) return createDefaultSettings();
    const defaults = createDefaultSettings();
    return {
      ...defaults,
      ...stored,
      apiKeys: { ...defaults.apiKeys, ...stored.apiKeys },
      colorHistory: stored.colorHistory ?? defaults.colorHistory,
      assets: stored.assets ?? defaults.assets,
      fulfillment: {
        ...defaults.fulfillment,
        ...stored.fulfillment,
        lulu: { ...defaults.fulfillment.lulu, ...stored.fulfillment?.lulu },
        assetHost: stored.fulfillment?.assetHost ?? defaults.fulfillment.assetHost,
      },
    };
  }

  async save(settings: AppSettings): Promise<void> {
    await this.backend.kv.set(SETTINGS_KEY, settings);
  }
}

/**
 * Persistence for projects. Each project is stored in its OWN key-value document
 * (`project:{id}`) rather than one monolithic map, so:
 *   - a save only ever rewrites the one project it touches (no cross-project
 *     read-modify-write clobbering, and no shared-document write contention), and
 *   - no single document accumulates every project's full version history, which
 *     would eventually blow Firestore's 1 MB per-document limit.
 *
 * Writes are transactional and monotonic by `updatedAt` when the backend supports
 * it, so a delayed/stale save can never overwrite a newer committed state.
 *
 * Legacy data written under the single `projects` key is migrated lazily (and
 * once) the first time projects are read.
 */
export class ProjectRepository {
  constructor(private backend: StorageBackend) {}

  /**
   * Split any legacy monolithic `projects` map into per-project documents, then
   * drop the legacy key. Stateless and idempotent: once the legacy key is gone
   * (the common case) it's a single cheap read that no-ops — so it stays correct
   * even when one repository instance outlives a user switch (guest → account),
   * where a cached "already migrated" flag would wrongly skip the new user.
   */
  private async migrateLegacy(): Promise<void> {
    const legacy = await this.backend.kv.get<Record<string, Project>>(LEGACY_PROJECTS_KEY);
    if (!legacy) return;
    if (Object.keys(legacy).length > 0) {
      await Promise.all(
        Object.values(legacy).map((p) => this.backend.kv.set(projectKey(p.id), p)),
      );
    }
    await this.backend.kv.remove(LEGACY_PROJECTS_KEY);
  }

  async list(): Promise<Project[]> {
    await this.migrateLegacy();
    if (this.backend.kv.listByPrefix) {
      const list = await this.backend.kv.listByPrefix<Project>(PROJECT_KEY_PREFIX);
      return list
        .filter((p): p is Project => Boolean(p))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }
    const keys = (await this.backend.kv.keys()).filter(isProjectKey);
    const projects = await Promise.all(
      keys.map((k) => this.backend.kv.get<Project>(k)),
    );
    return projects
      .filter((p): p is Project => Boolean(p))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async get(id: string): Promise<Project | null> {
    const direct = await this.backend.kv.get<Project>(projectKey(id));
    if (direct) return direct;
    // Fall back to the legacy map for reads that race the lazy migration.
    const legacy = await this.backend.kv.get<Record<string, Project>>(LEGACY_PROJECTS_KEY);
    return legacy?.[id] ?? null;
  }

  /**
   * Persist a project with optimistic concurrency. Uses a transactional
   * compare-and-set on `rev` when the backend supports it: the write only
   * proceeds if the stored generation still matches the one the caller edited
   * from (`project.rev`); otherwise it throws {@link ProjectConflictError} and
   * applies nothing. On success the stored (and returned) project carries the
   * incremented `rev`, which the caller must fold back into its in-memory copy so
   * the next save uses the new base.
   *
   * Backends without transactions fall back to a plain write (no cross-writer
   * protection), still returning the bumped `rev` for a consistent contract.
   */
  async save(project: Project): Promise<Project> {
    const key = projectKey(project.id);
    const baseRev = project.rev ?? 0;
    const next: Project = { ...project, rev: baseRev + 1 };
    if (this.backend.kv.update) {
      return this.backend.kv.update<Project>(key, (prev) => {
        if (prev && (prev.rev ?? 0) !== baseRev) {
          throw new ProjectConflictError(project.id, prev.rev ?? 0, baseRev);
        }
        return next;
      });
    }
    await this.backend.kv.set(key, next);
    return next;
  }

  async remove(id: string): Promise<void> {
    await this.backend.kv.remove(projectKey(id));
  }

  /**
   * Which of these pictures no OTHER stored book mentions. A copy of a book
   * shares its pictures with the original, so this must be asked before any is
   * deleted. It searches the stored text itself, so a mention anywhere in a book
   * counts, even in a field or format this code does not know. Rejects when the
   * books cannot be read; the caller must then delete nothing.
   */
  async blobsUnusedByOtherBooks(ids: string[], exceptProjectId: string): Promise<string[]> {
    if (ids.length === 0) return [];
    if (!this.backend.kv.readFreshByPrefix) return [];
    const own = projectKey(exceptProjectId);
    const books = await this.backend.kv.readFreshByPrefix(PROJECT_KEY_PREFIX);
    const others = books.filter((book) => book.key !== own);
    return ids.filter((id) => !others.some((book) => book.json.includes(id)));
  }

  /**
   * Hear how big each stored book is after every save, in bytes, when the backend can say. Returns
   * the function that stops listening; a no-op for backends that cannot measure.
   */
  onStoredSize(listener: (projectId: string, bytes: number) => void): () => void {
    return (
      this.backend.kv.onWrite?.((key, bytes) => {
        if (isProjectKey(key)) listener(key.slice(PROJECT_KEY_PREFIX.length), bytes);
      }) ?? (() => {})
    );
  }
}

/**
 * Persistence for the guided studio's conversation, one document per book.
 *
 * A sibling of the project rather than a field on it, for the reasons in
 * `core/guide/session.ts`: a remark is not an edit, so it must not consume the
 * project's `rev`, enter its undo history, or contend with its compare-and-set.
 *
 * Every read normalizes, and normalization drops anything it doesn't recognise.
 * That is safe *because* this is not a source of truth — the book holds every fact
 * and the engine derives the next step from the book alone, so the worst case for a
 * document written by an older build is a reader who lost their scrollback.
 *
 * No optimistic concurrency, deliberately. Two tabs open on one book will overwrite
 * each other's transcript, and that is the right trade: the alternative is a
 * conflict dialog about chat history, which is a worse thing to show someone than a
 * slightly-lost conversation. The book itself stays protected by `ProjectRepository`.
 */
export class GuideSessionRepository {
  constructor(private backend: StorageBackend) {}

  async load(projectId: string): Promise<GuideSession> {
    return normalizeGuideSession(await this.backend.kv.get(guideKey(projectId)));
  }

  async save(projectId: string, session: GuideSession): Promise<void> {
    await this.backend.kv.set(guideKey(projectId), session);
  }

  /**
   * Store this tab's transcript without erasing what another tab or device added
   * meanwhile (see `mergeGuideSessions`). `known` is every message id this tab has
   * held. Atomic where the backend can do it.
   */
  async saveMerged(projectId: string, session: GuideSession, known: ReadonlySet<string>): Promise<GuideSession> {
    const key = guideKey(projectId);
    const merge = (prev: unknown) => mergeGuideSessions(normalizeGuideSession(prev), session, known);
    if (this.backend.kv.update) return this.backend.kv.update<GuideSession>(key, merge);
    const next = merge(await this.backend.kv.get(key));
    await this.backend.kv.set(key, next);
    return next;
  }

  /** Forget the conversation. The book is untouched. */
  async remove(projectId: string): Promise<void> {
    await this.backend.kv.remove(guideKey(projectId));
  }
}

/** Caches the last successful model discovery per provider (local-first). */
export class ModelCacheRepository {
  constructor(private backend: StorageBackend) {}

  async get(provider: ProviderId): Promise<CachedDiscovery | null> {
    return this.backend.kv.get<CachedDiscovery>(MODELS_KEY(provider));
  }

  async set(provider: ProviderId, models: RawModel[]): Promise<void> {
    await this.backend.kv.set(MODELS_KEY(provider), {
      models,
      fetchedAt: Date.now(),
    } satisfies CachedDiscovery);
  }
}

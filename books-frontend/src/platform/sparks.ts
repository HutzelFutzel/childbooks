/**
 * Client access to the user's **Sparks** balance + ledger.
 *
 * Both are backend-authoritative (written only via the Admin SDK), so the client
 * just subscribes read-only:
 *   - balance lives on the `users/{uid}` profile doc (`sparkBalance`);
 *   - the audit trail lives under `users/{uid}/sparksLedger`.
 *
 * Rules let an owner READ both but never write them, so the figures can't be
 * forged. Purchasing/claiming goes through the backend (see `platform/payments`).
 */
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, where, type Unsubscribe } from "firebase/firestore";
import { getFirebaseAuth, getFirebaseDb } from "../lib/firebase";
import { normalizeLedgerEntry, type SparksLedgerEntry } from "../core/config/sparks";

/** Subscribe to the signed-in user's Spark balance (0 when unset / signed out). */
export function subscribeSparkBalance(cb: (balance: number) => void): Unsubscribe {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) {
    cb(0);
    return () => {};
  }
  const ref = doc(getFirebaseDb(), `users/${uid}`);
  return onSnapshot(
    ref,
    (snap) => {
      const v = snap.exists() ? (snap.get("sparkBalance") as unknown) : 0;
      cb(typeof v === "number" && Number.isFinite(v) ? v : 0);
    },
    () => cb(0),
  );
}

/** One delivery of the ledger listener. */
export interface LedgerSnapshot {
  /** Entries since `sinceMs`, newest first. */
  entries: SparksLedgerEntry[];
  /** True while the entries come from the local cache, before the server answered. */
  fromCache: boolean;
}

/** Most lines one live window holds; older ones are paged with {@link loadOlderSparkLedger}. */
const LIVE_LIMIT = 500;

/**
 * Subscribe to the signed-in user's Spark ledger since `sinceMs`, newest first.
 * Bounded so a long-time reader doesn't stream years of lines on every visit;
 * the wallet pages older history on demand.
 */
export function subscribeSparkLedger(cb: (snapshot: LedgerSnapshot) => void, sinceMs: number): Unsubscribe {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) {
    cb({ entries: [], fromCache: false });
    return () => {};
  }
  const q = query(
    collection(getFirebaseDb(), `users/${uid}/sparksLedger`),
    where("at", ">=", sinceMs),
    orderBy("at", "desc"),
    limit(LIVE_LIMIT),
  );
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const list = snap.docs.map((d) => normalizeLedgerEntry(d.id, d.data()));
      list.sort((a, b) => b.at - a.at);
      cb({ entries: list, fromCache: snap.metadata.fromCache });
    },
    () => cb({ entries: [], fromCache: false }),
  );
}

/** One page of older ledger lines (before `beforeMs`), newest first. */
export async function loadOlderSparkLedger(beforeMs: number, pageSize = 100): Promise<SparksLedgerEntry[]> {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) return [];
  const snap = await getDocs(
    query(
      collection(getFirebaseDb(), `users/${uid}/sparksLedger`),
      where("at", "<", beforeMs),
      orderBy("at", "desc"),
      limit(pageSize),
    ),
  );
  return snap.docs.map((d) => normalizeLedgerEntry(d.id, d.data()));
}

import { inArray, sql } from "drizzle-orm";

import { linkedRulebooks } from "@/db/schema";
import { getDb } from "@/lib/db";
import { putRulePicture } from "@/lib/avatars";
import { readRulebook } from "@/lib/rulebooks/read";

// The saved copies of linked rules documents (website-sql `linked_rulebooks`),
// and the check that keeps them the same as the files.
//
// The check runs when someone opens a tournament page (owner, 2026-12-30:
// "it's really the on-demand page click for live, up-to-date information
// that's most important"), after the page is on screen, and never on a timer.

export type SavedRulebook = {
  id: string;
  title: string | null;
  text: string | null;
  pictures: number;
  changedAt: number | null;
  readAt: number | null;
  /** The last check could not read the file. */
  failing: boolean;
};

/** A copy this fresh is not asked for again: two people opening one page, or
    one person going back and forth, is one read of the file. */
const FRESH_MS = 30_000;
/** A site that did not answer is asked again after this long, so a dead one
    does not hold up the loading bar on every visit. A document that is only
    private or deleted answers at once, and is asked for like any other: its
    organizer may be fixing that right now. */
const RETRY_MS = 10 * 60_000;
/** A read that never finished (the file stopped the Worker, or the Worker was
    stopped) is tried again after this long, saved copy or not. */
const UNFINISHED_MS = 2 * 60_000;
/** An address that is not a document at all is asked again after this long. */
const NOT_DOCUMENT_MS = 60 * 60_000;
/** Longer than the slowest page of documents: three at a time, 12 seconds
    each at most. */
const LEASE_MS = 60_000;
/** How long to wait for another visitor's check of the same document. */
const WAIT_MS = 15_000;
const AT_ONCE = 3;

/** The saved copies of these documents. None, rather than an error, when the
    table is not there yet or the database does not answer. */
export async function savedRulebooks(ids: readonly string[]): Promise<Map<string, SavedRulebook>> {
  if (!ids.length) return new Map();
  try {
    const rows = await getDb()
      .select({
        id: linkedRulebooks.id,
        title: linkedRulebooks.title,
        text: linkedRulebooks.body,
        pictures: linkedRulebooks.pictures,
        changedAt: linkedRulebooks.changedAt,
        readAt: linkedRulebooks.readAt,
        lastError: linkedRulebooks.lastError,
      })
      .from(linkedRulebooks)
      .where(inArray(linkedRulebooks.id, [...ids]));
    return new Map(
      rows.map(({ lastError, changedAt, readAt, ...row }) => [
        row.id,
        { ...row, changedAt: changedAt?.getTime() ?? null, readAt: readAt?.getTime() ?? null, failing: lastError !== null },
      ]),
    );
  } catch (error) {
    console.error("linked rulebooks unavailable", error);
    return new Map();
  }
}

/** One short text for what a page shows of these documents: it changes when a
    document's text does. */
export function rulebooksVersion(ids: readonly string[], saved: ReadonlyMap<string, SavedRulebook>): string {
  return [...ids]
    .sort()
    .map((id) => {
      const row = saved.get(id);
      return row?.text ? String(row.changedAt ?? 0) : "-";
    })
    .join(".");
}

/**
 * Reads again every one of these documents that is due, and answers with the
 * version of what is then saved. The caller compares it with the version its
 * page was drawn from.
 *
 * The lease is claimed in the same statement that makes or finds the row, so
 * of many visitors arriving together one reads the file and the others wait
 * for that read instead of repeating it.
 */
export async function checkRulebooks(ids: readonly string[]): Promise<string> {
  if (!ids.length) return "";
  const db = getDb();
  const now = Date.now();
  // D1 keeps timestamp_ms as whole milliseconds.
  const due = sql`(${linkedRulebooks.leaseUntil} IS NULL OR ${linkedRulebooks.leaseUntil} < ${now}) AND (${linkedRulebooks.checkedAt} IS NULL OR ${linkedRulebooks.checkedAt} < ${now} - CASE WHEN ${linkedRulebooks.leaseUntil} IS NOT NULL THEN ${UNFINISHED_MS} WHEN ${linkedRulebooks.body} IS NOT NULL OR ${linkedRulebooks.lastError} IN ('gone', 'not_shared', 'no_text') THEN ${FRESH_MS} WHEN ${linkedRulebooks.lastError} = 'not_document' THEN ${NOT_DOCUMENT_MS} ELSE ${RETRY_MS} END)`;
  const claimed = await db
    .insert(linkedRulebooks)
    // `checked_at` is set before the read too. A finished read clears the
    // lease, so a lease that ran out marks one that did not finish.
    .values(ids.map((id) => ({ id, leaseUntil: new Date(now + LEASE_MS), checkedAt: new Date(now), createdAt: new Date(now) })))
    .onConflictDoUpdate({
      target: linkedRulebooks.id,
      set: { leaseUntil: new Date(now + LEASE_MS), checkedAt: new Date(now) },
      setWhere: due,
    })
    .returning({ id: linkedRulebooks.id, body: linkedRulebooks.body, fingerprint: linkedRulebooks.fingerprint, etag: linkedRulebooks.etag });

  const queue = [...claimed];
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) await checkOne(row);
    }),
  );
  if (claimed.length < ids.length) await waitForOthers(ids.filter((id) => !claimed.some((row) => row.id === id)));
  return rulebooksVersion(ids, await savedRulebooks(ids));
}

async function checkOne(row: { id: string; body: string | null; fingerprint: string | null; etag: string | null }): Promise<void> {
  const read = await readRulebook(row.id, row.body === null ? undefined : row);
  const at = new Date();
  const found =
    read.status === "failed"
      ? { lastError: read.reason }
      : read.status === "same"
        ? { lastError: null, readAt: at }
        : {
            lastError: null,
            readAt: at,
            title: read.title,
            body: read.text,
            pictures: read.pictures,
            fingerprint: read.fingerprint,
            etag: read.etag,
            // A new export of the same words is not a change to show.
            ...(read.text === row.body ? {} : { changedAt: at }),
          };
  try {
    // The pictures first: a saved text never names one that is not there.
    if (read.status === "text") for (const file of read.files) await putRulePicture(file);
    await getDb()
      .update(linkedRulebooks)
      .set({ ...found, checkedAt: at, leaseUntil: null })
      .where(inArray(linkedRulebooks.id, [row.id]));
  } catch (error) {
    // The lease runs out by itself.
    console.error("linked rulebook not saved", row.id, error);
  }
}

async function waitForOthers(ids: readonly string[]): Promise<void> {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const rows = await getDb()
      .select({ leaseUntil: linkedRulebooks.leaseUntil })
      .from(linkedRulebooks)
      .where(inArray(linkedRulebooks.id, [...ids]));
    if (!rows.some((row) => row.leaseUntil && row.leaseUntil.getTime() > Date.now())) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

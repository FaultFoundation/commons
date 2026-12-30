import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Finish `work` after the response is sent, or say that this can't be done.
 *  `work` must handle its own errors: nobody is left to catch them. */
export function runAfterResponse(work: Promise<unknown>): boolean {
  try {
    getCloudflareContext().ctx.waitUntil(work);
    return true;
  } catch {
    return false;
  }
}

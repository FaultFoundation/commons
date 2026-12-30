import { tournamentRuleDocuments } from "@/lib/external-tournaments";
import { runAfterResponse } from "@/lib/after-response";
import { refreshRequestCheck } from "@/lib/external-refresh";
import { checkRulebooks } from "@/lib/rulebooks/store";

// POST /api/tournaments/external/<id>/rulebooks: the tournament page calls
// this when it opens, for every visitor, to check the rules documents the
// tournament links to (components/dashboard/tournaments/RulebookCheck.tsx).
//
// No session is read, so the request is checked as the tournament refresh is
// (`refreshRequestCheck`), and what it can cost is bounded here: the only
// input is a tournament id, the documents are the ones that stored tournament
// names (never an address from the request), at most MAX_DOCUMENTS of them,
// and each is read at most once in 30 seconds whoever is asking
// (lib/rulebooks/store.ts). The answer is only a version, no text.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** Decode a route param, tolerating a malformed sequence rather than throwing. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const check = refreshRequestCheck(request);
  if (check !== "ok") {
    return Response.json({ error: check }, { status: 403, headers: NO_STORE });
  }
  const documents = await tournamentRuleDocuments(safeDecode((await params).id));
  try {
    const work = checkRulebooks(documents.map((document) => document.id));
    // A visitor who leaves early does not cut the read off for the next one.
    runAfterResponse(work.catch(() => undefined));
    return Response.json({ version: await work }, { headers: NO_STORE });
  } catch (error) {
    // No table yet, or no database: the page keeps what it shows.
    console.error("rulebook check failed", error);
    return Response.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}

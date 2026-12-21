import {
  refreshRequestCheck,
  requestExternalRefresh,
} from "@/lib/external-refresh";

// POST /api/tournaments/external/<id>/refresh — the branded external view calls
// this on open to top up a stale bracket, for every visitor: the tournament
// pages are public, and a signed-out visitor should not read an older bracket
// than a member. No session is read. What makes that safe is in
// `refreshRequestCheck` (lib/external-refresh.ts): the request must come from
// this site and not from a crawler, and the scraper bounds the cost with a
// per-tournament lease and an hourly cap whoever is asking. The only input is
// the tournament id, and nothing about a member is involved. Returns
// { refreshed } so the client only re-renders when something actually changed.
// Reads the request-scoped env, so force-dynamic.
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const check = refreshRequestCheck(request);
  if (check !== "ok") {
    return Response.json({ error: check }, { status: 403, headers: NO_STORE });
  }
  const { id } = await params;
  const outcome = await requestExternalRefresh(safeDecode(id));
  return Response.json(outcome, { headers: NO_STORE });
}

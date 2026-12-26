import { refreshRequestCheck, requestOrganizerRefresh } from "@/lib/external-refresh";
import { resolveOrganizer } from "@/lib/organizers";

// POST /api/organizers/<number>/refresh  { account, skip }
//
// An organizer's page calls this when it is opened, for every visitor: the
// page is public, like a tournament's. No session is read. It asks the
// scraper to check ONE of the organizer's accounts on its platform (profile,
// what it created, what it helps run) and answers only whether anything
// changed and whether more is left.
//
// What makes that safe is the same as the tournament refresh
// (lib/external-refresh.ts `refreshRequestCheck`): the request must come from
// this site and not from a crawler, and the scraper bounds the cost whoever
// asks (an organizer with everything stored is left for hours, one round at
// a time across all organizers, a cap per hour). The account must be one the
// numbered organizer really has, so the only thing a caller can choose is
// which stored organizer is checked.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ number: string }> },
) {
  const check = refreshRequestCheck(request);
  if (check !== "ok") {
    return Response.json({ error: check }, { status: 403, headers: NO_STORE });
  }
  const { number } = await params;
  if (!/^[1-9]\d{0,9}$/.test(number)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  const body = (await request.json().catch(() => ({}))) as { account?: unknown; skip?: unknown };
  const organizer = await resolveOrganizer(Number(number));
  const account = organizer?.accounts.find((a) => a.rowId === body.account);
  if (!account) {
    return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  const skip =
    typeof body.skip === "number" && Number.isFinite(body.skip)
      ? Math.min(5000, Math.max(0, Math.trunc(body.skip)))
      : 0;
  const outcome = await requestOrganizerRefresh(account.rowId, skip);
  return Response.json(outcome, { headers: NO_STORE });
}

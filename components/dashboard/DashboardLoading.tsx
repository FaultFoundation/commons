import { PageLoading } from "@/components/PageLoading";

/** The shape of a page of tournament tiles, with nothing in it: the featured
    tile (unless `hero` is false) and six cards. */
export function TournamentTilesSkeleton({ hero = true }: { hero?: boolean }) {
  return (
    <>
      {hero ? <div className="ff-skel ff-skel-hero" /> : null}
      <div className="ff-tcard-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div className="ff-skel-card" key={i}>
            <div className="ff-skel ff-skel-card__banner" />
            <div className="ff-skel-card__body">
              <div className="ff-skel ff-skel-line ff-skel-line--sm" />
              <div className="ff-skel ff-skel-line" />
              <div className="ff-skel ff-skel-line ff-skel-line--sm" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** The tournament skeleton, shared by member routes inside the persistent shell. */
export function DashboardLoading() {
  return (
    <div role="status" aria-label="Loading page content">
      <span className="screen-reader-text">Loading page content…</span>
      <PageLoading label="Loading the page…" />
      <div className="ff-bubble-grid ff-bubble-grid--single" aria-hidden="true">
        <TournamentTilesSkeleton />
      </div>
    </div>
  );
}

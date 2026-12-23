import type { ReactNode } from "react";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";

export type DetailLine = { label: string; node: ReactNode };

/**
 * The right-hand Details panel: a key and value list split by hairlines.
 * One component for a tournament page and a league page, so the two read the
 * same and a line added to one is styled like the other's.
 */
export function DetailsPanel({ details, className }: { details: DetailLine[]; className?: string }) {
  if (details.length === 0) return null;
  return (
    <Bubble title="Details" className={className}>
      <dl className="ff-tfacts">
        {details.map((detail) => (
          <div className="ff-tfacts__item" key={detail.label}>
            <dt className="ff-tfacts__label">{detail.label}</dt>
            <dd className="ff-tfacts__value">{detail.node}</dd>
          </div>
        ))}
      </dl>
    </Bubble>
  );
}

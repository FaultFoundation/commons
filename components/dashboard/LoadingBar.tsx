"use client";

import { useEffect, useState } from "react";

// The site's one loading bar (owner, 2026-12-29: the Statistics bar everywhere
// the small pulsing dot was). None of these requests report real progress, so
// the fill eases toward 92% and the parent unmounts it when the answer lands.

/** The bar alone. `compact` is the short one that sits in a row of buttons. */
export function LoadingBar({ compact = false }: { compact?: boolean }) {
  const [pct, setPct] = useState(6);

  useEffect(() => {
    // Slows as it climbs so it never looks stalled or done.
    const timer = setInterval(
      () => setPct((p) => (p >= 92 ? 92 : p + Math.max(0.4, (92 - p) * 0.05))),
      110,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <span className={`ff-owload__track${compact ? " ff-owload__track--compact" : ""}`} aria-hidden="true">
      <span className="ff-owload__bar" style={{ width: `${pct}%` }} />
    </span>
  );
}

/** "Updating…" with the compact bar: a background refresh of a page that is
    already showing what is stored. */
export function UpdatingBar() {
  return (
    <span className="ff-ext-refresh" aria-live="polite">
      Updating…
      <LoadingBar compact />
    </span>
  );
}

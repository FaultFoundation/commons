"use client";

import { useEffect, useState } from "react";

// The site's one loading bar. None of the requests behind it report real
// progress, so the fill eases toward 92% and the parent unmounts it when the
// answer lands. Statistics shows it inside its loading card; everything else
// shows it in the bubble under the site header (components/PageLoading.tsx).
export function LoadingBar() {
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
    <span className="ff-owload__track" aria-hidden="true">
      <span className="ff-owload__bar" style={{ width: `${pct}%` }} />
    </span>
  );
}

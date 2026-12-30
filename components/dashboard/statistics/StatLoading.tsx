"use client";

import { useEffect, useState } from "react";

import { LoadingBar } from "@/components/dashboard/LoadingBar";

// The loading state for Player Data: a climbing progress bar with rotating
// status labels while /api/statistics/player collects from OverFast (a few
// seconds). The bar itself is the shared LoadingBar.

const STAGES = [
  "Checking your Overwatch profile…",
  "Collecting your career stats…",
  "Crunching the numbers…",
  "Building your dashboard…",
];

export function StatLoading() {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const labels = setInterval(
      () => setStage((s) => Math.min(s + 1, STAGES.length - 1)),
      1500,
    );
    return () => clearInterval(labels);
  }, []);

  return (
    <section
      className="ff-card ff-bubble ff-bubble--full ff-owload"
      aria-live="polite"
      aria-busy="true"
    >
      <p className="ff-owload__label">{STAGES[stage]}</p>
      <LoadingBar />
      <p className="ff-owload__hint">
        Pulling your latest stats from Overwatch — this can take a few seconds.
      </p>
    </section>
  );
}

"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { LoadingBar } from "@/components/dashboard/LoadingBar";

// One loading bubble for the whole portal (owner, 2026-12-29: the Statistics
// loader, "a breadcrumb style separate bubble below the top banner"), in place
// of an indicator beside each button. Whatever is loading renders
// <PageLoading label="…" /> for as long as it runs; the shell shows the bubble
// while any is mounted. The bubble holds only the bar (owner, 2026-12-29); the
// newest label is for screen readers.

let running: { label: string }[] = [];
const listeners = new Set<() => void>();

function set(next: typeof running) {
  running = next;
  listeners.forEach((listener) => listener());
}

/** Adds a load; the returned function ends it. */
function start(label: string): () => void {
  const load = { label };
  set([...running, load]);
  return () => set(running.filter((other) => other !== load));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const MARK = "data-page-loading";

/** Shows nothing itself: turns the bubble on while it is mounted. */
export function PageLoading({ label }: { label: string }) {
  useEffect(() => start(label), [label]);
  return <span hidden {...{ [MARK]: label }} />;
}

/** The bubble itself. Rendered once, by DashboardShell. Never on in the
    server's HTML, so a search engine doesn't index a loading message. */
export function LoadingBubble() {
  const label = useSyncExternalStore(
    subscribe,
    () => running.at(-1)?.label ?? null,
    () => null,
  );
  // Stays a moment after the last load ends, so one that follows straight on
  // (a page arriving, then its list) carries the bar on instead of restarting it.
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setShown(label), label ? 0 : 300);
    return () => clearTimeout(timer);
  }, [label]);

  // A page opened by its address: React leaves a loading.tsx placeholder
  // inert while the server is still sending the page, so the PageLoading in
  // it never runs. Its mark is in the document all the same, and goes when
  // the page takes the placeholder's place.
  useEffect(() => {
    const mark = () => document.querySelector(`[${MARK}]`);
    const first = mark();
    if (!first) return;
    const end = start(first.getAttribute(MARK) ?? "");
    const observer = new MutationObserver(() => {
      if (!mark()) stop();
    });
    const stop = () => {
      observer.disconnect();
      end();
    };
    observer.observe(document.body, { childList: true, subtree: true });
    return stop;
  }, []);

  return (
    <div className="ff-loading" role="status">
      {shown ? (
        <div className="ff-loading__bubble">
          <span className="screen-reader-text">{shown}</span>
          <LoadingBar />
        </div>
      ) : null}
    </div>
  );
}

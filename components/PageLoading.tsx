"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { LoadingBar } from "@/components/dashboard/LoadingBar";

// One loading bar for the whole site, under the header (owner, 2026-12-29:
// "across the bottom beneath the top banner ... sitewide"), in place of an
// indicator beside each button. Whatever is loading renders <PageLoading />
// for as long as it runs; the header shows the bar while any is mounted.

let running = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  running += by;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const MARK = "data-page-loading";

/** Shows nothing itself: turns the header's bar on while it is mounted. */
export function PageLoading() {
  useEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
  return <span hidden {...{ [MARK]: "" }} />;
}

/** The bar itself. Rendered once, by SiteHeader. Never on in the server's
    HTML, so a search engine doesn't index a loading message. */
export function HeaderLoadingBar() {
  const loading = useSyncExternalStore(subscribe, () => running > 0, () => false);
  // Stays a moment after the last load ends, so one that follows straight on
  // (a page arriving, then its list) carries the bar on instead of restarting it.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(loading), loading ? 0 : 300);
    return () => clearTimeout(timer);
  }, [loading]);

  // A page opened by its address: React leaves a loading.tsx placeholder
  // inert while the server is still sending the page, so the PageLoading in
  // it never runs. Its mark is in the document all the same, and goes when
  // the page takes the placeholder's place.
  useEffect(() => {
    const waiting = () => document.querySelector(`[${MARK}]`) !== null;
    if (!waiting()) return;
    change(1);
    let on = true;
    const stop = () => {
      if (!on) return;
      on = false;
      observer.disconnect();
      change(-1);
    };
    const observer = new MutationObserver(() => {
      if (!waiting()) stop();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return stop;
  }, []);

  return (
    <div className="ff-header__loading" role="status">
      {shown ? (
        <>
          <span className="screen-reader-text">Loading…</span>
          <LoadingBar />
        </>
      ) : null}
    </div>
  );
}

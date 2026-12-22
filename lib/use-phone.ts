"use client";

import { useSyncExternalStore } from "react";

import { PHONE_QUERY } from "@/lib/phone-menu";

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Whether the page is at phone width (767.98px and below).
 *
 * False on the server and for the hydrating render, then the real answer, so
 * the server's HTML is always the wide layout and never mismatches. Use it for
 * what a phone shows DIFFERENTLY (other words, another order); anything that
 * is only laid out differently belongs in the stylesheet's phone block, which
 * applies before any script runs.
 */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

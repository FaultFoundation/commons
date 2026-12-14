"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { pageView } from "@/lib/analytics-client";

/**
 * Google Analytics for the public pages only. Mounted once, in the root
 * layout: it reports each page the visitor reaches to lib/analytics-client.ts,
 * which decides whether that page is measured (lib/analytics-shared.ts) and
 * does all the sending.
 *
 * Reads only `usePathname()`: `useSearchParams` would need a Suspense boundary
 * in the root layout, and calling `headers()` there would make every route —
 * including the static landing page — dynamic. The campaign tags a link
 * carries are read from the address bar inside the effect instead.
 */
export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    pageView(pathname);
  }, [pathname]);

  return null;
}

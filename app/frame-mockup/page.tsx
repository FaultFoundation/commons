import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FrameMockup } from "./FrameMockup";

// TEMPORARY: a page of made-up brackets for looking at PanZoomFrame. It is a
// 404 in any build, and is deleted before this branch is merged.
export const metadata: Metadata = { title: "Frame mock-up", robots: { index: false } };

export default function FrameMockupPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="ff-bracket-page">
      <FrameMockup />
    </main>
  );
}

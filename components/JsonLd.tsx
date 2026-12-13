import type { JsonLdObject } from "@/lib/seo";

/**
 * schema.org structured data as `<script type="application/ld+json">` (the
 * builders are in lib/seo.ts). `dangerouslySetInnerHTML` is safe here because
 * the payload is JSON we serialize ourselves, and every `<` is escaped to
 * `<` so a value
 * carrying organizer-written text (a tournament or organizer name) can never
 * close the script element. JSON parsers read the escape back as `<`.
 */
export function JsonLd({ data }: { data: JsonLdObject | JsonLdObject[] }) {
  const items = Array.isArray(data) ? data : [data];
  return (
    <>
      {items.map((item, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item).replace(/</g, "\\u003c") }}
        />
      ))}
    </>
  );
}

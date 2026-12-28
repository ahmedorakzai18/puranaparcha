import {
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  serializeJsonLd,
} from "../lib/seo-policy";

export { buildBreadcrumbJsonLd, buildItemListJsonLd, serializeJsonLd };

type JsonLdProps = {
  data: Record<string, unknown>;
};

export function JsonLd({ data }: JsonLdProps) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: serializeJsonLd(data),
      }}
    />
  );
}

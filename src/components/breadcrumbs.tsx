import Link from "next/link";

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

type BreadcrumbsProps = {
  items: BreadcrumbItem[];
  backLabel: string;
  backHref: string;
};

/**
 * Renders the destination-labelled Back link (sticky under the site header so
 * the same top link stays reachable while scrolling) followed by an accessible
 * breadcrumb trail (parent link on mobile, full trail on sm+ screens).
 *
 * Returns a fragment so the sticky Back link's containing block is the full
 * page container rather than a short wrapper div.
 */
export default function Breadcrumbs({
  items,
  backLabel,
  backHref,
}: BreadcrumbsProps) {
  const parentItem = items.length >= 2 ? items[items.length - 2] : undefined;

  return (
    <>
      <div
        data-sticky-back-link=""
        className="sticky top-[calc(3.5rem+1px)] z-20 -mx-4 -mt-5 border-b border-rule bg-background px-4 py-0.5 sm:-mx-6 sm:-mt-6 sm:px-6 lg:-mx-8 lg:px-8"
      >
        <Link
          href={backHref}
          className="-ml-1.5 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-control px-1.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink motion-reduce:transition-none sm:text-xs"
        >
          <span aria-hidden="true" className="shrink-0">
            &larr;
          </span>
          <span className="min-w-0 break-words">{backLabel}</span>
        </Link>
      </div>

      <nav aria-label="Breadcrumb" className="-mt-3 min-w-0 text-xs text-ink-muted">
        {parentItem?.href && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:hidden">
            <span className="shrink-0">In:</span>
            <Link
              href={parentItem.href}
              className="inline-flex min-h-11 min-w-0 items-center font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 break-words hover:text-ink"
            >
              {parentItem.label}
            </Link>
          </div>
        )}

        <ol className="hidden min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex">
          {items.map((item, index) => {
            const isLast = index === items.length - 1;
            return (
              <li
                key={`${item.label}-${index}`}
                className="flex min-w-0 max-w-full items-center gap-2"
              >
                {index > 0 && (
                  <span aria-hidden="true" className="shrink-0">
                    /
                  </span>
                )}
                {item.href && !isLast ? (
                  <Link
                    href={item.href}
                    className="min-w-0 py-1 font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 break-words hover:text-ink hover:decoration-ink"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? "page" : undefined}
                    className="min-w-0 py-1 font-semibold text-ink break-words"
                  >
                    {item.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}

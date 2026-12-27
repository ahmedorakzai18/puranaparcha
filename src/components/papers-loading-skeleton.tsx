type PapersLoadingSkeletonProps = {
  heading: string;
};

/**
 * Neutral Suspense fallback used on filtered route pages before client query
 * parameters are available, so unfiltered listings never flash.
 */
export default function PapersLoadingSkeleton({
  heading,
}: PapersLoadingSkeletonProps) {
  return (
    <div
      className="flex flex-col gap-5"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-col gap-2 border-b border-rule pb-4">
        <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink break-words">
          {heading}
        </h1>
        <div className="h-4 w-56 max-w-full animate-pulse rounded-control bg-surface-subtle" />
      </div>

      <div className="border border-rule bg-surface p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="h-10 animate-pulse rounded-control bg-surface-subtle" />
          <div className="h-10 animate-pulse rounded-control bg-surface-subtle" />
          <div className="h-10 animate-pulse rounded-control bg-surface-subtle" />
        </div>
      </div>

      <div className="divide-y divide-rule border border-rule bg-surface">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-2 px-4 py-3.5">
            <div className="h-4 w-2/3 animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-3 w-1/3 animate-pulse rounded-control bg-surface-subtle" />
          </div>
        ))}
      </div>

      <span className="sr-only">Loading filtered paper listings...</span>
    </div>
  );
}

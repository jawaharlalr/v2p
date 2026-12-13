import React from 'react';

export function SkeletonBlock({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={`skeleton-shimmer rounded-md bg-slate-200 ${className}`}
    />
  );
}

export function ProcessingBadge({ label = 'Loading' }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-[11px] font-bold text-orange-800">
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-500 opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-orange-600" />
      </span>
      <span>{label}</span>
    </span>
  );
}

export function RoutePageSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8 space-y-6">
      <span className="sr-only">Loading</span>
      <div className="border-b border-slate-200 pb-4 space-y-2.5">
        <SkeletonBlock className="h-3 w-28" />
        <SkeletonBlock className="h-8 w-72 max-w-full" />
        <SkeletonBlock className="h-4 w-96 max-w-full" />
      </div>

      <div className="space-y-4">
        {[1, 2].map((key) => (
          <div key={key} className="workshop-card rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-4">
              <SkeletonBlock className="h-20 w-24 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2.5">
                <SkeletonBlock className="h-5 w-48" />
                <SkeletonBlock className="h-3.5 w-36" />
                <SkeletonBlock className="h-6 w-44" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <SkeletonBlock className="h-12" />
              <SkeletonBlock className="h-12" />
              <SkeletonBlock className="h-12" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CartPageSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <span className="sr-only">Loading</span>
      <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3 w-20" />
          <SkeletonBlock className="h-9 w-64" />
        </div>
        <SkeletonBlock className="h-11 w-44 rounded-lg" />
      </div>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-4 lg:col-span-7">
          {[1, 2].map((item) => (
            <div key={item} className="workshop-card rounded-xl p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4 flex-1">
                <SkeletonBlock className="h-24 w-28 shrink-0 rounded-lg" />
                <div className="flex-1 space-y-2.5">
                  <SkeletonBlock className="h-5 w-44" />
                  <div className="flex flex-wrap gap-1.5">
                    <SkeletonBlock className="h-5 w-24" />
                    <SkeletonBlock className="h-5 w-20" />
                    <SkeletonBlock className="h-5 w-16" />
                  </div>
                  <SkeletonBlock className="h-3.5 w-56" />
                </div>
              </div>
              <div className="space-y-2 sm:items-end flex flex-col">
                <SkeletonBlock className="h-7 w-24" />
                <SkeletonBlock className="h-10 w-28 rounded-lg" />
              </div>
            </div>
          ))}
        </div>

        <div className="workshop-card rounded-xl p-6 lg:col-span-5 space-y-4">
          <SkeletonBlock className="h-6 w-40" />
          <SkeletonBlock className="h-16 w-full rounded-lg" />
          <SkeletonBlock className="h-11 w-full rounded-lg" />
          <SkeletonBlock className="h-11 w-full rounded-lg" />
          <SkeletonBlock className="h-12 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export function OrdersPageSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <span className="sr-only">Loading</span>
      <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3 w-28" />
          <SkeletonBlock className="h-9 w-72" />
          <SkeletonBlock className="h-4 w-80 max-w-full" />
        </div>
        <SkeletonBlock className="h-11 w-40 rounded-lg" />
      </div>

      <div className="space-y-4">
        {[1, 2, 3].map((row) => (
          <div key={row} className="workshop-card rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-2">
                <SkeletonBlock className="h-5 w-40" />
                <SkeletonBlock className="h-3.5 w-52" />
              </div>
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-6 w-28 rounded-full" />
                <SkeletonBlock className="h-6 w-20" />
              </div>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((step) => (
                <SkeletonBlock key={step} className="h-2.5 rounded-full" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QuoteEstimateSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded bg-white p-2 border border-slate-200 space-y-1.5">
          <SkeletonBlock className="h-2.5 w-20" />
          <SkeletonBlock className="h-4 w-16" />
        </div>
        <div className="rounded bg-white p-2 border border-slate-200 space-y-1.5">
          <SkeletonBlock className="h-2.5 w-20" />
          <SkeletonBlock className="h-4 w-14" />
        </div>
        <div className="col-span-2 rounded bg-white p-2 border border-slate-200 space-y-1.5">
          <SkeletonBlock className="h-2.5 w-24" />
          <SkeletonBlock className="h-4 w-28" />
        </div>
      </div>
    </div>
  );
}

export function QuoteDropzoneSkeleton({ showLabel = false }) {
  return (
    <div role="status" aria-live="polite" className="mt-3 flex flex-col items-center gap-2 w-full max-w-xs">
      <div className="relative w-full h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="skeleton-bar h-full w-2/5 rounded-full bg-gradient-to-r from-[#FC5E00] to-[#FD8300]" />
      </div>
      {showLabel ? (
        <span className="text-xs font-bold text-orange-700">Loading</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );
}

import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="w-full min-h-[calc(100vh-3.5rem)] bg-[#FDFBF8] px-4 sm:px-10 lg:px-14 py-8 sm:py-12">
      {/* Editorial Header Skeleton */}
      <div className="max-w-2xl mb-8 sm:mb-12 pb-6 border-b border-[#EAE5DF]">
        <Skeleton className="h-3 w-28 mb-3" />
        <Skeleton className="h-8 sm:h-10 w-64 sm:w-80 mb-3" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>

      {/* 4-Column Product / Collection Grid Skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-8">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={`global-skel-${i}`} className="flex flex-col">
            <Skeleton className="aspect-[3/4] w-full mb-3" />
            <Skeleton className="h-4 w-3/4 mb-1.5" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

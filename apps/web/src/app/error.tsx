"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="card mx-auto my-16 max-w-lg space-y-4 p-8 text-center">
      <h2 className="text-xl font-bold text-fg">Something went wrong</h2>
      <p className="text-sm text-fg-muted">{error.message || "An unexpected error occurred while rendering this page."}</p>
      <div className="flex justify-center gap-3 pt-2">
        <button type="button" onClick={() => reset()} className="btn-primary">
          Try again
        </button>
        <Link href="/" className="btn-ghost">
          Back to explore
        </Link>
      </div>
    </div>
  );
}

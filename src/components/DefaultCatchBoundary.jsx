"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export function DefaultCatchBoundary({ error, reset }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-4 py-24 text-center">
      <p className="font-heading text-xl font-semibold tracking-tight">Something went wrong</p>
      <p className="max-w-lg text-sm text-muted-foreground">{error?.message || "An unexpected error occurred."}</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => (reset ? reset() : window.location.reload())}>
          Try again
        </Button>
        <Button asChild>
          <Link href="/">Home</Link>
        </Button>
      </div>
    </div>
  );
}

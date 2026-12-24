"use client";

import { DefaultCatchBoundary } from "@/components/DefaultCatchBoundary";

export default function Error({ error, reset }) {
  return <DefaultCatchBoundary error={error} reset={reset} />;
}

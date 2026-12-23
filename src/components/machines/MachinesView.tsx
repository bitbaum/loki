"use client";

import { Suspense } from "react";
import { ComputePage } from "@/components/redesign/compute/ComputePage";

/** Compute, rebuilt: the same answers, from one reading. */
export function MachinesView() {
  return (
    <Suspense fallback={null}>
      <ComputePage />
    </Suspense>
  );
}

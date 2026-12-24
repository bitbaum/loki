"use client";

import { useEffect } from "react";
import { rememberVisitor, type VisitorMemory } from "@/lib/visitor-memory";

/** Keeps, in this browser only, what the page it is on shows happened. */
export function RememberVisitor({ as }: { as: VisitorMemory }) {
  useEffect(() => rememberVisitor(as), [as]);
  return null;
}

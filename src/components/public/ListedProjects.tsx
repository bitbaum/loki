"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ListedProject } from "@/lib/register/public-register";

const ListedProjectsContext = createContext<Promise<ListedProject[]> | null>(null);

/**
 * Hands every public footer /fleet's listed projects. The root layout starts
 * the read and does not wait for it, so no page is held up by a footer. A
 * context, because the footer is also drawn inside client pages (sign-in, the
 * error page), which cannot read the database themselves.
 */
export function ListedProjectsProvider({
  projects,
  children,
}: {
  projects: Promise<ListedProject[]>;
  children: ReactNode;
}) {
  return (
    <ListedProjectsContext.Provider value={projects}>{children}</ListedProjectsContext.Provider>
  );
}

export function useListedProjects(): Promise<ListedProject[]> | null {
  return useContext(ListedProjectsContext);
}

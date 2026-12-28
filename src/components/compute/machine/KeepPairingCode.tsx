"use client";

import { useEffect } from "react";
import { codeInAddress, keepCode } from "@/lib/compute/kept-code";

/** On the sign-in page: keeps the code of a machine somebody is adding (lib/compute/kept-code.ts). */
export function KeepPairingCode() {
  useEffect(() => {
    const code = codeInAddress(window.location.hash);
    if (!code) return;
    keepCode(code);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);
  return null;
}

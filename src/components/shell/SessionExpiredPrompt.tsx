"use client";

import { useEffect, useId, useRef, useState } from "react";
import { getSession } from "next-auth/react";
import { Modal } from "@/components/ui/modal";
import { ROUTES } from "@/config/auth";
import { signInAgainHref, worthAskingTheSession } from "@/lib/session-expired";

/**
 * One prompt for a session that ended, for every request the app makes
 * (redesign PRD 6.1.1 "Found live" item 4). A request answered 401 used to
 * surface as "HTTP 401", an empty panel, or a redirect that lost what was
 * being typed.
 *
 * It watches the page's own requests. On a 401 from Loki's API it asks
 * whether there is still a session; only when there is none does it open.
 * "Sign in again" opens the sign-in page beside this one, so the screen and
 * anything typed on it stay as they are; coming back to this tab signed in
 * closes the prompt.
 */
export function SessionExpiredPrompt() {
  const [expired, setExpired] = useState(false);
  const [back, setBack] = useState(false);
  const titleId = useId();
  const asking = useRef(false);

  // Watch every request this page makes.
  useEffect(() => {
    const original = window.fetch;
    const ask = async () => {
      if (asking.current) return;
      asking.current = true;
      try {
        const session = await getSession();
        if (!session?.user) setExpired(true);
      } catch {
        // The session could not be asked about: say nothing rather than guess.
      } finally {
        asking.current = false;
      }
    };
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await original(...args);
      try {
        const target = args[0];
        const url =
          typeof target === "string" ? target : target instanceof URL ? target.href : target.url;
        if (worthAskingTheSession(response.status, url, window.location.origin)) void ask();
      } catch {
        // Never let the watcher break the request it watched.
      }
      return response;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  // Back on this tab after signing in beside it: close, and say so.
  useEffect(() => {
    if (!expired) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const session = await getSession().catch(() => null);
      if (session?.user) {
        setExpired(false);
        setBack(true);
      }
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [expired]);

  // "You are signed in again" stays for a moment, then goes.
  useEffect(() => {
    if (!back) return;
    const t = window.setTimeout(() => setBack(false), 8000);
    return () => window.clearTimeout(t);
  }, [back]);

  if (back) {
    return (
      <p className="ui-session-back" role="status">
        You are signed in again. Nothing you typed was lost; send it once more.
      </p>
    );
  }
  if (!expired) return null;
  return (
    <Modal onClose={() => setExpired(false)} size="sm" labelledBy={titleId}>
      <h2 id={titleId} className="text-lg font-semibold text-text-primary">
        You were signed out
      </h2>
      <p className="text-sm text-text-secondary">
        Your session ended, so Loki could not do that. Sign in again; this screen and anything you
        typed stay as they are.
      </p>
      <a
        href={signInAgainHref(ROUTES.SIGN_IN, window.location)}
        target="_blank"
        rel="noreferrer"
        className="ui-btn-primary min-h-11 w-full justify-center"
      >
        Sign in again
        <span className="sr-only"> (opens beside this page)</span>
      </a>
      <p className="text-xs text-text-tertiary">
        It opens beside this page. Come back here when you have signed in.
      </p>
    </Modal>
  );
}

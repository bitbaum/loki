"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, Loader2, SquareTerminal } from "lucide-react";
import { APP_URL } from "@/config/brand";
import { CopyLine } from "@/components/ui/copy-line";
import { postJson } from "@/lib/api/fetch";
import { serverInstallCommand, type ServerView } from "@/lib/machines/own-servers";
import { PairByCode } from "./PairByCode";

type ConnectGuide = {
  installCommand: string;
  sshCommand: string | null;
  consoleUrl: string | null;
  cloudInit: string;
};

/**
 * Guided, non-technical server onboarding right on the server's Compute page:
 * 1. Click "Connect this server" to fetch the server's tailored command on demand.
 * 2. Open Loki Terminal (auto-copies the SSH bootstrap line so the user's own
 *    computer connects directly — Loki never touches SSH keys or passwords), OR
 *    open Hetzner's web console from any phone/browser.
 * 3. Type the 8-letter pairing code right here on the same page.
 */
export function ConnectServerBox({ server }: { server: ServerView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [guide, setGuide] = useState<ConnectGuide | null>(null);
  const [copiedSsh, setCopiedSsh] = useState(false);

  const loadGuide = async () => {
    setOpen(true);
    if (guide || loading) return;
    setLoading(true);
    try {
      const res = await postJson(
        `/api/machines/servers/${encodeURIComponent(server.key)}/connect`,
        {},
      );
      if (res.ok) {
        setGuide((await res.json()) as ConnectGuide);
      } else {
        setGuide({
          installCommand: serverInstallCommand(APP_URL),
          sshCommand: null,
          consoleUrl: server.provider === "hetzner" ? "https://console.hetzner.cloud" : null,
          cloudInit: "",
        });
      }
    } catch {
      setGuide({
        installCommand: serverInstallCommand(APP_URL),
        sshCommand: null,
        consoleUrl: server.provider === "hetzner" ? "https://console.hetzner.cloud" : null,
        cloudInit: "",
      });
    } finally {
      setLoading(false);
    }
  };

  const openInLokiTerminal = async () => {
    if (guide?.sshCommand) {
      try {
        await navigator.clipboard.writeText(guide.sshCommand);
        setCopiedSsh(true);
      } catch {
        /* clipboard unavailable */
      }
    }
    router.push("/terminal?source=machine&tab=loki-home");
  };

  if (!open) {
    return (
      <button
        type="button"
        className="ui-btn-primary mt-3 min-h-11 self-start"
        onClick={() => void loadGuide()}
      >
        <SquareTerminal className="h-4 w-4" aria-hidden="true" />
        Connect {server.name} to Loki
      </button>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-subtle/50 p-3">
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Preparing connection steps…
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-text-primary">1. Start Loki on {server.name}</p>
            <p className="text-xs text-text-secondary">
              Loki never asks for or stores your server password or SSH keys. Run the setup command
              from Loki Terminal on a computer you already use, or paste it in your host&apos;s web
              console.
            </p>
            <div className="flex flex-wrap gap-2">
              {guide?.sshCommand && (
                <button
                  type="button"
                  className="ui-btn-primary min-h-11"
                  onClick={() => void openInLokiTerminal()}
                >
                  {copiedSsh ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <SquareTerminal className="h-4 w-4" aria-hidden="true" />
                  )}
                  Copy SSH &amp; open Loki Terminal
                </button>
              )}
              {guide?.consoleUrl && (
                <a
                  href={guide.consoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn-secondary min-h-11"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Open Hetzner Console
                </a>
              )}
            </div>
            {guide?.sshCommand && (
              <CopyLine label="SSH command (run on a computer)" text={guide.sshCommand} />
            )}
            <CopyLine
              label="Server command (paste inside Hetzner Console)"
              text={guide?.installCommand ?? serverInstallCommand(APP_URL)}
            />
          </div>
          <div className="border-t border-border-subtle pt-3">
            <p className="mb-2 text-sm font-medium text-text-primary">
              2. Type the code {server.name} prints
            </p>
            <PairByCode />
          </div>
        </>
      )}
    </div>
  );
}

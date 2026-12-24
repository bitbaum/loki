"use client";

import { useState } from "react";
import { KeyRound, Share2 } from "lucide-react";
import { ListRow } from "@/components/ui/list-row";
import { useClipboard } from "@/hooks/use-clipboard";
import { postJson } from "@/lib/api/fetch";
import { openWithCodeUrl, shareMessage } from "@/lib/previews/share-link";

/**
 * Two rows on a folder site's ladder (FolderSiteLadder). Once the site is
 * online it needs no code, so only the first is left.
 *
 * Share it: the phone's own share sheet (WhatsApp, Messages, mail…) with a
 * link that opens the site without typing anything — the code rides in the
 * link's fragment (lib/previews/code-request). Where there is no share sheet,
 * the message is copied instead.
 *
 * Code: what the site's gate asks for, shown, and changed in place. A friend
 * who reaches the gate without it can ask; that comes to the owner's phone
 * with one button that mails it back.
 */
export function SiteShareRows({
  projectId,
  name,
  siteUrl,
  code: initialCode,
  online = false,
  onShared,
}: {
  projectId: string;
  name: string;
  siteUrl: string;
  code: string | null;
  /** Anyone may open it: the link carries no code and none is shown. */
  online?: boolean;
  /** The link went out: handed to the phone's share sheet, or copied. */
  onShared?: () => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [editing, setEditing] = useState(false);
  const { copied, copy } = useClipboard();

  const share = async () => {
    const text = shareMessage({ name, siteUrl, code });
    const url = code ? openWithCodeUrl(siteUrl, code) : siteUrl;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: name, text, url });
        onShared?.();
        return;
      } catch (e) {
        // Closing the sheet is a choice, not a failure: copy nothing.
        if ((e as Error).name === "AbortError") return;
      }
    }
    copy(text);
    onShared?.();
  };

  return (
    <>
      <ListRow
        onClick={() => void share()}
        icon={Share2}
        title={copied ? "Copied. Paste it to them." : "Share it"}
        secondary={online ? "The link, ready to send" : "A link that opens it, no code to type"}
      />
      {online ? null : editing ? (
        <CodeEditor
          projectId={projectId}
          code={code}
          onDone={(next) => {
            if (next) setCode(next);
            setEditing(false);
          }}
        />
      ) : (
        <ListRow
          onClick={() => setEditing(true)}
          icon={KeyRound}
          title={code ? `Code: ${code}` : "No code yet"}
          secondary={code ? "Change it" : "Set the code that opens it"}
        />
      )}
    </>
  );
}

function CodeEditor({
  projectId,
  code,
  onDone,
}: {
  projectId: string;
  code: string | null;
  onDone: (next: string | null) => void;
}) {
  const [value, setValue] = useState(code ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await postJson(`/api/projects/${projectId}/site-code`, { code: value }).catch(
      () => null,
    );
    const body = (await res?.json().catch(() => ({}))) as { code?: string; error?: string };
    setSaving(false);
    if (!res?.ok || !body.code) {
      setError(body?.error ?? "That did not save. Check your connection and try again.");
      return;
    }
    onDone(body.code);
  };

  return (
    <li className="list-none px-4 py-3">
      <form onSubmit={save} className="space-y-2">
        <label htmlFor="site-code" className="text-sm text-text-secondary">
          The code that opens it
        </label>
        <div className="flex gap-2">
          <input
            id="site-code"
            className="ui-input min-h-11 min-w-0 flex-1 font-mono"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            minLength={3}
            maxLength={40}
            required
            autoFocus
          />
          <button type="submit" className="ui-btn-primary min-h-11" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" className="ui-btn-ghost min-h-11" onClick={() => onDone(null)}>
            Cancel
          </button>
        </div>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </li>
  );
}

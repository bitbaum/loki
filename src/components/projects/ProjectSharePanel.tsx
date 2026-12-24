"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Share2 } from "lucide-react";
import { deleteJson, postJson, throwApiError } from "@/lib/api/fetch";
import { useClipboard } from "@/hooks/use-clipboard";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { Segmented } from "@/components/ui/segmented";
import { NEW_SHARE, type ShareSettings } from "@/lib/project-share-settings";

type ExistingShare = ShareSettings & {
  token: string;
  url: string;
};

const AUDIENCES = [
  { id: "advisor", label: "Advisor" },
  { id: "team", label: "Team" },
  { id: "public", label: "Anyone" },
];

const PARTS = [
  ["includeLiveUrl", "Link to the site"],
  ["includeRoadmap", "Roadmap"],
  ["includeChangelog", "What was built, and when"],
  ["includeResources", "Resources"],
  ["includeRepo", "Link to the code"],
] as const;

export function ProjectSharePanel({
  projectId,
  initialShare,
}: {
  projectId: string;
  initialShare: ExistingShare | null;
}) {
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState<ExistingShare | null>(initialShare);
  const [settings, setSettings] = useState<ShareSettings>(() => initialShare ?? NEW_SHARE);
  const [busy, setBusy] = useState(false);
  // Custom 1400ms reset — matches this panel's pre-existing feedback duration
  // (not one of the named timing constants).
  const { copied, copy } = useClipboard(1400);
  const [error, setError] = useState<string | null>(null);

  async function saveShare() {
    setBusy(true);
    setError(null);
    try {
      const res = await postJson(`/api/projects/${projectId}/share`, settings);
      if (!res.ok) await throwApiError(res, "The link was not saved. Try again.");
      const json = (await res.json()) as { share: ExistingShare };
      setShare(json.share);
      setSettings(json.share);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The link was not saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    setError(null);
    try {
      const res = await deleteJson(`/api/projects/${projectId}/share`);
      if (!res.ok) await throwApiError(res, "The link still works. Try again.");
      setShare(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The link still works. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function copyLink() {
    if (!share?.url) return;
    const url = share.url.startsWith("http") ? share.url : `${window.location.origin}${share.url}`;
    copy(url);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ui-btn-secondary min-h-11 gap-1.5"
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        {share ? "Shared" : "Share"}
      </button>
      {open && (
        <DetailSheet
          onClose={() => setOpen(false)}
          title="Share project"
          subtitle="Whoever has the link can read this, and change nothing. Private notes and passwords stay out."
        >
          <Segmented
            label="Who it is for"
            options={AUDIENCES}
            value={settings.audience}
            onChange={(id) =>
              setSettings((s) => ({ ...s, audience: id as ShareSettings["audience"] }))
            }
          />
          <div className="mt-3">
            {PARTS.map(([key, label]) => (
              <label
                key={key}
                className="flex min-h-11 items-center gap-3 text-sm text-text-secondary"
              >
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(e) => setSettings((s) => ({ ...s, [key]: e.target.checked }))}
                />
                {label}
              </label>
            ))}
          </div>
          {error && (
            <p className="ui-error mt-2" role="alert">
              {error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void saveShare()}
              disabled={busy}
              className="ui-btn-primary min-h-11 gap-1.5"
            >
              {busy && <Loader2 className="ui-spinner-xs" />}
              {share ? "Save" : "Create link"}
            </button>
            {share && (
              <>
                <button
                  type="button"
                  onClick={copyLink}
                  className="ui-btn-secondary min-h-11 gap-1.5"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Copied" : "Copy link"}
                </button>
                <a
                  href={share.url}
                  target="_blank"
                  rel="noreferrer"
                  className="ui-btn-secondary min-h-11 gap-1.5"
                >
                  <ExternalLink className="h-4 w-4" /> Open
                </a>
                <button
                  type="button"
                  onClick={() => void revoke()}
                  disabled={busy}
                  className="ui-btn-danger min-h-11"
                >
                  Turn off the link
                </button>
              </>
            )}
          </div>
        </DetailSheet>
      )}
    </>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ExternalLink, Loader2, X } from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import {
  CUSTOM_VENDOR_ID,
  VENDORS,
  VENDOR_KIND_ORDER,
  vendorById,
  type VendorId,
} from "@/config/model-vendors";
import { parseEndpoint } from "@/lib/models/endpoint-guard";
import { MODEL_STORE_LOCAL_PATH } from "@/lib/own-model-path";
import { ownModelRequest, type OwnModelRow } from "@/lib/own-model-client";

/**
 * The one form behind "Add a key" and "Change model" in Settings → AI.
 *
 * Built so that connecting a model takes one paste: pick a provider, open its
 * key page, paste, and the key is checked on the spot. If it works, the models
 * it can actually use appear with the strongest one already chosen (the probe
 * reads the vendor's own list — it never guesses names). One click saves.
 *
 * "Your own endpoint" is the same form with a URL where the key page would
 * be: the URL is judged as it is typed (lib/models/endpoint-guard.ts, the
 * same rule the server applies), probed the moment it passes, and the key is
 * optional because a tunnel to Ollama needs none.
 *
 * Every state says what it means for the reader, including the two failure
 * shapes that must not be confused: the vendor REFUSED the key (their words,
 * shown), versus we COULD NOT CHECK it (a vendor hiccup — try again).
 */

type Billing = { billingUrl: string | null; limit: string | null };

type Probe =
  | { state: "idle" }
  | { state: "checking" }
  | {
      state: "works";
      message: string;
      models: string[];
      suggested: string | null;
      suggestedWhy: string | null;
    }
  /** The vendor knows the key but cannot bill it yet — saved, with the way forward. */
  | { state: "unfunded"; message: string; billing: Billing }
  | { state: "refused"; message: string };

type ProbeResponse = {
  works: boolean;
  state: "works" | "unfunded" | "refused" | "unreachable";
  message: string;
  models: string[];
  suggested: string | null;
  suggestedWhy?: string | null;
  billing: Billing;
};

export function OwnModelForm({
  existing,
  changeOnly,
  initialVendor,
  initialModel,
  onSaved,
  onCancel,
}: {
  /** What is already connected — a vendor here is replaced, not duplicated. */
  existing: OwnModelRow[];
  /** Set = change this vendor's model with the stored key; no paste. */
  changeOnly: OwnModelRow | null;
  /** From the store's "Add" / "Use" buttons: the vendor, and the model, already chosen. */
  initialVendor?: VendorId;
  initialModel?: string;
  /** What was saved, so the list can say it in a sentence and test it. */
  onSaved: (
    models: OwnModelRow[],
    saved: { vendor: VendorId; kind: "add" | "change"; unfunded: boolean },
  ) => void;
  onCancel: (() => void) | null;
}) {
  const [vendor, setVendor] = useState<VendorId>(
    changeOnly?.vendor ?? initialVendor ?? VENDORS[0]!.id,
  );
  const [apiKey, setApiKey] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [label, setLabel] = useState("");
  const [probe, setProbe] = useState<Probe>({ state: "idle" });
  const [model, setModel] = useState(initialModel ?? "");
  // The model the store chose rides through the probe: when the vendor lists
  // it, it stays chosen instead of the probe's own suggestion.
  const wanted = useRef(initialModel ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const probeSeq = useRef(0);

  const custom = vendor === CUSTOM_VENDOR_ID;
  const endpointVerdict = custom ? parseEndpoint(endpoint) : null;

  /** Check a key (or, with none, the stored one) and load what it can use. */
  const runProbe = useCallback(
    async (forVendor: VendorId, key: string | null, baseUrl: string | null) => {
      const seq = ++probeSeq.current;
      setProbe({ state: "checking" });
      setError(null);
      try {
        const data = await ownModelRequest<ProbeResponse>("/api/settings/model/probe", "POST", {
          vendor: forVendor,
          ...(key ? { apiKey: key } : {}),
          ...(baseUrl !== null ? { baseUrl } : {}),
        });
        if (seq !== probeSeq.current) return; // a newer paste has taken over
        if (data.works) {
          setProbe({
            state: "works",
            message: data.message,
            models: data.models,
            suggested: data.suggested,
            suggestedWhy: data.suggestedWhy ?? null,
          });
          const keep =
            wanted.current && data.models.includes(wanted.current) ? wanted.current : null;
          setModel(keep ?? data.suggested ?? "");
        } else if (data.state === "unfunded") {
          setProbe({ state: "unfunded", message: data.message, billing: data.billing });
          setModel(wanted.current);
        } else {
          setProbe({ state: "refused", message: data.message });
        }
      } catch (e) {
        if (seq === probeSeq.current) {
          setProbe({
            state: "refused",
            message: e instanceof Error ? e.message : "Couldn't check the key.",
          });
        }
      }
    },
    [],
  );

  // Changing the model only: list what the stored key can use, no paste.
  useEffect(() => {
    if (!changeOnly) return;
    const timer = setTimeout(() => void runProbe(changeOnly.vendor, null, null), 0);
    return () => clearTimeout(timer);
  }, [changeOnly, runProbe]);

  // Check a pasted key as soon as the reader stops typing — no "Check" button
  // to find. Short keys are not sent: nothing a vendor issues is that short.
  // For an endpoint the URL is what is checked, with the key if one is there.
  useEffect(() => {
    if (changeOnly) return;
    const key = apiKey.trim();
    if (custom) {
      const verdict = parseEndpoint(endpoint);
      if (!verdict.ok) return;
      const timer = setTimeout(() => void runProbe(vendor, key || null, verdict.baseUrl), 700);
      return () => clearTimeout(timer);
    }
    if (key.length < 8) return;
    const timer = setTimeout(() => void runProbe(vendor, key, null), 600);
    return () => clearTimeout(timer);
  }, [apiKey, endpoint, vendor, custom, changeOnly, runProbe]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const data = await ownModelRequest<{
        models: OwnModelRow[];
        unfunded?: { message: string; billing: Billing };
      }>("/api/settings/model", "PUT", {
        vendor,
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(custom && !changeOnly && endpointVerdict?.ok
          ? { baseUrl: endpointVerdict.baseUrl, ...(label.trim() ? { label: label.trim() } : {}) }
          : {}),
      });
      onSaved(data.models, {
        vendor,
        kind: changeOnly ? "change" : "add",
        unfunded: Boolean(data.unfunded),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  const info = vendorById(vendor)!;
  const replaces = !changeOnly && existing.find((m) => m.vendor === vendor);
  const canSave =
    !saving &&
    (probe.state === "works" || probe.state === "unfunded") &&
    model.trim().length > 0 &&
    (changeOnly !== null || (custom ? Boolean(endpointVerdict?.ok) : apiKey.trim().length > 0));

  const reset = () => {
    setProbe({ state: "idle" });
    setModel("");
  };

  return (
    <div className="space-y-4">
      {!changeOnly && (
        <div>
          <p className="ui-micro-label mb-2">1 · The AI company</p>
          <div className="space-y-3">
            {VENDOR_KIND_ORDER.map((group) => {
              const options = VENDORS.filter((v) => v.kind === group.kind);
              return (
                <div key={group.kind} className="space-y-1.5">
                  <span className="text-xs text-text-muted">{group.title}</span>
                  <Segmented
                    label={group.title}
                    columns={options.length > 3 ? 2 : undefined}
                    options={options.map((v) => ({ id: v.id, label: v.label }))}
                    value={options.some((v) => v.id === vendor) ? vendor : null}
                    onChange={(id) => {
                      setVendor(id as typeof vendor);
                      reset();
                    }}
                  />
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-text-muted">{info.blurb}</p>
          {replaces && (
            <p className="mt-2 text-xs text-text-muted">
              You already have a {info.label} key ({replaces.keyHint}). Pasting a new one replaces
              it.
            </p>
          )}
        </div>
      )}

      {!changeOnly && custom && (
        <div className="space-y-3">
          <div>
            <p className="ui-micro-label mb-2">2 · Your endpoint</p>
            <p className="mb-2 text-xs text-text-secondary">
              An OpenAI-compatible server on a public https address — Ollama or LM Studio on your
              laptop behind a tunnel, vLLM on a box, a company gateway.{" "}
              <Link
                href={MODEL_STORE_LOCAL_PATH}
                className="text-accent-text underline-offset-2 hover:underline"
              >
                How to set one up →
              </Link>
            </p>
            <input
              type="url"
              className="ui-input w-full font-mono"
              placeholder="https://my-laptop.tail1234.ts.net/v1"
              value={endpoint}
              onChange={(e) => {
                setEndpoint(e.target.value);
                reset();
              }}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Endpoint URL"
            />
            {endpoint.trim() && endpointVerdict && !endpointVerdict.ok && (
              <p className="mt-1 text-xs text-status-negative">{endpointVerdict.reason}</p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="ui-micro-label mb-2">Name (optional)</p>
              <input
                className="ui-input w-full"
                placeholder="MacBook Ollama"
                value={label}
                maxLength={60}
                onChange={(e) => setLabel(e.target.value)}
                aria-label="Endpoint name"
              />
            </div>
            <div>
              <p className="ui-micro-label mb-2">Key (if it wants one)</p>
              <input
                type="text"
                className="ui-input ui-input-secret w-full font-mono"
                placeholder="Leave empty for a plain Ollama"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                aria-label="Endpoint API key"
              />
            </div>
          </div>
        </div>
      )}

      {!changeOnly && !custom && (
        <div>
          <p className="ui-micro-label mb-2">2 · Your key</p>
          {info.keyUrl && (
            <a
              href={info.keyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-2 inline-flex items-center gap-1 text-sm text-accent-text underline-offset-2 hover:underline"
            >
              Get a key from {info.label}{" "}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {/* type="text" + ui-input-secret, not type="password": masked the
              same, but the browser's password manager no longer offers to
              save an API key as the site's login. */}
          <input
            type="text"
            className="ui-input ui-input-secret w-full font-mono"
            placeholder={`Paste your ${info.label} key${info.keyHint ? ` (${info.keyHint})` : ""}`}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            data-bwignore
            aria-label={`${info.label} API key`}
          />
        </div>
      )}

      <div className="min-h-5 text-sm" aria-live="polite">
        {probe.state === "checking" && (
          <span className="inline-flex items-center gap-2 text-text-muted">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking with{" "}
            {custom ? "your endpoint" : info.label}…
          </span>
        )}
        {probe.state === "works" && (
          <span className="inline-flex items-center gap-2 text-status-positive">
            <Check className="h-4 w-4" aria-hidden="true" /> {probe.message}
          </span>
        )}
        {probe.state === "refused" && (
          <span className="inline-flex items-start gap-2 text-status-negative">
            <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {probe.message}
          </span>
        )}
      </div>

      {/* Not a wall. The key is right; the account behind it is empty, and the
          page that fixes that is one tap away. Saved now, used the moment the
          vendor's meter allows. */}
      {probe.state === "unfunded" && (
        <div className="ui-callout-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium text-text-primary">
              {info.label} knows this key but can&apos;t bill it yet.
            </p>
            <p className="text-xs text-text-secondary">{probe.message}</p>
            {probe.billing.billingUrl && (
              <p className="text-xs text-text-secondary">
                Add credits or raise {probe.billing.limit ?? "the spending limit"} at{" "}
                <a
                  href={probe.billing.billingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-text underline-offset-2 hover:underline"
                >
                  {info.label}&apos;s billing page{" "}
                  <ExternalLink className="inline h-3 w-3" aria-hidden="true" />
                </a>
                . You can save the key now — Loki uses it the moment {info.label} does. A few francs
                with a spending limit is enough to see how a model thinks.
              </p>
            )}
          </div>
        </div>
      )}

      {(probe.state === "works" || probe.state === "unfunded") && (
        <div>
          <p className="ui-micro-label mb-2">{changeOnly ? "Model" : "3 · Your model"}</p>
          {probe.state === "works" && probe.models.length > 0 ? (
            <select
              className="ui-input w-full"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              aria-label="Model"
            >
              {probe.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                  {m === probe.suggested ? " — suggested" : ""}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="ui-input w-full font-mono"
              placeholder={info.modelExample}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              aria-label="Model id"
            />
          )}
          {probe.state === "unfunded" && (
            <p className="mt-1 text-xs text-text-muted">
              {info.label} would not list models for an unfunded key, so type the one you want — for
              example <span className="font-mono">{info.modelExample}</span>.
            </p>
          )}
          {probe.state === "works" && probe.suggested && model === probe.suggested && (
            <p className="mt-1 text-xs text-text-muted">
              {probe.suggestedWhy ??
                "Chosen for you: the newest model in the strongest tier your key can use."}{" "}
              Your key reaches all {probe.models.length} — pick another any time.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="ui-btn-primary"
          disabled={!canSave}
          onClick={() => void save()}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {changeOnly
            ? "Use this model"
            : probe.state === "unfunded"
              ? "Save the key anyway"
              : custom
                ? "Add this endpoint"
                : "Add this model"}
        </button>
        {onCancel && (
          <button type="button" className="ui-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>

      {!changeOnly && (
        <p className="text-xs text-text-muted">
          {custom
            ? "Loki's server connects to your endpoint over https only, never to a private address, and sends your key (if any) nowhere else. Your laptop has to be on and the tunnel up for Loki to use it."
            : "Your key is encrypted before it's stored and is only used for your own Loki chats. It is never shown again — only its last four characters. Remove it here any time."}
        </p>
      )}

      {error && <p className="ui-error text-sm">{error}</p>}
    </div>
  );
}

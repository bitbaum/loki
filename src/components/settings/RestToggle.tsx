"use client";

/**
 * "Keep it, but don't use it", under a key in Settings → Your model. On: the
 * key stays saved and nothing is asked on it, by chat, bots or builds, and
 * nothing falls back to it when another key or the free models are out.
 */
export function RestToggle({
  on,
  busy,
  onChange,
}: {
  on: boolean;
  busy: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="ui-switch-row mt-2">
      <div className="min-w-0">
        <p className="text-sm text-text-primary">Keep it, but don’t use it</p>
        <p className="text-xs text-text-secondary">
          {on
            ? "This key is saved and nothing is spent on it. Loki uses your other keys, or its free models."
            : "Saves the key for later. Chat, bots and builds stop using it at once."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Keep it, but don’t use it"
        className={on ? "ui-switch ui-switch-on" : "ui-switch"}
        disabled={busy}
        onClick={() => onChange(!on)}
      />
    </div>
  );
}

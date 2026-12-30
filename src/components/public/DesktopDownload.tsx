"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, ExternalLink, Smartphone } from "lucide-react";
import { DESKTOP_DOWNLOAD, type DesktopDownloadPlatform } from "@/config/marketing-content";
import { FEEDBACK_MEDIUM_MS } from "@/lib/constants/timings";
import { InstallLine } from "@/components/compute/machine/GetLokiHere";
import { useClientPlatform } from "@/lib/client-platform";
import { useClipboard } from "@/hooks/use-clipboard";
import { APP_NAME, APP_URL } from "@/config/brand";

type PlatformId = DesktopDownloadPlatform["id"];

export function DesktopDownload({
  start,
  version,
  macAvailable,
}: {
  start: { label: string; href: string };
  version: string | null;
  macAvailable: boolean;
}) {
  const detected = useClientPlatform();
  const [selectedPlatformId, setSelectedPlatformId] = useState<PlatformId | null>(null);
  // A handheld visitor gets the handoff panel instead of install instructions
  // they cannot follow — until they ask for them explicitly.
  const [installShown, setInstallShown] = useState(false);
  const showInstall = !detected.handheld || installShown;
  const activePlatformId = selectedPlatformId ?? detected.system;
  // Typed through the union contract, not the current data: with every
  // platform shipping today the inferred literal is just "ready", which would
  // make the coming-soon branch unreachable and delete a UI state we still
  // need the moment a new platform is announced.
  const platforms: DesktopDownloadPlatform[] = DESKTOP_DOWNLOAD.platforms;
  const active = platforms.find((platform) => platform.id === activePlatformId) ?? platforms[0];

  return (
    <>
      {detected.handheld && <HandheldHandoff start={start} />}

      {!showInstall && (
        <button
          type="button"
          onClick={() => setInstallShown(true)}
          className="ui-public-download-reveal"
        >
          Show the desktop downloads anyway
          <ChevronDown className="h-4 w-4" aria-hidden />
        </button>
      )}

      {/* The download comes first: a person who opened /download came for the
          button. */}
      {showInstall && (
        <section id="download">
          <h2>Download</h2>
          {version && <p className="text-sm text-text-secondary">Loki Desktop {version}</p>}
          {activePlatformId === "linux" && (
            <div className="ui-public-download-command">
              <p>
                On Linux, paste this one line. It reads which Linux this is and installs the right
                package.
              </p>
              <CopyableCommand command="curl -fsSL https://loki.orangecat.ch/install.sh | sh" />
              <p className="text-sm text-text-secondary">
                On NixOS you can also run{" "}
                <code>nix profile install github:bitbaum/loki#desktop</code>. On Tlonix, keep the
                agent that is already there (<code>tlonix.loki</code>). Do not install a second one.
              </p>
            </div>
          )}
          <div className="ui-dl" data-wide>
            <div className="ui-dl-systems" role="group" aria-label="Which computer it is for">
              {platforms.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active.id === p.id}
                  onClick={() => setSelectedPlatformId(p.id)}
                  className="ui-dl-system"
                >
                  <strong>{p.label}</strong>
                  <span>
                    {p.id === "mac" && !macAvailable
                      ? "Not published for this version"
                      : p.status === "ready"
                        ? p.primary.note
                        : "Not published yet"}
                  </span>
                </button>
              ))}
            </div>
            {active.id === "linux" ? (
              <details className="ui-public-download-panel">
                <summary>Other ways</summary>
                {active.status === "ready" ? (
                  <ReadyPlatformPanel platform={active} />
                ) : (
                  <ComingSoonPanel platform={active} />
                )}
              </details>
            ) : active.id === "mac" && !macAvailable ? (
              <div className="ui-public-download-panel">
                <div className="flex flex-col items-center gap-3 text-center">
                  <p className="ui-public-download-lede">
                    {version ? "Loki Desktop " + version : "This version"} is not published for
                    macOS. You can use Loki on the web now.
                  </p>
                  <Link href="/" className="ui-public-download-cta">
                    Use Loki on the web
                  </Link>
                </div>
              </div>
            ) : active.status === "ready" ? (
              <ReadyPlatformPanel platform={active} />
            ) : (
              <ComingSoonPanel platform={active} />
            )}
          </div>
          <p>{DESKTOP_DOWNLOAD.hero.before}</p>
        </section>
      )}

      {/* What happens next, only once the downloads are in view: on a phone
          these steps (a terminal line, SmartScreen) help nobody. */}
      {showInstall && (
        <section id="after">
          <h2>After you install it</h2>
          <ol className="ui-pp-points" data-wide>
            {DESKTOP_DOWNLOAD.setupSteps.map((step) => (
              <li key={step.number}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section id="needed">
        <h2>Do I need it?</h2>
        <ul className="ui-pp-points" data-wide>
          {[DESKTOP_DOWNLOAD.comparison.web, DESKTOP_DOWNLOAD.comparison.desktop].map((side) => (
            <li key={side.label}>
              <h3>{side.label}</h3>
              <p>{side.tagline}</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5">
                {side.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p>{DESKTOP_DOWNLOAD.comparison.note}</p>
      </section>

      <section id="developers">
        <h2>{DESKTOP_DOWNLOAD.developer.label}</h2>
        <div className="ui-pp-folds">
          {[
            DESKTOP_DOWNLOAD.developer.headlessAgent,
            DESKTOP_DOWNLOAD.developer.buildFromSource,
          ].map((way) => (
            <details key={way.label}>
              <summary>{way.label}</summary>
              <div>
                <p>{way.body}</p>
                <CopyableCommand command={way.command} />
              </div>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}

/** Shown instead of the install flow when the visitor is on a phone or tablet.
 *  Names the constraint honestly, then offers the two paths that actually work
 *  from a handheld: use the web control plane now, or hand the link to the
 *  machine that can run the binary. */
function HandheldHandoff({ start }: { start: { label: string; href: string } }) {
  const { copied, copy } = useClipboard(FEEDBACK_MEDIUM_MS);
  const link = `${APP_URL}/download`;

  return (
    <div className="ui-public-download-handoff">
      <span className="ui-public-download-handoff-badge">
        <Smartphone className="h-3 w-3" aria-hidden />
        You&apos;re on a phone
      </span>
      <h3 className="ui-public-download-handoff-title">
        Loki Desktop installs on a computer, but you don&apos;t need it to start.
      </h3>
      <p className="ui-public-download-handoff-body">
        Everything in {APP_NAME} works from this phone: start work, watch every agent while it
        works, and say yes or no when one asks. Loki Desktop only adds your own computer as a place
        for agents to work, so install it there whenever you&apos;re next in front of it.
      </p>
      <div className="ui-public-download-handoff-actions">
        <Link href={start.href} className="ui-public-download-handoff-primary">
          {start.label}
        </Link>
        <button
          type="button"
          onClick={() => copy(link)}
          className="ui-public-download-handoff-secondary"
        >
          {copied ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}
          {copied ? "Link copied" : "Copy the install link"}
        </button>
      </div>
      <code className="ui-public-download-handoff-link">{link}</code>
    </div>
  );
}

function ReadyPlatformPanel({
  platform,
}: {
  platform: Extract<DesktopDownloadPlatform, { status: "ready" }>;
}) {
  return (
    <div className="ui-public-download-panel">
      <div className="flex flex-col items-center gap-3">
        <a href={platform.primary.url} className="ui-public-download-cta">
          {platform.primary.label}
          <span className="ui-public-download-cta-note">{platform.primary.note}</span>
        </a>
        {platform.secondary.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            {platform.secondary.map((s) => (
              <a key={s.url} href={s.url} className="ui-public-download-secondary">
                {s.label}
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="ui-public-download-command">
        <span>{platform.afterDownload}</span>
        <InstallLine platform={platform} />
      </div>
    </div>
  );
}

function ComingSoonPanel({
  platform,
}: {
  platform: Extract<DesktopDownloadPlatform, { status: "comingSoon" }>;
}) {
  // Honest CTA instead of a Download button that 404s: Loki Desktop ships
  // Kept for a platform that genuinely has no asset yet. All three ship
  // today, so this is currently unreachable — do not delete it to "clean up"
  // unless the config can no longer express a comingSoon platform.
  return (
    <div className="ui-public-download-panel">
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="ui-public-download-lede">
          The {platform.label} build is not published yet. Watch releases to get the{" "}
          {platform.label} build the moment it lands, or use Loki on the web now.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <a
            href="/releases"
            target="_blank"
            rel="noopener noreferrer"
            className="ui-public-download-cta"
          >
            Watch releases
            <ExternalLink className="ui-public-download-prereq-link-icon" aria-hidden />
          </a>
          <Link href="/" className="ui-public-download-secondary">
            Use Loki on the web
          </Link>
        </div>
      </div>
    </div>
  );
}

function CopyableCommand({ command }: { command: string }) {
  const { copied, copy } = useClipboard(FEEDBACK_MEDIUM_MS);

  return (
    <div className="ui-public-download-command-row">
      <code>{command}</code>
      <button
        type="button"
        onClick={() => copy(command)}
        aria-label={copied ? "Copied" : "Copy command"}
        className="ui-public-download-command-copy"
      >
        {copied ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : (
          <Copy className="h-4 w-4" aria-hidden />
        )}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}

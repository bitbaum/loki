"use client";

import { useState } from "react";
import Link from "next/link";
import { LINUX_INSTALL, LINUX_INSTALL_LINE, NIX_INSTALL_LINE } from "@/config/linux-install";
import { CopyableCommand } from "./CopyableCommand";

const C = LINUX_INSTALL;

/**
 * Loki Desktop on Linux. A browser says "Linux" and not which one, so the page
 * never claims to know: it shows the line for most systems, and under it the
 * two that differ. Only Tlonix may name itself (lib/linux-install, saysTlonix).
 */
export function LinuxInstall({
  tlonix,
  start,
}: {
  tlonix: boolean;
  start: { label: string; href: string };
}) {
  const [nixos, setNixos] = useState(false);

  const most = (
    <div key="most" className="ui-linux-way">
      <p>{C.intro}</p>
      <CopyableCommand command={LINUX_INSTALL_LINE} primary={!tlonix && !nixos} />
      <p className="ui-linux-note">{C.curl}</p>
    </div>
  );
  const builtIn = (
    <div key="tlonix" className="ui-linux-way">
      <p className="ui-linux-line">
        {C.tlonix.line} (<code>{C.tlonix.unit}</code>)
      </p>
      {tlonix && (
        <>
          <p>{C.tlonix.here}</p>
          <Link href={start.href} className="ui-btn-primary min-h-11 self-start">
            {start.label}
          </Link>
        </>
      )}
    </div>
  );
  const nix = (
    <div key="nixos" className="ui-linux-way">
      <p className="ui-linux-line">{C.nixos.line}</p>
      <CopyableCommand command={NIX_INSTALL_LINE} primary={!tlonix && nixos} />
      <a href={C.nixos.flakeUrl} className="ui-linux-flake">
        {C.nixos.flake}
      </a>
    </div>
  );
  const rest = nixos ? [nix, most] : [most];

  return (
    <div className="ui-public-download-command ui-linux">
      {tlonix && builtIn}
      <div className="ui-linux-which" role="group" aria-label={C.which.label}>
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={nixos === value}
            onClick={() => setNixos(value)}
          >
            {value ? C.which.nixos : C.which.most}
          </button>
        ))}
      </div>
      {rest}
      {!tlonix && builtIn}
      {!nixos && nix}
      <p className="ui-linux-note">{C.does}</p>
    </div>
  );
}

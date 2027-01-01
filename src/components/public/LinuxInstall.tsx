"use client";

import { useState } from "react";
import Link from "next/link";
import { ROUTES } from "@/config/auth";
import { LINUX_INSTALL, LINUX_INSTALL_LINE, NIX_INSTALL_LINE } from "@/config/linux-install";
import { CopyableCommand } from "./CopyableCommand";

const C = LINUX_INSTALL;

/**
 * Loki Desktop on Linux. A browser says "Linux" and not which one, so the page
 * never claims to know: it shows the line for most systems, and under it the
 * two that differ. Only Tlonix may name itself (lib/linux-install, saysTlonix).
 */
export function LinuxInstall({ tlonix }: { tlonix: boolean }) {
  const [nixos, setNixos] = useState(false);

  const most = (
    <div key="most" className="ui-linux-way">
      {tlonix || nixos ? <p className="ui-linux-line">{C.other}</p> : <p>{C.intro}</p>}
      <CopyableCommand command={LINUX_INSTALL_LINE} primary={!tlonix && !nixos} />
      <p className="ui-linux-note">{C.does}</p>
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
          <Link href={ROUTES.APP_HOME} className="ui-btn-primary min-h-11 self-start">
            {C.tlonix.open}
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

  return (
    <div className="ui-public-download-command ui-linux" data-wide>
      {tlonix && builtIn}
      {nixos ? nix : most}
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
      {!tlonix && builtIn}
      {nixos ? most : nix}
    </div>
  );
}

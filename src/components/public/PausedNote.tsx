import Link from "next/link";
import { startAction } from "@/lib/public-story";

/** On a page whose form ends in an account, while there is none to be had:
 *  said first, with the way to get one (lib/public-story). */
export function PausedNote() {
  const start = startAction(false);
  return (
    <p role="note" className="text-sm text-text-secondary">
      Building starts when sign-up reopens. You can write your brief now, and it stays in this tab.{" "}
      <Link href={start.href} className="ui-public-link">
        {start.label}
      </Link>
    </p>
  );
}

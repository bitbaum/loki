/**
 * Where an old Inbox address goes now. The Inbox page used to carry the whole
 * control panel under its list, and links that are already on phones, in mail
 * and in chats name a project or a prompt on it (`?focus=`, `?project=`,
 * `?prompt=`). The panel is gone; the link still has to open what it named.
 *
 * Pure, so every shape is tested without a server.
 */
import { baseProjectKey } from "@/lib/run-tab";

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/** The new address, or null when this is a plain visit to the Inbox. */
export function oldInboxLinkTarget(params: Params): string | null {
  const named = one(params.focus) || one(params.project);
  if (named) {
    // A lane of a project ("shop~1a2b3c4d") is one session: its screen. A
    // project name is its page; /projects resolves the name to it.
    return baseProjectKey(named) !== named
      ? `/terminal?tab=${encodeURIComponent(named)}`
      : `/projects?project=${encodeURIComponent(named)}`;
  }
  const prompt = one(params.prompt);
  return prompt ? `/prompts?template=${encodeURIComponent(prompt)}` : null;
}

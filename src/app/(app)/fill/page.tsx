import { PageLayout } from "@/components/ui/page-layout";
import Link from "next/link";
import { Section } from "@/components/ui/section-heading";
import { requirePageUserId } from "@/lib/session";
import { resolveBrowserTask, type BrowserRecipeId } from "@/config/browser-tasks";
import { FillHandoff } from "@/components/fill/FillHandoff";

export const metadata = { title: "Fill a form" };

/**
 * Where every form hand-off starts (config/browser-tasks.ts). Loki's chat and
 * MCP tool link here instead of listing fields to type. The page shows what
 * will be filled, then hands it to whatever this device has: the Loki
 * extension in Firefox (phones included), Loki Desktop's window on a computer,
 * or — with neither — the computer, plus every value one tap from the
 * clipboard so it is quick by hand too. No dead end on any device.
 */
export default async function FillPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUserId();
  const raw = await searchParams;
  const { recipe, ...rest } = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  ) as Record<string, string | undefined>;
  const params = Object.fromEntries(
    Object.entries(rest).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  const task = resolveBrowserTask(recipe, params);

  if (!task) {
    return (
      <PageLayout title="Fill a form" subtitle="Loki fills it and stops at the final button">
        {/* It said "ask Loki again" with no way to (2026-11-12). */}
        <div className="ui-pcols">
          <Section title="This link names no form Loki knows">
            <p className="text-sm text-text-secondary">
              Tell Loki which form, for example &ldquo;publish my package on npm&rdquo;, and open
              the new link it gives you.
            </p>
            <Link href="/loki" className="ui-btn-primary mt-4 min-h-11 self-start">
              Ask Loki to fill a form
            </Link>
          </Section>
          <Section title="How it works">
            <ol className="ui-install-steps">
              <li>You tell Loki the form in the chat, and it gives you a link.</li>
              <li>Loki opens the form and fills in what you told it.</li>
              <li>You check the fields and press the final button yourself.</li>
            </ol>
          </Section>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={task.title}
      subtitle={`On ${task.host} · you press “${task.handoff.button}”`}
    >
      <FillHandoff recipe={recipe as BrowserRecipeId} params={params} task={task} />
    </PageLayout>
  );
}

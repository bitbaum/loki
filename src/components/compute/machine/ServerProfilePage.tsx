"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { PageActionButton } from "@/components/ui/page-action";
import { PageLayout } from "@/components/ui/page-layout";
import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY } from "@/config/machines";
import type { ServerView } from "@/lib/machines/own-servers";
import { MachinePicture } from "./look";
import { FactList } from "./MachineFacts";
import { EditMachine } from "./NameMachine";
import { RemoveMachine } from "./RemoveMachine";
import { ServerForm, serverUrl } from "./ServerForm";
import { ServerState } from "./ServerTile";

const C = MACHINES_COPY.ownServer;
const P = MACHINES_COPY.profile;
const BACK = { href: "/compute", label: MACHINES_COPY.title };

/** A server that is rented and that Loki does not work on: what it is, and what that means. */
export function ServerProfilePage({
  server,
  onChange,
}: {
  server: ServerView;
  onChange: () => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const typed = server.provider === "own";
  const done = () => {
    setEditing(false);
    onChange();
  };
  const [title, why] = server.usedByLoki
    ? [C.works, C.worksWhy]
    : typed
      ? [C.typed, C.typedWhy]
      : [C.watch, C.watchWhy];

  // Changing it is a screen of its own: nothing else stands under the form.
  if (editing)
    return (
      <PageLayout title={server.name} back={BACK} pushed>
        {typed ? (
          <ServerForm server={server} onSaved={done} onCancel={() => setEditing(false)} />
        ) : (
          <EditMachine
            machine={{
              name: server.name,
              about: { key: server.key, chosen: server.chosen, note: server.note },
            }}
            url={serverUrl(server.key)}
            nameHint={C.nameHint}
            onSaved={done}
            onCancel={() => setEditing(false)}
          />
        )}
      </PageLayout>
    );

  return (
    <PageLayout
      title={server.name}
      back={BACK}
      pushed
      action={
        <PageActionButton
          label={typed ? C.edit : P.rename}
          icon={Pencil}
          onClick={() => setEditing(true)}
        />
      }
    >
      <div className="flex items-center gap-4">
        <MachinePicture look="server" on={server.state === "running"} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <ServerState server={server} />
          <p className="text-sm text-text-secondary">
            {server.company ? C.from(server.company) : C.rented}
          </p>
          {server.note ? (
            <p className="break-words text-sm text-text-primary">{server.note}</p>
          ) : (
            <button
              type="button"
              className="ui-btn-ghost -ml-2 min-h-11 self-start px-2 text-sm"
              onClick={() => setEditing(true)}
            >
              {P.addNote}
            </button>
          )}
        </div>
      </div>

      <div className="ui-compute">
        <div className="ui-compute-main">
          <Section title={C.does}>
            <div className="ui-mrow gap-1 p-4">
              <p className="font-medium text-text-primary">{title}</p>
              <p className="text-sm text-text-secondary">{why}</p>
              {!server.usedByLoki && (
                <>
                  <p className="mt-2 text-sm text-text-secondary">{C.connectWhy}</p>
                  <Link
                    href="/compute?add=code"
                    className="ui-btn-secondary mt-2 min-h-11 self-start"
                  >
                    {C.connect}
                  </Link>
                </>
              )}
            </div>
          </Section>
        </div>
        <div className="ui-compute-side">
          {(server.facts.length > 0 || server.ownName) && (
            <Section title={C.facts} right={<WhereFrom of="servers" />}>
              <FactList
                facts={[
                  ...(server.ownName ? [{ label: P.facts.host, value: server.ownName }] : []),
                  ...server.facts,
                ]}
              />
            </Section>
          )}
          {typed && (
            <RemoveMachine
              machineKey={server.key}
              name={server.name}
              url={serverUrl(server.key)}
              words={C}
              onRemoved={() => router.push(BACK.href)}
            />
          )}
        </div>
      </div>
    </PageLayout>
  );
}

/** On the page of a machine that stands on a rented server: what is rented. */
export function RentedAs({ server }: { server: ServerView | undefined }) {
  if (!server) return null;
  return (
    <Section title={C.rent} right={<WhereFrom of="servers" />}>
      <FactList facts={server.facts} />
    </Section>
  );
}

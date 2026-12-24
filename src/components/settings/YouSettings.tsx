"use client";

import { useEffect, useState } from "react";
import { List, ListRow } from "@/components/ui/list-row";
import { Avatar } from "@/components/shared/Avatar";
import { APP_DOMAIN } from "@/config/brand";
import { ProfileSettings } from "./ProfileSettings";
import { AccountSettings, type AccountSecurity } from "./AccountSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { FeedbackButtonSetting } from "./FeedbackButtonSetting";

type Open = "name" | "username" | "photo" | "signin" | null;

function formForHash(): Open {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.slice(1).toLowerCase();
  if (raw === "account") return "signin";
  if (raw === "profile") return "name";
  return null;
}

/**
 * Settings → You as the mockup draws it: one row per fact, the form behind
 * Edit. Look stays on the page because the three choices are the setting.
 */
export function YouSettings({
  user,
  orangecatEnabled,
  security,
}: {
  user: {
    id: string;
    name: string;
    username: string;
    image: string;
    email: string | null;
    hasPassword: boolean;
  };
  orangecatEnabled: boolean;
  security?: AccountSecurity | null;
}) {
  const [open, setOpen] = useState<Open>(() => formForHash());
  const toggle = (id: Open) => setOpen((cur) => (cur === id ? null : id));

  // Old addresses (#account, #profile) still open the form they named.
  useEffect(() => {
    const sync = () => {
      const next = formForHash();
      if (next) setOpen(next);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return (
    <div className="space-y-8">
      <section>
        <h3 className="ui-settings-part-title mb-2">Profile</h3>
        <List aria-label="Profile">
          <ListRow
            title="Name"
            secondary="Shown to people you share projects with"
            trailing={user.name || "Not set"}
            onClick={() => toggle("name")}
            label="Edit name"
            chevron
          />
          <ListRow
            title="Username"
            secondary={`Your public page, ${APP_DOMAIN}/u/…`}
            trailing={user.username || "Not set"}
            onClick={() => toggle("username")}
            label="Edit username"
            chevron
          />
          <ListRow
            title="Photo"
            secondary="Shown beside your name"
            avatar={<Avatar src={user.image} name={user.name} size="sm" />}
            trailing="Change"
            onClick={() => toggle("photo")}
            label="Change photo"
            chevron
          />
        </List>
        {(open === "name" || open === "username" || open === "photo") && (
          <div className="mt-4">
            {open === "photo" ? (
              <p className="mb-3 text-sm text-text-secondary">
                The photo comes from the account you signed in with. Name and username can be
                changed here.
              </p>
            ) : null}
            <ProfileSettings
              user={{
                id: user.id,
                name: user.name,
                username: user.username,
                image: user.image,
              }}
            />
          </div>
        )}
      </section>

      <section>
        <h3 className="ui-settings-part-title mb-2">Sign-in</h3>
        <List aria-label="Sign-in and security">
          <ListRow
            title="Email and password"
            secondary={user.email ?? "No email set"}
            trailing="Change"
            onClick={() => toggle("signin")}
            label="Change email and password"
            chevron
          />
        </List>
        {open === "signin" && (
          <div className="mt-4">
            <AccountSettings
              user={{
                email: user.email,
                username: user.username,
                hasPassword: user.hasPassword,
                name: user.name,
              }}
              orangecatEnabled={orangecatEnabled}
              security={security}
            />
          </div>
        )}
      </section>

      <section>
        <h3 className="ui-settings-part-title mb-2">Look</h3>
        <AppearanceSettings />
        <FeedbackButtonSetting />
      </section>
    </div>
  );
}

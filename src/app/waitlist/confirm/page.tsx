import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { WaitlistTokenAction } from "@/components/waitlist/WaitlistTokenAction";

export const metadata: Metadata = {
  title: "Confirm your address",
  robots: { index: false },
};

/** The page the emailed confirm link opens; its one button acts (never the GET). */
export default async function WaitlistConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthShell>
      <WaitlistTokenAction
        action="confirm"
        token={typeof token === "string" && token ? token : null}
      />
    </AuthShell>
  );
}

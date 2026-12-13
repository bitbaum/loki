import Link from "next/link";
import { AuthCard, AuthHeading } from "@/components/auth/AuthShell";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";

/**
 * "See you soon": what the signed-out page says (redesign PRD 6.1.1, sheets
 * `v5-signed-out-v2-*`). One filled button, the way back in; one quiet link
 * home. It does not say that agents keep working: that line waits for a test
 * that shows it is true (D50).
 */
export function SignedOutCard() {
  return (
    <>
      <AuthHeading
        title="See you soon"
        description={`You're signed out of ${APP_NAME} on this device.`}
      />
      <AuthCard>
        <Link href={ROUTES.SIGN_IN} className="ui-auth-submit-btn flex items-center justify-center">
          Sign in again
        </Link>
        <p className="ui-auth-hint">
          <Link href="/" className="ui-auth-hint-link">
            Back to the home page
          </Link>
        </p>
      </AuthCard>
    </>
  );
}

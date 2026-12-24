import Link from "next/link";
import { AuthHeading } from "@/components/auth/AuthShell";
import { ROUTES } from "@/config/auth";
import { RememberVisitor } from "@/components/public/RememberVisitor";
import { APP_NAME } from "@/config/brand";

/**
 * "See you soon": what the signed-out page says (redesign PRD 6.1.1, sheets
 * `v5-signed-out-v2-*`). One filled button, the way back in; one quiet one
 * home. It does not say that agents keep working: that line waits for a test
 * that shows it is true (D50).
 */
export function SignedOutCard() {
  return (
    <>
      <RememberVisitor as="account" />
      <AuthHeading
        title="See you soon"
        description={`You're signed out of ${APP_NAME} on this device.`}
      />
      <div className="ui-auth-ways">
        <Link href={ROUTES.SIGN_IN} className="ui-auth-submit-btn ui-auth-way">
          Sign in again
        </Link>
        <Link href="/" className="ui-auth-secondary-btn ui-auth-way">
          Back to the home page
        </Link>
      </div>
    </>
  );
}

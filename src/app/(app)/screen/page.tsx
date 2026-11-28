import { redirect } from "next/navigation";

/** The builder's browser is a view of the Terminal (Chat | Terminal |
 *  Browser), not a page of its own; this address keeps old links working. */
export default function ScreenPage() {
  redirect("/terminal?view=browser");
}

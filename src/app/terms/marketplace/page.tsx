import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { RULES_VERSION } from "@/lib/compute/market";
import { formatCalendarDate } from "@/lib/dates";

export const metadata = {
  title: "Marketplace rules",
  description: "What is allowed, who is responsible, and what Loki does not do for either side.",
};

const CONTENTS = [
  { id: "in-short", label: "In short" },
  { id: "allowed", label: "What is allowed" },
  { id: "seen", label: "Who can see the work" },
  { id: "responsible", label: "Who is responsible" },
  { id: "paying", label: "Paying" },
  { id: "ending", label: "Ending it" },
  { id: "loki", label: "What Loki does not do" },
  { id: "wrong", label: "When something is wrong" },
  { id: "changes", label: "Changes" },
] as const;

export default function MarketplaceRulesPage() {
  return (
    <PublicPage
      title="Marketplace rules"
      lede="For people who offer their computer to others on Loki, and for people who use one."
      facts={`Version of ${formatCalendarDate(RULES_VERSION)}`}
      back={
        <Link href="/terms" className="ui-public-link">
          Terms of use
        </Link>
      }
      contents={CONTENTS}
    >
      <section id="in-short">
        <h2>In short</h2>
        <p>
          One person lets another use their computer for an agreed time, free or for a price. The
          agreement is between the two of you. Loki shows the listing, passes the request on, and
          starts and ends the access. Loki is not a party to the agreement.
        </p>
      </section>

      <section id="allowed">
        <h2>What is allowed</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>Offer only a computer that is yours, or that you are allowed to lend.</li>
          <li>Describe it honestly, and set a price you mean.</li>
          <li>Use a computer only for what you told its owner, and only for the agreed time.</li>
          <li>
            Nothing illegal. No attacks on other systems, no spam, no digging for cryptocurrency, no
            attempt to reach the owner’s files or home network.
          </li>
          <li>
            Follow the terms of your internet connection and of the software and AI services you
            use.
          </li>
        </ul>
      </section>

      <section id="seen">
        <h2>Who can see the work</h2>
        <p>
          The computer’s owner can see what runs on it: your files, your instructions and the
          results. Do not send passwords, keys, or anything private about you or other people.
        </p>
        <p>
          Loki keeps a guest’s work apart from the owner’s own files. No such wall is perfect. Do
          not offer a computer whose loss or failure you could not bear.
        </p>
      </section>

      <section id="responsible">
        <h2>Who is responsible</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>The person using the computer is responsible for what they run on it.</li>
          <li>
            The owner is responsible for the computer, for what they wrote in the listing, and for
            taxes on what they earn.
          </li>
          <li>Each keeps their own copies. Work can be lost when a computer turns off.</li>
        </ul>
      </section>

      <section id="paying">
        <h2>Paying</h2>
        <p>
          A price is fixed when you ask. If the owner says yes, you pay them on their own OrangeCat
          page. Access starts when the owner says the payment arrived. Loki never holds, moves or
          promises money, and cannot get it back for you. If you paid and nothing happens, write to
          the owner on OrangeCat first, then report the listing here.
        </p>
      </section>

      <section id="ending">
        <h2>Ending it</h2>
        <p>
          Access ends by itself when the agreed time is over. Either of you can end it earlier, at
          once and without a reason. Whether any money goes back is between the two of you. An owner
          who ends paid access early should return the part that was not used.
        </p>
      </section>

      <section id="loki">
        <h2>What Loki does not do</h2>
        <p>
          Loki does not check who people are beyond a confirmed email address. It does not test the
          computers: what a listing says about one is what that computer reported. It does not
          guarantee either side, the work, the computer or the payment.
        </p>
      </section>

      <section id="wrong">
        <h2>When something is wrong</h2>
        <p>
          Every listing has a way to report it. Loki’s owner reads each report and can pause any
          listing. If you are in danger or a crime took place, go to the police first.
        </p>
      </section>

      <section id="changes">
        <h2>Changes</h2>
        <p>
          Loki keeps which version you agreed to and when. If these rules change in what they mean,
          you are asked again before your next listing or request.
        </p>
      </section>
    </PublicPage>
  );
}

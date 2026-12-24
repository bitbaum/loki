import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { listThoughts } from "@/lib/thoughts-content";

/** An essay that is not there: said once, with the newest ones to read instead. */
export default function ThoughtNotFound() {
  const latest = listThoughts().slice(0, 5);
  return (
    <PublicPage
      back={<Link href="/thoughts">Thoughts</Link>}
      title="Essay not found"
      lede="There is no essay at this address. If the link is new, try again in a few minutes."
      actions={
        <Link href="/thoughts" className="ui-public-cta">
          All essays
        </Link>
      }
    >
      {latest.length > 0 && (
        <section>
          <h2>Newest essays</h2>
          <ul>
            {latest.map((article) => (
              <li key={article.slug}>
                <Link href={`/thoughts/${article.slug}`}>{article.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PublicPage>
  );
}

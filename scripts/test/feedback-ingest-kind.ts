/**
 * Question vs change, and near-duplicates (lib/feedback/ingest-kind.ts).
 * Run: npx tsx scripts/test/feedback-ingest-kind.ts
 */
import { classifyKind, isNearDuplicate, similarity } from "@/lib/feedback/ingest-kind";

let failures = 0;
function check(name: string, cond: boolean) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.log(`  ✗ ${name}`);
  }
}
console.log("feedback-ingest-kind:");
check("how do I… is a question", classifyKind("How do I log in to see my orders?") === "question");
check("does it… ? is a question", classifyKind("does it work on my phone?") === "question");
check("a German question", classifyKind("Wie kann ich die Preise sehen?") === "question");
check(
  "an asked-for change is a change",
  classifyKind("Can you make the button blue?") === "change",
);
check(
  "a plain request is a change",
  classifyKind("Replace the Bandcamp link with an inline audio player") === "change",
);
check("an Italian change", classifyKind("Vorrei che il pulsante suoni la canzone") === "change");
check("empty defaults to change", classifyKind("") === "change");
const a = "Replace the Bandcamp link on the Listen button with an inline audio player";
check(
  "the same ask in other words is a near-duplicate",
  isNearDuplicate(
    a,
    "please replace the bandcamp link on the listen button with an inline audio player that opens",
  ),
);
check(
  "a different ask on the same page is not",
  !isNearDuplicate(a, "Make the footer text larger and add the phone number"),
);
check("two words alone never match", !isNearDuplicate("blue button", "blue button"));
check(
  "similarity is symmetric",
  similarity(a, "audio player for the listen button") ===
    similarity("audio player for the listen button", a),
);

if (failures) {
  console.log(`\n  ${failures} failure(s)`);
  process.exit(1);
}

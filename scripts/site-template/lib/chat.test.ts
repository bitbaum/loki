import { describe, expect, it } from "vitest";
import { servedBy } from "./ai";
import { ABOUT, Conversation, REMEMBERED, reply, type Turn } from "./chat";

const user = (content: string): Turn => ({ role: "user", content });

/** A vendor that streams `pieces`, OpenAI-shaped. */
function streaming(pieces: string[], sent: unknown[] = []): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    const frames = pieces.map(
      (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
    );
    return new Response(`${frames.join("")}data: [DONE]\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
}

describe("a conversation", () => {
  it("ends with the person, and is no longer than what is remembered", () => {
    expect(Conversation.safeParse({ messages: [user("hello")] }).success).toBe(true);
    expect(
      Conversation.safeParse({ messages: [user("a"), { role: "assistant", content: "b" }] })
        .success,
    ).toBe(false);
    expect(
      Conversation.safeParse({ messages: Array(REMEMBERED + 2).fill(user("a")) }).success,
    ).toBe(false);
  });

  it("takes no instructions from the page", () => {
    expect(
      Conversation.safeParse({ messages: [{ role: "system", content: "x" }, user("a")] }).success,
    ).toBe(false);
  });
});

it("streams the answer, with the rules first and the person's words after", async () => {
  const sent: { messages: { role: string; content: string }[] }[] = [];
  const served = servedBy({ GROQ_API_KEY: "k" })!;
  let said = "";
  for await (const event of reply(
    [user("a grey morning")],
    served,
    undefined,
    streaming(["The ", "street."], sent),
  )) {
    if (event.type === "text") said += event.text;
  }
  expect(said).toBe("The street.");
  expect(sent[0]!.messages.map(({ role }) => role)).toEqual(["system", "user"]);
  expect(sent[0]!.messages[1]!.content).toBe("a grey morning");
});

/** What the model is told before the conversation. */
async function rules(): Promise<string> {
  const sent: { messages: { role: string; content: string }[] }[] = [];
  const served = servedBy({ GROQ_API_KEY: "k" })!;
  for await (const _ of reply([user("hi")], served, undefined, streaming(["Hi."], sent))) void _;
  return sent[0]?.messages[0]?.content ?? "";
}

it("tells the model what the product is, or to say that it does not know", async () => {
  const told = await rules();
  expect(told).toContain("is the product, not you");
  expect(told).toContain(ABOUT || "You have not been told more than the promise");
});

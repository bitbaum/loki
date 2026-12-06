/**
 * POST /api/invitations/project/:token and the sign-up gate
 * (lib/auth/signup-gate.ts). Accepting never makes an account; it gives an
 * existing, signed-in person a seat on a project. So:
 *
 * - signed in, sign-ups closed (unset, "false", "1"): the accept goes through;
 * - signed out, sign-ups closed: the one generic refusal, before any lookup;
 * - signed out, sign-ups open: "sign in to accept" (401), as before.
 *
 * The real route and its real rules (evaluateInviteAcceptance, the gate) run;
 * only the session and the database are seams.
 *
 * Run: npx tsx scripts/test/project-invite-accept-gate.ts
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";

const INVITE = {
  id: "inv-1",
  projectId: "00000000-0000-4000-8000-0000000000aa",
  email: "member@example.com",
  role: "viewer",
  expiresAt: new Date(Date.now() + 86_400_000),
  acceptedAt: null,
  revokedAt: null,
};
const state = {
  userId: null as string | null,
  lookups: 0,
  accepted: [] as { invitationId: string; userId: string }[],
};
const mocks: Record<string, string> = {
  "@/auth": "export async function auth() { return null; }",
  "@/lib/session": "export async function getSessionUserId() { return state.userId; }",
  "@/db/queries/users":
    "export async function getUserById(id) { return { id, email: 'member@example.com' }; }",
  "@/db/queries/project-access": `
    export async function getProjectInvitationByToken(token) {
      state.lookups++;
      return token === 'good' ? { invitation: INVITE, projectName: 'Demo', projectTitle: null,
        projectDescription: null, liveUrl: null, inviterName: 'Owner' } : null;
    }
    export async function getProjectAccess() { return null; }
    export async function acceptProjectInvitation(invitationId, userId) {
      state.accepted.push({ invitationId, userId });
      return { projectId: INVITE.projectId };
    }`,
  "@/lib/demo-guard": "export class DemoBlockedError extends Error {}",
};

let passed = 0;
async function check(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("project-invite-accept-gate:");

async function main() {
  const bundled = await build({
    entryPoints: ["src/app/api/invitations/project/[token]/route.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const module = {
    exports: {} as {
      POST: (req: Request, ctx: { params: Promise<{ token: string }> }) => Promise<Response>;
    },
  };
  vm.runInNewContext(bundled.outputFiles[0].text, {
    module,
    exports: module.exports,
    require: createRequire(import.meta.url),
    state,
    INVITE,
    console,
    process,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Date,
  });
  const accept = (token = "good") =>
    module.exports.POST(new Request(`http://localhost/api/invitations/project/${token}`), {
      params: Promise.resolve({ token }),
    });
  const flag = (value: string | undefined) => {
    if (value === undefined) delete process.env.LOKI_SIGNUPS_OPEN;
    else process.env.LOKI_SIGNUPS_OPEN = value;
  };

  for (const value of [undefined, "false", "1"]) {
    const label = value === undefined ? "unset" : `'${value}'`;
    await check(`sign-ups ${label}: an existing signed-in person accepts`, async () => {
      flag(value);
      state.userId = "00000000-0000-4000-8000-000000000001";
      state.accepted = [];
      const res = await accept();
      assert.equal(res.status, 200, await res.clone().text());
      assert.equal(
        JSON.stringify(state.accepted),
        JSON.stringify([{ invitationId: "inv-1", userId: state.userId }]),
      );
    });
    await check(
      `sign-ups ${label}: signed out is refused with the generic answer, before any lookup`,
      async () => {
        flag(value);
        state.userId = null;
        state.lookups = 0;
        state.accepted = [];
        const res = await accept();
        assert.equal(res.status, 403);
        assert.equal((await res.json()).code, "SIGNUPS_PAUSED");
        assert.equal(state.lookups, 0);
        assert.equal(state.accepted.length, 0);
      },
    );
  }

  await check("sign-ups open: signed out is asked to sign in, as before", async () => {
    flag("true");
    state.userId = null;
    const res = await accept();
    assert.equal(res.status, 401);
    assert.equal(state.accepted.length, 0);
  });

  await check("signed in, unknown token: still 'not valid', whatever the gate", async () => {
    flag(undefined);
    state.userId = "00000000-0000-4000-8000-000000000001";
    const res = await accept("bad");
    assert.equal(res.status, 404);
  });

  flag(undefined);
  console.log(`\n${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

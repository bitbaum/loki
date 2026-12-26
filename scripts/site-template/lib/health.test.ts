import { describe, expect, it } from "vitest";
import { summariseHealth } from "@bitbaum/sitekit/health";
import { probeDatabase } from "./health";

// What "ok" means and how a commit is read are tested in the site package.
describe("probeDatabase", () => {
  it("says unconfigured, not down, when there is no database", async () => {
    const before = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    await expect(probeDatabase()).resolves.toBe("unconfigured");
    process.env.DATABASE_URL = before;
  });
});

describe("the health body", () => {
  it("names what is built but switched off", () => {
    const health = summariseHealth({
      commit: null,
      db: "up",
      accounts: true,
      mail: false,
      ai: true,
      sharedSignIn: false,
      orangecatSignIn: true,
    });
    expect(health.off).toEqual(["mail", "sharedSignIn"]);
  });

  it("carries no secret-shaped field", () => {
    const keys = Object.keys(
      summariseHealth({ commit: null, db: "up", accounts: true, mail: false, ai: false }),
    );
    expect(keys.filter((k) => /key|secret|token|url|password/i.test(k))).toEqual([]);
  });
});

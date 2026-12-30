import { describe, expect, it } from "vitest";
import { ask } from "./resolve.ts";

const fail = (code: string) => Promise.reject(Object.assign(new Error(code), { code }));

describe("ask", () => {
  it("follows CNAMEs and collects both address families", async () => {
    const chain: Record<string, string> = {
      "www.example.com": "Edge.example.org.",
      "edge.example.org": "host.example.org",
    };
    const answer = await ask(
      {
        resolveCname: async (name) => (chain[name] ? [chain[name]] : fail("ENODATA")),
        resolve4: (async () => ["192.0.2.10"]) as never,
        resolve6: (async () => fail("ENODATA")) as never,
      },
      "www.example.com",
    );
    expect(answer).toEqual({
      addresses: ["192.0.2.10"],
      cnames: ["edge.example.org", "host.example.org"],
    });
  });

  it("takes a name that doesn't exist as an answer, a silent resolver as none", async () => {
    const nothing = (code: string) => (async () => fail(code)) as never;
    const resolver = (code: string) => ({
      resolveCname: nothing(code),
      resolve4: nothing(code),
      resolve6: nothing(code),
    });
    expect(await ask(resolver("ENOTFOUND"), "gone.example.com")).toEqual({
      addresses: [],
      cnames: [],
    });
    await expect(ask(resolver("ETIMEOUT"), "gone.example.com")).rejects.toThrow("in time");
  });
});

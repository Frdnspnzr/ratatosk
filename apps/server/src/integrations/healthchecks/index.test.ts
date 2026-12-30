import { describe, expect, it } from "vitest";
import { readHealthchecks } from "./index.ts";

const access = (answer: unknown, seen: Request[] = []) => ({
  url: "https://checks.example.com/hc",
  username: "",
  secret: "read-only-key",
  fetch: (async (input, init) => {
    seen.push(new Request(input as string, init));
    return Response.json(answer);
  }) satisfies typeof fetch,
});

describe("readHealthchecks", () => {
  it("asks with the key in its header and reads each check's state", async () => {
    const seen: Request[] = [];
    const checks = ["up", "grace", "down", "new", "paused"].map((status) => ({
      name: `job ${status}`,
      status,
      unique_key: status,
    }));
    const { objects, warnings } = await readHealthchecks(access({ checks }, seen));
    expect(seen[0]?.url).toBe("https://checks.example.com/hc/api/v3/checks/");
    expect(seen[0]?.method).toBe("GET");
    expect(seen[0]?.headers.get("x-api-key")).toBe("read-only-key");
    expect(seen[0]?.redirect).toBe("error");
    expect(objects.map((o) => [o.externalId, o.state])).toEqual([
      ["check/up", "up"],
      ["check/grace", "late"],
      ["check/down", "down"],
      ["check/new", "unknown"],
      ["check/paused", "unknown"],
    ]);
    expect(warnings).toEqual([]);
  });

  it("points out a key that could write", async () => {
    const checks = [{ name: "backup", status: "up", uuid: "1" }];
    expect((await readHealthchecks(access({ checks }))).warnings).toHaveLength(1);
  });

  it("refuses answers of something else, and keys no header carries", async () => {
    await expect(readHealthchecks(access({ hello: 1 }))).rejects.toThrow("Is this Healthchecks");
    await expect(readHealthchecks({ ...access({}), secret: "a b" })).rejects.toThrow("API key");
  });
});

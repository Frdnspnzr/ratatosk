import { describe, expect, it } from "vitest";
import { type CheckDeps, type HttpAnswer, runCheck } from "./checks.ts";
import { Schedule } from "./schedule.ts";

const now = new Date("2026-01-01T00:00:00Z");
const ok: HttpAnswer = { status: 200, location: null, body: "hello", certificateEnds: null };

const deps = (over: Partial<CheckDeps> = {}): CheckDeps => ({
  ping: async () => ({ code: 0, output: "" }),
  connect: async () => {},
  request: async () => ok,
  now: () => now,
  ...over,
});
const http = (over: object = {}) =>
  ({
    type: "http",
    url: "https://app.example.com/",
    expectedStatus: null,
    text: "",
    ignoreCertificate: false,
    ...over,
  }) as const;
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe("ping", () => {
  const ping = (code: number, output: string) =>
    runCheck({ type: "ping", host: "192.0.2.1" }, deps({ ping: async () => ({ code, output }) }));

  it("tells silence from not being allowed to ask", async () => {
    expect((await ping(0, "")).outcome).toBe("ok");
    expect(await ping(1, "")).toEqual({ outcome: "failed", message: "No answer." });
    expect((await ping(2, "ping: socktype: Operation not permitted")).outcome).toBe("unknown");
  });

  it("is unknown without the program, and takes no option as a host", async () => {
    const missing = deps({
      ping: async () => {
        throw new Error("spawn ping ENOENT");
      },
    });
    expect((await runCheck({ type: "ping", host: "nas" }, missing)).outcome).toBe("unknown");
    expect((await runCheck({ type: "ping", host: "-f" }, deps())).outcome).toBe("unknown");
  });
});

describe("tcp", () => {
  it("is failed when nothing accepts", async () => {
    const refused = deps({
      connect: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    });
    expect(await runCheck({ type: "tcp", host: "nas", port: 22 }, refused)).toEqual({
      outcome: "failed",
      message: "connect ECONNREFUSED",
    });
  });
});

describe("http", () => {
  const answering = (...answers: Partial<HttpAnswer>[]) => {
    const urls: string[] = [];
    return {
      urls,
      deps: deps({
        request: async (url) => {
          urls.push(url);
          return { ...ok, ...answers[Math.min(urls.length, answers.length) - 1] };
        },
      }),
    };
  };

  it("follows redirects unless a status is expected", async () => {
    const redirect = answering({ status: 302, location: "/login" }, {});
    expect((await runCheck(http(), redirect.deps)).outcome).toBe("ok");
    expect(redirect.urls).toEqual(["https://app.example.com/", "https://app.example.com/login"]);
    const expected = answering({ status: 302, location: "/login" });
    expect((await runCheck(http({ expectedStatus: 302 }), expected.deps)).outcome).toBe("ok");
    expect(expected.urls).toHaveLength(1);
    const circle = answering({ status: 301, location: "/" });
    expect((await runCheck(http(), circle.deps)).message).toBe("Too many redirects.");
  });

  it("judges status and text", async () => {
    expect((await runCheck(http(), answering({ status: 500 }).deps)).message).toContain("500");
    expect((await runCheck(http({ text: "hell" }), deps())).outcome).toBe("ok");
    expect((await runCheck(http({ text: "bye" }), deps())).outcome).toBe("failed");
  });

  it("warns 14 days before the certificate expires", async () => {
    const ending = (end: Date) => runCheck(http(), answering({ certificateEnds: end }).deps);
    expect((await ending(days(15))).outcome).toBe("ok");
    expect(await ending(days(13.5))).toEqual({
      outcome: "warning",
      message: "The certificate expires in 13 days.",
    });
    expect((await ending(days(-1))).message).toBe("The certificate has expired.");
  });

  it("warns as early as the check says, or never", async () => {
    const ending = (certificateWarningDays: number, end: Date) =>
      runCheck(http({ certificateWarningDays }), answering({ certificateEnds: end }).deps);
    expect((await ending(30, days(20))).outcome).toBe("warning");
    expect((await ending(3, days(5))).outcome).toBe("ok");
    expect((await ending(0, days(0.5))).outcome).toBe("ok");
  });
});

describe("Schedule", () => {
  it("runs what is due and sends the results together", async () => {
    let time = 0;
    const sent: string[][] = [];
    const schedule = new Schedule({
      run: async () => ({ outcome: "ok", message: "" }),
      send: async (results) => {
        sent.push(results.map((r) => r.id));
      },
      now: () => time,
    });
    const check = (id: string, intervalSeconds: number) => ({
      id,
      intervalSeconds,
      config: { type: "ping", host: "nas" } as const,
    });
    const checks = [check("a", 10), check("b", 60)];
    for (const at of [0, 5_000, 10_000]) {
      time = at;
      schedule.tick(checks);
      await schedule.idle();
    }
    expect(sent).toEqual([["a", "b"], ["a"]]);
  });
});

import { describe, expect, it } from "vitest";
import { currentState, isCheckHost, judgeResult } from "./checks.ts";
import { computeStatuses, type StatusThing, worstState } from "./status.ts";

const thing = (id: string, extra: Partial<StatusThing> = {}): StatusThing => ({
  id,
  kind: "device",
  own: "ok",
  paused: false,
  dependsOn: [],
  ...extra,
});
const service = (id: string, on: string, extra: Partial<StatusThing> = {}) =>
  thing(id, { kind: "service", dependsOn: [on], ...extra });
const cluster = (id: string, nodes: string[]) => thing(id, { kind: "cluster", own: null, nodes });

const statuses = (...things: StatusThing[]) =>
  Object.fromEntries([...computeStatuses(things)].map(([id, s]) => [id, s.status]));
const causes = (id: string, ...things: StatusThing[]) => computeStatuses(things).get(id)?.causes;

describe("own status", () => {
  it("is the worst answer of the checks", () => {
    expect(worstState(["ok", "warning", "down"])).toBe("down");
    expect(worstState(["ok", "unknown"])).toBe("unknown");
    expect(worstState([])).toBeNull();
  });
});

describe("spreading", () => {
  const host = thing("host", { own: "down" });
  const docker = service("docker", "host", { own: null });
  const app = service("app", "docker", { own: "down" });

  it("makes everything above a broken thing affected, with that thing as the cause", () => {
    expect(statuses(host, docker, app)).toEqual({
      host: "down",
      docker: "affected",
      app: "affected",
    });
    expect(causes("app", host, docker, app)).toEqual(["host"]);
    expect(causes("host", host, docker, app)).toEqual([]);
  });

  it("doesn't spread warnings or unknowns", () => {
    for (const own of ["warning", "unknown"] as const) {
      expect(statuses(thing("host", { own }), service("app", "host"))).toEqual({
        host: own,
        app: "ok",
      });
    }
  });

  it("leaves what isn't monitored and isn't affected without a status", () => {
    expect(statuses(thing("host", { own: null }))).toEqual({ host: null });
  });
});

describe("clusters", () => {
  const vm = thing("vm", { dependsOn: ["cluster"] });
  const c = cluster("cluster", ["a", "b"]);

  it("is in warning while some nodes are down, and what runs on it survives", () => {
    const things = [thing("a", { own: "down" }), thing("b"), c, vm];
    expect(statuses(...things)).toEqual({ a: "down", b: "ok", cluster: "warning", vm: "ok" });
    expect(causes("cluster", ...things)).toEqual(["a"]);
  });

  it("is down when no node is left, and the nodes are the causes", () => {
    const things = [thing("a", { own: "down" }), thing("b", { own: "down" }), c, vm];
    expect(statuses(...things)).toEqual({
      a: "down",
      b: "down",
      cluster: "down",
      vm: "affected",
    });
    expect(causes("vm", ...things)).toEqual(["a", "b"]);
  });

  it("says nothing about nodes nobody watches", () => {
    const quiet = [thing("a", { own: null }), thing("b", { own: null }), c];
    expect(statuses(...quiet).cluster).toBeNull();
    const gone = [thing("a", { own: "unknown" }), thing("b", { own: "unknown" }), c];
    expect(statuses(...gone).cluster).toBe("unknown");
  });

  it("passes on a node that is itself affected", () => {
    const things = [
      thing("metal", { own: "down" }),
      thing("a", { dependsOn: ["metal"] }),
      cluster("cluster", ["a"]),
      vm,
    ];
    expect(statuses(...things)).toMatchObject({ a: "affected", vm: "affected" });
    expect(causes("vm", ...things)).toEqual(["metal"]);
  });
});

describe("pausing", () => {
  it("quiets a thing and everything that needs it", () => {
    const host = thing("host", { own: "down", paused: true });
    expect(statuses(host, service("app", "host", { own: "down" }))).toEqual({
      host: "paused",
      app: "paused",
    });
  });

  it("doesn't count a paused node as lost", () => {
    const things = [
      thing("a", { own: "down", paused: true }),
      thing("b"),
      cluster("cluster", ["a", "b"]),
    ];
    expect(statuses(...things).cluster).toBe("ok");
  });
});

describe("broken data", () => {
  it("ends on cycles, and a cycle decides nothing about itself", () => {
    const things = [
      service("a", "b", { own: "down" }),
      service("b", "a"),
      service("c", "c"),
      service("d", "a"),
      service("e", "missing"),
    ];
    expect(statuses(...things)).toEqual({
      a: "down",
      b: "ok",
      c: "ok",
      d: "affected",
      e: "ok",
    });
  });

  it("ends on a cluster that runs on itself", () => {
    const things = [thing("a", { own: "down", dependsOn: ["x"] }), cluster("x", ["a"])];
    expect(() => computeStatuses(things)).not.toThrow();
  });
});

describe("checks", () => {
  it("are down after three failures in a row", () => {
    let memory = judgeResult({ state: null, failures: 0 }, "ok");
    for (const expected of ["ok", "ok", "down", "down"]) {
      memory = judgeResult(memory, "failed");
      expect(memory.state).toBe(expected);
    }
    expect(judgeResult(memory, "ok")).toEqual({ state: "ok", failures: 0 });
  });

  it("are unknown without a recent answer", () => {
    const lastCheckedAt = new Date("2026-01-01T12:00:00Z");
    const at = (seconds: number) => new Date(lastCheckedAt.getTime() + seconds * 1000);
    const check = { state: "ok", lastCheckedAt, intervalSeconds: 60 } as const;
    expect(currentState(check, at(180))).toBe("ok");
    expect(currentState(check, at(181))).toBe("unknown");
    expect(currentState({ ...check, lastCheckedAt: null }, at(0))).toBe("unknown");
  });

  it("take no host that reads as an option", () => {
    expect(isCheckHost("nas.example.com")).toBe(true);
    expect(isCheckHost("2001:db8::1")).toBe(true);
    for (const host of ["-f", "a b", "a;b", ""]) expect(isCheckHost(host), host).toBe(false);
  });
});

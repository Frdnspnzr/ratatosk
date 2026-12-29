import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { reportedInterfaces } from "./interfaces.ts";
import { Probe } from "./probe.ts";

const ipv4 = (cidr: string, extra: Partial<NetworkInterfaceInfo> = {}) =>
  ({
    family: "IPv4",
    address: cidr.split("/")[0],
    netmask: "",
    mac: "02:00:00:00:00:0A",
    internal: false,
    cidr,
    ...extra,
  }) as NetworkInterfaceInfo;
const ipv6 = (cidr: string) => ipv4(cidr, { family: "IPv6", scopeid: 0 } as never);

describe("reportedInterfaces", () => {
  it("keeps the interfaces that lead into a network", () => {
    expect(
      reportedInterfaces({
        lo: [ipv4("127.0.0.1/8", { internal: true })],
        eth0: [ipv4("192.0.2.10/24"), ipv6("2001:db8::10/64"), ipv6("fe80::1/64")],
        tailscale0: [ipv4("198.51.100.7/32", { mac: "00:00:00:00:00:00" })],
        vmbr0: [ipv4("203.0.113.2/24")],
        docker0: [ipv4("172.17.0.1/16")],
        "br-0123456789ab": [ipv4("172.18.0.1/16")],
        veth1a2b3c: [ipv6("fe80::2/64")],
        eth1: [ipv4("169.254.3.4/16")],
      }),
    ).toEqual([
      { name: "eth0", mac: "02:00:00:00:00:0a", addresses: ["192.0.2.10/24", "2001:db8::10/64"] },
      { name: "tailscale0", mac: null, addresses: ["198.51.100.7/32"] },
      { name: "vmbr0", mac: "02:00:00:00:00:0a", addresses: ["203.0.113.2/24"] },
    ]);
  });
});

describe("Probe", () => {
  const report = { name: "apphost", version: "test", interfaces: [] };

  function probe(respond: () => Response | Promise<Response>) {
    const requests: { url: string; init: RequestInit }[] = [];
    const log: string[] = [];
    const instance = new Probe({
      appUrl: "https://ratatosk.example.com/",
      token: "secret",
      report: () => report,
      fetch: async (url, init = {}) => {
        requests.push({ url: String(url), init });
        return respond();
      },
      log: (message) => log.push(message),
    });
    return { instance, requests, log };
  }

  it("reports with its token and follows the app's interval", async () => {
    const { instance, requests, log } = probe(() => Response.json({ nextReportSeconds: 12 }));
    expect(await instance.report()).toBe(12);
    expect(await instance.report()).toBe(12);
    expect(requests[0]?.url).toBe("https://ratatosk.example.com/api/probe/report");
    expect(requests[0]?.init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: { authorization: "Bearer secret" },
      body: JSON.stringify({ ...report, canScan: false, canCheck: false }),
    });
    expect(log).toEqual(["Connected to https://ratatosk.example.com/"]);
  });

  it("scans when asked and sends what it found", async () => {
    const requests: { url: string; body: unknown }[] = [];
    const host = { ip: "192.0.2.20", mac: "00:00:5e:00:53:20", hostname: null };
    const instance = new Probe({
      appUrl: "https://ratatosk.example.com",
      token: "secret",
      report: () => report,
      fetch: async (url, init = {}) => {
        requests.push({ url: String(url), body: JSON.parse(String(init.body)) });
        return Response.json({
          nextReportSeconds: 5,
          scan: { id: "s1", ranges: ["192.0.2.0/24"] },
        });
      },
      log: () => {},
      scan: async () => [host],
    });
    await instance.report();
    await instance.idle();
    expect(requests[1]).toEqual({
      url: "https://ratatosk.example.com/api/probe/scans/s1",
      body: { name: "apphost", hosts: [host] },
    });
  });

  it("ignores an interval that makes no sense", async () => {
    for (const nextReportSeconds of [0, -1, "5", null]) {
      expect(await probe(() => Response.json({ nextReportSeconds })).instance.report()).toBe(30);
    }
  });

  it("explains a wrong token once and keeps trying", async () => {
    const { instance, log } = probe(() => new Response("{}", { status: 401 }));
    expect(await instance.report()).toBe(30);
    expect(await instance.report()).toBe(30);
    expect(log).toHaveLength(1);
    expect(log[0]).toContain("PROBE_TOKEN");
  });

  it("survives an app that is down and says when it is back", async () => {
    let up = false;
    const { instance, log } = probe(() => {
      if (up) return Response.json({ nextReportSeconds: 30 });
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
    });
    await instance.report();
    up = true;
    await instance.report();
    expect(log[0]).toContain("ECONNREFUSED");
    expect(log[1]).toContain("Connected");
  });
});

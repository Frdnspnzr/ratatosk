import { describe, expect, it } from "vitest";
import { type FakeInfrastructure, fakeFetch } from "../../sources/fake.ts";
import { HETZNER_CLOUD_URL, readHetzner } from "./index.ts";

const world = (): FakeInfrastructure => ({
  permissions: [],
  cluster: null,
  nodes: [],
  guests: [],
  leases: [],
  hetzner: {
    networks: [{ id: 7, name: "cloud", range: "198.51.100.0/24" }],
    servers: [
      {
        id: 1,
        name: "web1",
        status: "running",
        publicIp: "203.0.113.20",
        publicIpv6: "2001:db8:1::/64",
        privateNets: [{ network: 7, ip: "198.51.100.2", mac: "86:00:00:00:00:01" }],
        cores: 4,
        cpu: 30,
        in: 1000,
        out: 2000,
      },
      {
        id: 2,
        name: "idle",
        status: "off",
        publicIp: "203.0.113.21",
        privateNets: [],
        cores: 2,
        cpu: 0,
        in: 0,
        out: 0,
      },
    ],
    volumes: [{ id: 3, name: "data", server: 1, sizeGb: 10 }],
    storageBoxes: [{ id: 4, name: "backups", size: 1000, used: 850 }],
  },
});

const read = (answer: typeof fetch) =>
  readHetzner({ url: HETZNER_CLOUD_URL, username: "", secret: "token", fetch: answer });

describe("readHetzner", () => {
  it("finds servers, volumes and storage boxes", async () => {
    const { objects } = await read(fakeFetch(world()));
    const byName = new Map(objects.map((o) => [o.name, o]));
    expect(byName.get("web1")).toMatchObject({
      externalId: "server/1",
      kind: "server",
      state: "up",
      data: {
        // Hetzner counts each core as 100.
        metrics: { cpu: 30, network_in: 1000, network_out: 2000 },
        unavailable: { memory: "Hetzner doesn't say.", disk: "Hetzner doesn't say." },
        nics: [
          { addresses: ["203.0.113.20", "2001:db8:1::/64"], internet: true },
          {
            mac: "86:00:00:00:00:01",
            addresses: ["198.51.100.2"],
            network: { name: "cloud", range: "198.51.100.0/24" },
          },
        ],
      },
    });
    expect(byName.get("idle")?.state).toBe("down");
    expect(byName.get("data")?.data).toEqual({ capacityBytes: 10 * 1024 ** 3, server: "server/1" });
    expect(byName.get("backups")?.data).toEqual({ capacityBytes: 1000, usedBytes: 850 });
  });

  it("only reads, with the token, from Hetzner's two hosts", async () => {
    const answer = fakeFetch(world());
    const asked: string[] = [];
    await read(async (input, init) => {
      asked.push(new URL(String(input)).host);
      expect(init?.method ?? "GET").toBe("GET");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
      return answer(input, init);
    });
    expect([...new Set(asked)].sort()).toEqual(["api.hetzner.cloud", "api.hetzner.com"]);
  });

  it("follows the pages of a list", async () => {
    const answer = fakeFetch(world());
    const { objects } = await read(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== "/v1/volumes") return answer(input, init);
      const page = Number(url.searchParams.get("page"));
      return Response.json({
        volumes: [{ id: page, name: `v${page}`, status: "available", server: null, size: 1 }],
        meta: { pagination: { next_page: page < 3 ? page + 1 : null } },
      });
    });
    expect(objects.filter((o) => o.kind === "volume").map((o) => o.name)).toEqual([
      "v1",
      "v2",
      "v3",
    ]);
  });

  it("keeps a server whose metrics can't be read, but fails on a list", async () => {
    const answer = fakeFetch(world());
    const without =
      (part: string): typeof fetch =>
      async (input, init) =>
        String(input).includes(part) ? new Response("{}", { status: 429 }) : answer(input, init);
    const { objects } = await read(without("/metrics"));
    expect(objects.find((o) => o.name === "web1")?.data.unavailable?.cpu).toBe("No recent value.");
    await expect(read(without("/storage_boxes"))).rejects.toThrow("Too many requests");
  });
});

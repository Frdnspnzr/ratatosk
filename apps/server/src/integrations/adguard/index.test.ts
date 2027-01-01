import { expect, it } from "vitest";
import { readAdGuard } from "./index.ts";

const answering = (answer: unknown) =>
  readAdGuard({
    url: "http://dns.example.com",
    username: "admin",
    secret: "pw",
    fetch: async () => Response.json(answer),
  });

it("delivers one lease per machine, the static one first", async () => {
  let authorization: string | null = null;
  const { objects, warnings } = await readAdGuard({
    url: "http://dns.example.com",
    username: "admin",
    secret: "pw",
    fetch: async (input, init) => {
      expect(String(input)).toBe("http://dns.example.com/control/dhcp/status");
      authorization = new Headers(init?.headers).get("authorization");
      return Response.json({
        enabled: true,
        leases: [
          { mac: "00:00:5E:00:53:01", ip: "192.0.2.90", hostname: "tv", expires: "x" },
          { mac: "00:00:5e:00:53:02", ip: "192.0.2.91", hostname: "" },
        ],
        static_leases: [{ mac: "00:00:5e:00:53:01", ip: "192.0.2.20", hostname: "tv\u0007" }],
      });
    },
  });
  expect(authorization).toBe(`Basic ${Buffer.from("admin:pw").toString("base64")}`);
  expect(warnings).toEqual([]);
  expect(objects.map((o) => [o.name, o.data.lease?.address, o.data.lease?.static])).toEqual([
    ["tv", "192.0.2.20", true],
    ["00:00:5e:00:53:02", "192.0.2.91", false],
  ]);
});

it("delivers the range it hands out, if DHCP is set up and on", async () => {
  const v4 = { gateway_ip: "192.0.2.1", range_start: "192.0.2.100", range_end: "192.0.2.199" };
  expect((await answering({ enabled: true, v4 })).dhcpRanges).toEqual(["192.0.2.100-192.0.2.199"]);
  expect((await answering({ enabled: false, v4 })).dhcpRanges).toEqual([]);
  expect((await answering({ enabled: true })).dhcpRanges).toEqual([]);
  const empty = { range_start: "", range_end: "" };
  expect((await answering({ enabled: true, v4: empty })).dhcpRanges).toEqual([]);
});

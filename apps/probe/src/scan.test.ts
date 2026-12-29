import { describe, expect, it } from "vitest";
import { ptrAnswers, ptrQuery, reverseName } from "./mdns.ts";
import { allowedRange, parseArpTable, type ScanDeps, scan } from "./scan.ts";

const own = [{ ip: "192.0.2.10", mac: "00:00:5e:00:53:10", prefix: 24 }];
const table = `IP address       HW type     Flags       HW address            Mask     Device
192.0.2.1        0x1         0x2         00:00:5E:00:53:01     *        eth0
192.0.2.2        0x1         0x0         00:00:00:00:00:00     *        eth0
198.51.100.1     0x1         0x2         00:00:5e:00:53:99     *        eth1
192.0.2.3        0x1         0x2         02:00:5e:00:53:03     *        eth0
`;

describe("the neighbour table", () => {
  it("gives the addresses that answered", () => {
    expect([...parseArpTable(table).keys()]).toEqual(["192.0.2.1", "198.51.100.1", "192.0.2.3"]);
  });
});

describe("allowedRange", () => {
  it("is a network the probe is in, a /22 at most", () => {
    expect(allowedRange("192.0.2.0/24", own)).toBe(true);
    expect(allowedRange("192.0.0.0/22", own)).toBe(true);
    expect(allowedRange("192.0.0.0/16", own)).toBe(false);
    expect(allowedRange("198.51.100.0/24", own)).toBe(false);
    expect(allowedRange("nonsense", own)).toBe(false);
  });
});

describe("scan", () => {
  const poked: string[] = [];
  const deps: ScanDeps = {
    own: () => own,
    poke: async (ips) => {
      poked.push(...ips);
    },
    arpTable: async () => table,
    sleep: async () => {},
    reverse: async (ip) => (ip === "192.0.2.1" ? "router.example.com" : null),
    mdns: async () => new Map([["192.0.2.3", "phone.local"]]),
  };

  it("asks every address and reports who answered, itself included", async () => {
    expect(await scan(["192.0.2.0/24"], deps)).toEqual([
      { ip: "192.0.2.1", mac: "00:00:5e:00:53:01", hostname: "router.example.com" },
      { ip: "192.0.2.3", mac: "02:00:5e:00:53:03", hostname: "phone.local" },
      { ip: "192.0.2.10", mac: "00:00:5e:00:53:10", hostname: null },
    ]);
    expect(poked).toHaveLength(254);
    expect(poked[0]).toBe("192.0.2.1");
    expect(poked.at(-1)).toBe("192.0.2.254");
  });

  it("refuses a network it isn't in", async () => {
    await expect(scan(["198.51.100.0/24"], deps)).rejects.toThrow("198.51.100.0/24");
  });
});

describe("mDNS", () => {
  it("asks for the name of an address and reads the answer", () => {
    const name = reverseName("192.0.2.3");
    expect(name).toBe("3.2.0.192.in-addr.arpa");

    const response = Buffer.from(ptrQuery(name));
    response.writeUInt16BE(1, 6);
    // One answer, its name a pointer to the question's, pointing at "phone.local".
    const target = Buffer.from("\x05phone\x05local\x00", "latin1");
    const head = Buffer.from([0xc0, 12, 0, 12, 0, 1, 0, 0, 0, 120, 0, target.length]);
    expect(ptrAnswers(Buffer.concat([response, head, target]))).toEqual(
      new Map([[name, "phone.local"]]),
    );
  });

  it("gets nothing from a broken packet", () => {
    expect(ptrAnswers(Buffer.from([0, 0, 0]))).toEqual(new Map());
    const circle = Buffer.from([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12]);
    expect(ptrAnswers(circle)).toEqual(new Map());
  });
});

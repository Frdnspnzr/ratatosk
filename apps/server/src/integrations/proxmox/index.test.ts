import { describe, expect, it } from "vitest";
import { type FakeInfrastructure, fakeFetch } from "../../sources/fake.ts";
import { configuredNics, readProxmox } from "./index.ts";

const world = (): FakeInfrastructure => ({
  permissions: ["Sys.Audit", "VM.Audit", "VM.GuestAgent.Audit"],
  cluster: "lab",
  nodes: [
    { name: "pve1", ip: "192.0.2.8", online: true },
    { name: "pve2", ip: "192.0.2.9", online: false },
  ],
  guests: [
    guest({ vmid: 101, name: "apphost", type: "qemu" }),
    guest({ vmid: 102, name: "dns", type: "lxc", disk: 30 }),
    guest({ vmid: 103, name: "old", type: "qemu", status: "stopped" }),
    guest({ vmid: 104, name: "lost", type: "qemu", node: "pve2" }),
  ],
  leases: [],
});

function guest(
  values: Partial<FakeInfrastructure["guests"][number]> &
    Pick<FakeInfrastructure["guests"][number], "vmid" | "name" | "type">,
): FakeInfrastructure["guests"][number] {
  return {
    node: "pve1",
    status: "running",
    mac: `00:00:5e:00:53:${values.vmid.toString(16)}`,
    address: `192.0.2.${values.vmid}`,
    cpu: 10,
    memory: 50,
    disk: 40,
    ...values,
  };
}

const read = (fetch: typeof globalThis.fetch) =>
  readProxmox({
    url: "https://pve.example.com:8006",
    username: "ratatosk@pve!read",
    secret: "s",
    fetch,
  });

describe("readProxmox", () => {
  it("delivers the cluster, its nodes and their guests with where they are", async () => {
    const { objects, warnings } = await read(fakeFetch(world()));
    expect(warnings).toEqual([]);
    expect(objects.map((o) => [o.kind, o.name, o.state, o.data.node])).toEqual([
      ["cluster", "lab", null, undefined],
      ["node", "pve1", "up", undefined],
      ["node", "pve2", "down", undefined],
      ["vm", "apphost", "up", "pve1"],
      ["container", "dns", "up", "pve1"],
      ["vm", "old", "down", "pve1"],
      ["vm", "lost", "unknown", "pve2"],
    ]);
    const [, , , apphost, dns, , lost] = objects;
    expect(apphost?.data.metrics).toEqual({ cpu: 10, memory: 50, disk: 40 });
    expect(apphost?.data.nics).toEqual([
      { name: "net0", mac: "00:00:5e:00:53:65", addresses: ["192.0.2.101"] },
    ]);
    expect(dns?.data.metrics?.disk).toBeCloseTo(30);
    expect(lost?.partial).toBe(true);
  });

  it("delivers the IPv6 addresses of nodes and guests, without link-local ones", async () => {
    const infrastructure = world();
    Object.assign(infrastructure.nodes[0] as object, { ipv6: "2001:db8:1::8" });
    Object.assign(infrastructure.guests[0] as object, { ipv6: "2001:db8:1::101" });
    Object.assign(infrastructure.guests[1] as object, { ipv6: "2001:db8:1::102" });
    const answer = fakeFetch(infrastructure);
    const nicOf = async (name: string, fetch = answer) =>
      (await read(fetch)).objects.find((o) => o.name === name)?.data.nics?.[0];
    expect((await nicOf("pve1"))?.addresses).toEqual(["192.0.2.8", "2001:db8:1::8"]);
    expect((await nicOf("apphost"))?.addresses).toEqual(["192.0.2.101", "2001:db8:1::101"]);
    expect((await nicOf("dns"))?.addresses).toEqual(["192.0.2.102", "2001:db8:1::102"]);
    const refused: typeof fetch = async (input, init) =>
      String(input).endsWith("/network") ? new Response("", { status: 403 }) : answer(input, init);
    expect(await nicOf("pve1", refused)).toMatchObject({
      addresses: ["192.0.2.8"],
      incomplete: true,
    });
  });

  it("sends only reading requests, with the token and no redirects", async () => {
    const fake = fakeFetch(world());
    const seen: (RequestInit | undefined)[] = [];
    await read((input, init) => {
      seen.push(init);
      return fake(input, init);
    });
    for (const init of seen) {
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "PVEAPIToken=ratatosk@pve!read=s",
      );
    }
  });

  it("shows the disk of a virtual machine as unavailable without the agent permission", async () => {
    const { objects, warnings } = await read(
      fakeFetch({ ...world(), permissions: ["Sys.Audit", "VM.Audit"] }),
    );
    const apphost = objects.find((o) => o.name === "apphost");
    expect(apphost?.data.metrics).toEqual({ cpu: 10, memory: 50 });
    expect(apphost?.data.unavailable?.disk).toContain("VM.GuestAgent.Audit");
    expect(warnings).toEqual([expect.stringContaining("VM.GuestAgent.Audit")]);
  });

  it("refuses a token that can't read enough and points out one that can write", async () => {
    await expect(read(fakeFetch({ ...world(), permissions: ["Sys.Audit"] }))).rejects.toThrow(
      "lacks VM.Audit",
    );
    const { warnings } = await read(
      fakeFetch({
        ...world(),
        permissions: ["Sys.Audit", "VM.Audit", "VM.GuestAgent.Audit", "VM.PowerMgmt"],
      }),
    );
    expect(warnings).toEqual([expect.stringContaining("VM.PowerMgmt")]);
  });

  it("never repeats a token it can't send", async () => {
    const attempt = readProxmox({
      url: "https://pve.example.com:8006",
      username: "ratatosk@pve!read",
      secret: "top\nsecret",
      fetch: fakeFetch(world()),
    });
    await expect(attempt).rejects.toThrow("unusual character");
    await expect(attempt).rejects.not.toThrow("secret\n");
  });

  it("says why it can't be read", async () => {
    await expect(read(async () => new Response("", { status: 401 }))).rejects.toThrow(
      "not accepted",
    );
    await expect(
      read(async () => {
        throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      }),
    ).rejects.toThrow("ECONNREFUSED");
  });
});

it("reads MAC addresses from network devices of both kinds", () => {
  expect(
    configuredNics({
      net0: "virtio=00:00:5E:00:53:01,bridge=vmbr0",
      net1: "name=eth1,hwaddr=00:00:5E:00:53:02,bridge=vmbr1",
      netin: 1,
    }),
  ).toEqual([
    { name: "net0", mac: "00:00:5e:00:53:01", addresses: [], incomplete: true },
    { name: "eth1", mac: "00:00:5e:00:53:02", addresses: [], incomplete: true },
  ]);
});

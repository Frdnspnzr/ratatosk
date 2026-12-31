/** Proxmox VE: cluster, nodes, virtual machines and containers, read with an API token. */
import { normalizeIp, normalizeMac, type ReadObject, type SourceNic } from "@ratatosk/core";
import { z } from "zod";
import {
  cleanText,
  getJson,
  MAX_OBJECTS,
  type Reading,
  type SourceAccess,
  SourceError,
} from "../common.ts";

const REQUIRED = ["Sys.Audit", "VM.Audit"];
const AGENT = "VM.GuestAgent.Audit";
const PARALLEL = 8;
/** Filesystems that say nothing about how full a disk is. */
const NOT_STORAGE = new Set(["squashfs", "iso9660", "udf", "tmpfs", "devtmpfs", "overlay"]);

const permissionsAnswer = z.record(z.string(), z.record(z.string(), z.unknown()));
const statusAnswer = z.array(
  z.object({ type: z.string(), name: z.string(), ip: z.string().optional() }),
);
const resourcesAnswer = z.array(
  z.object({
    type: z.string(),
    node: z.string().optional(),
    vmid: z.number().optional(),
    name: z.string().optional(),
    status: z.string().optional(),
    template: z.number().optional(),
    cpu: z.number().optional(),
    mem: z.number().optional(),
    maxmem: z.number().optional(),
    disk: z.number().optional(),
    maxdisk: z.number().optional(),
  }),
);
type Resource = z.output<typeof resourcesAnswer>[number];

const lxcInterfaces = z.array(
  z.object({
    hwaddr: z.string().optional(),
    inet: z.string().optional(),
    inet6: z.string().optional(),
    "hardware-address": z.string().optional(),
    "ip-addresses": z.array(z.object({ "ip-address": z.string() })).optional(),
  }),
);
/** How a node's own network is set up; what it got by itself (SLAAC) isn't in there. */
const nodeNetwork = z.array(
  z.object({ address: z.string().optional(), address6: z.string().optional() }),
);
const agentInterfaces = z.object({
  result: z.array(
    z.object({
      "hardware-address": z.string().optional(),
      "ip-addresses": z.array(z.object({ "ip-address": z.string() })).optional(),
    }),
  ),
});
const agentFilesystems = z.object({
  result: z.array(
    z.object({
      name: z.string().optional(),
      type: z.string().optional(),
      "total-bytes": z.number().optional(),
      "used-bytes": z.number().optional(),
    }),
  ),
});

const percent = (used?: number, total?: number) =>
  used === undefined || !total ? undefined : Math.min(100, Math.max(0, (used / total) * 100));

const present = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };

/** Addresses worth knowing: no loopback, no link-local, without the prefix length. */
function addresses(found: readonly (string | undefined)[]): string[] {
  const all = found.flatMap((entry) => {
    const ip = normalizeIp((entry ?? "").split("/")[0] ?? "");
    return ip && ip !== "::1" && !ip.startsWith("127.") && !/^fe[89ab]/.test(ip) ? [ip] : [];
  });
  return [...new Set(all)].slice(0, 16);
}

/** `net0: "virtio=BC:24:11:…,bridge=vmbr0"`, and for containers `name=eth0,hwaddr=…`. */
export function configuredNics(config: Record<string, unknown>): SourceNic[] {
  return Object.entries(config)
    .filter(([key]) => /^net\d+$/.test(key))
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .flatMap(([key, value]) => {
      const text = String(value);
      const mac = normalizeMac(text.match(/(?:[0-9a-f]{2}:){5}[0-9a-f]{2}/i)?.[0] ?? "");
      if (!mac) return [];
      const name = cleanText(text.match(/(?:^|,)name=([^,]+)/)?.[1]) || key;
      // Until the guest says which addresses it has.
      return [{ name, mac, addresses: [], incomplete: true }];
    });
}

export async function readProxmox(access: SourceAccess): Promise<Reading> {
  // A character no header can carry would make `fetch` quote the token in its error.
  if (!/^[\x21-\x7e]+$/.test(`${access.username}=${access.secret}`)) {
    throw new SourceError("The token ID or its secret has a space or an unusual character.");
  }
  const get = async <T extends z.ZodType>(path: string, schema: T): Promise<z.output<T>> => {
    const body = await getJson(
      access,
      `/api2/json${path}`,
      `PVEAPIToken=${access.username}=${access.secret}`,
    );
    const parsed = schema.safeParse((body as { data?: unknown } | null)?.data);
    if (!parsed.success) throw new SourceError(`Unexpected answer from ${path}.`);
    return parsed.data;
  };

  const granted = new Set(
    Object.values(await get("/access/permissions", permissionsAnswer)).flatMap(Object.keys),
  );
  const missing = REQUIRED.filter((privilege) => !granted.has(privilege));
  if (missing.length > 0) {
    throw new SourceError(
      `The token lacks ${missing.join(" and ")}. Give it the role PVEAuditor on the path /.`,
    );
  }
  const warnings: string[] = [];
  const writes = [...granted].filter((privilege) => !privilege.endsWith(".Audit")).sort();
  if (writes.length > 0) {
    warnings.push(
      `The token can do more than read (${writes.slice(0, 4).join(", ")}${writes.length > 4 ? ", …" : ""}). A token with the role PVEAuditor is enough.`,
    );
  }
  const agent = granted.has(AGENT);
  if (!agent) {
    warnings.push(
      `The token lacks ${AGENT}, so the disk usage and addresses of virtual machines are unavailable.`,
    );
  }

  const status = await get("/cluster/status", statusAnswer);
  const resources = await get("/cluster/resources", resourcesAnswer);
  const objects: ReadObject[] = [];
  const cluster = status.find((entry) => entry.type === "cluster");
  if (cluster) {
    objects.push({
      externalId: "cluster",
      kind: "cluster",
      name: cleanText(cluster.name),
      state: null,
      data: {},
    });
  }

  const online = new Set<string>();
  for (const node of resources.filter((r) => r.type === "node" && r.node)) {
    const name = node.node as string;
    const up = node.status === "online";
    if (up) online.add(name);
    const [ip] = addresses([status.find((s) => s.type === "node" && s.name === name)?.ip]);
    const nic: SourceNic = { name: "", mac: null, addresses: ip ? [ip] : [], incomplete: true };
    if (ip && up) {
      try {
        const cards = await get(`/nodes/${encodeURIComponent(name)}/network`, nodeNetwork);
        const own = cards.filter((c) => addresses([c.address, c.address6]).includes(ip));
        nic.addresses = addresses([ip, ...own.map((c) => c.address6)]);
        delete nic.incomplete;
      } catch {
        // A bonus, like the addresses of guests.
      }
    }
    objects.push({
      externalId: `node/${name}`,
      kind: "node",
      name: cleanText(name),
      state: up ? "up" : node.status === "offline" ? "down" : "unknown",
      data: {
        nics: ip ? [nic] : [],
        ...(up && {
          metrics: present({
            cpu: node.cpu === undefined ? undefined : node.cpu * 100,
            memory: percent(node.mem, node.maxmem),
            disk: percent(node.disk, node.maxdisk),
          }),
        }),
      },
    });
  }

  async function guest(resource: Resource): Promise<ReadObject> {
    const node = resource.node as string;
    const vm = resource.type === "qemu";
    const running = resource.status === "running";
    const base = `/nodes/${encodeURIComponent(node)}/${resource.type}/${resource.vmid}`;
    const object: ReadObject = {
      externalId: `vm/${resource.vmid}`,
      kind: vm ? "vm" : "container",
      name: cleanText(resource.name) || String(resource.vmid),
      state: !online.has(node)
        ? "unknown"
        : running
          ? "up"
          : resource.status === "stopped"
            ? "down"
            : "unknown",
      data: { node: cleanText(node) },
    };
    if (object.state !== "up") {
      const why = online.has(node) ? "Not running." : "Its node is offline.";
      object.data.unavailable = { cpu: why, memory: why, disk: why };
    } else {
      object.data.metrics = present({
        cpu: resource.cpu === undefined ? undefined : resource.cpu * 100,
        memory: percent(resource.mem, resource.maxmem),
        disk: vm ? undefined : percent(resource.disk, resource.maxdisk),
      });
    }
    // An offline node can't be asked about its guests.
    if (!online.has(node)) return { ...object, partial: true };

    try {
      object.data.nics = configuredNics(
        await get(`${base}/config`, z.record(z.string(), z.unknown())),
      );
    } catch {
      object.partial = true;
    }
    if (!running) return object;

    const assign = (mac: string | undefined, found: readonly (string | undefined)[]) => {
      const nic = object.data.nics?.find((n) => n.mac === normalizeMac(mac ?? ""));
      if (!nic) return;
      nic.addresses = addresses(found);
      delete nic.incomplete;
    };
    if (!vm) {
      try {
        for (const entry of await get(`${base}/interfaces`, lxcInterfaces)) {
          assign(entry.hwaddr ?? entry["hardware-address"], [
            entry.inet,
            entry.inet6,
            ...(entry["ip-addresses"] ?? []).map((a) => a["ip-address"]),
          ]);
        }
      } catch {
        // Addresses are a bonus: the MAC addresses are what matching needs.
      }
      return object;
    }
    if (!agent) {
      object.data.unavailable = { disk: `The token lacks ${AGENT}.` };
      return object;
    }
    try {
      const filesystems = (await get(`${base}/agent/get-fsinfo`, agentFilesystems)).result;
      // One entry per partition: bind mounts name the same one again.
      const disks = new Map(
        filesystems
          .filter((f) => f["total-bytes"] && !NOT_STORAGE.has(f.type ?? ""))
          .map((f, i) => [f.name ?? String(i), f]),
      );
      const sum = (key: "total-bytes" | "used-bytes") =>
        [...disks.values()].reduce((n, f) => n + (f[key] ?? 0), 0);
      const disk = percent(sum("used-bytes"), sum("total-bytes"));
      if (disk === undefined) throw new SourceError("no filesystems");
      object.data.metrics = { ...object.data.metrics, disk };
      for (const entry of (await get(`${base}/agent/network-get-interfaces`, agentInterfaces))
        .result) {
        assign(
          entry["hardware-address"],
          (entry["ip-addresses"] ?? []).map((a) => a["ip-address"]),
        );
      }
    } catch {
      if (object.data.metrics?.disk === undefined) {
        object.data.unavailable = { disk: "The guest agent doesn't answer." };
      }
    }
    return object;
  }

  const guests = resources
    .filter(
      (r) =>
        (r.type === "qemu" || r.type === "lxc") && r.node && r.vmid !== undefined && !r.template,
    )
    .slice(0, MAX_OBJECTS - objects.length);
  for (let i = 0; i < guests.length; i += PARALLEL) {
    objects.push(...(await Promise.all(guests.slice(i, i + PARALLEL).map(guest))));
  }
  return { objects, warnings };
}

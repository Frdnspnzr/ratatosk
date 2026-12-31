/**
 * Hetzner: the servers, volumes and private networks of one Cloud project and its Storage Boxes,
 * read with an API token. Storage Boxes are behind a second host that takes the same token.
 */
import {
  formatCidr,
  normalizeInterfaceAddress,
  normalizeIp,
  normalizeMac,
  parseCidr,
  type ReadObject,
  type SourceNic,
} from "@ratatosk/core";
import { z } from "zod";
import {
  cleanText,
  getJson,
  MAX_OBJECTS,
  type Reading,
  type SourceAccess,
  SourceError,
} from "../common.ts";

/** Fixed: the token goes nowhere else. */
export const HETZNER_CLOUD_URL = "https://api.hetzner.cloud";
export const HETZNER_URL = "https://api.hetzner.com";

const PARALLEL = 8;
const PER_PAGE = 50;
const GIB = 1024 ** 3;
/** How far back the latest CPU and network values are looked for. */
const METRICS_WINDOW_SECONDS = 300;
const METRICS_STEP_SECONDS = 60;
const NO_USAGE = "Hetzner doesn't say.";

const id = z.number().int();
const server = z.object({
  id,
  name: z.string(),
  status: z.string(),
  public_net: z.object({
    ipv4: z.object({ ip: z.string() }).nullish(),
    /** A whole network, like `2001:db8:1::/64`. */
    ipv6: z.object({ ip: z.string() }).nullish(),
  }),
  private_net: z.array(
    z.object({ network: id, ip: z.string().optional(), mac_address: z.string().optional() }),
  ),
  server_type: z.object({ cores: z.number() }),
});
const network = z.object({ id, name: z.string(), ip_range: z.string() });
const volume = z.object({
  id,
  name: z.string(),
  status: z.string(),
  server: id.nullable(),
  size: z.number(),
});
const storageBox = z.object({
  id,
  name: z.string(),
  status: z.string(),
  storage_box_type: z.object({ size: z.number() }),
  stats: z.object({ size: z.number() }).nullable().optional(),
});
const serverMetrics = z.object({
  metrics: z.object({
    time_series: z.record(
      z.string(),
      z.object({ values: z.array(z.tuple([z.number(), z.string()])) }),
    ),
  }),
});
const pagination = z.object({
  meta: z.object({ pagination: z.object({ next_page: z.number().nullable() }) }),
});

export async function readHetzner(access: SourceAccess): Promise<Reading> {
  // A character no header can carry would make `fetch` quote the token in its error.
  if (!/^[\x21-\x7e]+$/.test(access.secret)) {
    throw new SourceError("The token has a space or an unusual character.");
  }
  const get = async <T extends z.ZodType>(
    url: string,
    path: string,
    schema: T,
  ): Promise<z.output<T>> => {
    const body = await getJson({ ...access, url }, path, `Bearer ${access.secret}`);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new SourceError(`Unexpected answer from ${path}.`);
    return parsed.data;
  };

  /** Every page of a list. */
  async function list<T extends z.ZodType>(
    url: string,
    key: string,
    item: T,
  ): Promise<z.output<T>[]> {
    const found: z.output<T>[] = [];
    let page: number | null = 1;
    while (page !== null && found.length < MAX_OBJECTS) {
      const path = `/v1/${key}?per_page=${PER_PAGE}&page=${page}`;
      const body: Record<string, unknown> = await get(url, path, z.record(z.string(), z.unknown()));
      const items = z.array(item).safeParse(body[key]);
      const next = pagination.safeParse(body);
      if (!items.success || !next.success) {
        throw new SourceError(`Unexpected answer from /v1/${key}.`);
      }
      found.push(...items.data);
      const following: number | null = next.data.meta.pagination.next_page;
      // Never back: that would go round for ever.
      page = following !== null && following > page ? following : null;
    }
    return found;
  }

  // One that fails fails the whole read: what is missing from a list counts as gone.
  const servers = await list(HETZNER_CLOUD_URL, "servers", server);
  const networks = new Map(
    (await list(HETZNER_CLOUD_URL, "networks", network)).map((n) => [n.id, n]),
  );
  const volumes = await list(HETZNER_CLOUD_URL, "volumes", volume);
  const boxes = await list(HETZNER_URL, "storage_boxes", storageBox);

  async function metricsOf(serverId: number, cores: number) {
    const end = new Date();
    const start = new Date(end.getTime() - METRICS_WINDOW_SECONDS * 1000);
    const { metrics } = await get(
      HETZNER_CLOUD_URL,
      `/v1/servers/${serverId}/metrics?type=cpu,network&step=${METRICS_STEP_SECONDS}` +
        `&start=${start.toISOString()}&end=${end.toISOString()}`,
      serverMetrics,
    );
    const latest = (name: string) => {
      const value = Number.parseFloat(metrics.time_series[name]?.values.at(-1)?.[1] ?? "");
      return Number.isFinite(value) && value >= 0 ? value : undefined;
    };
    // The CPU value is per core: 100 is one of them busy.
    const cpu = latest("cpu");
    return Object.fromEntries(
      Object.entries({
        cpu: cpu === undefined || cores < 1 ? undefined : Math.min(100, cpu / cores),
        network_in: latest("network.0.bandwidth.in"),
        network_out: latest("network.0.bandwidth.out"),
      }).filter(([, value]) => value !== undefined),
    );
  }

  async function readServer(entry: z.output<typeof server>): Promise<ReadObject> {
    const nics: SourceNic[] = [];
    const { ipv4, ipv6 } = entry.public_net;
    const addresses = [
      normalizeIp(ipv4?.ip ?? "") ?? [],
      normalizeInterfaceAddress(ipv6?.ip ?? "") ?? [],
    ].flat();
    if (addresses.length > 0) nics.push({ name: "public", mac: null, addresses, internet: true });
    for (const attached of entry.private_net) {
      const net = networks.get(attached.network);
      const range = parseCidr(net?.ip_range ?? "");
      const ip = normalizeIp(attached.ip ?? "");
      const name = cleanText(net?.name);
      nics.push({
        name,
        mac: normalizeMac(attached.mac_address ?? ""),
        addresses: ip ? [ip] : [],
        ...(name && range && { network: { name, range: formatCidr(range) } }),
      });
    }
    const running = entry.status === "running";
    const why = "Not running.";
    const object: ReadObject = {
      externalId: `server/${entry.id}`,
      kind: "server",
      name: cleanText(entry.name) || String(entry.id),
      state: running ? "up" : entry.status === "off" ? "down" : "unknown",
      data: {
        nics,
        unavailable: {
          memory: NO_USAGE,
          disk: NO_USAGE,
          ...(!running && { cpu: why, network_in: why, network_out: why }),
        },
      },
    };
    if (!running) return object;
    try {
      object.data.metrics = await metricsOf(entry.id, entry.server_type.cores);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
    }
    for (const metric of ["cpu", "network_in", "network_out"] as const) {
      if (object.data.metrics?.[metric] === undefined) {
        object.data.unavailable = { ...object.data.unavailable, [metric]: "No recent value." };
      }
    }
    return object;
  }

  const objects: ReadObject[] = [];
  for (let i = 0; i < servers.length; i += PARALLEL) {
    objects.push(...(await Promise.all(servers.slice(i, i + PARALLEL).map(readServer))));
  }
  for (const entry of volumes) {
    objects.push({
      externalId: `volume/${entry.id}`,
      kind: "volume",
      name: cleanText(entry.name) || String(entry.id),
      state: entry.status === "available" ? "up" : "unknown",
      data: {
        capacityBytes: entry.size * GIB,
        server: entry.server === null ? null : `server/${entry.server}`,
      },
    });
  }
  for (const entry of boxes) {
    objects.push({
      externalId: `storage_box/${entry.id}`,
      kind: "storage_box",
      name: cleanText(entry.name) || String(entry.id),
      state: entry.status === "active" ? "up" : "unknown",
      data: {
        capacityBytes: entry.storage_box_type.size,
        ...(entry.stats && { usedBytes: entry.stats.size }),
      },
    });
  }
  return { objects: objects.slice(0, MAX_OBJECTS), warnings: [] };
}

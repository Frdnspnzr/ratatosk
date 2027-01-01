/** AdGuard Home: the leases of its DHCP server, static and dynamic, and the range it hands out. */
import {
  formatAddressSpan,
  normalizeIp,
  normalizeMac,
  parseAddressSpan,
  type ReadObject,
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

const lease = z.object({ mac: z.string(), ip: z.string(), hostname: z.string().optional() });
const dhcpAnswer = z.object({
  enabled: z.boolean(),
  leases: z.array(lease).nullish(),
  static_leases: z.array(lease).nullish(),
  // Left out or empty until DHCP is set up. An IPv6 range only has a start there.
  v4: z.object({ range_start: z.string().nullish(), range_end: z.string().nullish() }).nullish(),
});

export async function readAdGuard(access: SourceAccess): Promise<Reading> {
  const authorization = `Basic ${Buffer.from(`${access.username}:${access.secret}`).toString("base64")}`;
  const parsed = dhcpAnswer.safeParse(await getJson(access, "/control/dhcp/status", authorization));
  if (!parsed.success) throw new SourceError("Unexpected answer. Is this AdGuard Home?");
  const { enabled, leases, static_leases, v4 } = parsed.data;

  // One object per MAC address and family, so a new address is not a new thing.
  const objects = new Map<string, ReadObject>();
  const add = (entry: z.output<typeof lease>, fixed: boolean) => {
    const mac = normalizeMac(entry.mac);
    const address = normalizeIp(entry.ip);
    if (!mac || !address || objects.size >= MAX_OBJECTS) return;
    const hostname = cleanText(entry.hostname);
    objects.set(`lease/${mac}/${address.includes(":") ? 6 : 4}`, {
      externalId: `lease/${mac}/${address.includes(":") ? 6 : 4}`,
      kind: "lease",
      name: hostname || mac,
      state: null,
      data: { lease: { mac, address, hostname, static: fixed } },
    });
  };
  for (const entry of leases ?? []) add(entry, false);
  // A static lease wins over the running one for the same machine.
  for (const entry of static_leases ?? []) add(entry, true);
  const range = enabled
    ? parseAddressSpan(`${v4?.range_start ?? ""}-${v4?.range_end ?? ""}`)
    : null;
  return {
    dhcpRanges: range ? [formatAddressSpan(range)] : [],
    objects: [...objects.values()],
    warnings: enabled ? [] : ["DHCP is not enabled in AdGuard Home, so there are no leases."],
  };
}

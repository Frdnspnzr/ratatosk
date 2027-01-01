/**
 * Tailscale: the devices of one tailnet with their Tailscale addresses, read with an OAuth client.
 * Being connected to Tailscale or not says nothing about a device, so its objects have no state.
 */
import { createHash } from "node:crypto";
import { normalizeIp, type ReadObject } from "@ratatosk/core";
import { z } from "zod";
import {
  cleanText,
  getJson,
  MAX_OBJECTS,
  type Reading,
  RefusedError,
  requestToken,
  type SourceAccess,
  SourceError,
} from "../common.ts";

/** Fixed: the credential goes nowhere else. */
export const TAILSCALE_URL = "https://api.tailscale.com";

/** `-` is the tailnet of the credential; `all` adds the endpoints. There are no pages. */
const DEVICES = "/api/v2/tailnet/-/devices?fields=all";

/** What Tailscale gives its devices addresses from, in every tailnet. */
const TAILNET = {
  name: "Tailscale",
  kind: "vpn",
  range: "100.64.0.0/10",
  furtherRanges: ["fd7a:115c:a1e0::/48"],
} as const;

const MAX_ENDPOINTS = 50;

const token = z.object({
  // A character no header can carry would make `fetch` quote the token in its error.
  access_token: z.string().regex(/^[\x21-\x7e]+$/),
  scope: z.string().optional(),
  expires_in: z.number().optional(),
});
type Token = z.output<typeof token>;
const answer = z.object({
  devices: z.array(
    z.object({
      id: z.string().optional(),
      nodeId: z.string().optional(),
      /** The MagicDNS name, unique in the tailnet. */
      name: z.string().optional(),
      /** What the system calls itself; phones often say "localhost". */
      hostname: z.string().optional(),
      addresses: z.array(z.string()).nullish(),
      isExternal: z.boolean().optional(),
      isEphemeral: z.boolean().optional(),
      clientConnectivity: z.object({ endpoints: z.array(z.string()).nullish() }).nullish(),
    }),
  ),
});

/** The address of `192.0.2.1:41641` or `[2001:db8::1]:41641`. */
const endpointAddress = (endpoint: string) =>
  normalizeIp(endpoint.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1"));

const addressesOf = (found: readonly (string | null)[]) => [
  ...new Set(found.filter((address) => address !== null)),
];

/**
 * Tokens by client, only in memory. Tailscale notes every token it hands out in the audit log of the
 * tailnet, so there is one an hour and not one for each read.
 */
const tokens = new Map<string, { token: Token; until: number }>();
const RENEW_BEFORE_SECONDS = 300;

const keyOf = ({ url, username, secret }: SourceAccess) =>
  createHash("sha256")
    .update(JSON.stringify([url, username, secret]))
    .digest("hex");

async function newToken(access: SourceAccess): Promise<Token> {
  const granted = token.safeParse(await requestToken(access, "/api/v2/oauth/token"));
  if (!granted.success) throw new SourceError("Unexpected answer to the OAuth client.");
  const now = Date.now();
  for (const [key, { until }] of tokens) if (until <= now) tokens.delete(key);
  const seconds = (granted.data.expires_in ?? 0) - RENEW_BEFORE_SECONDS;
  if (seconds > 0) {
    tokens.set(keyOf(access), { token: granted.data, until: now + seconds * 1000 });
  }
  return granted.data;
}

async function readDevices(access: SourceAccess) {
  const ask = async (token: Token) => ({
    scope: token.scope,
    body: await getJson(access, DEVICES, `Bearer ${token.access_token}`),
  });
  const known = tokens.get(keyOf(access));
  if (known && known.until > Date.now()) {
    try {
      return await ask(known.token);
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      // It may have been revoked, or the client may be allowed more by now.
      tokens.delete(keyOf(access));
    }
  }
  return ask(await newToken(access));
}

export async function readTailscale(access: SourceAccess): Promise<Reading> {
  const { scope, body } = await readDevices(access);
  const parsed = answer.safeParse(body);
  if (!parsed.success) throw new SourceError("Unexpected answer from Tailscale.");

  const objects: ReadObject[] = [];
  for (const device of parsed.data.devices) {
    // Shared in from another tailnet, or gone again soon.
    if (device.isExternal || device.isEphemeral) continue;
    const id = device.nodeId ?? device.id;
    if (!id) throw new SourceError("Unexpected answer: a device without an id.");
    const endpoints = device.clientConnectivity?.endpoints ?? [];
    objects.push({
      externalId: `device/${id}`,
      kind: "tailscale_device",
      name: cleanText(device.name).split(".")[0] || cleanText(device.hostname) || id,
      state: null,
      data: {
        nics: [
          {
            name: "Tailscale",
            mac: null,
            addresses: addressesOf((device.addresses ?? []).map(normalizeIp)),
            network: { ...TAILNET, furtherRanges: [...TAILNET.furtherRanges] },
          },
        ],
        endpoints: addressesOf(endpoints.slice(0, MAX_ENDPOINTS).map(endpointAddress)),
      },
    });
  }
  const writes = (scope ?? "").split(/\s+/).filter((s) => s && !s.endsWith(":read"));
  return {
    objects: objects.slice(0, MAX_OBJECTS),
    warnings:
      writes.length > 0
        ? [
            `This OAuth client can do more than read (${cleanText(writes.join(", "))}). The scope devices:core:read is enough.`,
          ]
        : [],
  };
}

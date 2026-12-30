/** Asking a DNS resolver about a name; tests and the demo replace it. */
import { Resolver } from "node:dns/promises";
import { DEFAULT_DNS_RESOLVERS, type DnsAnswer, normalizeIp } from "@ratatosk/core";

/** A lookup that got no answer; `message` is shown to the user. */
export class DnsError extends Error {}

export type DnsLookup = (name: string, resolver: string | null) => Promise<DnsAnswer>;

const MAX_CNAMES = 8;
/** The name or the record doesn't exist: an answer, not a failure. */
const NOTHING = new Set(["ENOTFOUND", "ENODATA"]);

type Queries = Pick<Resolver, "resolve4" | "resolve6" | "resolveCname">;

export async function ask(resolver: Queries, name: string): Promise<DnsAnswer> {
  const query = async (run: () => Promise<string[]>) => {
    try {
      return await run();
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code && NOTHING.has(code)) return [];
      throw new DnsError(
        code === "ETIMEOUT" ? "The resolver didn't answer in time." : `The lookup failed: ${code}`,
      );
    }
  };
  const cnames: string[] = [];
  let current = name;
  while (cnames.length < MAX_CNAMES) {
    const [next] = await query(() => resolver.resolveCname(current));
    const target = next?.toLowerCase().replace(/\.$/, "");
    if (!target || target === name || cnames.includes(target)) break;
    cnames.push(target);
    current = target;
  }
  const [v4, v6] = await Promise.all([
    query(() => resolver.resolve4(name)),
    query(() => resolver.resolve6(name)),
  ]);
  return { addresses: [...v4, ...v6].map((ip) => normalizeIp(ip) ?? ip), cnames };
}

export const dnsLookup: DnsLookup = (name, server) => {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  resolver.setServers(server ? [server] : [...DEFAULT_DNS_RESOLVERS]);
  return ask(resolver, name);
};

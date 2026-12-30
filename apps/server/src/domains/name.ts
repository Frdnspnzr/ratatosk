import { normalizeIp } from "@ratatosk/core";

/** Lower case, ASCII, without the closing dot; null if it can't be a DNS name. */
export function normalizeDomainName(text: string): string | null {
  const trimmed = text.trim().replace(/\.$/, "");
  // What a URL would read as a port, a path or a user is not part of a name.
  if (!trimmed || /[\s/\\:@?#%[\]]/.test(trimmed) || !URL.canParse(`http://${trimmed}`)) {
    return null;
  }
  const name = new URL(`http://${trimmed}`).hostname;
  if (name.length > 253 || normalizeIp(name)) return null;
  const labels = name.split(".");
  return labels.every((label) => /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label))
    ? name
    : null;
}

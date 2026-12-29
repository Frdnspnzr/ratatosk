/** Who made a network card, from the IEEE's public registry (the `oui-data` package). */
import { isPrivateMac } from "@ratatosk/core";
import registry from "oui-data" with { type: "json" };

export function macVendor(mac: string): string | null {
  if (isPrivateMac(mac)) return null;
  const prefix = mac.replaceAll(":", "").slice(0, 6).toUpperCase();
  const entry = (registry as Record<string, string>)[prefix];
  return entry?.split("\n")[0] ?? null;
}

import { describe, expect, it } from "vitest";
import { resolveCheckConfig } from "./checks.ts";

const entry = (hostname: string, ...addresses: string[]) => ({
  id: "i",
  hostname,
  addresses: addresses.map((address) => ({ address })),
});
const from = { interfaceId: "i", use: "address" as const };

describe("resolveCheckConfig", () => {
  it("prefers IPv4", () => {
    const resolved = resolveCheckConfig({ type: "ping", host: from }, [
      entry("", "2001:db8::1", "192.0.2.1"),
    ]);
    expect(resolved.config).toEqual({ type: "ping", host: "192.0.2.1" });
  });

  it("brackets IPv6 in a web address", () => {
    const resolved = resolveCheckConfig(
      {
        type: "http",
        url: { ...from, scheme: "https", port: null, path: "" },
        expectedStatus: null,
        text: "",
        ignoreCertificate: false,
      },
      [entry("", "2001:db8::1")],
    );
    expect(resolved.config).toMatchObject({ url: "https://[2001:db8::1]/" });
  });

  it("refuses a host name that would be an option of a command", () => {
    const resolved = resolveCheckConfig({ type: "ping", host: { ...from, use: "hostname" } }, [
      entry("-f"),
    ]);
    expect(resolved.missing).toBeDefined();
  });
});

import { describe, expect, it } from "vitest";
import { normalizeDomainName } from "./name.ts";

describe("normalizeDomainName", () => {
  it("writes a name one way", () => {
    expect(normalizeDomainName(" Wiki.Example.COM. ")).toBe("wiki.example.com");
    expect(normalizeDomainName("bücher.example.com")).toBe("xn--bcher-kva.example.com");
  });

  it("refuses what isn't a name", () => {
    for (const text of ["", "a b", "https://example.com", "example.com:80", "192.0.2.1", "-a.de"]) {
      expect(normalizeDomainName(text), text).toBeNull();
    }
  });
});

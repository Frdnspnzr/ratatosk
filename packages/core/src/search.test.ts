import { describe, expect, it } from "vitest";
import { matchesWords } from "./search.ts";

describe("matching words", () => {
  it("wants every word, in any order and case", () => {
    expect(matchesWords("  WEB prod ", "prod-web-01")).toBe(true);
    expect(matchesWords("web test", "prod-web-01")).toBe(false);
    expect(matchesWords("", "anything")).toBe(true);
  });
});

import type { Message } from "@ratatosk/core";
import { describe, expect, it } from "vitest";
import { ntfy } from "./ntfy.ts";

const message: Message = {
  title: "Down: nas",
  body: "Since 1 Mar 2026, 13:00",
  priority: "high",
  url: "https://app.example.com/nas",
};
const settings = ntfy.settings.parse({ url: "https://ntfy.example.com/", topic: "home" });

/** Answers with `status`; remembers what was asked. */
function server(status = 200) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fake = (async (input, init) => {
    requests.push({ url: String(input), init: init ?? {} });
    return new Response("{}", { status });
  }) satisfies typeof fetch;
  return { fake, requests };
}

describe("ntfy", () => {
  it("publishes as JSON, with the token and without following redirects", async () => {
    const { fake, requests } = server();
    await ntfy.send(fake, settings, "tk_secret", message);
    const [{ url, init } = { url: "", init: {} as RequestInit }] = requests;
    expect(url).toBe("https://ntfy.example.com");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tk_secret");
    expect(JSON.parse(String(init.body))).toEqual({
      topic: "home",
      title: "Down: nas",
      message: "Since 1 Mar 2026, 13:00",
      priority: 4,
      click: "https://app.example.com/nas",
    });
  });

  it("sends no credential without a token", async () => {
    const { fake, requests } = server();
    await ntfy.send(fake, settings, "", { ...message, priority: "low" });
    expect(new Headers(requests[0]?.init.headers).get("authorization")).toBeNull();
    expect(JSON.parse(String(requests[0]?.init.body)).priority).toBe(2);
  });

  it("keeps a long message below ntfy's limit", async () => {
    const { fake, requests } = server();
    await ntfy.send(fake, settings, "", { ...message, body: "ü".repeat(5000) });
    const sent = JSON.parse(String(requests[0]?.init.body)).message as string;
    expect(Buffer.byteLength(sent)).toBeLessThanOrEqual(4003);
    expect(sent.endsWith("ü…")).toBe(true);
  });

  it.each([
    [401, "The access token was not accepted."],
    [403, "Not allowed to publish to this topic."],
    [500, "The server answered 500."],
  ])("says what an answer of %i means", async (status, reason) => {
    await expect(ntfy.send(server(status).fake, settings, "", message)).rejects.toThrow(reason);
  });

  it("says that the server couldn't be reached, without the credential", async () => {
    const broken = (async () => {
      throw new TypeError("fetch failed tk_secret");
    }) satisfies typeof fetch;
    await expect(ntfy.send(broken, settings, "tk_secret", message)).rejects.toThrow(
      /^The server couldn't be reached/,
    );
  });

  it("takes http for the own network and refuses other addresses and topics", () => {
    const ok = (url: string, topic = "a") => ntfy.settings.safeParse({ url, topic }).success;
    expect(ok("http://192.0.2.5:8080")).toBe(true);
    expect(ok("ftp://ntfy.example.com")).toBe(false);
    expect(ok("https://user:pw@ntfy.example.com")).toBe(false);
    expect(ok("https://ntfy.example.com", "a/b")).toBe(false);
  });
});

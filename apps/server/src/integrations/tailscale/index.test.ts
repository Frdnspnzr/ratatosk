import { describe, expect, it, vi } from "vitest";
import { readTailscale, TAILSCALE_URL } from "./index.ts";

const laptop = {
  id: "1",
  nodeId: "n1CNTRL",
  name: "laptop-1.tail0000.ts.net",
  hostname: "laptop",
  addresses: ["100.64.0.21", "fd7a:115c:a1e0::21"],
  isExternal: false,
  clientConnectivity: {
    endpoints: ["203.0.113.7:41641", "192.0.2.21:41641", "[2001:DB8:1::21]:41641", "nonsense"],
  },
};

/** Tokens are kept by client, so each test has its own. */
let clients = 0;
const access = (
  devices: unknown,
  { scope = "devices:core:read", seen = [] as Request[] } = {},
) => ({
  url: TAILSCALE_URL,
  username: `client-${++clients}`,
  secret: "client&secret",
  fetch: (async (input, init) => {
    const request = new Request(input as string, init);
    seen.push(request);
    return request.url.endsWith("/oauth/token")
      ? Response.json({
          access_token: "short-lived",
          token_type: "Bearer",
          expires_in: 3600,
          scope,
        })
      : Response.json(devices);
  }) satisfies typeof fetch,
});

describe("readTailscale", () => {
  it("finds devices with their addresses, and no state", async () => {
    const { objects, warnings } = await readTailscale(access({ devices: [laptop] }));
    expect(objects).toEqual([
      {
        externalId: "device/n1CNTRL",
        kind: "tailscale_device",
        name: "laptop-1",
        state: null,
        data: {
          nics: [
            {
              name: "Tailscale",
              mac: null,
              addresses: ["100.64.0.21", "fd7a:115c:a1e0::21"],
              network: {
                name: "Tailscale",
                kind: "vpn",
                range: "100.64.0.0/10",
                furtherRanges: ["fd7a:115c:a1e0::/48"],
              },
            },
          ],
          endpoints: ["203.0.113.7", "192.0.2.21", "2001:db8:1::21"],
        },
      },
    ]);
    expect(warnings).toEqual([]);
  });

  it("writes nothing: one POST for the token, then only reads", async () => {
    const seen: Request[] = [];
    await readTailscale(access({ devices: [] }, { seen }));
    expect(seen.map((r) => [r.method, r.url, r.redirect])).toEqual([
      ["POST", "https://api.tailscale.com/api/v2/oauth/token", "error"],
      ["GET", "https://api.tailscale.com/api/v2/tailnet/-/devices?fields=all", "error"],
    ]);
    expect(Object.fromEntries(new URLSearchParams(await seen[0]?.text()))).toEqual({
      grant_type: "client_credentials",
      client_id: `client-${clients}`,
      client_secret: "client&secret",
    });
    expect(seen[1]?.headers.get("authorization")).toBe("Bearer short-lived");
  });

  it("asks for a token once an hour, and again when it is refused", async () => {
    const seen: Request[] = [];
    const used = access({ devices: [] }, { seen });
    const asked = () => seen.filter((r) => r.method === "POST").length;
    await readTailscale(used);
    await readTailscale(used);
    expect(asked()).toBe(1);
    // Another secret never gets the token of the right one.
    await readTailscale({ ...used, secret: "wrong" });
    expect(asked()).toBe(2);

    let revoked = true;
    const revoking: typeof fetch = async (input, init) => {
      if (init?.method === "POST") revoked = false;
      return revoked ? new Response("{}", { status: 401 }) : used.fetch(input, init);
    };
    await readTailscale({ ...used, fetch: revoking });
    expect(asked()).toBe(3);

    vi.useFakeTimers({ now: Date.now() + 56 * 60_000, toFake: ["Date"] });
    try {
      await readTailscale(used);
    } finally {
      vi.useRealTimers();
    }
    expect(asked()).toBe(4);
  });

  it("leaves out shared and ephemeral devices, and takes those with little to say", async () => {
    const { objects } = await readTailscale(
      access({
        devices: [
          { ...laptop, nodeId: "shared", isExternal: true },
          { ...laptop, nodeId: "ci", isEphemeral: true },
          { id: "4", hostname: "phone", addresses: null, clientConnectivity: null },
        ],
      }),
    );
    expect(objects.map((o) => [o.externalId, o.name])).toEqual([["device/4", "phone"]]);
  });

  it("points out a client that can do more than read", async () => {
    const scope = "devices:core:read devices:core dns";
    const { warnings } = await readTailscale(access({ devices: [] }, { scope }));
    expect(warnings).toEqual([expect.stringContaining("(devices:core, dns)")]);
  });

  it("says what is wrong without the credential", async () => {
    const refusing = async () => Response.json({ message: "API token invalid" }, { status: 401 });
    await expect(readTailscale({ ...access({}), fetch: refusing })).rejects.toThrow(
      "The credential was not accepted.",
    );
    await expect(readTailscale(access({ hello: 1 }))).rejects.toThrow("Unexpected answer");
  });
});

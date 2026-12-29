// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProbesCard } from "./probes.tsx";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const probe = {
  id: "p1",
  name: "apphost",
  version: "v0.1.0",
  sameVersion: true,
  interfaces: [{ name: "eth0", mac: "02:00:5e:00:53:10", addresses: ["192.0.2.10/24"] }],
  connected: true,
  connectedSince: minutesAgo(120),
  lastSeenAt: minutesAgo(0),
};

/** Renders the card with what the API answers; returns the requests that change something. */
function open(answer: { configured: boolean; probes: unknown[] }, canEdit = true) {
  const changes: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "DELETE") {
      changes.push(new URL(String(input), "http://localhost").pathname);
      return new Response(null, { status: 204 });
    }
    return Response.json(answer);
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={new QueryClient()}>
        <ProbesCard workspaceId="w1" canEdit={canEdit} />
      </QueryClientProvider>
    </MantineProvider>,
  );
  return changes;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows a connected probe with its networks", async () => {
  open({ configured: true, probes: [probe] });
  expect(await screen.findByText("apphost")).toBeTruthy();
  expect(screen.getByText("Connected")).toBeTruthy();
  expect(screen.getByText("Connected 2 hours ago")).toBeTruthy();
  expect(screen.getByText("192.0.2.10/24")).toBeTruthy();
  expect(screen.queryByText(/another version/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove apphost" })).toBeNull();
});

it("points out another version", async () => {
  open({ configured: true, probes: [{ ...probe, sameVersion: false }] });
  expect(await screen.findByText(/another version/)).toBeTruthy();
});

it("lets a probe that is gone be removed, but not by viewers", async () => {
  const gone = { ...probe, connected: false, lastSeenAt: minutesAgo(10) };
  const changes = open({ configured: true, probes: [gone] });
  expect(await screen.findByText("Last seen 10 minutes ago")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Remove apphost" }));
  expect(changes).toEqual(["/api/workspaces/w1/probes/p1"]);

  cleanup();
  open({ configured: true, probes: [gone] }, false);
  expect(await screen.findByText("Not connected")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove apphost" })).toBeNull();
});

it("says what to do without a probe", async () => {
  open({ configured: true, probes: [] });
  expect(await screen.findByText(/No probe has connected yet/)).toBeTruthy();
  cleanup();
  open({ configured: false, probes: [] });
  expect(await screen.findByText(/Not set up/)).toBeTruthy();
});

// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "./query-client.ts";
import { router as appRouter } from "./router.tsx";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const respond = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const inventory = {
  locations: [],
  networks: [],
  hardware: [],
  storages: [],
  clusters: [],
  services: [],
  domains: [],
  checks: [],
  connections: [],
  connectionPoints: [],
  wifis: [],
  devices: [{ id: "d1", name: "nas", form: "physical", roles: ["server"], interfaces: [] }],
};

const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  switch (new URL(String(input), "http://localhost").pathname) {
    case "/api/me":
      return respond({
        user: { id: "u", name: "Alex", email: "alex@example.com", instanceRole: "owner" },
        singlePerson: true,
        workspaces: [{ id: "w1", name: "My infrastructure", role: "owner" }],
      });
    case "/api/setup":
      return respond({ needed: false });
    case "/api/workspaces/w1/inventory":
      // Later than the status: the page must still show what arrived first.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return respond(inventory);
    case "/api/workspaces/w1/status":
      return respond({ things: { d1: { status: "down", causes: [] } }, events: [] });
    default:
      return new Response("{}", { status: 404 });
  }
});

beforeEach(() => {
  queryClient.clear();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("dashboard", () => {
  it("shows what is down, whichever answer arrives first", async () => {
    const router = createRouter({
      routeTree: appRouter.routeTree,
      history: createMemoryHistory({ initialEntries: ["/workspaces/w1"] }),
    });
    render(
      <MantineProvider env="test">
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(await screen.findByRole("button", { name: "nas, Down" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeTruthy();
  });
});

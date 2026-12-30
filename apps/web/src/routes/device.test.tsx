// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../query-client.ts";
import { router as appRouter } from "../router.tsx";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const respond = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const device = (id: string, name: string) => ({
  id,
  name,
  notes: "",
  form: "physical",
  roles: [],
  interfaces: [],
  sources: [],
  problems: [],
});

const inventory = {
  locations: [],
  networks: [],
  hardware: [],
  storages: [],
  clusters: [],
  services: [],
  domains: [],
  checks: [],
  connectionPoints: [],
  wifis: [],
  devices: [device("d1", "nas"), device("d2", "office-switch")],
  connections: [
    {
      id: "c1",
      kind: "cable",
      a: { type: "device", id: "d1" },
      b: { type: "device", id: "d2" },
      label: "",
      cableType: "Cat 6",
      lengthCm: null,
      color: "",
      hardwareId: null,
    },
  ],
};

let role = "owner";
const writes: string[] = [];

const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname } = new URL(String(input), "http://localhost");
  const method = init?.method ?? "GET";
  if (method !== "GET") {
    writes.push(`${method} ${pathname}`);
    return respond({});
  }
  switch (pathname) {
    case "/api/me":
      return respond({
        user: { id: "u", name: "Alex", email: "alex@example.com", instanceRole: "owner" },
        singlePerson: true,
        workspaces: [{ id: "w1", name: "My infrastructure", role }],
      });
    case "/api/setup":
      return respond({ needed: false });
    case "/api/workspaces/w1/inventory":
      return respond(inventory);
    case "/api/workspaces/w1/status":
      return respond({ things: {}, events: [] });
    default:
      return new Response("{}", { status: 404 });
  }
});

const openDevice = () => {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: ["/workspaces/w1/devices/d1"] }),
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
};

const what = "connection from nas to office-switch";

beforeEach(() => {
  role = "owner";
  writes.length = 0;
  queryClient.clear();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("connections on a device page", () => {
  it("opens the dialog to edit one", async () => {
    openDevice();
    fireEvent.click(await screen.findByRole("button", { name: `Edit ${what}` }));
    expect(await screen.findByRole("dialog", { name: "Edit connection" })).toBeTruthy();
  });

  it("deletes one after asking", async () => {
    openDevice();
    fireEvent.click(await screen.findByRole("button", { name: `Delete ${what}` }));
    const dialog = await screen.findByRole("dialog", { name: `Delete ${what}?` });
    expect(writes).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(writes).toEqual(["DELETE /api/workspaces/w1/connections/c1"]));
  });

  it("offers neither to a viewer", async () => {
    role = "viewer";
    openDevice();
    expect(await screen.findByText("Cable · Cat 6")).toBeTruthy();
    expect(screen.queryByRole("button", { name: `Edit ${what}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Delete ${what}` })).toBeNull();
  });
});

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

const device = (id: string, name: string, roles: string[], address: string, more: object = {}) => ({
  id,
  name,
  notes: "",
  form: "physical",
  roles,
  sources: [],
  problems: [],
  interfaces: [
    {
      id: `i-${id}`,
      networkId: "n1",
      name: "",
      mac: `00:00:5e:00:53:0${id.slice(1)}`,
      hostname: "",
      gateway: false,
      delivered: null,
      addresses: [{ address, method: "static" }],
      ...more,
    },
  ],
});

const lan = {
  id: "n1",
  name: "LAN",
  kind: "lan",
  ranges: ["192.0.2.0/24"],
  dhcpRanges: [] as string[],
  vlanId: null,
  dhcp: [{ range: "192.0.2.100-192.0.2.199", source: "AdGuard" }],
  seen: [
    {
      address: "192.0.2.102",
      mac: "00:00:5e:00:53:02",
      name: "nas",
      source: "AdGuard",
      lease: "static",
      seenAt: null,
    },
    {
      address: "192.0.2.150",
      mac: "00:00:5e:00:53:50",
      name: "doorbell",
      source: "AdGuard",
      lease: "dynamic",
      seenAt: null,
    },
  ],
};

let network = lan;
const writes: unknown[] = [];

const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname } = new URL(String(input), "http://localhost");
  if ((init?.method ?? "GET") !== "GET") {
    writes.push(JSON.parse(String(init?.body ?? "null")));
    return respond({});
  }
  switch (pathname) {
    case "/api/me":
      return respond({
        user: { id: "u", name: "Alex", email: "alex@example.com", instanceRole: "owner" },
        singlePerson: true,
        workspaces: [{ id: "w1", name: "My infrastructure", role: "owner" }],
      });
    case "/api/setup":
      return respond({ needed: false });
    case "/api/workspaces/w1/inventory":
      return respond({
        locations: [],
        networks: [network],
        hardware: [],
        storages: [],
        clusters: [],
        services: [],
        domains: [],
        checks: [],
        connectionPoints: [],
        connections: [],
        wifis: [],
        devices: [
          device("d1", "router", ["access_point", "router"], "192.0.2.1", { gateway: true }),
          device("d2", "nas", ["server", "storage"], "192.0.2.102"),
        ],
      });
    default:
      return new Response("{}", { status: 404 });
  }
});

const openPage = () => {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: ["/workspaces/w1/networks/n1"] }),
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
};
const map = () => screen.findByRole("region", { name: /^Address map of/ });
const cells = (element: HTMLElement) => [...element.querySelectorAll("[data-address]")];

beforeEach(() => {
  network = lan;
  writes.length = 0;
  localStorage.clear();
  queryClient.clear();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("scrollTo", () => {});
  // jsdom has no layout; a long map needs a height to know which rows are in view.
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(560);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(560);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("address map", () => {
  it("shows every address, and who has it by one role and how", async () => {
    openPage();
    const element = await map();
    expect(cells(element)).toHaveLength(256);
    expect(element.querySelectorAll("[data-dhcp]")).toHaveLength(100);
    expect(element.textContent).toContain("192.0.2.100 – 192.0.2.199 from AdGuard");
    within(element).getByRole("link", { name: "192.0.2.1, router, Gateway, Static" });
    const nas = within(element).getByRole("link", {
      name: "192.0.2.102, nas, Storage, Static lease",
    });
    expect(nas.getAttribute("href")).toBe("/workspaces/w1/devices/d2");
    const unknown = within(element).getByRole("link", {
      name: "192.0.2.150, doorbell, Unknown, Dynamic lease",
    });
    expect(unknown.getAttribute("href")).toBe("/workspaces/w1/discovery");
  });

  it("says more about the address pointed at", async () => {
    openPage();
    const element = await map();
    fireEvent.pointerOver(within(element).getByRole("link", { name: /^192\.0\.2\.102/ }));
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toContain("Storage · Static lease · from AdGuard");
    expect(tooltip.textContent).toContain("In the DHCP range");
  });

  it("is sorted by role on request", async () => {
    openPage();
    const element = await map();
    fireEvent.click(within(element).getByRole("radio", { name: "By role" }));
    await waitFor(() =>
      expect(
        cells(element)
          .slice(0, 5)
          .map((cell) => cell.textContent),
      ).toEqual(["1", "102", "150", "0", "255"]),
    );
    expect(cells(element)).toHaveLength(256);
  });

  it("shortens a big range and shows all of it on request, only what is in view", async () => {
    network = { ...lan, ranges: ["192.0.0.0/16"] };
    openPage();
    const element = await map();
    const shortened = cells(element).length;
    expect(shortened).toBeLessThan(256);
    expect(within(element).getAllByRole("link")).toHaveLength(3);
    fireEvent.click(within(element).getByRole("switch", { name: "Show all 65,536 addresses" }));
    await within(element).findByText("192.0.0.0/24");
    expect(cells(element).length).toBeLessThan(1000);
  });
});

it("takes DHCP ranges by hand and says when a source goes before them", async () => {
  openPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const field = await screen.findByRole("textbox", { name: "DHCP ranges" });
  expect(screen.getByText(/^AdGuard says 192\.0\.2\.100-192\.0\.2\.199\./)).toBeTruthy();
  fireEvent.change(field, { target: { value: "192.0.2.50 - 99\n" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({ dhcpRanges: ["192.0.2.50 - 99"] });
});

// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../query-client.ts";
import { router as appRouter } from "../router.tsx";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const respond = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const source = (id: string, kind: string, name: string) => ({
  id,
  kind,
  name,
  url: `https://${id}.example.com`,
  username: "",
  fingerprint: null,
  lastSuccessAt: null,
  error: null,
  warnings: [],
});

const object = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  name,
  sourceId: "s1",
  sourceName: "Lab",
  kind: "vm",
  state: "up",
  node: null,
  macs: [],
  addresses: [],
  ignored: false,
  gone: false,
  deviceId: null,
  clusterId: null,
  storageId: null,
  serviceId: null,
  suggestion: null,
  ...more,
});

const many = Array.from({ length: 1000 }, (_, i) => object(`m${i}`, `machine-${i}`));
const few = [
  object("o1", "web", { addresses: ["192.0.2.10"], deviceId: "d1" }),
  object("o2", "mail", { addresses: ["192.0.2.11"] }),
  object("o3", "printer", {
    kind: "lease",
    sourceId: "s2",
    sourceName: "AdGuard",
    addresses: ["198.51.100.7"],
    macs: ["00:00:5e:00:53:07"],
  }),
  object("o4", "old", { ignored: true }),
];

let role = "owner";
let objects: ReturnType<typeof object>[] = few;
let fingerprint: string | null = null;
const writes: { path: string; body: unknown }[] = [];

const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname } = new URL(String(input), "http://localhost");
  if ((init?.method ?? "GET") !== "GET") {
    writes.push({ path: pathname, body: JSON.parse(String(init?.body ?? "null")) });
    return respond(pathname.endsWith("/certificate") ? { trusted: true } : {});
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
      return respond({
        locations: [],
        networks: [],
        hardware: [],
        storages: [],
        clusters: [],
        services: [],
        domains: [],
        checks: [],
        connectionPoints: [],
        connections: [],
        wifis: [],
        devices: ["web-server", "mail-server"].map((name, i) => ({
          id: `d${i + 1}`,
          name,
          notes: "",
          form: "virtual",
          roles: [],
          interfaces: [],
          sources: [],
          problems: [],
        })),
      });
    case "/api/workspaces/w1/sources":
      return respond({
        sources: [
          { ...source("s1", "proxmox", "Lab"), username: "ratatosk@pve!read", fingerprint },
          source("s2", "adguard", "AdGuard"),
        ],
      });
    case "/api/workspaces/w1/source-objects":
      return respond({ objects });
    default:
      return new Response("{}", { status: 404 });
  }
});

const openPage = () => {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: ["/workspaces/w1/integrations"] }),
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
};

const table = () => screen.findByRole("table", { name: "Objects" });
const names = async () =>
  within(await table())
    .getAllByRole("checkbox")
    .slice(1)
    .map((box) => box.getAttribute("aria-label")?.replace("Select ", ""));

beforeEach(() => {
  role = "owner";
  objects = few;
  fingerprint = null;
  writes.length = 0;
  queryClient.clear();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("scrollTo", () => {});
  // jsdom has no layout; the table needs a height to know which rows are in view.
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(560);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(56);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("adding a source", () => {
  it("goes from the searched integration to its settings, and back", async () => {
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add source" }));
    const search = await screen.findByRole("textbox", { name: "Search integrations" });
    expect(screen.getAllByRole("option")).toHaveLength(5);
    await userEvent.type(search, "storage box");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await userEvent.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Add Hetzner" });
    expect(within(dialog).getByLabelText(/API token/)).toBeTruthy();
    expect(within(dialog).queryByLabelText(/Address/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "All integrations" }));
    fireEvent.click(await screen.findByRole("option", { name: /Proxmox VE/ }));
    const proxmox = await screen.findByRole("dialog", { name: "Add Proxmox VE" });
    expect(within(proxmox).getByLabelText(/Address/)).toBeTruthy();
  });

  it("says when nothing matches", async () => {
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add source" }));
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Search integrations" }),
      "toaster",
    );
    expect(screen.getByText("No integration matches “toaster”.")).toBeTruthy();
  });
});

describe("editing a source", () => {
  it("drops the pin once the certificate can be verified", async () => {
    fingerprint = Array(32).fill("AA").join(":");
    openPage();
    await userEvent.click(await screen.findByRole("button", { name: "Actions for Lab" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Lab" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Check the certificate" }));
    expect(await within(dialog).findByText("The certificate is valid.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.body).toMatchObject({ fingerprint: null });
  });
});

describe("the objects", () => {
  it("are only rendered as far as they are in view", async () => {
    objects = many;
    openPage();
    expect((await table()).getAttribute("aria-rowcount")).toBe("1001");
    expect((await names()).length).toBeLessThan(60);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by name" }), {
      target: { value: "machine-999" },
    });
    expect(await names()).toEqual(["machine-999"]);
  });

  it("are filtered by name, address and assignment", async () => {
    openPage();
    expect(await names()).toEqual(["web", "mail", "printer"]);
    const address = screen.getByRole("textbox", { name: "Filter by address" });
    fireEvent.change(address, { target: { value: "192.0.2.0/24" } });
    expect(await names()).toEqual(["web", "mail"]);
    fireEvent.click(screen.getByRole("radio", { name: "Not assigned" }));
    expect(await names()).toEqual(["mail"]);
    fireEvent.change(address, { target: { value: "00-00-5E-00-53-07" } });
    expect(await names()).toEqual(["printer"]);
    fireEvent.change(address, { target: { value: "203.0.113.1" } });
    expect(await screen.findByText("No object matches the filters.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await names()).toEqual(["web", "mail", "printer"]);
  });

  it("are filtered by the kinds and sources there are", async () => {
    openPage();
    await table();
    await userEvent.click(screen.getByRole("combobox", { name: "Filter by kind" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "DHCP lease",
      "Virtual machine",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "DHCP lease" }));
    expect(await names()).toEqual(["printer"]);
    await userEvent.click(screen.getByRole("combobox", { name: "Filter by source" }));
    await userEvent.click(screen.getByRole("option", { name: "Lab" }));
    expect(await screen.findByText("No object matches the filters.")).toBeTruthy();
  });

  it("that a filter hides aren't changed, although they are still selected", async () => {
    openPage();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select mail" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select printer" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by name" }), {
      target: { value: "mail" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ignore" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ ids: ["o2"], ignored: true });
  });

  it("have a menu each, with what applies to them", async () => {
    openPage();
    await userEvent.click(await screen.findByRole("button", { name: "Actions for web" }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual([
      "Unassign",
      "Ignore",
    ]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Unassign" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ assignments: [{ id: "o1", targetId: null }] });
  });

  it("are assigned by clicking on Nothing", async () => {
    openPage();
    await userEvent.click(await screen.findByRole("button", { name: "Nothing, assign mail" }));
    const dialog = await screen.findByRole("dialog", { name: "Assign mail" });
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Device/ }));
    await userEvent.click(await screen.findByRole("option", { name: "mail-server" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ assignments: [{ id: "o2", targetId: "d2" }] });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("can't be changed by a viewer", async () => {
    role = "viewer";
    openPage();
    const rows = await table();
    expect(within(rows).getAllByText("Nothing")).toHaveLength(2);
    expect(within(rows).queryAllByRole("button")).toHaveLength(0);
    expect(within(rows).queryAllByRole("checkbox")).toHaveLength(0);
  });
});

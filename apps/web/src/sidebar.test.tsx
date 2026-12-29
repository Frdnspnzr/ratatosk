// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "./query-client.ts";
import { router as appRouter } from "./router.tsx";
import { SECTION_GROUPS } from "./sections.ts";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let instanceRole: "owner" | "member" = "owner";

/** Single-person mode with one workspace, and an updater that isn't set up. */
const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  switch (new URL(String(input), "http://localhost").pathname) {
    case "/api/me":
      return respond(200, {
        user: { id: "u", name: "Alex", email: "alex@example.com", instanceRole },
        singlePerson: true,
        workspaces: [{ id: "w1", name: "My infrastructure", role: "owner" }],
      });
    case "/api/setup":
      return respond(200, { needed: false });
    default:
      return respond(404, {});
  }
});

/** The app at `path`, with its own router per call: a router belongs to one mounted app. */
async function open(path: string) {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  return { nav, router };
}

beforeEach(() => {
  instanceRole = "owner";
  queryClient.clear();
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("app shell", () => {
  it("links every area and marks the current one", async () => {
    const { nav } = await open("/");
    for (const { label, sections } of SECTION_GROUPS) {
      expect(nav.getByText(label)).toBeTruthy();
      for (const section of sections)
        expect(nav.getByRole("link", { name: section.label }).getAttribute("href")).toBe(
          `/workspaces/w1/${section.path}`,
        );
    }
    expect(nav.getByRole("link", { current: "page" }).textContent).toBe("Dashboard");
  });

  it("says what an area will show while it isn't built", async () => {
    const { nav } = await open("/workspaces/w1");
    await userEvent.click(nav.getByRole("link", { name: "Services" }));
    expect(await screen.findByRole("heading", { name: "Services" })).toBeTruthy();
    expect(screen.getByText(/Planned for version/)).toBeTruthy();
    expect(nav.getByRole("link", { current: "page" }).textContent).toBe("Services");
  });

  it("goes to the dashboard for an unknown area", async () => {
    const { router } = await open("/workspaces/w1/nonsense");
    await waitFor(() => expect(router.state.location.pathname).toBe("/workspaces/w1"));
  });

  it("offers the system page in the settings to the owner only", async () => {
    await open("/workspaces/w1/settings");
    expect(await screen.findByRole("link", { name: /Account & security/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /System/ })).toBeTruthy();

    cleanup();
    instanceRole = "member";
    queryClient.clear();
    await open("/workspaces/w1/settings");
    expect(await screen.findByRole("link", { name: /Account & security/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /System/ })).toBeNull();
  });
});

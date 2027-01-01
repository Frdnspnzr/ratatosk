// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../query-client.ts";
import { router as appRouter } from "../router.tsx";

// The first render of Mantine components is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const channel = {
  id: "c1",
  kind: "ntfy",
  name: "Phone",
  enabled: true,
  timeZone: "Europe/Vienna",
  rules: { down: 5, warning: null, unknown: null, recovery: true },
  settings: { url: "https://ntfy.sh", topic: "home" },
  hasSecret: false,
  failing: true,
  lastError: "The server answered 500.",
  lastErrorAt: "2026-03-01T12:00:00Z",
  lastSuccessAt: null,
};

let role: string;
let posted: { path: string; body: unknown }[];

beforeEach(() => {
  queryClient.clear();
  role = "owner";
  posted = [];
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (init?.method === "POST") {
      posted.push({ path, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: 204 });
    }
    if (path === "/api/me") {
      return Response.json({
        user: { id: "u", name: "Alex", email: "alex@example.com", instanceRole: "owner" },
        singlePerson: true,
        workspaces: [{ id: "w1", name: "My infrastructure", role }],
      });
    }
    if (path === "/api/setup") return Response.json({ needed: false });
    if (path.endsWith("/notifications/channels")) return Response.json({ channels: [channel] });
    return new Response("{}", { status: 404 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string) {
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
  return router;
}

it("shows a channel that fails and tests it with the values of the form", async () => {
  open("/workspaces/w1/notifications");
  expect(await screen.findByText(/The server answered 500/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Edit Phone" }));
  expect(await screen.findByText(/anyone who knows the topic/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Send test" }));
  expect(await screen.findByText("The test message was sent.")).toBeTruthy();
  expect(posted).toEqual([
    {
      path: "/api/workspaces/w1/notifications/test",
      body: { kind: "ntfy", settings: channel.settings, secret: "", channelId: "c1" },
    },
  ]);
});

it("tells the owner on the dashboard", async () => {
  open("/workspaces/w1");
  expect(await screen.findByText(/Notifications don't get through: Phone/)).toBeTruthy();
});

it("keeps everybody else away", async () => {
  role = "editor";
  const router = open("/workspaces/w1/notifications");
  await screen.findByRole("heading", { name: "Dashboard" });
  expect(router.state.location.pathname.replace(/\/$/, "")).toBe("/workspaces/w1");
  expect(screen.queryByText("Notifications")).toBeNull();
});

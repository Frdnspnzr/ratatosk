import {
  ActionIcon,
  AppShell,
  Box,
  Burger,
  Container,
  Drawer,
  Group,
  Image,
  Paper,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
  useParams,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { queryClient } from "./query-client.ts";
import { AccountPage } from "./routes/account.tsx";
import { LoginPage, SetupPage } from "./routes/auth.tsx";
import { ClustersPage } from "./routes/clusters.tsx";
import { ConnectionsPage } from "./routes/connections.tsx";
import { DashboardPage } from "./routes/dashboard.tsx";
import { DevicePage } from "./routes/device.tsx";
import { DevicesPage } from "./routes/devices.tsx";
import { DiscoveryPage } from "./routes/discovery.tsx";
import { DomainsPage } from "./routes/domains.tsx";
import { HardwareItemPage, HardwarePage } from "./routes/hardware.tsx";
import { IntegrationsPage } from "./routes/integrations.tsx";
import { InvitePage } from "./routes/invite.tsx";
import { LocationsPage } from "./routes/locations.tsx";
import { MembersPage } from "./routes/members.tsx";
import { NetworkPage, NetworksPage } from "./routes/networks.tsx";
import { NotificationsPage } from "./routes/notifications.tsx";
import { PlannedPage } from "./routes/planned.tsx";
import { ServicePage, ServicesPage } from "./routes/services.tsx";
import { StorageListPage, StoragePage } from "./routes/storage.tsx";
import { SystemPage } from "./routes/system.tsx";
import { UsersPage } from "./routes/users.tsx";
import { WifiPage } from "./routes/wifi.tsx";
import { WorkspaceSettingsPage, WorkspacesPage } from "./routes/workspaces.tsx";
import { openSearch, Search } from "./search.tsx";
import { findSection } from "./sections.ts";
import { meQuery, safeRedirect, setupQuery } from "./session.ts";
import { Brand, Sidebar } from "./sidebar.tsx";

const LAST_WORKSPACE_KEY = "app.lastWorkspace";

function readLastWorkspace(): string | null {
  try {
    return localStorage.getItem(LAST_WORKSPACE_KEY);
  } catch {
    return null;
  }
}
function rememberWorkspace(id: string) {
  try {
    localStorage.setItem(LAST_WORKSPACE_KEY, id);
  } catch {
    // Not essential: the workspace list is always one click away.
  }
}

const rootRoute = createRootRoute({ component: () => <Outlet /> });

// --- Public pages (no session): first-run setup, login, invitations ---------------

function PublicLayout() {
  return (
    <Box mih="100vh" py={{ base: "xl", sm: 72 }}>
      <Container size={440}>
        <Group justify="center" gap="sm" mb="xl">
          <Image src="/logo.svg" alt="" w={52} h={52} />
          <Title order={1}>Ratatosk</Title>
        </Group>
        <Paper withBorder p="xl">
          <Outlet />
        </Paper>
      </Container>
    </Box>
  );
}

const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "public",
  component: PublicLayout,
});

const setupRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: "/setup",
  beforeLoad: async () => {
    if (!(await queryClient.fetchQuery(setupQuery)).needed) throw redirect({ to: "/login" });
  },
  component: SetupPage,
});

const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: "/login",
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const target = safeRedirect(search.redirect);
    return target ? { redirect: target } : {};
  },
  beforeLoad: async () => {
    if ((await queryClient.fetchQuery(setupQuery)).needed) throw redirect({ to: "/setup" });
    if (await queryClient.fetchQuery(meQuery)) throw redirect({ to: "/" });
  },
  component: function Login() {
    const { redirect } = loginRoute.useSearch();
    return <LoginPage redirect={redirect} />;
  },
});

const inviteRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: "/invite/$token",
  component: InvitePage,
});

// --- Authenticated app --------------------------------------------------------

function AppLayout() {
  const me = useQuery(meQuery);
  const params = useParams({ strict: false }) as { workspaceId?: string };
  const workspaces = me.data?.workspaces ?? [];
  // Pages outside a workspace (account, system) keep the navigation of the last used one.
  const workspaceId =
    params.workspaceId ??
    (workspaces.find((workspace) => workspace.id === readLastWorkspace()) ?? workspaces[0])?.id;
  // Phones: the navigation is a drawer behind the burger and closes with every navigation.
  const [navOpened, nav] = useDisclosure(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on navigation only
  useEffect(() => nav.close(), [pathname]);

  return (
    <AppShell
      header={{ height: { base: 56, sm: 0 } }}
      navbar={{ width: 236, breakpoint: "sm", collapsed: { mobile: true } }}
      padding={{ base: "md", sm: "xl" }}
    >
      <AppShell.Header hiddenFrom="sm" bg="dark.8">
        <Group h="100%" px="md" gap="sm" wrap="nowrap">
          <Burger opened={navOpened} onClick={nav.toggle} size="sm" aria-label="Navigation" />
          <Brand />
          <ActionIcon
            variant="subtle"
            color="gray"
            ml="auto"
            aria-label="Search"
            onClick={openSearch}
          >
            <IconSearch size={18} />
          </ActionIcon>
        </Group>
      </AppShell.Header>
      {workspaceId && <Search workspaceId={workspaceId} />}
      <AppShell.Navbar visibleFrom="sm" bg="dark.8">
        <Sidebar workspaceId={workspaceId} />
      </AppShell.Navbar>
      <Drawer
        opened={navOpened}
        onClose={nav.close}
        hiddenFrom="sm"
        size={280}
        padding={0}
        withCloseButton={false}
        styles={{
          content: { background: "var(--mantine-color-dark-8)" },
          body: { height: "100%" },
        }}
      >
        <Sidebar workspaceId={workspaceId} />
      </Drawer>
      <AppShell.Main>
        <Box maw={1240} mx="auto">
          <Outlet />
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}

/** Route guard: first-run setup pending → /setup; nobody logged in → /login. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ location }) => {
    if ((await queryClient.fetchQuery(setupQuery)).needed) throw redirect({ to: "/setup" });
    const me = await queryClient.fetchQuery(meQuery);
    if (!me) throw redirect({ to: "/login", search: { redirect: location.href } });
    return { me };
  },
  component: AppLayout,
});

/**
 * `/` goes to the last used workspace, or the workspace list. In single-person mode the account's
 * only workspace always exists (the server creates it with the first `/me`).
 */
const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: ({ context: { me } }) => {
    const last = me.workspaces.find((b) => b.id === readLastWorkspace()) ?? me.workspaces[0];
    if (last) throw redirect({ to: "/workspaces/$workspaceId", params: { workspaceId: last.id } });
    if (me.singlePerson) throw new Error("single-person mode: the account has no workspace");
    throw redirect({ to: "/workspaces" });
  },
});

/** Single-person mode: screens about sharing and choosing workspaces lead to the workspace. */
const notInSinglePerson = ({ context: { me } }: { context: { me: { singlePerson: boolean } } }) => {
  if (me.singlePerson) throw redirect({ to: "/" });
};

const workspacesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/workspaces",
  beforeLoad: notInSinglePerson,
  component: WorkspacesPage,
});

const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/workspaces/$workspaceId",
  // Fresh membership data, so a workspace that was just created, left or deleted is handled.
  beforeLoad: async ({ params }) => {
    const me = await queryClient.fetchQuery(meQuery);
    if (!me?.workspaces.some((b) => b.id === params.workspaceId))
      throw redirect({ to: "/workspaces" });
    rememberWorkspace(params.workspaceId);
  },
  component: Outlet,
});
const workspaceOverviewRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  component: DashboardPage,
});
const workspaceSettingsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings",
  component: WorkspaceSettingsPage,
});
const membersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/members",
  beforeLoad: notInSinglePerson,
  component: MembersPage,
});

const devicesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/devices",
  component: DevicesPage,
});
const deviceRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/devices/$deviceId",
  component: DevicePage,
});
const storageListRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/storage",
  component: StorageListPage,
});
const storageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/storage/$storageId",
  component: StoragePage,
});
const networksRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/networks",
  component: NetworksPage,
});
const networkRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/networks/$networkId",
  component: NetworkPage,
});
const hardwareListRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/hardware",
  component: HardwarePage,
});
const hardwareItemRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/hardware/$hardwareId",
  component: HardwareItemPage,
});
const locationsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/locations",
  component: LocationsPage,
});
const discoveryRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/discovery",
  component: DiscoveryPage,
});

const domainsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/domains",
  component: DomainsPage,
});

const clustersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/clusters",
  component: ClustersPage,
});
const servicesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/services",
  component: ServicesPage,
});
const serviceRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/services/$serviceId",
  component: ServicePage,
});

const integrationsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/integrations",
  component: IntegrationsPage,
});

const notificationsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/notifications",
  // Owners only; the API enforces it as well.
  beforeLoad: async ({ params: { workspaceId } }) => {
    const me = await queryClient.fetchQuery(meQuery);
    if (me?.workspaces.find((w) => w.id === workspaceId)?.role !== "owner")
      throw redirect({ to: "/workspaces/$workspaceId", params: { workspaceId } });
  },
  component: NotificationsPage,
});

const wifiRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/wifi",
  component: WifiPage,
});
const connectionsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/connections",
  component: ConnectionsPage,
});
const mapRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/map",
  // With its graph library only when somebody looks at it.
  component: lazyRouteComponent(() => import("./routes/map.tsx"), "MapPage"),
});

/** Areas that aren't built yet (sections.ts). A finished area gets its own route, which wins. */
const plannedRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/$section",
  beforeLoad: ({ params: { workspaceId, section } }) => {
    if (!findSection(section)?.planned)
      throw redirect({ to: "/workspaces/$workspaceId", params: { workspaceId } });
  },
  component: function Planned() {
    const section = findSection(plannedRoute.useParams().section);
    return section && <PlannedPage section={section} />;
  },
});

const accountSettingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/account",
  component: AccountPage,
});

const systemRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/admin/system",
  // Only the instance owner sees (and may use) the system page; the API enforces it as well.
  beforeLoad: ({ context: { me } }) => {
    if (me.user.instanceRole !== "owner") throw redirect({ to: "/" });
  },
  component: SystemPage,
});

const usersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/admin/users",
  // Instance owner only; the API enforces it as well. Single-person mode has no other users.
  beforeLoad: ({ context: { me } }) => {
    if (me.user.instanceRole !== "owner" || me.singlePerson) throw redirect({ to: "/" });
  },
  component: UsersPage,
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    publicRoute.addChildren([setupRoute, loginRoute, inviteRoute]),
    appRoute.addChildren([
      indexRoute,
      workspacesRoute,
      workspaceRoute.addChildren([
        workspaceOverviewRoute,
        membersRoute,
        workspaceSettingsRoute,
        devicesRoute,
        deviceRoute,
        storageListRoute,
        storageRoute,
        networksRoute,
        networkRoute,
        hardwareListRoute,
        hardwareItemRoute,
        locationsRoute,
        discoveryRoute,
        domainsRoute,
        clustersRoute,
        servicesRoute,
        serviceRoute,
        integrationsRoute,
        notificationsRoute,
        wifiRoute,
        connectionsRoute,
        mapRoute,
        plannedRoute,
      ]),
      accountSettingsRoute,
      systemRoute,
      usersRoute,
    ]),
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

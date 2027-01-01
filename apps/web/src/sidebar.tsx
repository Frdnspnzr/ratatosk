import {
  Anchor,
  Avatar,
  Box,
  Group,
  Image,
  Indicator,
  Kbd,
  Menu,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  IconCheck,
  IconChevronRight,
  IconFolders,
  IconLogout,
  IconSearch,
  IconSelector,
  IconSettings,
  IconShieldLock,
  IconUsers,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { fetchSystem, systemQueryKey, updateAvailable } from "./routes/system-query.ts";
import { openSearch } from "./search.tsx";
import { DASHBOARD, SECTION_GROUPS, type Section } from "./sections.ts";
import { meQuery, signOut } from "./session.ts";
import classes from "./sidebar.module.css";

export function Brand() {
  return (
    <Anchor component={Link} to="/" underline="never" c="inherit">
      <Group gap="xs" wrap="nowrap">
        <Image src="/favicon.svg" alt="" w={26} h={26} />
        <Title order={2} size="h4">
          Ratatosk
        </Title>
      </Group>
    </Anchor>
  );
}

/** The navigation: a fixed column on wide screens, a drawer on phones. */
export function Sidebar({ workspaceId }: { workspaceId: string | undefined }) {
  const me = useQuery(meQuery);
  const isOwner = me.data?.workspaces.find((w) => w.id === workspaceId)?.role === "owner";
  return (
    <Stack h="100%" gap={0}>
      <Group h={60} px="md" style={{ flexShrink: 0 }}>
        <Brand />
      </Group>
      {workspaceId && (
        <Box px="xs" pb="xs">
          <NavLink
            component="button"
            className={classes.link}
            label="Search"
            leftSection={<IconSearch size={17} stroke={1.6} />}
            rightSection={<Kbd size="xs">/</Kbd>}
            onClick={openSearch}
          />
        </Box>
      )}
      <ScrollArea flex={1} px="xs" type="scroll">
        {workspaceId && (
          <Stack component="nav" aria-label="Main" gap={2} pb="md">
            <SectionLink section={DASHBOARD} workspaceId={workspaceId} />
            {SECTION_GROUPS.map((group) => (
              <Stack key={group.label} gap={2} mt="sm">
                <Text size="xs" fw={600} c="dimmed" px={10} mb={2}>
                  {group.label}
                </Text>
                {group.sections
                  .filter((section) => isOwner || !section.ownerOnly)
                  .map((section) => (
                    <SectionLink key={section.path} section={section} workspaceId={workspaceId} />
                  ))}
              </Stack>
            ))}
          </Stack>
        )}
      </ScrollArea>
      <Group p="xs" style={{ flexShrink: 0, borderTop: "1px solid var(--mantine-color-dark-4)" }}>
        <UserMenu workspaceId={workspaceId} />
      </Group>
    </Stack>
  );
}

function SectionLink({ section, workspaceId }: { section: Section; workspaceId: string }) {
  // Subscribes to navigation; reading `router.state` directly wouldn't re-render the links.
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const base = `/workspaces/${workspaceId}`;
  const active =
    section.path === ""
      ? pathname.replace(/\/$/, "") === base
      : `${pathname}/`.startsWith(`${base}/${section.path}/`);
  const Icon = section.icon;
  return (
    <NavLink
      className={classes.link}
      active={active}
      aria-current={active ? "page" : undefined}
      label={section.label}
      leftSection={<Icon size={17} stroke={1.6} />}
      renderRoot={(props) =>
        section.path === "" ? (
          <Link
            to="/workspaces/$workspaceId"
            params={{ workspaceId }}
            // Otherwise the dashboard counts as the current page on every page below it.
            activeOptions={{ exact: true }}
            {...props}
          />
        ) : (
          // The path itself: built areas have their own route, the others share `/$section`.
          <Link to={`/workspaces/${workspaceId}/${section.path}`} {...props} />
        )
      }
    />
  );
}

/** Whether an update is available (the updater checks hourly); only the owner may ask. */
function useUpdateAvailable(enabled: boolean) {
  const system = useQuery({
    queryKey: systemQueryKey,
    queryFn: fetchSystem,
    retry: false,
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 30 * 60_000,
  });
  return updateAvailable(system.data);
}

function UserMenu({ workspaceId }: { workspaceId: string | undefined }) {
  const navigate = useNavigate();
  const me = useQuery(meQuery);
  const user = me.data?.user;
  const isOwner = user?.instanceRole === "owner";
  const singlePerson = me.data?.singlePerson ?? false;
  const available = useUpdateAvailable(isOwner);
  if (!user) return null;

  return (
    <Menu position="top-start" width="target" withinPortal>
      <Menu.Target>
        <UnstyledButton
          className={classes.user}
          aria-label={available ? `${user.name}, update available` : user.name}
        >
          <Group gap="sm" wrap="nowrap">
            <Indicator size={9} offset={3} disabled={!available}>
              <Avatar size={30} radius="md" color="iris" name={user.name} />
            </Indicator>
            <Text size="sm" fw={600} truncate flex={1}>
              {user.name}
            </Text>
            <IconSelector size={15} stroke={1.5} />
          </Group>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {!singlePerson && (
          <>
            {me.data?.workspaces.map((workspace) => (
              <Menu.Item
                key={workspace.id}
                rightSection={workspace.id === workspaceId ? <IconCheck size={14} /> : null}
                onClick={() =>
                  navigate({
                    to: "/workspaces/$workspaceId",
                    params: { workspaceId: workspace.id },
                  })
                }
              >
                {workspace.name}
              </Menu.Item>
            ))}
            <Menu.Item
              component={Link}
              to="/workspaces"
              leftSection={<IconFolders size={15} />}
              rightSection={<IconChevronRight size={14} />}
            >
              All workspaces
            </Menu.Item>
            {workspaceId && (
              <Menu.Item
                leftSection={<IconUsers size={15} />}
                onClick={() =>
                  navigate({ to: "/workspaces/$workspaceId/members", params: { workspaceId } })
                }
              >
                Members
              </Menu.Item>
            )}
            <Menu.Divider />
          </>
        )}
        <Menu.Item component={Link} to="/account" leftSection={<IconShieldLock size={15} />}>
          Account & security
        </Menu.Item>
        {isOwner && !singlePerson && (
          <Menu.Item component={Link} to="/admin/users" leftSection={<IconUsers size={15} />}>
            Users
          </Menu.Item>
        )}
        {isOwner && (
          <Menu.Item
            component={Link}
            to="/admin/system"
            leftSection={<IconSettings size={15} />}
            rightSection={
              available ? (
                <Text size="xs" c="iris.3" fw={600}>
                  Update
                </Text>
              ) : null
            }
          >
            System
          </Menu.Item>
        )}
        <Menu.Item
          leftSection={<IconLogout size={15} />}
          onClick={async () => {
            await signOut();
            await navigate({ to: "/login" });
          }}
        >
          Log out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Flex,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { MAX_WORKSPACE_NAME_LENGTH } from "@ratatosk/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { api } from "../api.ts";
import { ROLE_LABELS } from "../labels.ts";
import { meQuery, useSinglePerson } from "../session.ts";
import { WorkspaceNav } from "./workspace-nav.tsx";

export function useWorkspaceId() {
  const { workspaceId } = useParams({ strict: false }) as { workspaceId?: string };
  if (!workspaceId) throw new Error("workspaceId missing in route");
  return workspaceId;
}

/** The current workspace (from the URL) with the user's role in it. */
export function useCurrentWorkspace() {
  const workspaceId = useWorkspaceId();
  const me = useQuery(meQuery);
  return me.data?.workspaces.find((b) => b.id === workspaceId);
}

export function WorkspacesPage() {
  const me = useQuery(meQuery);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const res = await api.workspaces.$post({ json: { name: name.trim() } });
      if (!res.ok) throw new Error("The workspace could not be created.");
      return res.json();
    },
    onSuccess: async (workspace) => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      await navigate({ to: "/workspaces/$workspaceId", params: { workspaceId: workspace.id } });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <Stack gap="lg" maw={640} mx="auto">
      <Title order={2}>Workspaces</Title>
      {me.isError && <Alert color="red">The workspaces could not be loaded.</Alert>}
      {me.data?.workspaces.length === 0 && (
        <Text c="dimmed">You don't have a workspace yet. Create your first one.</Text>
      )}
      {me.data?.workspaces.map((workspace) => (
        <Card key={workspace.id} withBorder padding="md">
          <Group justify="space-between">
            <div>
              <Text fw={600}>{workspace.name}</Text>
              <Badge variant="light" color="gray">
                {ROLE_LABELS[workspace.role]}
              </Badge>
            </div>
            <Button
              variant="default"
              onClick={() =>
                navigate({ to: "/workspaces/$workspaceId", params: { workspaceId: workspace.id } })
              }
            >
              Open
            </Button>
          </Group>
        </Card>
      ))}

      <Card withBorder padding="lg">
        <form onSubmit={submit}>
          <Stack gap="sm">
            <Title order={4}>New workspace</Title>
            <TextInput
              label="Name"
              placeholder="e.g. Household"
              required
              maxLength={MAX_WORKSPACE_NAME_LENGTH}
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
            {create.isError && (
              <Alert color="red" icon={<IconAlertTriangle size={16} />}>
                {create.error.message}
              </Alert>
            )}
            <Group>
              <Button type="submit" loading={create.isPending}>
                Create workspace
              </Button>
            </Group>
          </Stack>
        </form>
      </Card>
    </Stack>
  );
}

/** Frame of everything under `/workspaces/$workspaceId`: navigation (wide screens) next to the page. */
export function WorkspaceLayout() {
  const workspace = useCurrentWorkspace();
  const workspaceId = useWorkspaceId();
  if (!workspace) return null;
  // The navigation scrolls with the page: one scroll position, not two.
  return (
    <Flex gap="xl" align="flex-start" maw={1500} mx="auto">
      <Box w={260} visibleFrom="sm" style={{ flexShrink: 0 }}>
        <WorkspaceNav workspaceId={workspaceId} name={workspace.name} />
      </Box>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <Outlet />
      </Box>
    </Flex>
  );
}

/**
 * The workspace's start page. Placeholder: an app puts its main screen here (and its other
 * screens as further routes under `/workspaces/$workspaceId`, linked from `WorkspaceNav`).
 */
export function WorkspaceOverviewPage() {
  const workspace = useCurrentWorkspace();
  if (!workspace) return null;
  return (
    <Stack gap="md">
      <Title order={2}>{workspace.name}</Title>
      <Text c="dimmed">The app's main screen goes here.</Text>
    </Stack>
  );
}

export function WorkspaceSettingsPage() {
  const workspace = useCurrentWorkspace();
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const singlePerson = useSinglePerson();

  const rename = useMutation({
    mutationFn: async (next: string) => {
      const res = await api.workspaces[":workspaceId"].$patch({
        param: { workspaceId },
        json: { name: next },
      });
      if (!res.ok) throw new Error("That didn't work.");
    },
    onSuccess: async () => {
      setName(null);
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      const res = await api.workspaces[":workspaceId"].$delete({ param: { workspaceId } });
      if (!res.ok) throw new Error("That didn't work.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      await navigate({ to: "/workspaces" });
    },
  });

  if (!workspace) return null;
  return (
    <Stack gap="lg">
      {!singlePerson && <Text>Your role: {ROLE_LABELS[workspace.role]}</Text>}

      {workspace.role === "owner" && (
        <Card withBorder padding="lg">
          <Stack gap="md">
            <Title order={4}>Settings</Title>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name?.trim()) rename.mutate(name.trim());
              }}
            >
              <Group align="flex-end">
                <TextInput
                  label="Rename"
                  maxLength={MAX_WORKSPACE_NAME_LENGTH}
                  value={name ?? workspace.name}
                  onChange={(e) => setName(e.currentTarget.value)}
                  style={{ flex: 1 }}
                />
                <Button
                  type="submit"
                  variant="default"
                  loading={rename.isPending}
                  disabled={name === null}
                >
                  Save
                </Button>
              </Group>
            </form>
            {singlePerson ? null : confirmDelete ? (
              <Alert color="red" icon={<IconAlertTriangle size={16} />}>
                <Stack gap="sm">
                  <Text size="sm">
                    The workspace “{workspace.name}” and everything in it will be deleted
                    permanently.
                  </Text>
                  <Group>
                    <Button color="red" loading={remove.isPending} onClick={() => remove.mutate()}>
                      Delete permanently
                    </Button>
                    <Button variant="default" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </Group>
                </Stack>
              </Alert>
            ) : (
              <Group>
                <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
                  Delete workspace
                </Button>
              </Group>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

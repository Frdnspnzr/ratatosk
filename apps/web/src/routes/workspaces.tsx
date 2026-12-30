import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  NavLink,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { MAX_WORKSPACE_NAME_LENGTH } from "@ratatosk/core";
import {
  IconAlertTriangle,
  IconChevronRight,
  IconSettings,
  IconShieldLock,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { api } from "../api.ts";
import { HeartbeatCard } from "../components/heartbeat.tsx";
import { ROLE_LABELS } from "../labels.ts";
import { meQuery, useSinglePerson } from "../session.ts";
import { ProbesCard } from "./probes.tsx";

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
    <Stack gap="lg" maw={760}>
      <Title order={1}>Workspaces</Title>
      {me.isError && <Alert color="down">The workspaces could not be loaded.</Alert>}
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
              <Alert color="down" icon={<IconAlertTriangle size={16} />}>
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
  if (singlePerson) return <InstallationSettings workspaceId={workspace.id} />;
  return (
    <Stack gap="lg" maw={760}>
      <Title order={1}>Settings</Title>
      <Text>Your role: {ROLE_LABELS[workspace.role]}</Text>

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
            {confirmDelete ? (
              <Alert color="down" icon={<IconAlertTriangle size={16} />}>
                <Stack gap="sm">
                  <Text size="sm">
                    The workspace “{workspace.name}” and everything in it will be deleted
                    permanently.
                  </Text>
                  <Group>
                    <Button color="down" loading={remove.isPending} onClick={() => remove.mutate()}>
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
                <Button variant="subtle" color="down" onClick={() => setConfirmDelete(true)}>
                  Delete workspace
                </Button>
              </Group>
            )}
          </Stack>
        </Card>
      )}
      <ProbesCard workspaceId={workspace.id} canEdit={workspace.role !== "viewer"} />
      {workspace.role === "owner" && <HeartbeatCard workspaceId={workspace.id} />}
    </Stack>
  );
}

/** Single-person mode: the workspace is invisible, so there is nothing to set up about it. */
function InstallationSettings({ workspaceId }: { workspaceId: string }) {
  const isOwner = useQuery(meQuery).data?.user.instanceRole === "owner";
  return (
    <Stack gap="lg" maw={760}>
      <Title order={1}>Settings</Title>
      <Card withBorder padding="xs">
        <NavLink
          component={Link}
          to="/account"
          label="Account & security"
          description="Password, two-factor authentication, active sessions"
          leftSection={<IconShieldLock size={20} stroke={1.5} />}
          rightSection={<IconChevronRight size={16} />}
        />
        {isOwner && (
          <NavLink
            component={Link}
            to="/admin/system"
            label="System"
            description="Version, updates and update channel"
            leftSection={<IconSettings size={20} stroke={1.5} />}
            rightSection={<IconChevronRight size={16} />}
          />
        )}
      </Card>
      <ProbesCard workspaceId={workspaceId} canEdit />
      <HeartbeatCard workspaceId={workspaceId} />
    </Stack>
  );
}

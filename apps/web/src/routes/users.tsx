import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Container,
  Group,
  List,
  Loader,
  Modal,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { formatDate, formatDateTime } from "../format.ts";
import { ROLE_LABELS } from "../labels.ts";
import { meQuery } from "../session.ts";

const usersKey = ["admin", "users"] as const;

interface AdminUser {
  id: string;
  name: string;
  email: string;
  instanceRole: "owner" | "member";
  twoFactorEnabled: boolean;
  createdAt: string;
  disabledAt: string | null;
  lastActiveAt: string | null;
  workspaces: {
    name: string;
    role: "owner" | "editor" | "viewer";
    members: number;
    owners: number;
  }[];
}

type Dialog = { kind: "disable" | "delete"; user: AdminUser } | null;

/** The workspaces that decide what deleting the account means (same rule as the server, ADR 0024). */
function workspacesOf(user: AdminUser) {
  const lastOwnerOf = user.workspaces.filter((b) => b.role === "owner" && b.owners <= 1);
  return {
    shared: lastOwnerOf.filter((b) => b.members > 1),
    alone: lastOwnerOf.filter((b) => b.members <= 1),
  };
}

/** Messages for the error codes of `/api/admin/users`. */
const ERRORS: Record<string, string> = {
  instance_owner: "The instance owner can't be disabled or deleted.",
  not_found: "This account no longer exists.",
  owns_shared_workspaces:
    "The account is the last owner of a shared workspace and can't be deleted.",
  owns_workspaces: "The account still owns workspaces. Please confirm that they are deleted.",
};

/** User management of the instance owner (ADR 0024): disable, re-enable and delete accounts. */
export function UsersPage() {
  const queryClient = useQueryClient();
  const me = useQuery(meQuery);
  const [dialog, setDialog] = useState<Dialog>(null);

  const users = useQuery({
    queryKey: usersKey,
    queryFn: async () => {
      const res = await api.admin.users.$get();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as AdminUser[];
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: usersKey });

  /** Turns the server's answer into a message for the user. */
  const failure = async (res: Response) => {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return new Error(ERRORS[body.error ?? ""] ?? "That didn't work. Please try again.");
  };

  const setDisabled = useMutation({
    mutationFn: async ({ id, disabled }: { id: string; disabled: boolean }) => {
      const res = disabled
        ? await api.admin.users[":id"].disable.$post({ param: { id } })
        : await api.admin.users[":id"].enable.$post({ param: { id } });
      if (!res.ok) throw await failure(res);
    },
    onSuccess: () => setDialog(null),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async ({
      id,
      deleteOwnWorkspaces,
    }: {
      id: string;
      deleteOwnWorkspaces: boolean;
    }) => {
      const res = await api.admin.users[":id"].$delete({
        param: { id },
        query: deleteOwnWorkspaces ? { deleteOwnWorkspaces: "true" } : {},
      });
      if (!res.ok) throw await failure(res);
    },
    onSuccess: () => setDialog(null),
    onSettled: refresh,
  });

  const error = setDisabled.error ?? remove.error;

  return (
    <Container size="lg" py="md">
      <Stack gap="lg">
        <Title order={2}>Users</Title>
        <Text c="dimmed">
          All accounts of this installation. A disabled account can't sign in and is signed out at
          once; its data is kept and you can enable it again.
        </Text>

        {error && !dialog && (
          <Alert color="red" icon={<IconAlertTriangle size={16} />}>
            {error.message}
          </Alert>
        )}

        {users.isPending ? (
          <Loader size="sm" />
        ) : users.isError ? (
          <Alert color="red" icon={<IconAlertTriangle size={16} />}>
            The users could not be loaded.
          </Alert>
        ) : (
          <Table.ScrollContainer minWidth={720}>
            <Table verticalSpacing="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Name</Table.Th>
                  <Table.Th>2FA</Table.Th>
                  <Table.Th>Created</Table.Th>
                  <Table.Th>Last active</Table.Th>
                  <Table.Th>Workspaces</Table.Th>
                  <Table.Th>Status</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {users.data.map((user) => {
                  const isOwner = user.instanceRole === "owner";
                  const isMe = user.id === me.data?.user.id;
                  return (
                    <Table.Tr key={user.id}>
                      <Table.Td>
                        <Group gap="xs">
                          <Text fw={600}>{user.name}</Text>
                          {isMe && (
                            <Text span c="dimmed" size="sm">
                              ({"you"})
                            </Text>
                          )}
                          {isOwner && (
                            <Badge variant="light" size="sm">
                              Instance owner
                            </Badge>
                          )}
                        </Group>
                        <Text size="sm" c="dimmed">
                          {user.email}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge color={user.twoFactorEnabled ? "teal" : "gray"} variant="light">
                          {user.twoFactorEnabled ? "on" : "off"}
                        </Badge>
                      </Table.Td>
                      <Table.Td>{formatDate(user.createdAt)}</Table.Td>
                      <Table.Td>
                        {user.lastActiveAt ? formatDateTime(user.lastActiveAt) : "never"}
                      </Table.Td>
                      <Table.Td>
                        {user.workspaces.length === 0 ? (
                          <Text size="sm" c="dimmed">
                            none
                          </Text>
                        ) : (
                          <Stack gap={0}>
                            {user.workspaces.map((b) => (
                              <Text key={`${b.name}-${b.role}`} size="sm">
                                {b.name}{" "}
                                <Text span c="dimmed">
                                  ({ROLE_LABELS[b.role]})
                                </Text>
                              </Text>
                            ))}
                          </Stack>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Badge color={user.disabledAt ? "red" : "teal"} variant="light">
                          {user.disabledAt ? "Disabled" : "Active"}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        {!isOwner && (
                          <Group gap="xs" justify="flex-end" wrap="nowrap">
                            {user.disabledAt ? (
                              <Button
                                size="xs"
                                variant="default"
                                loading={
                                  setDisabled.isPending && setDisabled.variables?.id === user.id
                                }
                                onClick={() => setDisabled.mutate({ id: user.id, disabled: false })}
                              >
                                Enable
                              </Button>
                            ) : (
                              <Button
                                size="xs"
                                variant="default"
                                onClick={() => {
                                  setDisabled.reset();
                                  setDialog({ kind: "disable", user });
                                }}
                              >
                                Disable
                              </Button>
                            )}
                            <Button
                              size="xs"
                              variant="light"
                              color="red"
                              onClick={() => {
                                remove.reset();
                                setDialog({ kind: "delete", user });
                              }}
                            >
                              Delete
                            </Button>
                          </Group>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Stack>

      {dialog?.kind === "disable" && (
        <Modal opened onClose={() => setDialog(null)} title={`Disable ${dialog.user.name}?`}>
          <Stack>
            <Text size="sm">
              {dialog.user.name} is signed out on every device at once and can't sign in any more.
              Open invitations created by {dialog.user.name} are revoked. Workspaces and data stay
              as they are.
            </Text>
            {setDisabled.error && <Failure message={setDisabled.error.message} />}
            <Group justify="flex-end">
              <Button variant="subtle" color="gray" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                color="red"
                loading={setDisabled.isPending}
                onClick={() => setDisabled.mutate({ id: dialog.user.id, disabled: true })}
              >
                Disable
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}

      {dialog?.kind === "delete" && (
        <DeleteDialog
          user={dialog.user}
          pending={remove.isPending}
          error={remove.error?.message}
          onCancel={() => setDialog(null)}
          onDelete={(deleteOwnWorkspaces) =>
            remove.mutate({ id: dialog.user.id, deleteOwnWorkspaces })
          }
        />
      )}
    </Container>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <Alert color="red" icon={<IconAlertTriangle size={16} />}>
      {message}
    </Alert>
  );
}

function DeleteDialog({
  user,
  pending,
  error,
  onCancel,
  onDelete,
}: {
  user: AdminUser;
  pending: boolean;
  error: string | undefined;
  onCancel: () => void;
  onDelete: (deleteOwnWorkspaces: boolean) => void;
}) {
  const { shared, alone } = workspacesOf(user);
  const [confirmed, setConfirmed] = useState(false);
  const blocked = shared.length > 0;
  const workspaceList = (list: typeof shared) => (
    <List size="sm">
      {list.map((b) => (
        <List.Item key={b.name}>
          {b.name} ({b.members === 1 ? `${b.members} member` : `${b.members} members`})
        </List.Item>
      ))}
    </List>
  );

  return (
    <Modal opened onClose={onCancel} title={`Delete ${user.name} permanently?`}>
      <Stack>
        {blocked ? (
          <>
            <Text size="sm">
              {user.name} is the only owner of workspaces that others use as well. As long as no
              other member has been made owner, the account can't be deleted. {user.name} has to do
              that on the workspace's members page (enable a disabled account first). Until then you
              can only disable the account. Affected workspaces:
            </Text>
            {workspaceList(shared)}
          </>
        ) : (
          <>
            <Text size="sm">
              The account, all sessions and the memberships of {user.name} are deleted. This can't
              be undone. Other people's workspaces stay.
            </Text>
            {alone.length > 0 && (
              <>
                <Alert color="red" icon={<IconAlertTriangle size={16} />}>
                  {user.name} is the only member of these workspaces. They are deleted irrevocably
                  together with the account:
                </Alert>
                {workspaceList(alone)}
                <Checkbox
                  label="Yes, delete these workspaces too"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.currentTarget.checked)}
                />
              </>
            )}
          </>
        )}
        {error && <Failure message={error} />}
        <Group justify="flex-end">
          <Button variant="subtle" color="gray" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            color="red"
            disabled={blocked || (alone.length > 0 && !confirmed)}
            loading={pending}
            onClick={() => onDelete(alone.length > 0)}
          >
            Delete
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

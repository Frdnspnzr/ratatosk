import {
  ActionIcon,
  Alert,
  Button,
  Card,
  CopyButton,
  Group,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconCopy, IconTrash } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { formatDate } from "../format.ts";
import { ROLE_HINTS, ROLE_LABELS } from "../labels.ts";
import { meQuery } from "../session.ts";
import { useCurrentWorkspace, useWorkspaceId } from "./workspaces.tsx";

type Role = "owner" | "editor" | "viewer";
const ROLES: Role[] = ["owner", "editor", "viewer"];
const INVITATION_DAYS = 7;

export function MembersPage() {
  const workspaceId = useWorkspaceId();
  const workspace = useCurrentWorkspace();
  const me = useQuery(meQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isOwner = workspace?.role === "owner";
  const myId = me.data?.user.id;

  const members = useQuery({
    queryKey: ["workspaces", workspaceId, "members"],
    queryFn: async () => {
      const res = await api.workspaces[":workspaceId"].members.$get({ param: { workspaceId } });
      if (!res.ok) throw new Error("That didn't work.");
      return res.json();
    },
  });
  // Removing or demoting an owner also withdraws their open invitations.
  const refreshMembers = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workspaces", workspaceId, "members"] }),
      queryClient.invalidateQueries({ queryKey: ["workspaces", workspaceId, "invitations"] }),
    ]);

  const changeRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: Role }) => {
      const res = await api.workspaces[":workspaceId"].members[":userId"].$patch({
        param: { workspaceId, userId },
        json: { role },
      });
      if (res.status === 409) throw new Error("A workspace needs at least one owner.");
      if (!res.ok) throw new Error("That didn't work.");
    },
    onSettled: async () => {
      await refreshMembers();
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
  const removeMember = useMutation({
    mutationFn: async (userId: string) => {
      const res = await api.workspaces[":workspaceId"].members[":userId"].$delete({
        param: { workspaceId, userId },
      });
      if (res.status === 409) throw new Error("A workspace needs at least one owner.");
      if (!res.ok) throw new Error("That didn't work.");
      return userId;
    },
    onSuccess: async (userId) => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      if (userId === myId) await navigate({ to: "/workspaces" });
      else await refreshMembers();
    },
  });

  const error = changeRole.error ?? removeMember.error;

  return (
    <Stack gap="lg">
      <Title order={3}>Members</Title>
      {error && (
        <Alert color="down" icon={<IconAlertTriangle size={16} />}>
          {error.message}
        </Alert>
      )}
      <Table.ScrollContainer minWidth={480}>
        <Table verticalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Email</Table.Th>
              <Table.Th>Role</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {members.data?.map((member) => {
              const isMe = member.userId === myId;
              return (
                <Table.Tr key={member.userId}>
                  <Table.Td>
                    {member.name}
                    {isMe && (
                      <Text span c="dimmed" size="sm">
                        {" "}
                        ({"you"})
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>{member.email}</Table.Td>
                  <Table.Td>
                    {isOwner ? (
                      <Select
                        w={160}
                        allowDeselect={false}
                        aria-label="Role"
                        data={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                        value={member.role}
                        onChange={(role) =>
                          role && changeRole.mutate({ userId: member.userId, role: role as Role })
                        }
                      />
                    ) : (
                      ROLE_LABELS[member.role]
                    )}
                  </Table.Td>
                  <Table.Td ta="right">
                    {(isOwner || isMe) && (
                      <Tooltip label={isMe ? "Leave workspace" : "Remove"}>
                        <ActionIcon
                          variant="subtle"
                          color="down"
                          aria-label={isMe ? "Leave workspace" : "Remove"}
                          loading={
                            removeMember.isPending && removeMember.variables === member.userId
                          }
                          onClick={() => removeMember.mutate(member.userId)}
                        >
                          <IconTrash size={16} />
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>

      {isOwner && <Invitations workspaceId={workspaceId} />}
    </Stack>
  );
}

function Invitations({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>("editor");
  const [email, setEmail] = useState("");

  const key = ["workspaces", workspaceId, "invitations"];
  const pending = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await api.workspaces[":workspaceId"].invitations.$get({ param: { workspaceId } });
      if (!res.ok) throw new Error("That didn't work.");
      return res.json();
    },
  });
  const create = useMutation({
    mutationFn: async () => {
      const res = await api.workspaces[":workspaceId"].invitations.$post({
        param: { workspaceId },
        json: { role, ...(email.trim() && { email: email.trim() }) },
      });
      if (!res.ok) throw new Error("That didn't work.");
      return res.json();
    },
    onSuccess: async () => {
      setEmail("");
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const revoke = useMutation({
    mutationFn: async (invitationId: string) => {
      const res = await api.workspaces[":workspaceId"].invitations[":invitationId"].$delete({
        param: { workspaceId, invitationId },
      });
      if (!res.ok) throw new Error("That didn't work.");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <div>
          <Title order={4}>Invitations</Title>
          <Text size="sm" c="dimmed">
            An invitation is a link that can be used once and is valid for {INVITATION_DAYS} days.
            It also lets someone without an account sign up. It stops working when the person who
            created it is no longer an owner of this workspace.
          </Text>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Group align="flex-end">
            <Select
              label="Role"
              w={160}
              allowDeselect={false}
              description={ROLE_HINTS[role]}
              data={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              value={role}
              onChange={(value) => value && setRole(value as Role)}
            />
            <TextInput
              label="Email (optional)"
              description="Only this address can accept the invitation. We do not verify who owns the address."
              type="email"
              style={{ flex: 1, minWidth: 220 }}
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
            />
            <Button type="submit" loading={create.isPending}>
              Create invitation link
            </Button>
          </Group>
        </form>
        {create.isError && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            {create.error.message}
          </Alert>
        )}

        {create.data && (
          <Alert
            color="ok"
            title={`Invitation link for ${ROLE_LABELS[create.data.role]} – shown only now:`}
          >
            <Group wrap="nowrap" gap="xs">
              <TextInput
                readOnly
                aria-label={`Invitation link for ${ROLE_LABELS[create.data.role]} – shown only now:`}
                value={create.data.url}
                onFocus={(e) => e.currentTarget.select()}
                style={{ flex: 1 }}
              />
              <CopyButton value={create.data.url}>
                {({ copied, copy }) => (
                  <Button
                    variant="default"
                    onClick={copy}
                    leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  >
                    {copied ? "Copied" : "Copy"}
                  </Button>
                )}
              </CopyButton>
            </Group>
          </Alert>
        )}

        <div>
          <Text fw={600} size="sm" mb={4}>
            Open invitations
          </Text>
          {pending.data?.length === 0 && (
            <Text size="sm" c="dimmed">
              No open invitations.
            </Text>
          )}
          <Stack gap="xs">
            {pending.data?.map((invitation) => (
              <Group key={invitation.id} justify="space-between">
                <Text size="sm">
                  {ROLE_LABELS[invitation.role]} · {invitation.email ?? "any email"} · valid until{" "}
                  {formatDate(invitation.expiresAt)} · by {invitation.createdByName}
                </Text>
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="down"
                  loading={revoke.isPending && revoke.variables === invitation.id}
                  onClick={() => revoke.mutate(invitation.id)}
                >
                  Revoke
                </Button>
              </Group>
            ))}
          </Stack>
        </div>
      </Stack>
    </Card>
  );
}

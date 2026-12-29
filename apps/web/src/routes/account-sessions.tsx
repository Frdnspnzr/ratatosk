import { Alert, Badge, Button, Group, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle, IconCheck } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api.ts";
import { formatDateTime } from "../format.ts";
import { describeUserAgent } from "../user-agent.ts";

const sessionsKey = ["account-sessions"] as const;

/** The signed-in user's own sessions: see where they are signed in and end sessions (ADR 0024). */
export function SessionsCard() {
  const queryClient = useQueryClient();

  const sessions = useQuery({
    queryKey: sessionsKey,
    queryFn: async () => {
      const res = await api.account.sessions.$get();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: sessionsKey });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.account.sessions[":id"].$delete({ param: { id } });
      // 404: it ended in the meantime, which is what was asked for.
      if (!res.ok && res.status !== 404) throw new Error("That didn't work. Please try again.");
    },
    onSettled: refresh,
  });
  const revokeOthers = useMutation({
    mutationFn: async () => {
      const res = await api.account.sessions["revoke-others"].$post();
      if (!res.ok) throw new Error("That didn't work. Please try again.");
      return (await res.json()).revoked;
    },
    onSettled: refresh,
  });

  const others = sessions.data?.filter((s) => !s.current).length ?? 0;
  const error = revoke.error ?? revokeOthers.error;

  return (
    <Paper withBorder p="lg">
      <Stack gap="md">
        <Title order={3}>Active sessions</Title>
        <Text size="sm">
          This is where you are signed in right now. If you don't recognise a device, sign it out
          and change your password.
        </Text>
        <Text size="sm" c="dimmed">
          A session ends after 7 days without use, and 30 days after signing in at the latest.
        </Text>

        {sessions.isPending ? (
          <Loader size="sm" />
        ) : sessions.isError ? (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            That didn't work. Please try again.
          </Alert>
        ) : (
          <Stack gap="xs">
            {sessions.data.map((session) => {
              const device = describeUserAgent(session.userAgent);
              return (
                <Paper key={session.id} withBorder p="sm" radius="md" bg="transparent">
                  <Group justify="space-between" wrap="nowrap" align="flex-start">
                    <Stack gap={2}>
                      <Group gap="xs">
                        <Text fw={600}>
                          {device ? `${device.browser} on ${device.os}` : "Unknown device"}
                        </Text>
                        {session.current && (
                          <Badge color="ok" variant="light">
                            This device
                          </Badge>
                        )}
                      </Group>
                      <Text size="sm" c="dimmed">
                        {[
                          session.ipAddress && `IP address ${session.ipAddress}`,
                          `Signed in: ${formatDateTime(session.createdAt)}`,
                          `Last active: ${formatDateTime(session.lastActiveAt)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </Stack>
                    {!session.current && (
                      <Button
                        variant="light"
                        color="down"
                        size="xs"
                        loading={revoke.isPending && revoke.variables === session.id}
                        onClick={() => revoke.mutate(session.id)}
                      >
                        Sign out
                      </Button>
                    )}
                  </Group>
                </Paper>
              );
            })}
          </Stack>
        )}

        {error && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            {error.message}
          </Alert>
        )}
        {revokeOthers.isSuccess && (
          <Alert color="ok" icon={<IconCheck size={16} />}>
            {revokeOthers.data === 1
              ? "One other session was ended."
              : `${revokeOthers.data} other sessions were ended.`}
          </Alert>
        )}
        {sessions.data && (
          <Group>
            {others > 0 ? (
              <Button
                variant="default"
                loading={revokeOthers.isPending}
                onClick={() => revokeOthers.mutate()}
              >
                Sign out everywhere else
              </Button>
            ) : (
              <Text size="sm" c="dimmed">
                You are only signed in on this device.
              </Text>
            )}
          </Group>
        )}
      </Stack>
    </Paper>
  );
}

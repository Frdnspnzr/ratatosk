import { Alert, Badge, Button, Card, Code, Group, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api.ts";
import { formatDateTime, formatRelative } from "../format.ts";

/** The probes of a workspace (ADR 0105): connected or not, since when, and in which networks. */
export function ProbesCard({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = ["workspace", workspaceId, "probes"];
  const list = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await api.workspaces[":workspaceId"].probes.$get({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 15_000,
  });
  const remove = useMutation({
    mutationFn: async (probeId: string) => {
      const res = await api.workspaces[":workspaceId"].probes[":probeId"].$delete({
        param: { workspaceId, probeId },
      });
      // 404: somebody else removed it, which is what was asked for.
      if (!res.ok && res.status !== 404) throw new Error("That didn't work. Please try again.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <Title order={3}>Probe</Title>
        <Text size="sm" c="dimmed">
          The part of Ratatosk that sits in your network to scan it and to check what runs there. It
          connects to the app by itself.
        </Text>
        {list.isError && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            The probes could not be loaded.
          </Alert>
        )}
        {list.data?.probes.length === 0 && (
          <Text size="sm">
            {list.data.configured ? (
              <>
                No probe has connected yet. If the <Code>probe</Code> service is running, its log
                says why: <Code>docker compose logs probe</Code>
              </>
            ) : (
              <>
                Not set up. Set <Code>PROBE_TOKEN</Code> in <Code>.env</Code> and run the{" "}
                <Code>probe</Code> service from <Code>compose.yaml</Code> (see
                docs/operations/deployment.md).
              </>
            )}
          </Text>
        )}
        {list.data?.probes.map((probe) => (
          <Stack key={probe.id} gap="xs">
            <Group justify="space-between">
              <Group gap="sm">
                <Text fw={600}>{probe.name}</Text>
                <Badge variant="light" color={probe.connected ? "ok" : "down"}>
                  {probe.connected ? "Connected" : "Not connected"}
                </Badge>
              </Group>
              {canEdit && !probe.connected && (
                <Button
                  size="xs"
                  variant="light"
                  color="gray"
                  aria-label={`Remove ${probe.name}`}
                  loading={remove.isPending && remove.variables === probe.id}
                  onClick={() => remove.mutate(probe.id)}
                >
                  Remove
                </Button>
              )}
            </Group>
            <Text size="sm" c="dimmed">
              {probe.connected ? (
                <span title={formatDateTime(probe.connectedSince)}>
                  Connected {formatRelative(probe.connectedSince)}
                </span>
              ) : (
                <span title={formatDateTime(probe.lastSeenAt)}>
                  Last seen {formatRelative(probe.lastSeenAt)}
                </span>
              )}
              {" · "}Version {probe.version}
            </Text>
            {probe.connected && !probe.sameVersion && (
              <Alert color="warning" icon={<IconAlertTriangle size={16} />}>
                It runs another version than the app. Update it with{" "}
                <Code>docker compose pull probe && docker compose up -d probe</Code> where it runs.
              </Alert>
            )}
            {probe.interfaces.map((network) => (
              <Group key={network.name} gap="md" wrap="nowrap" align="flex-start">
                <Text size="sm" w={90} truncate style={{ flexShrink: 0 }}>
                  {network.name}
                </Text>
                <Text size="sm" ff="monospace" component="div">
                  {network.addresses.map((address) => (
                    <div key={address}>{address}</div>
                  ))}
                  {network.mac && (
                    <Text span inherit c="dimmed">
                      {network.mac}
                    </Text>
                  )}
                </Text>
              </Group>
            ))}
          </Stack>
        ))}
        {remove.isError && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            {remove.error.message}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}

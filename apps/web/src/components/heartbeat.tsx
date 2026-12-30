/** Where Ratatosk says that it is alive (RAT-27). */
import { Button, Card, Group, Stack, Text, TextInput, Title } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { formatDateTime, formatRelative } from "../format.ts";
import { send } from "../inventory.ts";
import { ErrorAlert } from "./ui.tsx";

export function HeartbeatCard({ workspaceId }: { workspaceId: string }) {
  const endpoint = api.workspaces[":workspaceId"].heartbeat;
  const queryClient = useQueryClient();
  const queryKey = ["workspace", workspaceId, "heartbeat"];
  const heartbeat = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await endpoint.$get({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 30_000,
  });
  const [typed, setTyped] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (url: string | null) =>
      send(endpoint.$put({ param: { workspaceId }, json: { url } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      setTyped(null);
    },
  });
  const stored = heartbeat.data?.url ?? "";
  const value = typed ?? stored;

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Title order={4}>Heartbeat</Title>
        <Text size="sm" c="dimmed">
          Ratatosk calls this address every minute while it and its background jobs work, for
          example the ping URL of a check in Healthchecks. It only helps if Healthchecks runs
          somewhere else: on the same machine, both would go silent together.
        </Text>
        {heartbeat.isError && <ErrorAlert>The heartbeat could not be loaded.</ErrorAlert>}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(value.trim() || null);
          }}
        >
          <Group align="flex-end">
            <TextInput
              label="Ping URL"
              placeholder="https://hc-ping.com/your-uuid"
              value={value}
              onChange={(e) => setTyped(e.currentTarget.value)}
              style={{ flex: 1 }}
            />
            <Button
              type="submit"
              variant="default"
              loading={save.isPending}
              disabled={!heartbeat.data}
            >
              Save
            </Button>
          </Group>
        </form>
        {save.error && <ErrorAlert>{save.error.message}</ErrorAlert>}
        {heartbeat.data?.error && <ErrorAlert>{heartbeat.data.error}</ErrorAlert>}
        {heartbeat.data?.lastPingAt && (
          <Text size="sm" title={formatDateTime(heartbeat.data.lastPingAt)}>
            Last ping {formatRelative(heartbeat.data.lastPingAt)}
          </Text>
        )}
      </Stack>
    </Card>
  );
}

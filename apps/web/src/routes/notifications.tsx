/** Who gets told when something breaks (RAT-28): the workspace's notification channels. */
import { Badge, Button, Card, Group, Loader, Stack, Switch, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import { ChannelModal } from "../components/channel-form.tsx";
import { CHANNEL_FORMS } from "../components/channels/kinds.ts";
import { DeleteButton, Empty, ErrorAlert, PageHeader } from "../components/ui.tsx";
import { formatDateTime } from "../format.ts";
import { send, useChange, useWorkspaceId } from "../inventory.ts";
import { type Channel, useChannels } from "../notifications.ts";

export function NotificationsPage() {
  const channels = useChannels();
  const [editing, setEditing] = useState<Channel | "new" | null>(null);
  return (
    <Stack gap="lg">
      <PageHeader title="Notifications">
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing("new")}>
          Add channel
        </Button>
      </PageHeader>
      {channels.isError && <ErrorAlert>The channels could not be loaded.</ErrorAlert>}
      {channels.isPending && <Loader aria-label="Loading" />}
      {channels.data?.channels.length === 0 && (
        <Empty>
          Nobody is told yet when something breaks. Add a channel, for example a topic in ntfy, and
          choose what is worth a message.
        </Empty>
      )}
      {channels.data?.channels.map((channel) => (
        <ChannelCard key={channel.id} channel={channel} onEdit={() => setEditing(channel)} />
      ))}
      {editing && (
        <ChannelModal
          channel={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Stack>
  );
}

function ChannelCard({ channel, onEdit }: { channel: Channel; onEdit: () => void }) {
  const workspaceId = useWorkspaceId();
  const param = { workspaceId, channelId: channel.id };
  const endpoint = api.workspaces[":workspaceId"].notifications.channels[":channelId"];
  const toggle = useChange((enabled: boolean) =>
    send(endpoint.enabled.$post({ param, json: { enabled } })),
  );
  const remove = useChange(() => send(endpoint.$delete({ param })));
  const form = CHANNEL_FORMS[channel.kind];

  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Group justify="space-between" gap="sm">
          <Group gap="sm">
            <Title order={3} size="h4">
              {channel.name}
            </Title>
            <Badge variant="light" color="gray" tt="none">
              {form.label}
            </Badge>
            {channel.failing && (
              <Badge variant="light" color="down">
                Failing
              </Badge>
            )}
          </Group>
          <Group gap="sm">
            <Switch
              aria-label={`${channel.name} on`}
              label={channel.enabled ? "On" : "Off"}
              checked={channel.enabled}
              disabled={toggle.isPending}
              onChange={(e) => toggle.mutate(e.currentTarget.checked)}
            />
            <Button
              size="xs"
              variant="default"
              aria-label={`Edit ${channel.name}`}
              onClick={onEdit}
            >
              Edit
            </Button>
            <DeleteButton what={channel.name} deletion={remove} />
          </Group>
        </Group>
        <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          {form.summary(channel.settings as Record<string, string>)}
        </Text>
        <Text size="sm">
          {channel.lastSuccessAt
            ? `Last sent ${formatDateTime(channel.lastSuccessAt)}`
            : "Nothing sent yet"}
        </Text>
        {channel.lastError && channel.lastErrorAt && (
          <Text size="sm" c={channel.failing ? "down" : "dimmed"}>
            Last error {formatDateTime(channel.lastErrorAt)}: {channel.lastError}
          </Text>
        )}
        {toggle.error && <ErrorAlert>{toggle.error.message}</ErrorAlert>}
      </Stack>
    </Card>
  );
}

/** Configured sources and everything they have found (RAT-16). */
import { Alert, Badge, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { type Source, SourceModal } from "../components/source-form.tsx";
import { SourceObjects, useSourceObjects } from "../components/source-objects.tsx";
import { DeleteButton, Empty, ErrorAlert, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatDateTime, formatRelative } from "../format.ts";
import { send, useCanEdit, useChange, useIsOwner, useWorkspaceId } from "../inventory.ts";
import { SOURCE_KIND_LABELS } from "../labels.ts";

export function IntegrationsPage() {
  const workspaceId = useWorkspaceId();
  const isOwner = useIsOwner();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: ["workspace", workspaceId, "sources"],
    queryFn: async () => {
      const res = await api.workspaces[":workspaceId"].sources.$get({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 15_000,
  });
  const objects = useSourceObjects();

  return (
    <Stack gap="lg">
      <PageHeader title="Integrations">
        {isOwner && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add source
          </Button>
        )}
      </PageHeader>
      {(list.isError || objects.isError) && (
        <ErrorAlert>The sources could not be loaded.</ErrorAlert>
      )}
      {list.data?.sources.length === 0 && (
        <Empty>
          No source yet. Add Proxmox VE to see your virtual machines, AdGuard Home for DHCP leases,
          Hetzner for rented servers, volumes and storage boxes, or Healthchecks for the state of
          your jobs. Ratatosk only reads.
        </Empty>
      )}
      {list.data?.sources.map((source) => (
        <SourceCard key={source.id} source={source} />
      ))}
      {objects.data && objects.data.objects.length > 0 && (
        <WithInventory>
          {(inventory) => (
            <Stack gap="sm">
              <Title order={3}>Objects</Title>
              <SourceObjects inventory={inventory} objects={objects.data.objects} />
            </Stack>
          )}
        </WithInventory>
      )}
      {adding && <SourceModal onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function SourceCard({ source }: { source: Source }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const isOwner = useIsOwner();
  const [editing, setEditing] = useState(false);
  const one = api.workspaces[":workspaceId"].sources[":sourceId"];
  const param = { workspaceId, sourceId: source.id };
  const read = useChange(() => send(one.sync.$post({ param })));
  const deletion = useChange(() => send(one.$delete({ param })));

  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Group justify="space-between">
          <Group gap="sm">
            <Title order={3}>{source.name}</Title>
            <Badge variant="light" color="gray" tt="none" fw={500}>
              {SOURCE_KIND_LABELS[source.kind]}
            </Badge>
            <Badge variant="light" color={source.error ? "down" : "ok"} tt="none">
              {source.error ? "Can't be read" : "Connected"}
            </Badge>
          </Group>
          <Group gap="xs">
            {canEdit && (
              <Button
                size="xs"
                variant="light"
                color="gray"
                loading={read.isPending}
                aria-label={`Read ${source.name} now`}
                onClick={() => read.mutate(undefined)}
              >
                Read now
              </Button>
            )}
            {isOwner && (
              <>
                <Button
                  size="xs"
                  variant="light"
                  aria-label={`Edit ${source.name}`}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </Button>
                <DeleteButton
                  what={source.name}
                  note="Its objects and their assignments go with it. Devices stay."
                  deletion={deletion}
                />
              </>
            )}
          </Group>
        </Group>
        <Text size="sm" c="dimmed">
          {source.url}
          {source.lastSuccessAt && (
            <span title={formatDateTime(source.lastSuccessAt)}>
              {" · "}Last read {formatRelative(source.lastSuccessAt)}
            </span>
          )}
        </Text>
        {source.error && <ErrorAlert>{source.error}</ErrorAlert>}
        {source.warnings.map((warning) => (
          <Alert key={warning} color="warning">
            {warning}
          </Alert>
        ))}
        {read.error && <ErrorAlert>{read.error.message}</ErrorAlert>}
      </Stack>
      {editing && <SourceModal source={source} onClose={() => setEditing(false)} />}
    </Card>
  );
}

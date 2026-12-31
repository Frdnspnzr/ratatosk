/** Configured sources and everything they have found (RAT-16, RAT-40). */
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Menu,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconDots, IconPencil, IconPlus, IconRefresh, IconTrash } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { AddSource } from "../components/add-source.tsx";
import { type Source, SourceModal } from "../components/source-form.tsx";
import { SourceObjects, useSourceObjects } from "../components/source-objects.tsx";
import { DeleteModal, Empty, ErrorAlert, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatDateTime, formatRelative } from "../format.ts";
import { INTEGRATIONS } from "../integrations.tsx";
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
  const sources = list.data?.sources ?? [];
  const found = objects.data?.objects ?? [];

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
      {list.data && sources.length === 0 && (
        <Empty>
          No source yet. Add one to see what your other systems know: virtual machines, DHCP leases,
          rented servers or the state of your jobs. Ratatosk only reads.
        </Empty>
      )}
      {sources.length > 0 && (
        <Stack gap="sm">
          <Title order={3}>Sources</Title>
          <Card withBorder padding={0}>
            <Table.ScrollContainer minWidth={720}>
              <Table verticalSpacing="xs" horizontalSpacing="md">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th>Address</Table.Th>
                    <Table.Th>Objects</Table.Th>
                    <Table.Th>Last read</Table.Th>
                    <Table.Th>State</Table.Th>
                    <Table.Th w={56} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {sources.map((source) => (
                    <SourceRow
                      key={source.id}
                      source={source}
                      count={
                        objects.data &&
                        found.filter((o) => o.sourceId === source.id && !o.gone).length
                      }
                    />
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Card>
        </Stack>
      )}
      {found.length > 0 && (
        <WithInventory>
          {(inventory) => (
            <Stack gap="sm">
              <Title order={3}>Objects</Title>
              <SourceObjects inventory={inventory} objects={found} />
            </Stack>
          )}
        </WithInventory>
      )}
      {adding && <AddSource sources={sources} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function SourceRow({ source, count }: { source: Source; count: number | undefined }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const isOwner = useIsOwner();
  const [editing, edit] = useDisclosure(false);
  const [deleting, confirm] = useDisclosure(false);
  const one = api.workspaces[":workspaceId"].sources[":sourceId"];
  const param = { workspaceId, sourceId: source.id };
  const read = useChange(() => send(one.sync.$post({ param })));
  const deletion = useChange(() => send(one.$delete({ param })));
  const Icon = INTEGRATIONS[source.kind].icon;
  const hasNotes = !!source.error || source.warnings.length > 0 || !!read.error;

  return (
    <>
      <Table.Tr style={hasNotes ? { borderBottom: 0 } : undefined}>
        <Table.Td>
          <Group gap="sm" wrap="nowrap">
            <Icon size={20} stroke={1.5} />
            <div>
              <Text size="sm" fw={600}>
                {source.name}
              </Text>
              <Text size="xs" c="dimmed">
                {SOURCE_KIND_LABELS[source.kind]}
              </Text>
            </div>
          </Group>
        </Table.Td>
        <Table.Td>
          <Text size="sm" ff="monospace">
            {source.url}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm">{count ?? "–"}</Text>
        </Table.Td>
        <Table.Td>
          {source.lastSuccessAt ? (
            <Text size="sm" title={formatDateTime(source.lastSuccessAt)}>
              {formatRelative(source.lastSuccessAt)}
            </Text>
          ) : (
            <Text size="sm">Never</Text>
          )}
        </Table.Td>
        <Table.Td>
          <Badge variant="light" color={source.error ? "down" : "ok"} tt="none">
            {source.error ? "Can't be read" : "Connected"}
          </Badge>
        </Table.Td>
        <Table.Td>
          {canEdit && (
            <Menu position="bottom-end">
              <Menu.Target>
                <ActionIcon aria-label={`Actions for ${source.name}`} loading={read.isPending}>
                  <IconDots size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<IconRefresh size={14} />}
                  onClick={() => read.mutate(undefined)}
                >
                  Read now
                </Menu.Item>
                {isOwner && (
                  <>
                    <Menu.Item leftSection={<IconPencil size={14} />} onClick={edit.open}>
                      Edit
                    </Menu.Item>
                    <Menu.Item
                      color="down"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => {
                        deletion.reset();
                        confirm.open();
                      }}
                    >
                      Delete
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
          {editing && <SourceModal kind={source.kind} source={source} onClose={edit.close} />}
          <DeleteModal
            what={source.name}
            note="Its objects and their assignments go with it. Devices stay."
            deletion={deletion}
            opened={deleting}
            onClose={confirm.close}
          />
        </Table.Td>
      </Table.Tr>
      {hasNotes && (
        <Table.Tr>
          <Table.Td colSpan={6} pt={0}>
            <Stack gap="xs">
              {source.error && <ErrorAlert>{source.error}</ErrorAlert>}
              {source.warnings.map((warning) => (
                <Alert key={warning} color="warning">
                  {warning}
                </Alert>
              ))}
              {read.error && <ErrorAlert>{read.error.message}</ErrorAlert>}
            </Stack>
          </Table.Td>
        </Table.Tr>
      )}
    </>
  );
}

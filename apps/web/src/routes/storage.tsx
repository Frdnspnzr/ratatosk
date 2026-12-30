/** Storage: everything that holds data, by location, and a page per storage (RTK-23). */
import { Anchor, Button, Card, Group, Stack, Table, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { ChecksCard } from "../components/checks.tsx";
import { ServiceLink } from "../components/services.tsx";
import { PauseButton, ThingStatusLine } from "../components/status.tsx";
import { capacityOf, StorageLink, StorageModal, Usage } from "../components/storages.tsx";
import { DeleteButton, Empty, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatBytes } from "../format.ts";
import {
  hardwareName,
  type Inventory,
  type Storage,
  send,
  serviceLabel,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { OBJECT_KIND_LABELS, STORAGE_KIND_LABELS } from "../labels.ts";

export function StorageListPage() {
  return <WithInventory>{(inventory) => <List inventory={inventory} />}</WithInventory>;
}

/** Where it is: its own location, or that of the device or cluster it is attached to. */
function locationOf(inventory: Inventory, storage: Storage): string | null {
  if (storage.locationId) return storage.locationId;
  const device = inventory.devices.find((d) =>
    storage.clusterId ? d.nodeOfId === storage.clusterId : d.id === storage.deviceId,
  );
  return device?.locationId ?? null;
}

function AttachedTo({ inventory, storage }: { inventory: Inventory; storage: Storage }) {
  const workspaceId = useWorkspaceId();
  const device = inventory.devices.find((d) => d.id === storage.deviceId);
  const cluster = inventory.clusters.find((c) => c.id === storage.clusterId);
  if (device) {
    return (
      <Anchor
        size="sm"
        renderRoot={(props) => (
          <Link
            to="/workspaces/$workspaceId/devices/$deviceId"
            params={{ workspaceId, deviceId: device.id }}
            {...props}
          />
        )}
      >
        {device.name}
      </Anchor>
    );
  }
  if (cluster) {
    return (
      <Anchor
        size="sm"
        renderRoot={(props) => (
          <Link to="/workspaces/$workspaceId/clusters" params={{ workspaceId }} {...props} />
        )}
      >
        {cluster.name}
      </Anchor>
    );
  }
  return <Text size="sm">Stands alone</Text>;
}

const usersOf = (inventory: Inventory, storage: Storage) =>
  inventory.services.filter((s) => storage.serviceIds.includes(s.id));

function List({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const groups = [...inventory.locations, { id: null, name: "No location" }]
    .map((location) => ({
      ...location,
      storages: inventory.storages.filter((s) => locationOf(inventory, s) === location.id),
    }))
    .filter((group) => group.storages.length > 0);
  return (
    <Stack gap="lg">
      <PageHeader title="Storage">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add storage
          </Button>
        )}
      </PageHeader>
      {groups.length === 0 && (
        <Empty>No storage yet: disks, shares, volumes, storage boxes and buckets.</Empty>
      )}
      {groups.map((group) => (
        <Stack key={group.id ?? "none"} gap="xs">
          <Title order={3}>{group.name}</Title>
          <Card withBorder padding={0}>
            <Table.ScrollContainer minWidth={760}>
              <Table verticalSpacing="sm" horizontalSpacing="md" layout="fixed">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th w={130}>Type</Table.Th>
                    <Table.Th>Attached to</Table.Th>
                    <Table.Th w={240}>Usage</Table.Th>
                    <Table.Th>Used by</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {group.storages.map((storage) => (
                    <Table.Tr key={storage.id}>
                      <Table.Td>
                        <StorageLink storage={storage} />
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{STORAGE_KIND_LABELS[storage.kind]}</Text>
                      </Table.Td>
                      <Table.Td>
                        <AttachedTo inventory={inventory} storage={storage} />
                      </Table.Td>
                      <Table.Td>
                        <Usage storage={storage} />
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {usersOf(inventory, storage)
                            .map((s) => serviceLabel(inventory, s))
                            .join(", ") || "–"}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Card>
        </Stack>
      ))}
      {adding && <StorageModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

export function StoragePage() {
  const { storageId } = useParams({ strict: false }) as { storageId: string };
  return (
    <WithInventory>
      {(inventory) => {
        const storage = inventory.storages.find((s) => s.id === storageId);
        return storage ? (
          // Keyed, so dialogs don't move along to another storage.
          <Details key={storage.id} inventory={inventory} storage={storage} />
        ) : (
          <Empty>There is no such storage.</Empty>
        );
      }}
    </WithInventory>
  );
}

function Details({ inventory, storage }: { inventory: Inventory; storage: Storage }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].storages[":storageId"].$delete({
          param: { workspaceId, storageId: storage.id },
        }),
      ),
    () => navigate({ to: "/workspaces/$workspaceId/storage", params: { workspaceId } }),
  );
  const location = inventory.locations.find((l) => l.id === locationOf(inventory, storage));
  const item = inventory.hardware.find((h) => h.id === storage.hardwareId);
  const users = usersOf(inventory, storage);
  const capacity = capacityOf(storage);
  const source = storage.delivered?.sourceName;
  const limit = capacity
    ? storage.warnAtPercent && `Warns from ${storage.warnAtPercent} %`
    : storage.warnAtBytes && `Warns from ${formatBytes(storage.warnAtBytes)} used`;

  return (
    <Stack gap="lg">
      <PageHeader title={storage.name}>
        {canEdit && (
          <>
            <PauseButton kind="storage" thing={storage} />
            <Button size="xs" variant="light" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton
              what={storage.name}
              note="Services that use it lose the link. This can't be undone."
              deletion={deletion}
            />
          </>
        )}
      </PageHeader>
      <Text size="sm" c="dimmed">
        {STORAGE_KIND_LABELS[storage.kind]}
        {location && ` · ${location.name}`}
      </Text>
      <ThingStatusLine id={storage.id} />
      {(storage.sources.length > 0 || storage.problems.length > 0) && (
        <Stack gap={2}>
          {storage.sources.map((entry) => (
            <Text key={entry.objectId} size="sm" c="dimmed">
              {OBJECT_KIND_LABELS[entry.kind]} “{entry.name}” in {entry.sourceName}
              {entry.gone && " · Gone"}
            </Text>
          ))}
          {storage.problems.map((problem) => (
            <Text key={problem} size="sm">
              {problem}
            </Text>
          ))}
        </Stack>
      )}
      <Card withBorder padding="lg">
        <Stack gap="sm">
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              Attached to
            </Text>
            <AttachedTo inventory={inventory} storage={storage} />
            {storage.attachmentFrom && (
              <Text size="xs" c="dimmed">
                from {storage.attachmentFrom}
              </Text>
            )}
          </Group>
          <Usage storage={storage} />
          <Text size="xs" c="dimmed">
            {[
              !capacity && "No capacity",
              source && `From ${source}`,
              source && storage.delivered?.usedBytes === null && "How full it is is unavailable",
              limit,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {item && (
            <Group gap="xs">
              <Text size="sm" c="dimmed">
                Hardware
              </Text>
              <Anchor
                size="sm"
                renderRoot={(props) => (
                  <Link
                    to="/workspaces/$workspaceId/hardware/$hardwareId"
                    params={{ workspaceId, hardwareId: item.id }}
                    {...props}
                  />
                )}
              >
                {hardwareName(item)}
              </Anchor>
            </Group>
          )}
        </Stack>
      </Card>
      <Card withBorder padding="lg">
        <Stack gap="sm">
          <Title order={3}>Used by</Title>
          {users.length === 0 && (
            <Text size="sm" c="dimmed">
              No service uses it.
            </Text>
          )}
          {users.map((service) => (
            <ServiceLink
              key={service.id}
              service={service}
              text={serviceLabel(inventory, service)}
            />
          ))}
        </Stack>
      </Card>
      <ChecksCard
        target={{ storageId: storage.id, deviceId: null, serviceId: null }}
        checks={inventory.checks}
        suggestions={[]}
      />
      {storage.notes && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Title order={3}>Notes</Title>
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {storage.notes}
            </Text>
          </Stack>
        </Card>
      )}
      {editing && (
        <StorageModal inventory={inventory} storage={storage} onClose={() => setEditing(false)} />
      )}
    </Stack>
  );
}

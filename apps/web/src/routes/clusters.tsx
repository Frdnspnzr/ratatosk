/** Clusters with their nodes and what runs on them (RTK-10). */
import {
  Anchor,
  Button,
  Card,
  Group,
  MultiSelect,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { PauseButton, StatusMark, ThingStatusLine } from "../components/status.tsx";
import { StorageLink } from "../components/storages.tsx";
import { DeleteButton, Empty, FormModal, PageHeader, WithInventory } from "../components/ui.tsx";
import {
  type Cluster,
  type Device,
  type Inventory,
  send,
  useCanEdit,
  useChange,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";

export function ClustersPage() {
  return <WithInventory>{(inventory) => <Clusters inventory={inventory} />}</WithInventory>;
}

function Clusters({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader title="Clusters">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add cluster
          </Button>
        )}
      </PageHeader>
      {inventory.clusters.length === 0 && (
        <Empty>
          No clusters. A cluster is a group of servers that run virtual devices together.
        </Empty>
      )}
      {inventory.clusters.map((cluster) => (
        <ClusterCard key={cluster.id} inventory={inventory} cluster={cluster} />
      ))}
      {adding && <ClusterModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function Member({ device, note }: { device: Device; note?: string | undefined }) {
  const workspaceId = useWorkspaceId();
  const status = useStatus().data?.things[device.id]?.status;
  return (
    <Group gap={6}>
      {status && <StatusMark status={status} label />}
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
      {note && (
        <Text size="xs" c="dimmed">
          {note}
        </Text>
      )}
    </Group>
  );
}

function ClusterCard({ inventory, cluster }: { inventory: Inventory; cluster: Cluster }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"].clusters[":clusterId"].$delete({
        param: { workspaceId, clusterId: cluster.id },
      }),
    ),
  );
  const nodes = inventory.devices.filter((d) => d.nodeOfId === cluster.id);
  const guests = inventory.devices.filter((d) => d.runsOnClusterId === cluster.id);
  const storages = inventory.storages.filter((s) => s.clusterId === cluster.id);
  const nameOf = (id: string | null) => inventory.devices.find((d) => d.id === id)?.name;
  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3}>{cluster.name}</Title>
          {canEdit && (
            <Group gap="xs">
              <PauseButton kind="cluster" thing={cluster} />
              <Button
                size="xs"
                variant="subtle"
                color="gray"
                aria-label={`Edit ${cluster.name}`}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
              <DeleteButton what={cluster.name} deletion={deletion} />
            </Group>
          )}
        </Group>
        <ThingStatusLine id={cluster.id} />
        {cluster.notes && <Text size="sm">{cluster.notes}</Text>}
        <Text size="xs" fw={600} c="dimmed">
          Nodes
        </Text>
        <Stack gap={4} pl="lg">
          {nodes.length === 0 && <Text size="sm">None yet.</Text>}
          {nodes.map((node) => (
            <Member key={node.id} device={node} />
          ))}
        </Stack>
        <Text size="xs" fw={600} c="dimmed">
          Virtual devices
        </Text>
        <Stack gap={4} pl="lg">
          {guests.length === 0 && <Text size="sm">None yet.</Text>}
          {guests.map((guest) => {
            const node = nameOf(guest.currentNodeId);
            return <Member key={guest.id} device={guest} note={node && `on ${node}`} />;
          })}
        </Stack>
        {storages.length > 0 && (
          <>
            <Text size="xs" fw={600} c="dimmed">
              Storage
            </Text>
            <Stack gap={4} pl="lg">
              {storages.map((storage) => (
                <StorageLink key={storage.id} storage={storage} />
              ))}
            </Stack>
          </>
        )}
      </Stack>
      {editing && (
        <ClusterModal inventory={inventory} cluster={cluster} onClose={() => setEditing(false)} />
      )}
    </Card>
  );
}

function ClusterModal({
  inventory,
  cluster,
  onClose,
}: {
  inventory: Inventory;
  cluster?: Cluster;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(cluster?.name ?? "");
  const [notes, setNotes] = useState(cluster?.notes ?? "");
  const [nodeIds, setNodeIds] = useState(
    inventory.devices.filter((d) => cluster && d.nodeOfId === cluster.id).map((d) => d.id),
  );
  const save = useChange(() => {
    const clusters = api.workspaces[":workspaceId"].clusters;
    const json = { name, notes, nodeIds };
    return send(
      cluster
        ? clusters[":clusterId"].$put({ param: { workspaceId, clusterId: cluster.id }, json })
        : clusters.$post({ param: { workspaceId }, json }),
    );
  }, onClose);
  return (
    <FormModal
      title={cluster ? `Edit ${cluster.name}` : "Add a cluster"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <MultiSelect
        label="Nodes"
        description="Devices with the role server"
        data={inventory.devices
          .filter((d) => d.roles.includes("server") && (!d.nodeOfId || d.nodeOfId === cluster?.id))
          .map((d) => ({ value: d.id, label: d.name }))}
        value={nodeIds}
        onChange={setNodeIds}
      />
      <Textarea
        label="Notes"
        autosize
        minRows={2}
        value={notes}
        onChange={(e) => setNotes(e.currentTarget.value)}
      />
    </FormModal>
  );
}

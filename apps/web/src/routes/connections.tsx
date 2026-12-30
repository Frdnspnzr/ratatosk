/** Cables, wireless links and connection points (RTK-19). */
import { Button, Card, Group, Stack, Table, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import {
  CableHardware,
  ConnectionModal,
  ConnectionPointModal,
  describeConnection,
  EndLink,
  endName,
} from "../components/connections.tsx";
import { DeleteButton, Empty, PageHeader, WithInventory } from "../components/ui.tsx";
import {
  type Connection,
  type ConnectionPoint,
  type Inventory,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { POINT_KIND_LABELS } from "../labels.ts";

export function ConnectionsPage() {
  return <WithInventory>{(inventory) => <Connections inventory={inventory} />}</WithInventory>;
}

function Connections({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState<"connection" | "point" | null>(null);
  return (
    <Stack gap="lg">
      <PageHeader title="Connections">
        {canEdit && (
          <>
            <Button variant="light" onClick={() => setAdding("point")}>
              Add connection point
            </Button>
            <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding("connection")}>
              Add connection
            </Button>
          </>
        )}
      </PageHeader>
      {inventory.connections.length === 0 ? (
        <Empty>No connections yet. Add which cable goes from where to where.</Empty>
      ) : (
        <Card withBorder padding={0}>
          <Table.ScrollContainer minWidth={560}>
            <Table verticalSpacing="sm" horizontalSpacing="md">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>From</Table.Th>
                  <Table.Th>To</Table.Th>
                  <Table.Th>Connection</Table.Th>
                  <Table.Th aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {inventory.connections.map((connection) => (
                  <ConnectionRow
                    key={connection.id}
                    inventory={inventory}
                    connection={connection}
                  />
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      <Title order={2} size="h3">
        Connection points
      </Title>
      {inventory.connectionPoints.length === 0 ? (
        <Empty>
          No connection points. Add the provider line where the internet begins, wall sockets and
          patch panels.
        </Empty>
      ) : (
        <Card withBorder padding={0}>
          <Table verticalSpacing="sm" horizontalSpacing="md">
            <Table.Tbody>
              {inventory.connectionPoints.map((point) => (
                <PointRow key={point.id} inventory={inventory} point={point} />
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
      {adding === "connection" && (
        <ConnectionModal inventory={inventory} onClose={() => setAdding(null)} />
      )}
      {adding === "point" && (
        <ConnectionPointModal inventory={inventory} onClose={() => setAdding(null)} />
      )}
    </Stack>
  );
}

function ConnectionRow({
  inventory,
  connection,
}: {
  inventory: Inventory;
  connection: Connection;
}) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"].connections[":connectionId"].$delete({
        param: { workspaceId, connectionId: connection.id },
      }),
    ),
  );
  const what = `connection from ${endName(inventory, connection.a)} to ${endName(inventory, connection.b)}`;
  return (
    <Table.Tr>
      <Table.Td>
        <EndLink inventory={inventory} end={connection.a} />
      </Table.Td>
      <Table.Td>
        <EndLink inventory={inventory} end={connection.b} />
      </Table.Td>
      <Table.Td>
        <Text size="sm">{describeConnection(connection)}</Text>
        <CableHardware inventory={inventory} connection={connection} />
      </Table.Td>
      <Table.Td>
        {canEdit && (
          <Group justify="flex-end" gap="xs" wrap="nowrap">
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              aria-label={`Edit ${what}`}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
            <DeleteButton what={what} deletion={deletion} />
          </Group>
        )}
        {editing && (
          <ConnectionModal
            inventory={inventory}
            connection={connection}
            onClose={() => setEditing(false)}
          />
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function PointRow({ inventory, point }: { inventory: Inventory; point: ConnectionPoint }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"]["connection-points"][":pointId"].$delete({
        param: { workspaceId, pointId: point.id },
      }),
    ),
  );
  const location = inventory.locations.find((l) => l.id === point.locationId);
  return (
    <Table.Tr>
      <Table.Td>
        <Text fw={600}>{point.name}</Text>
        <Text size="sm" c="dimmed">
          {[POINT_KIND_LABELS[point.kind], location?.name].filter(Boolean).join(" · ")}
        </Text>
        {point.notes && (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {point.notes}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        {canEdit && (
          <Group justify="flex-end" gap="xs" wrap="nowrap">
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              aria-label={`Edit ${point.name}`}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
            <DeleteButton what={point.name} deletion={deletion} />
          </Group>
        )}
        {editing && (
          <ConnectionPointModal
            inventory={inventory}
            point={point}
            onClose={() => setEditing(false)}
          />
        )}
      </Table.Td>
    </Table.Tr>
  );
}

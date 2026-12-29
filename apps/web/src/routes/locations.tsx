/** Locations (RTK-4). */
import { Button, Card, Group, Stack, Table, Text, TextInput } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import { DeleteButton, Empty, FormModal, PageHeader, WithInventory } from "../components/ui.tsx";
import {
  type Inventory,
  type Location,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";

export function LocationsPage() {
  return <WithInventory>{(inventory) => <Locations inventory={inventory} />}</WithInventory>;
}

function Locations({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader title="Locations">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add location
          </Button>
        )}
      </PageHeader>
      {inventory.locations.length === 0 ? (
        <Empty>No locations. Add where your things are.</Empty>
      ) : (
        <Card withBorder padding={0}>
          <Table verticalSpacing="sm" horizontalSpacing="md">
            <Table.Tbody>
              {inventory.locations.map((location) => (
                <Row key={location.id} inventory={inventory} location={location} />
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
      {adding && <LocationModal onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function Row({ inventory, location }: { inventory: Inventory; location: Location }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"].locations[":locationId"].$delete({
        param: { workspaceId, locationId: location.id },
      }),
    ),
  );
  const devices = inventory.devices.filter((d) => d.locationId === location.id).length;
  return (
    <Table.Tr>
      <Table.Td>
        <Text fw={600}>{location.name}</Text>
        <Text size="sm" c="dimmed">
          {devices === 1 ? "1 device" : `${devices} devices`}
        </Text>
      </Table.Td>
      <Table.Td>
        {canEdit && (
          <Group justify="flex-end" gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              aria-label={`Rename ${location.name}`}
              onClick={() => setEditing(true)}
            >
              Rename
            </Button>
            <DeleteButton what={location.name} deletion={deletion} />
          </Group>
        )}
        {editing && <LocationModal location={location} onClose={() => setEditing(false)} />}
      </Table.Td>
    </Table.Tr>
  );
}

function LocationModal({ location, onClose }: { location?: Location; onClose: () => void }) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(location?.name ?? "");
  const save = useChange(() => {
    const locations = api.workspaces[":workspaceId"].locations;
    const json = { name };
    return send(
      location
        ? locations[":locationId"].$put({
            param: { workspaceId, locationId: location.id },
            json,
          })
        : locations.$post({ param: { workspaceId }, json }),
    );
  }, onClose);
  return (
    <FormModal
      title={location ? `Rename ${location.name}` : "Add a location"}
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
    </FormModal>
  );
}

/** One list of all devices, grouped by location (RTK-5). */
import { Anchor, Button, Card, Group, Select, Table, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { DeviceModal } from "../components/device-form.tsx";
import { StatusMark } from "../components/status.tsx";
import { Empty, PageHeader, RolePills, WithInventory } from "../components/ui.tsx";
import {
  type Device,
  deviceAddresses,
  type Inventory,
  useCanEdit,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";
import { DEVICE_ROLE_LABELS, FORM_LABELS, options } from "../labels.ts";

export function DevicesPage() {
  return <WithInventory>{(inventory) => <Devices inventory={inventory} />}</WithInventory>;
}

function Devices({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [form, setForm] = useState<string | null>(null);
  const shown = inventory.devices.filter(
    (device) =>
      (!role || (device.roles as string[]).includes(role)) && (!form || device.form === form),
  );
  // Nodes and what runs on a cluster are listed below it, where its first member is.
  const clusterOf = (device: Device) => device.nodeOfId ?? device.runsOnClusterId;
  const clusters = inventory.clusters.map((cluster) => ({
    ...cluster,
    members: shown.filter((device) => clusterOf(device) === cluster.id),
    locationId:
      inventory.devices.find((d) => clusterOf(d) === cluster.id && d.locationId)?.locationId ??
      null,
  }));
  const groups = [...inventory.locations, { id: null, name: "No location" }]
    .map((location) => ({
      ...location,
      clusters: clusters.filter((c) => c.locationId === location.id && c.members.length > 0),
      devices: shown.filter((device) => device.locationId === location.id && !clusterOf(device)),
    }))
    .filter((group) => group.devices.length + group.clusters.length > 0);

  return (
    <>
      <PageHeader title="Devices">
        <Select
          aria-label="Filter by role"
          placeholder="All roles"
          clearable
          w={170}
          data={options(DEVICE_ROLE_LABELS)}
          value={role}
          onChange={setRole}
        />
        <Select
          aria-label="Filter by form"
          placeholder="All forms"
          clearable
          w={140}
          data={options(FORM_LABELS)}
          value={form}
          onChange={setForm}
        />
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add device
          </Button>
        )}
      </PageHeader>
      {groups.length === 0 && (
        <Empty>
          {inventory.devices.length === 0
            ? "No devices yet. Add one, or let Discovery scan your network."
            : "No device matches the filter."}
        </Empty>
      )}
      {groups.length > 0 && (
        <Card withBorder padding={0} mt="lg">
          <Table.ScrollContainer minWidth={560}>
            <Table verticalSpacing="sm" horizontalSpacing="md">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Name</Table.Th>
                  <Table.Th>Roles</Table.Th>
                  <Table.Th>Form</Table.Th>
                  <Table.Th>Addresses</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {groups.map((group) => (
                  <Fragment key={group.id ?? "none"}>
                    <Table.Tr bg="dark.5">
                      <Table.Th colSpan={4} scope="colgroup">
                        {group.name}
                      </Table.Th>
                    </Table.Tr>
                    {group.clusters.map((cluster) => (
                      <Fragment key={cluster.id}>
                        <Table.Tr>
                          <Table.Th colSpan={4} scope="colgroup" fw={600}>
                            Cluster {cluster.name}
                          </Table.Th>
                        </Table.Tr>
                        {cluster.members.map((device) => (
                          <Row key={device.id} device={device} indented />
                        ))}
                      </Fragment>
                    ))}
                    {group.devices.map((device) => (
                      <Row key={device.id} device={device} />
                    ))}
                  </Fragment>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      {adding && <DeviceModal inventory={inventory} onClose={() => setAdding(false)} />}
    </>
  );
}

function Row({ device, indented = false }: { device: Device; indented?: boolean }) {
  const workspaceId = useWorkspaceId();
  const status = useStatus().data?.things[device.id]?.status;
  return (
    <Table.Tr>
      <Table.Td {...(indented && { pl: 40 })}>
        <Group gap={8} wrap="nowrap">
          {status && <StatusMark status={status} label />}
          <Anchor
            fw={600}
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
        </Group>
      </Table.Td>
      <Table.Td>
        <RolePills roles={device.roles} />
      </Table.Td>
      <Table.Td>
        <Text size="sm" c="dimmed">
          {FORM_LABELS[device.form]}
        </Text>
      </Table.Td>
      <Table.Td>
        <Group gap="xs">
          {deviceAddresses(device).map((address) => (
            <Text key={address} size="sm" ff="monospace">
              {address}
            </Text>
          ))}
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}

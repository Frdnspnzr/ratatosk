/** Wi-Fi: who broadcasts it and who joins (RAT-20). */
import { Anchor, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { DeleteButton, Empty, PageHeader, WithInventory } from "../components/ui.tsx";
import { WifiModal } from "../components/wifi-form.tsx";
import {
  type Device,
  type Inventory,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
  type Wifi,
} from "../inventory.ts";

export function WifiPage() {
  return <WithInventory>{(inventory) => <List inventory={inventory} />}</WithInventory>;
}

function List({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader title="Wi-Fi">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add Wi-Fi
          </Button>
        )}
      </PageHeader>
      {inventory.wifis.length === 0 && (
        <Empty>No Wi-Fi yet. Add one and say which access points broadcast it.</Empty>
      )}
      {inventory.wifis.map((wifi) => (
        <WifiCard key={wifi.id} inventory={inventory} wifi={wifi} />
      ))}
      {adding && <WifiModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function DeviceList({ label, devices }: { label: string; devices: Device[] }) {
  const workspaceId = useWorkspaceId();
  return (
    <Group gap="xs">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      {devices.length === 0 && <Text size="sm">None</Text>}
      {devices.map((device) => (
        <Anchor
          key={device.id}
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
      ))}
    </Group>
  );
}

function WifiCard({ inventory, wifi }: { inventory: Inventory; wifi: Wifi }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"].wifis[":wifiId"].$delete({
        param: { workspaceId, wifiId: wifi.id },
      }),
    ),
  );
  const network = inventory.networks.find((n) => n.id === wifi.networkId);
  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={2} size="h3">
            {wifi.ssid}
          </Title>
          {canEdit && (
            <Group gap="xs">
              <Button
                size="xs"
                variant="light"
                aria-label={`Edit ${wifi.ssid}`}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
              <DeleteButton what={wifi.ssid} deletion={deletion} />
            </Group>
          )}
        </Group>
        {network && (
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              Network
            </Text>
            <Anchor
              size="sm"
              renderRoot={(props) => (
                <Link
                  to="/workspaces/$workspaceId/networks/$networkId"
                  params={{ workspaceId, networkId: network.id }}
                  {...props}
                />
              )}
            >
              {network.name}
            </Anchor>
          </Group>
        )}
        <DeviceList
          label="Broadcast by"
          devices={inventory.devices.filter((d) => wifi.accessPointIds.includes(d.id))}
        />
        <DeviceList
          label="Joined by"
          devices={inventory.devices.filter((d) => d.interfaces.some((i) => i.wifiId === wifi.id))}
        />
        {wifi.notes && (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {wifi.notes}
          </Text>
        )}
      </Stack>
      {editing && <WifiModal inventory={inventory} wifi={wifi} onClose={() => setEditing(false)} />}
    </Card>
  );
}

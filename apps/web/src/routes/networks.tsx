/** Networks and their pages (RAT-6). */

import { Anchor, Button, Card, Group, Stack, Table, Text } from "@mantine/core";
import { compareAddresses } from "@ratatosk/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { AddressMaps } from "../components/address-map.tsx";
import { NetworkModal } from "../components/network-form.tsx";
import {
  DeleteButton,
  Empty,
  PageHeader,
  WARNING_LABELS,
  Warning,
  WithInventory,
} from "../components/ui.tsx";
import {
  type Inventory,
  type Network,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
  warningsOf,
} from "../inventory.ts";
import { METHOD_LABELS, NETWORK_KIND_LABELS } from "../labels.ts";

export function NetworksPage() {
  return <WithInventory>{(inventory) => <Networks inventory={inventory} />}</WithInventory>;
}

function Networks({ inventory }: { inventory: Inventory }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader title="Networks">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add network
          </Button>
        )}
      </PageHeader>
      <Card withBorder padding={0}>
        <Table.ScrollContainer minWidth={520}>
          <Table verticalSpacing="sm" horizontalSpacing="md">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Kind</Table.Th>
                <Table.Th>Ranges</Table.Th>
                <Table.Th>Devices</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {inventory.networks.map((network) => (
                <Table.Tr key={network.id}>
                  <Table.Td>
                    <Group gap="xs">
                      <Anchor
                        fw={600}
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
                      {warningsOf(inventory, network).length > 0 && (
                        <Warning label="Check addresses" />
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {NETWORK_KIND_LABELS[network.kind]}
                      {network.vlanId !== null && ` · VLAN ${network.vlanId}`}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    {network.ranges.map((range) => (
                      <Text key={range} size="sm" ff="monospace">
                        {range}
                      </Text>
                    ))}
                  </Table.Td>
                  <Table.Td>
                    {
                      inventory.devices.filter((d) =>
                        d.interfaces.some((i) => i.networkId === network.id),
                      ).length
                    }
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
      {adding && <NetworkModal onClose={() => setAdding(false)} />}
    </Stack>
  );
}

export function NetworkPage() {
  const { networkId } = useParams({ strict: false }) as { networkId: string };
  return (
    <WithInventory>
      {(inventory) => {
        const network = inventory.networks.find((n) => n.id === networkId);
        return network ? (
          <Details inventory={inventory} network={network} />
        ) : (
          <Empty>There is no such network.</Empty>
        );
      }}
    </WithInventory>
  );
}

function Details({ inventory, network }: { inventory: Inventory; network: Network }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].networks[":networkId"].$delete({
          param: { workspaceId, networkId: network.id },
        }),
      ),
    () => navigate({ to: "/workspaces/$workspaceId/networks", params: { workspaceId } }),
  );
  const warnings = warningsOf(inventory, network);
  // One row per address; interfaces without one at the end.
  const rows = inventory.devices
    .flatMap((device) =>
      device.interfaces
        .filter((entry) => entry.networkId === network.id)
        .flatMap((entry) =>
          (entry.addresses.length > 0 ? entry.addresses : [null]).map((address) => ({
            key: `${entry.id} ${address?.address ?? ""}`,
            device,
            entry,
            address,
          })),
        ),
    )
    .sort((a, b) =>
      a.address && b.address
        ? compareAddresses(a.address.address, b.address.address)
        : Number(!a.address) - Number(!b.address),
    );

  return (
    <Stack gap="lg">
      <PageHeader title={network.name}>
        {canEdit && network.kind !== "internet" && (
          <>
            <Button size="xs" variant="light" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton what={network.name} deletion={deletion} />
          </>
        )}
      </PageHeader>
      <Group gap="md">
        <Text size="sm" c="dimmed">
          {NETWORK_KIND_LABELS[network.kind]}
          {network.vlanId !== null && ` · VLAN ${network.vlanId}`}
        </Text>
        {network.ranges.map((range) => (
          <Text key={range} size="sm" ff="monospace">
            {range}
          </Text>
        ))}
      </Group>
      {inventory.wifis.some((w) => w.networkId === network.id) && (
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            Wi-Fi
          </Text>
          {inventory.wifis
            .filter((w) => w.networkId === network.id)
            .map((wifi) => (
              <Anchor
                key={wifi.id}
                size="sm"
                renderRoot={(props) => (
                  <Link to="/workspaces/$workspaceId/wifi" params={{ workspaceId }} {...props} />
                )}
              >
                {wifi.ssid}
              </Anchor>
            ))}
        </Group>
      )}
      <AddressMaps inventory={inventory} network={network} />
      {rows.length === 0 ? (
        <Empty>No device is in this network yet.</Empty>
      ) : (
        <Card withBorder padding={0}>
          <Table.ScrollContainer minWidth={520}>
            <Table verticalSpacing="sm" horizontalSpacing="md">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Address</Table.Th>
                  <Table.Th>Device</Table.Th>
                  <Table.Th>Method</Table.Th>
                  <Table.Th>MAC address</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map(({ key, device, entry, address }) => (
                  <Table.Tr key={key}>
                    <Table.Td>
                      <Group gap="xs">
                        <Text size="sm" ff="monospace">
                          {address?.address ?? "–"}
                        </Text>
                        {warnings
                          .filter((w) => w.deviceId === device.id && w.address === address?.address)
                          .map((w) => (
                            <Warning key={w.kind} label={WARNING_LABELS[w.kind]} />
                          ))}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        <Anchor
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
                        {entry.gateway && (
                          <Text size="xs" c="dimmed">
                            Gateway
                          </Text>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td>{address?.method ? METHOD_LABELS[address.method] : "–"}</Table.Td>
                    <Table.Td>
                      <Text size="sm" ff="monospace" c="dimmed">
                        {entry.mac ?? "–"}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      {editing && <NetworkModal network={network} onClose={() => setEditing(false)} />}
    </Stack>
  );
}

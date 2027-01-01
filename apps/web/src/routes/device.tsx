/** A device's page: its interfaces and one section per role (RAT-5, RAT-6). */
import { Anchor, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { ChecksCard } from "../components/checks.tsx";
import {
  CableHardware,
  ConnectionActions,
  ConnectionModal,
  describeConnection,
  EndLink,
} from "../components/connections.tsx";
import { DeviceModal } from "../components/device-form.tsx";
import { DomainsCard } from "../components/domains.tsx";
import { InterfaceModal } from "../components/interface-form.tsx";
import { MetricsCard } from "../components/metrics.tsx";
import { ServiceModal, ServiceTree } from "../components/services.tsx";
import { PauseButton, ThingStatusLine } from "../components/status.tsx";
import { StorageLink, StorageModal, Usage } from "../components/storages.tsx";
import {
  DeleteButton,
  Empty,
  PageHeader,
  RolePills,
  WARNING_LABELS,
  Warning,
  WithInventory,
} from "../components/ui.tsx";
import { WayCard } from "../components/way.tsx";
import {
  type Device,
  hardwareName,
  type Interface,
  type Inventory,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
  warningsOf,
} from "../inventory.ts";
import {
  DEVICE_ROLE_LABELS,
  FORM_LABELS,
  METHOD_LABELS,
  OBJECT_KIND_LABELS,
  objectStateLabel,
} from "../labels.ts";

export function DevicePage() {
  const { deviceId } = useParams({ strict: false }) as { deviceId: string };
  return (
    <WithInventory>
      {(inventory) => {
        const device = inventory.devices.find((d) => d.id === deviceId);
        return device ? (
          // Keyed, so dialogs don't move along to another device.
          <Details key={device.id} inventory={inventory} device={device} />
        ) : (
          <Empty>There is no such device.</Empty>
        );
      }}
    </WithInventory>
  );
}

function Details({ inventory, device }: { inventory: Inventory; device: Device }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const deletion = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].devices[":deviceId"].$delete({
          param: { workspaceId, deviceId: device.id },
        }),
      ),
    () => navigate({ to: "/workspaces/$workspaceId/devices", params: { workspaceId } }),
  );
  const location = inventory.locations.find((l) => l.id === device.locationId);
  const item = inventory.hardware.find((h) => h.id === device.hardwareId);

  return (
    <Stack gap="lg">
      <PageHeader title={device.name}>
        {canEdit && (
          <>
            <PauseButton kind="device" thing={device} />
            <Button size="xs" variant="light" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton
              what={device.name}
              note="Its interfaces and connections go with it. This can't be undone."
              deletion={deletion}
            />
          </>
        )}
      </PageHeader>
      <Group gap="sm">
        <Text size="sm" c="dimmed">
          {FORM_LABELS[device.form]}
          {location && ` · ${location.name}`}
        </Text>
        <RolePills roles={device.roles} />
      </Group>
      <ThingStatusLine id={device.id} />
      <Placement inventory={inventory} device={device} />
      <Sources device={device} />
      <WayCard inventory={inventory} device={device} />

      <Card withBorder padding="lg">
        <Stack gap="md">
          <Group justify="space-between">
            <Title order={3}>Interfaces</Title>
            {canEdit && (
              <Button
                size="xs"
                variant="light"
                leftSection={<IconPlus size={14} />}
                onClick={() => setAdding(true)}
              >
                Add interface
              </Button>
            )}
          </Group>
          {device.interfaces.length === 0 && (
            <Text size="sm" c="dimmed">
              Not in any network yet.
            </Text>
          )}
          {device.interfaces.map((entry) => (
            <InterfaceRow key={entry.id} inventory={inventory} device={device} entry={entry} />
          ))}
        </Stack>
      </Card>

      <ConnectionsCard inventory={inventory} device={device} />

      <DomainsCard inventory={inventory} target={{ deviceId: device.id }} />

      {!(device.roles.length === 1 && device.roles[0] === "client") && (
        <ChecksCard
          target={{ deviceId: device.id, serviceId: null, storageId: null }}
          checks={inventory.checks}
          interfaces={device.interfaces.map((entry) => ({
            ...entry,
            label: [inventory.networks.find((n) => n.id === entry.networkId)?.name, entry.name]
              .filter(Boolean)
              .join(" "),
          }))}
          suggestions={device.interfaces
            .filter((entry) => entry.addresses.length > 0)
            .slice(0, 1)
            .map((entry) => ({
              type: "ping" as const,
              host: { interfaceId: entry.id, use: "address" as const },
            }))}
        />
      )}

      {!(device.roles.length === 1 && device.roles[0] === "client") &&
        (device.roles.includes("server") || device.sources.length > 0) && (
          <MetricsCard deviceId={device.id} />
        )}

      {!device.roles.includes("storage") &&
        inventory.storages.some((s) => s.deviceId === device.id) && (
          <Card withBorder padding="lg">
            <Stack gap="xs">
              <Title order={3}>Storage</Title>
              <StorageSection inventory={inventory} device={device} />
            </Stack>
          </Card>
        )}

      {device.roles.map((role) => (
        <Card key={role} withBorder padding="lg">
          <Stack gap="xs">
            <Title order={3}>{DEVICE_ROLE_LABELS[role]}</Title>
            <RoleSection inventory={inventory} device={device} role={role} />
          </Stack>
        </Card>
      ))}

      {item && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Title order={3}>Hardware</Title>
            <Anchor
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
          </Stack>
        </Card>
      )}
      {device.notes && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Title order={3}>Notes</Title>
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {device.notes}
            </Text>
          </Stack>
        </Card>
      )}
      {editing && (
        <DeviceModal inventory={inventory} device={device} onClose={() => setEditing(false)} />
      )}
      {adding && (
        <InterfaceModal inventory={inventory} device={device} onClose={() => setAdding(false)} />
      )}
    </Stack>
  );
}

const ROLE_TEXT = {
  appliance: "Has a function of its own. Add checks to see whether it works.",
  client: "A device that is only a client is not monitored.",
} as const;

function RoleSection({
  inventory,
  device,
  role,
}: {
  inventory: Inventory;
  device: Device;
  role: Device["roles"][number];
}) {
  if (role === "server") return <ServerSection inventory={inventory} device={device} />;
  if (role === "storage") return <StorageSection inventory={inventory} device={device} />;
  if (role === "switch") {
    const cables = inventory.connections.filter((c) => [c.a.id, c.b.id].includes(device.id));
    return (
      <Text size="sm">
        {cables.length === 1 ? "1 connection" : `${cables.length} connections`}, listed above.
      </Text>
    );
  }
  if (role === "access_point") {
    const broadcast = inventory.wifis.filter((w) => w.accessPointIds.includes(device.id));
    return (
      <Text size="sm">
        {broadcast.length > 0
          ? `Broadcasts ${broadcast.map((w) => w.ssid).join(", ")}.`
          : "Broadcasts no Wi-Fi yet. Add it under Wi-Fi."}
      </Text>
    );
  }
  if (role !== "router" && role !== "internet_gateway") {
    return (
      <Text size="sm" c="dimmed">
        {ROLE_TEXT[role]}
      </Text>
    );
  }
  const networks = inventory.networks.filter((network) =>
    device.interfaces.some((entry) => entry.gateway && entry.networkId === network.id),
  );
  return (
    <Text size="sm">
      {networks.length > 0
        ? `Gateway of ${networks.map((n) => n.name).join(", ")}.`
        : "Not marked as the gateway of a network. Edit an interface to do that."}
    </Text>
  );
}

/** The disks, shares and volumes attached to it. */
function StorageSection({ inventory, device }: { inventory: Inventory; device: Device }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const attached = inventory.storages.filter((s) => s.deviceId === device.id);
  return (
    <Stack gap="xs" align="flex-start">
      {attached.length === 0 && (
        <Text size="sm" c="dimmed">
          No storage documented here yet.
        </Text>
      )}
      {attached.map((storage) => (
        <Group key={storage.id} gap="lg">
          <StorageLink storage={storage} />
          <Usage storage={storage} />
        </Group>
      ))}
      {canEdit && (
        <Button
          size="xs"
          variant="light"
          leftSection={<IconPlus size={14} />}
          onClick={() => setAdding(true)}
        >
          Add storage
        </Button>
      )}
      {adding && (
        <StorageModal
          inventory={inventory}
          initialPlace={`d:${device.id}`}
          onClose={() => setAdding(false)}
        />
      )}
    </Stack>
  );
}

/** What is plugged into it or linked to it, each seen from here. */
function ConnectionsCard({ inventory, device }: { inventory: Inventory; device: Device }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const connections = inventory.connections.filter((c) => [c.a.id, c.b.id].includes(device.id));
  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={3}>Connections</Title>
          {canEdit && (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => setAdding(true)}
            >
              Add connection
            </Button>
          )}
        </Group>
        {connections.length === 0 && (
          <Text size="sm" c="dimmed">
            No cable or wireless link documented.
          </Text>
        )}
        {connections.map((connection) => (
          <Group key={connection.id} justify="space-between" gap="xs">
            <Stack gap={2}>
              <Group gap="xs">
                <EndLink
                  inventory={inventory}
                  end={connection.a.id === device.id ? connection.b : connection.a}
                />
                <Text size="sm" c="dimmed">
                  {describeConnection(connection)}
                </Text>
              </Group>
              <CableHardware inventory={inventory} connection={connection} />
            </Stack>
            <ConnectionActions inventory={inventory} connection={connection} />
          </Group>
        ))}
      </Stack>
      {adding && (
        <ConnectionModal
          inventory={inventory}
          from={{ type: "device", id: device.id }}
          onClose={() => setAdding(false)}
        />
      )}
    </Card>
  );
}

function DeviceAnchor({ device }: { device: Device }) {
  const workspaceId = useWorkspaceId();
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

/** Which sources know the device, what they call it and what they find wrong. */
function Sources({ device }: { device: Device }) {
  if (device.sources.length === 0) return null;
  return (
    <Stack gap={2}>
      {device.sources.map((source) => (
        <Text key={source.objectId} size="sm" c="dimmed">
          {OBJECT_KIND_LABELS[source.kind]} “{source.name}” in {source.sourceName}
          {" · "}
          {source.gone
            ? "Gone"
            : source.state
              ? objectStateLabel(source.kind, source.state)
              : "Known"}
        </Text>
      ))}
      {device.problems.map((problem) => (
        <Text key={problem} size="sm">
          {problem}
        </Text>
      ))}
    </Stack>
  );
}

/** What a device is part of: the cluster it is a node of, or where it runs. */
function Placement({ inventory, device }: { inventory: Inventory; device: Device }) {
  const cluster = inventory.clusters.find(
    (c) => c.id === (device.runsOnClusterId ?? device.nodeOfId),
  );
  const host = inventory.devices.find((d) => d.id === device.runsOnDeviceId);
  const node = inventory.devices.find((d) => d.id === device.currentNodeId);
  if (!cluster && !host) return null;
  return (
    <Group gap="xs">
      <Text size="sm" c="dimmed">
        {device.runsOnClusterId || host ? "Runs on" : "Node of"}
      </Text>
      {cluster && <Text size="sm">{cluster.name}</Text>}
      {host && <DeviceAnchor device={host} />}
      {node && (
        <>
          <Text size="sm" c="dimmed">
            currently on
          </Text>
          <DeviceAnchor device={node} />
        </>
      )}
      {(device.placementFrom ?? device.nodeFrom) && (
        <Text size="xs" c="dimmed">
          from {device.placementFrom ?? device.nodeFrom}
        </Text>
      )}
    </Group>
  );
}

function ServerSection({ inventory, device }: { inventory: Inventory; device: Device }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const guests = inventory.devices.filter((d) => d.runsOnDeviceId === device.id);
  const hasServices = inventory.services.some((s) => s.hostId === device.id);
  return (
    <Stack gap="xs" align="flex-start">
      {guests.length > 0 && (
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            Virtual devices
          </Text>
          {guests.map((guest) => (
            <DeviceAnchor key={guest.id} device={guest} />
          ))}
        </Group>
      )}
      {hasServices ? (
        <ServiceTree inventory={inventory} parentId={device.id} />
      ) : (
        <Text size="sm" c="dimmed">
          No services run here yet.
        </Text>
      )}
      {canEdit && (
        <Button
          size="xs"
          variant="light"
          leftSection={<IconPlus size={14} />}
          onClick={() => setAdding(true)}
        >
          Add service
        </Button>
      )}
      {adding && (
        <ServiceModal
          inventory={inventory}
          initialPlace={`d:${device.id}`}
          onClose={() => setAdding(false)}
        />
      )}
    </Stack>
  );
}

function InterfaceRow({
  inventory,
  device,
  entry,
}: {
  inventory: Inventory;
  device: Device;
  entry: Interface;
}) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const removal = useChange(() =>
    send(
      api.workspaces[":workspaceId"].devices[":deviceId"].interfaces[":interfaceId"].$delete({
        param: { workspaceId, deviceId: device.id, interfaceId: entry.id },
      }),
    ),
  );
  const network = inventory.networks.find((n) => n.id === entry.networkId);
  const wifi = inventory.wifis.find((w) => w.id === entry.wifiId);
  if (!network) return null;
  const warnings = warningsOf(inventory, network).filter((w) => w.deviceId === device.id);
  const label = `interface in ${network.name}`;

  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <Stack gap={4}>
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
          <Text size="sm" c="dimmed">
            {[entry.name, entry.hostname, wifi && `Wi-Fi ${wifi.ssid}`, entry.gateway && "Gateway"]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Group>
        {entry.addresses.map(({ address, method, source, gone }) => (
          <Group key={address} gap="xs">
            <Text size="sm" ff="monospace">
              {address}
            </Text>
            <Text size="xs" c="dimmed">
              {[method && METHOD_LABELS[method], source && `from ${source}`, gone && "gone"]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {warnings
              .filter((w) => w.address === address)
              .map((w) => (
                <Warning key={w.kind} label={WARNING_LABELS[w.kind]} />
              ))}
          </Group>
        ))}
        {entry.mac && (
          <Text size="sm" ff="monospace" c="dimmed">
            {entry.mac}
          </Text>
        )}
      </Stack>
      {canEdit && (
        <Group gap="xs" wrap="nowrap">
          <Button
            size="xs"
            variant="subtle"
            color="gray"
            aria-label={`Edit ${label}`}
            onClick={() => setEditing(true)}
          >
            Edit
          </Button>
          {/* The source would add it again. */}
          {!entry.delivered && <DeleteButton what={label} deletion={removal} />}
        </Group>
      )}
      {editing && (
        <InterfaceModal
          inventory={inventory}
          device={device}
          entry={entry}
          onClose={() => setEditing(false)}
        />
      )}
    </Group>
  );
}

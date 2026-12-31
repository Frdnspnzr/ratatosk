/** Scan the network and turn what was found into devices (RAT-8). */

import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Input,
  Loader,
  MultiSelect,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { inRanges, scanRanges } from "@ratatosk/core";
import { IconRadar2 } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { NetworkModal } from "../components/network-form.tsx";
import { SourceObjects, useSourceObjects } from "../components/source-objects.tsx";
import { Empty, ErrorAlert, FormModal, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatRelative } from "../format.ts";
import {
  type DeviceForm,
  type DeviceRole,
  type Inventory,
  mainLocationId,
  networkFor,
  send,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { DEVICE_ROLE_LABELS, FORM_LABELS, METHOD_LABELS, options } from "../labels.ts";

const discoveryEndpoint = api.workspaces[":workspaceId"].discovery.$get;
type Discovery = InferResponseType<typeof discoveryEndpoint, 200>;
type Host = Discovery["hosts"][number];

export function DiscoveryPage() {
  return <WithInventory>{(inventory) => <Content inventory={inventory} />}</WithInventory>;
}

const busy = (data: Discovery | undefined) =>
  data?.scans.some((s) => s.status === "pending" || s.status === "running") ?? false;

function Content({ inventory }: { inventory: Inventory }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const queryClient = useQueryClient();
  const discovery = useQuery({
    queryKey: ["workspace", workspaceId, "discovery"],
    queryFn: async () => {
      const res = await discoveryEndpoint({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: (query) => (busy(query.state.data) ? 2000 : 15_000),
  });
  const data = discovery.data;
  const scanning = busy(data);
  // A scan that just ended may have found addresses of known devices.
  useEffect(() => {
    if (!scanning) {
      queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId, "inventory"] });
    }
  }, [scanning, workspaceId, queryClient]);

  const start = useChange(() =>
    send(api.workspaces[":workspaceId"].discovery.scans.$post({ param: { workspaceId } })),
  );
  const failed = data?.scans.find((s) => s.status === "failed");
  const lastDone = data?.scans.find((s) => s.status === "done")?.finishedAt;
  const connected = data?.probes.some((p) => p.connected && p.canScan) ?? false;

  return (
    <Stack gap="lg">
      <PageHeader title="Discovery">
        {canEdit && (
          <Button
            leftSection={<IconRadar2 size={16} />}
            loading={start.isPending}
            disabled={scanning || !connected}
            onClick={() => start.mutate(undefined)}
          >
            Scan now
          </Button>
        )}
      </PageHeader>
      {discovery.isError && <ErrorAlert>The results could not be loaded.</ErrorAlert>}
      {start.error && <ErrorAlert>{start.error.message}</ErrorAlert>}
      {data && !connected && (
        <Alert color="warning">
          No probe that can scan is connected. Settings shows the probes and their versions.
        </Alert>
      )}
      {scanning && (
        <Group gap="sm" role="status">
          <Loader size="sm" />
          <Text size="sm">Scanning your network. This takes up to a minute or so.</Text>
        </Group>
      )}
      {failed && !scanning && <ErrorAlert>The last scan failed: {failed.error}</ErrorAlert>}
      {lastDone && !scanning && (
        <Text size="sm" c="dimmed">
          Last scan {formatRelative(lastDone)}
        </Text>
      )}
      {data && !data.scanned && !scanning && (
        <Empty>
          Nothing scanned yet. A scan asks every address in the probe's networks who is there; it
          only runs when you start it.
        </Empty>
      )}
      {data?.scanned && <Results inventory={inventory} hosts={data.hosts} />}
      {data && <Unassigned inventory={inventory} hosts={data.hosts} />}
    </Stack>
  );
}

/** Objects of sources that nobody has assigned; a lease a scan found is in its list already. */
function Unassigned({ inventory, hosts }: { inventory: Inventory; hosts: Host[] }) {
  const objects = useSourceObjects();
  const scanned = new Set(hosts.map((host) => host.mac));
  const open = (objects.data?.objects ?? []).filter(
    (o) =>
      !o.deviceId &&
      !o.clusterId &&
      !o.storageId &&
      !o.serviceId &&
      !o.gone &&
      !(o.kind === "lease" && o.macs.some((mac) => scanned.has(mac))),
  );
  if (open.length === 0) return null;
  return (
    <Stack gap="sm">
      <Title order={3}>From integrations</Title>
      <SourceObjects inventory={inventory} objects={open} onlyUnassigned />
    </Stack>
  );
}

const uncovered = (inventory: Inventory, hosts: readonly Host[]) =>
  hosts
    .flatMap((host) => host.addresses)
    .filter((address) => !networkFor(inventory.networks, address));

function Results({ inventory, hosts }: { inventory: Inventory; hosts: Host[] }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [showIgnored, setShowIgnored] = useState(false);
  const [dialog, setDialog] = useState<"create" | "assign" | "network" | null>(null);

  const shown = hosts.filter((host) => showIgnored || !host.ignored);
  const chosen = shown.filter((host) => selected.has(host.id));
  const unknown = chosen.filter((host) => !host.deviceId);
  const ignoredCount = hosts.filter((host) => host.ignored).length;
  const done = () => {
    setSelected(new Set());
    setDialog(null);
  };

  const ignore = useChange(
    (ignored: boolean) =>
      send(
        api.workspaces[":workspaceId"].discovery.ignore.$post({
          param: { workspaceId },
          json: { hostIds: chosen.map((h) => h.id), ignored },
        }),
      ),
    done,
  );

  const missing = uncovered(inventory, shown);
  // Suggest the range the probe scanned for the first address no network covers.
  const suggested =
    missing[0] &&
    scanRanges([{ name: "", mac: "-", addresses: [`${missing[0]}/24`] }]).find((range) =>
      inRanges(missing[0] as string, [range]),
    );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  return (
    <Stack gap="sm">
      {suggested && canEdit && (
        <Alert color="warning">
          <Group justify="space-between">
            <Text size="sm">
              No network covers {missing[0]}. Devices need one to be created from this list.
            </Text>
            <Button size="xs" variant="light" onClick={() => setDialog("network")}>
              Create network
            </Button>
          </Group>
        </Alert>
      )}
      <Group justify="space-between">
        <Group gap="xs">
          {canEdit && (
            <>
              <Button size="xs" disabled={unknown.length === 0} onClick={() => setDialog("create")}>
                Create devices{unknown.length > 0 && ` (${unknown.length})`}
              </Button>
              <Button
                size="xs"
                variant="light"
                disabled={chosen.length !== 1 || unknown.length !== 1}
                onClick={() => setDialog("assign")}
              >
                Assign to a device
              </Button>
              <Button
                size="xs"
                variant="light"
                color="gray"
                disabled={chosen.length === 0}
                loading={ignore.isPending}
                onClick={() => ignore.mutate(!chosen.every((h) => h.ignored))}
              >
                {chosen.length > 0 && chosen.every((h) => h.ignored) ? "Stop ignoring" : "Ignore"}
              </Button>
            </>
          )}
        </Group>
        <Switch
          label={`Show ignored (${ignoredCount})`}
          checked={showIgnored}
          onChange={(e) => setShowIgnored(e.currentTarget.checked)}
        />
      </Group>
      {ignore.error && <ErrorAlert>{ignore.error.message}</ErrorAlert>}
      <Card withBorder padding={0}>
        <Table.ScrollContainer minWidth={760}>
          <Table verticalSpacing="xs" horizontalSpacing="md">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={40}>
                  <Checkbox
                    aria-label="Select all"
                    checked={shown.length > 0 && chosen.length === shown.length}
                    indeterminate={chosen.length > 0 && chosen.length < shown.length}
                    onChange={() =>
                      setSelected(
                        new Set(chosen.length === shown.length ? [] : shown.map((h) => h.id)),
                      )
                    }
                  />
                </Table.Th>
                <Table.Th>IP address</Table.Th>
                <Table.Th>Hostname</Table.Th>
                <Table.Th>MAC address</Table.Th>
                <Table.Th>Vendor</Table.Th>
                <Table.Th>Device</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((host) => {
                const device = inventory.devices.find((d) => d.id === host.deviceId);
                return (
                  <Table.Tr key={host.id}>
                    <Table.Td>
                      <Checkbox
                        aria-label={`Select ${host.addresses[0]}`}
                        checked={selected.has(host.id)}
                        onChange={() => toggle(host.id)}
                      />
                    </Table.Td>
                    <Table.Td>
                      {host.addresses.map((address) => (
                        <Text key={address} size="sm" ff="monospace">
                          {address}
                        </Text>
                      ))}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{host.hostname || "–"}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs" wrap="nowrap">
                        <Text size="sm" ff="monospace" c="dimmed">
                          {host.mac}
                        </Text>
                        {host.privateMac && (
                          <Badge variant="outline" color="gray" tt="none" fw={500}>
                            Private
                          </Badge>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{host.vendor ?? "–"}</Text>
                    </Table.Td>
                    <Table.Td>
                      {device ? (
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
                      ) : host.ignored ? (
                        <Text size="sm" c="dimmed">
                          Ignored
                        </Text>
                      ) : (
                        <Badge variant="light" tt="none">
                          New
                        </Badge>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
      {dialog === "network" && (
        <NetworkModal initialRange={suggested} onClose={() => setDialog(null)} />
      )}
      {dialog === "create" && (
        <CreateModal
          inventory={inventory}
          hosts={unknown}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === "assign" && unknown[0] && (
        <AssignModal
          inventory={inventory}
          host={unknown[0]}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </Stack>
  );
}

const suggestedName = (host: Host) => host.hostname.split(".")[0] ?? "";

function MethodInput({
  value,
  onChange,
}: {
  value: "static" | "dhcp";
  onChange: (value: "static" | "dhcp") => void;
}) {
  return (
    <Input.Wrapper label="Addresses are">
      <SegmentedControl
        fullWidth
        data={options(METHOD_LABELS)}
        value={value}
        onChange={(v) => onChange(v as "static" | "dhcp")}
      />
    </Input.Wrapper>
  );
}

function CreateModal({
  inventory,
  hosts,
  onClose,
  onDone,
}: {
  inventory: Inventory;
  hosts: Host[];
  onClose: () => void;
  onDone: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [locationId, setLocationId] = useState(() => mainLocationId(inventory));
  const [method, setMethod] = useState<"static" | "dhcp">("dhcp");
  const [rows, setRows] = useState(() =>
    hosts.map((host) => ({
      hostId: host.id,
      label: [host.addresses[0], host.vendor].filter(Boolean).join(" · "),
      name: suggestedName(host),
      form: "physical" as DeviceForm,
      roles: [] as DeviceRole[],
    })),
  );
  const change = (hostId: string, value: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((row) => (row.hostId === hostId ? { ...row, ...value } : row)));
  const create = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].discovery.devices.$post({
          param: { workspaceId },
          json: {
            locationId,
            method,
            hosts: rows.map(({ label: _, ...row }) => row),
          },
        }),
      ),
    onDone,
  );
  return (
    <FormModal
      title={rows.length === 1 ? "Create a device" : `Create ${rows.length} devices`}
      onClose={onClose}
      onSubmit={() => create.mutate(undefined)}
      saving={create}
      submitLabel="Create"
      size="xl"
    >
      <Group grow>
        <Select
          label="Location"
          clearable
          data={inventory.locations.map((l) => ({ value: l.id, label: l.name }))}
          value={locationId}
          onChange={setLocationId}
        />
        <MethodInput value={method} onChange={setMethod} />
      </Group>
      {rows.map((row) => (
        <Input.Wrapper key={row.hostId} label={row.label}>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
            <TextInput
              aria-label={`Name of ${row.label}`}
              placeholder="Name"
              required
              value={row.name}
              onChange={(e) => change(row.hostId, { name: e.currentTarget.value })}
            />
            <Select
              aria-label={`Form of ${row.label}`}
              allowDeselect={false}
              data={options(FORM_LABELS)}
              value={row.form}
              onChange={(form) => form && change(row.hostId, { form: form as DeviceForm })}
            />
            <MultiSelect
              aria-label={`Roles of ${row.label}`}
              placeholder={row.roles.length === 0 ? "Roles" : undefined}
              data={options(DEVICE_ROLE_LABELS)}
              value={row.roles}
              onChange={(roles) => change(row.hostId, { roles: roles as DeviceRole[] })}
            />
          </SimpleGrid>
        </Input.Wrapper>
      ))}
    </FormModal>
  );
}

function AssignModal({
  inventory,
  host,
  onClose,
  onDone,
}: {
  inventory: Inventory;
  host: Host;
  onClose: () => void;
  onDone: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [method, setMethod] = useState<"static" | "dhcp">("dhcp");
  const assign = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].discovery.hosts[":hostId"].assign.$post({
          param: { workspaceId, hostId: host.id },
          json: { deviceId: deviceId ?? "", method },
        }),
      ),
    onDone,
  );
  return (
    <FormModal
      title={`Assign ${host.addresses[0]} to a device`}
      onClose={onClose}
      onSubmit={() => assign.mutate(undefined)}
      saving={assign}
      submitLabel="Assign"
    >
      <Select
        label="Device"
        required
        searchable
        data={inventory.devices.map((d) => ({ value: d.id, label: d.name }))}
        value={deviceId}
        onChange={setDeviceId}
      />
      <MethodInput value={method} onChange={setMethod} />
    </FormModal>
  );
}

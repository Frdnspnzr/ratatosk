import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Input,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { canBeGateway } from "@ratatosk/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import {
  type Device,
  type Interface,
  type Inventory,
  send,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { METHOD_LABELS, options } from "../labels.ts";
import { FormModal } from "./ui.tsx";

export function InterfaceModal({
  inventory,
  device,
  entry,
  onClose,
}: {
  inventory: Inventory;
  device: Device;
  entry?: Interface;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [networkId, setNetworkId] = useState(
    entry?.networkId ?? inventory.networks.find((n) => n.kind !== "internet")?.id ?? null,
  );
  const [name, setName] = useState(entry?.name ?? "");
  const [wifiId, setWifiId] = useState(entry?.wifiId ?? null);
  const [mac, setMac] = useState(entry?.mac ?? "");
  const [hostname, setHostname] = useState(entry?.hostname ?? "");
  const [gateway, setGateway] = useState(entry?.gateway ?? false);
  // The key keeps the inputs of a row together when one above it is removed.
  const [addresses, setAddresses] = useState(
    // What only a source says isn't entered here, and so isn't saved either.
    (
      entry?.addresses.flatMap(({ address, method, delivered }) =>
        method && !delivered ? { address, method } : [],
      ) ?? [{ address: "", method: "static" as const }]
    ).map((a) => ({ ...a, key: crypto.randomUUID() })),
  );
  const said = entry?.addresses.filter((a) => a.delivered) ?? [];
  const delivered = entry?.delivered;
  const network = inventory.networks.find((n) => n.id === networkId);
  const wifis = inventory.wifis.filter((w) => w.networkId === networkId);

  const save = useChange(async () => {
    const json = {
      networkId: networkId ?? "",
      // One of another network went with the change of network.
      wifiId: wifis.some((w) => w.id === wifiId) ? wifiId : null,
      name,
      mac: mac.trim() || null,
      hostname,
      gateway: gateway && network?.kind !== "internet" && canBeGateway(device.roles),
      addresses: addresses
        .filter((a) => a.address.trim() !== "")
        .map(({ address, method }) => ({ address, method })),
    };
    const interfaces = api.workspaces[":workspaceId"].devices[":deviceId"].interfaces;
    return send(
      entry
        ? interfaces[":interfaceId"].$put({
            param: { workspaceId, deviceId: device.id, interfaceId: entry.id },
            json,
          })
        : interfaces.$post({ param: { workspaceId, deviceId: device.id }, json }),
    );
  }, onClose);

  const change = (key: string, value: Partial<(typeof addresses)[number]>) =>
    setAddresses(addresses.map((a) => (a.key === key ? { ...a, ...value } : a)));

  return (
    <FormModal
      title={entry ? "Edit interface" : `Add ${device.name} to a network`}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <Select
        label="Network"
        description={delivered?.by === "network" && `Comes from ${delivered.source}.`}
        disabled={delivered?.by === "network"}
        required
        allowDeselect={false}
        data={inventory.networks.map((n) => ({ value: n.id, label: n.name }))}
        value={networkId}
        onChange={setNetworkId}
      />
      {wifis.length > 0 && (
        <Select
          label="Joins Wi-Fi"
          placeholder="None: wired or virtual"
          clearable
          data={wifis.map((w) => ({ value: w.id, label: w.ssid }))}
          value={wifiId}
          onChange={setWifiId}
        />
      )}
      <Group grow>
        <TextInput
          label="Interface name"
          placeholder="eth0"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <TextInput
          label="MAC address"
          disabled={delivered?.by === "mac"}
          value={mac}
          onChange={(e) => setMac(e.currentTarget.value)}
        />
      </Group>
      <TextInput
        label="Hostname"
        value={hostname}
        onChange={(e) => setHostname(e.currentTarget.value)}
      />
      <Input.Wrapper
        label="Addresses"
        description="IPv4 or IPv6, or a whole IPv6 range like 2001:db8:1::/64"
      >
        <Stack gap="xs" mt={4}>
          {said.map(({ address, source, gone }) => (
            <Group key={address} gap="xs">
              <Text size="sm" ff="monospace">
                {address}
              </Text>
              <Text size="xs" c="dimmed">
                from {source}
                {gone && " · gone"}
              </Text>
            </Group>
          ))}
          {addresses.map((row, index) => (
            <Group key={row.key} gap="xs" wrap="nowrap">
              <TextInput
                flex={1}
                aria-label={`Address ${index + 1}`}
                value={row.address}
                onChange={(e) => change(row.key, { address: e.currentTarget.value })}
              />
              <Select
                w={100}
                aria-label={`Method of address ${index + 1}`}
                allowDeselect={false}
                data={options(METHOD_LABELS)}
                value={row.method}
                onChange={(method) => method && change(row.key, { method: method as "static" })}
              />
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Remove address ${index + 1}`}
                onClick={() => setAddresses(addresses.filter((a) => a.key !== row.key))}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconPlus size={14} />}
            style={{ alignSelf: "flex-start" }}
            onClick={() =>
              setAddresses([
                ...addresses,
                { address: "", method: "static", key: crypto.randomUUID() },
              ])
            }
          >
            Add address
          </Button>
        </Stack>
      </Input.Wrapper>
      {canBeGateway(device.roles) && network?.kind !== "internet" && (
        <Checkbox
          label="Gateway of this network"
          checked={gateway}
          onChange={(e) => setGateway(e.currentTarget.checked)}
        />
      )}
    </FormModal>
  );
}

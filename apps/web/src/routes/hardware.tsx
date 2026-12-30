/** The hardware inventory (RTK-7). */

import { Anchor, Badge, Button, Card, Group, Stack, Table, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { api } from "../api.ts";
import { describeConnection, endName } from "../components/connections.tsx";
import { HardwareFields, hardwareBody, hardwareDraft } from "../components/hardware-fields.tsx";
import { StorageLink } from "../components/storages.tsx";
import { DeleteButton, Empty, FormModal, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatCalendarDate, formatMoney } from "../format.ts";
import {
  type Hardware,
  hardwareName,
  type Inventory,
  send,
  unitsInUse,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { CONDITION_LABELS } from "../labels.ts";

function HardwareModal({
  inventory,
  item,
  onClose,
}: {
  inventory: Inventory;
  item?: Hardware;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [draft, setDraft] = useState(() => hardwareDraft(item));
  const save = useChange(async () => {
    const json = hardwareBody(draft);
    const hardware = api.workspaces[":workspaceId"].hardware;
    return send(
      item
        ? hardware[":hardwareId"].$put({ param: { workspaceId, hardwareId: item.id }, json })
        : hardware.$post({ param: { workspaceId }, json }),
    );
  }, onClose);
  return (
    <FormModal
      title={item ? `Edit ${hardwareName(item)}` : "Add hardware"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      <HardwareFields value={draft} onChange={setDraft} locations={inventory.locations} />
    </FormModal>
  );
}

const price = (item: Hardware) =>
  item.priceMinor !== null && item.currency ? formatMoney(item.priceMinor, item.currency) : "–";

/** "2 of 5 in use" for several units, otherwise the condition. */
const state = (inventory: Inventory, item: Hardware) =>
  item.quantity > 1
    ? `${unitsInUse(inventory, item.id)} of ${item.quantity} in use`
    : CONDITION_LABELS[item.condition];

export function HardwarePage() {
  return <WithInventory>{(inventory) => <List inventory={inventory} />}</WithInventory>;
}

function List({ inventory }: { inventory: Inventory }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const groups = [...inventory.locations, { id: null, name: "No location" }]
    .map((location) => ({
      ...location,
      items: inventory.hardware.filter((item) => item.locationId === location.id),
    }))
    .filter((group) => group.items.length > 0);
  return (
    <Stack gap="lg">
      <PageHeader title="Hardware">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add hardware
          </Button>
        )}
      </PageHeader>
      {groups.length === 0 ? (
        <Empty>Nothing bought yet. Add what you want to keep track of, cables included.</Empty>
      ) : (
        <Card withBorder padding={0}>
          <Table.ScrollContainer minWidth={620}>
            <Table verticalSpacing="sm" horizontalSpacing="md">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>What</Table.Th>
                  <Table.Th>Category</Table.Th>
                  <Table.Th>State</Table.Th>
                  <Table.Th>Price</Table.Th>
                  <Table.Th>Warranty ends</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {groups.map((group) => (
                  <Fragment key={group.id ?? "none"}>
                    <Table.Tr bg="dark.5">
                      <Table.Th colSpan={5} scope="colgroup">
                        {group.name}
                      </Table.Th>
                    </Table.Tr>
                    {group.items.map((item) => (
                      <Table.Tr key={item.id}>
                        <Table.Td>
                          <Anchor
                            fw={600}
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
                        </Table.Td>
                        <Table.Td>{item.category}</Table.Td>
                        <Table.Td>{state(inventory, item)}</Table.Td>
                        <Table.Td>{price(item)}</Table.Td>
                        <Table.Td>
                          <Warranty date={item.warrantyEnd} />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Fragment>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      {adding && <HardwareModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function Warranty({ date }: { date: string | null }) {
  if (!date) return "–";
  // Calendar dates compare as strings.
  const over = date < new Date().toISOString().slice(0, 10);
  return (
    <Group gap="xs" wrap="nowrap">
      <Text size="sm">{formatCalendarDate(date)}</Text>
      {over && (
        <Badge color="gray" variant="outline" tt="none" fw={500}>
          Over
        </Badge>
      )}
    </Group>
  );
}

export function HardwareItemPage() {
  const { hardwareId } = useParams({ strict: false }) as { hardwareId: string };
  return (
    <WithInventory>
      {(inventory) => {
        const item = inventory.hardware.find((h) => h.id === hardwareId);
        return item ? (
          <Details inventory={inventory} item={item} />
        ) : (
          <Empty>There is no such hardware.</Empty>
        );
      }}
    </WithInventory>
  );
}

function Details({ inventory, item }: { inventory: Inventory; item: Hardware }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].hardware[":hardwareId"].$delete({
          param: { workspaceId, hardwareId: item.id },
        }),
      ),
    () => navigate({ to: "/workspaces/$workspaceId/hardware", params: { workspaceId } }),
  );
  const devices = inventory.devices.filter((d) => d.hardwareId === item.id);
  const cables = inventory.connections.filter((c) => c.hardwareId === item.id);
  const storages = inventory.storages.filter((s) => s.hardwareId === item.id);
  const facts: [string, string][] = [
    ["Category", item.category],
    ["Manufacturer", item.manufacturer],
    ["Model", item.model],
    ["Serial number", item.serialNumber],
    ["Purchased", item.purchaseDate ? formatCalendarDate(item.purchaseDate) : ""],
    ["Price", item.priceMinor === null ? "" : price(item)],
    ["Seller", item.seller],
    ["Warranty ends", item.warrantyEnd ? formatCalendarDate(item.warrantyEnd) : ""],
    ["Location", inventory.locations.find((l) => l.id === item.locationId)?.name ?? ""],
    ["Condition", CONDITION_LABELS[item.condition]],
    ["Quantity", item.quantity > 1 ? state(inventory, item) : "1"],
    ["Notes", item.notes],
  ];
  return (
    <Stack gap="lg">
      <PageHeader title={hardwareName(item)}>
        {canEdit && (
          <>
            <Button size="xs" variant="light" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton
              what={hardwareName(item)}
              note="What is linked to it stays, without the link. This can't be undone."
              deletion={deletion}
            />
          </>
        )}
      </PageHeader>
      <Card withBorder padding="lg">
        <Table withRowBorders={false}>
          <Table.Tbody>
            {facts
              .filter(([, value]) => value !== "")
              .map(([label, value]) => (
                <Table.Tr key={label}>
                  <Table.Th w={160} c="dimmed" fw={500}>
                    {label}
                  </Table.Th>
                  <Table.Td style={{ whiteSpace: "pre-wrap" }}>{value}</Table.Td>
                </Table.Tr>
              ))}
          </Table.Tbody>
        </Table>
      </Card>
      {devices.length > 0 && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Text fw={600}>Devices</Text>
            {devices.map((device) => (
              <Anchor
                key={device.id}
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
          </Stack>
        </Card>
      )}
      {storages.length > 0 && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Text fw={600}>Storage</Text>
            {storages.map((storage) => (
              <StorageLink key={storage.id} storage={storage} />
            ))}
          </Stack>
        </Card>
      )}
      {cables.length > 0 && (
        <Card withBorder padding="lg">
          <Stack gap="xs">
            <Text fw={600}>Cables</Text>
            {cables.map((cable) => (
              <Anchor
                key={cable.id}
                renderRoot={(props) => (
                  <Link
                    to="/workspaces/$workspaceId/connections"
                    params={{ workspaceId }}
                    {...props}
                  />
                )}
              >
                {endName(inventory, cable.a)} to {endName(inventory, cable.b)} (
                {describeConnection(cable)})
              </Anchor>
            ))}
          </Stack>
        </Card>
      )}
      {editing && (
        <HardwareModal inventory={inventory} item={item} onClose={() => setEditing(false)} />
      )}
    </Stack>
  );
}

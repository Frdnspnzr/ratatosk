/** Connections and connection points: their dialogs and how they are written (RAT-19). */
import {
  Anchor,
  Button,
  Group,
  NumberInput,
  Select,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import type { ConnectionEnd, ConnectionKind, ConnectionPointKind } from "@ratatosk/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { formatLength } from "../format.ts";
import {
  type Connection,
  type ConnectionPoint,
  hardwareName,
  type Inventory,
  mainLocationId,
  send,
  unitsInUse,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { CONNECTION_KIND_LABELS, options, POINT_KIND_LABELS } from "../labels.ts";
import { DeleteButton, FormModal } from "./ui.tsx";

export const endName = (inventory: Inventory, end: ConnectionEnd) =>
  (end.type === "device" ? inventory.devices : inventory.connectionPoints).find(
    (thing) => thing.id === end.id,
  )?.name ?? "?";

/** A device leads to its page, a connection point to the list of connections. */
export function EndLink({ inventory, end }: { inventory: Inventory; end: ConnectionEnd }) {
  const workspaceId = useWorkspaceId();
  return (
    <Anchor
      size="sm"
      renderRoot={(props) =>
        end.type === "device" ? (
          <Link
            to="/workspaces/$workspaceId/devices/$deviceId"
            params={{ workspaceId, deviceId: end.id }}
            {...props}
          />
        ) : (
          <Link to="/workspaces/$workspaceId/connections" params={{ workspaceId }} {...props} />
        )
      }
    >
      {endName(inventory, end)}
    </Anchor>
  );
}

/** "Cable · Cat 6 · 2 m · blue · patch 4". */
export const describeConnection = (connection: Connection) =>
  [
    CONNECTION_KIND_LABELS[connection.kind],
    connection.cableType,
    connection.lengthCm === null ? "" : formatLength(connection.lengthCm),
    connection.color,
    connection.label,
  ]
    .filter(Boolean)
    .join(" · ");

export function CableHardware({
  inventory,
  connection,
}: {
  inventory: Inventory;
  connection: Connection;
}) {
  const workspaceId = useWorkspaceId();
  const item = inventory.hardware.find((h) => h.id === connection.hardwareId);
  if (!item) return null;
  return (
    <Group gap={4}>
      <Text size="xs" c="dimmed">
        Hardware
      </Text>
      <Anchor
        size="xs"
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
    </Group>
  );
}

/** Edit and delete, wherever a connection is listed. */
export function ConnectionActions({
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
  if (!canEdit) return null;
  const what = `connection from ${endName(inventory, connection.a)} to ${endName(inventory, connection.b)}`;
  return (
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
      {editing && (
        <ConnectionModal
          inventory={inventory}
          connection={connection}
          onClose={() => setEditing(false)}
        />
      )}
    </Group>
  );
}

const endValue = (end: ConnectionEnd | undefined) => (end ? `${end.type}:${end.id}` : null);
const parseEnd = (value: string | null): ConnectionEnd => {
  const [type, id = ""] = (value ?? "").split(":");
  return { type: type === "point" ? "point" : "device", id };
};

export function ConnectionModal({
  inventory,
  connection,
  from,
  onClose,
}: {
  inventory: Inventory;
  connection?: Connection;
  /** Preselected first end of a new one. */
  from?: ConnectionEnd;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [kind, setKind] = useState<ConnectionKind>(connection?.kind ?? "cable");
  const [a, setA] = useState(endValue(connection?.a ?? from));
  const [b, setB] = useState(endValue(connection?.b));
  const [label, setLabel] = useState(connection?.label ?? "");
  const [cableType, setCableType] = useState(connection?.cableType ?? "");
  const [meters, setMeters] = useState<number | string>(
    connection?.lengthCm ? connection.lengthCm / 100 : "",
  );
  const [color, setColor] = useState(connection?.color ?? "");
  const [hardwareId, setHardwareId] = useState(connection?.hardwareId ?? null);

  const save = useChange(async () => {
    const json = {
      kind,
      a: parseEnd(a),
      b: parseEnd(b),
      label,
      cableType,
      lengthCm: meters === "" ? null : Math.round(Number(meters) * 100),
      color,
      hardwareId,
    };
    const connections = api.workspaces[":workspaceId"].connections;
    return send(
      connection
        ? connections[":connectionId"].$put({
            param: { workspaceId, connectionId: connection.id },
            json,
          })
        : connections.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  // Wireless links can't end at something passive.
  const points = inventory.connectionPoints.filter(
    (point) => kind === "cable" || point.kind === "provider_line",
  );
  const ends = [
    {
      group: "Devices",
      items: inventory.devices.map((d) => ({ value: `device:${d.id}`, label: d.name })),
    },
    {
      group: "Connection points",
      items: points.map((p) => ({ value: `point:${p.id}`, label: p.name })),
    },
  ].filter((group) => group.items.length > 0);
  const hardware = inventory.hardware.filter(
    (item) => item.id === connection?.hardwareId || unitsInUse(inventory, item.id) < item.quantity,
  );

  return (
    <FormModal
      title={connection ? "Edit connection" : "Add a connection"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <Select
        label="Kind"
        allowDeselect={false}
        data={options(CONNECTION_KIND_LABELS)}
        value={kind}
        onChange={(value) => value && setKind(value as ConnectionKind)}
      />
      <Select label="From" required searchable data={ends} value={a} onChange={setA} />
      <Select label="To" required searchable data={ends} value={b} onChange={setB} />
      <TextInput label="Label" value={label} onChange={(e) => setLabel(e.currentTarget.value)} />
      {kind === "cable" && (
        <>
          <Group grow>
            <TextInput
              label="Cable type"
              placeholder="Cat 6"
              value={cableType}
              onChange={(e) => setCableType(e.currentTarget.value)}
            />
            <NumberInput
              label="Length in metres"
              min={0.01}
              decimalScale={2}
              value={meters}
              onChange={setMeters}
            />
          </Group>
          <TextInput
            label="Color"
            value={color}
            onChange={(e) => setColor(e.currentTarget.value)}
          />
          <Select
            label="Hardware"
            placeholder="Not linked"
            clearable
            searchable
            data={hardware.map((item) => ({ value: item.id, label: hardwareName(item) }))}
            value={hardwareId}
            onChange={setHardwareId}
          />
        </>
      )}
    </FormModal>
  );
}

export function ConnectionPointModal({
  inventory,
  point,
  onClose,
}: {
  inventory: Inventory;
  point?: ConnectionPoint;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(point?.name ?? "");
  const [kind, setKind] = useState<ConnectionPointKind>(point?.kind ?? "wall_socket");
  const [locationId, setLocationId] = useState(
    point ? point.locationId : mainLocationId(inventory),
  );
  const [notes, setNotes] = useState(point?.notes ?? "");

  const save = useChange(async () => {
    const json = { name, kind, locationId, notes };
    const points = api.workspaces[":workspaceId"]["connection-points"];
    return send(
      point
        ? points[":pointId"].$put({ param: { workspaceId, pointId: point.id }, json })
        : points.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={point ? `Edit ${point.name}` : "Add a connection point"}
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
      <Select
        label="Kind"
        description="A way passes from any cable of a socket or panel to any other: add one per outlet where that matters."
        allowDeselect={false}
        data={options(POINT_KIND_LABELS)}
        value={kind}
        onChange={(value) => value && setKind(value as ConnectionPointKind)}
      />
      <Select
        label="Location"
        clearable
        data={inventory.locations.map((l) => ({ value: l.id, label: l.name }))}
        value={locationId}
        onChange={setLocationId}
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

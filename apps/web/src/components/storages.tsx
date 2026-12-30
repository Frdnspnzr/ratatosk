/** Storage as shown in lists and on pages, and its form (RTK-23). */
import {
  Anchor,
  Group,
  MultiSelect,
  NumberInput,
  Progress,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { DEFAULT_STORAGE_WARN_PERCENT, STORAGE_KINDS, usedPercent } from "@ratatosk/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { formatBytes, formatPercent } from "../format.ts";
import {
  hardwareName,
  type Inventory,
  type Storage,
  send,
  serviceLabel,
  unitsInUse,
  useChange,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";
import { STORAGE_KIND_LABELS } from "../labels.ts";
import { StatusMark } from "./status.tsx";
import { FormModal } from "./ui.tsx";

export function StorageLink({ storage }: { storage: Storage }) {
  const workspaceId = useWorkspaceId();
  const status = useStatus().data?.things[storage.id]?.status;
  return (
    <Group gap={6} wrap="nowrap">
      {status && <StatusMark status={status} label />}
      <Anchor
        size="sm"
        renderRoot={(props) => (
          <Link
            to="/workspaces/$workspaceId/storage/$storageId"
            params={{ workspaceId, storageId: storage.id }}
            {...props}
          />
        )}
      >
        {storage.name}
      </Anchor>
    </Group>
  );
}

/** What a source says goes before what was entered. */
export const capacityOf = (storage: Storage) =>
  storage.delivered?.capacityBytes ?? storage.capacityBytes;

/** How full it is, as far as anybody says: never shown as empty when unknown. */
export function Usage({ storage }: { storage: Storage }) {
  const capacity = capacityOf(storage);
  const used = storage.delivered?.usedBytes ?? null;
  if (used === null) {
    return <Text size="sm">{capacity ? formatBytes(capacity) : "–"}</Text>;
  }
  if (!capacity) return <Text size="sm">{formatBytes(used)} used</Text>;
  const percent = usedPercent(used, capacity);
  const full = storage.warnAtPercent !== null && percent >= storage.warnAtPercent;
  return (
    <Stack gap={4} miw={180}>
      <Text size="sm">
        {formatBytes(used)} of {formatBytes(capacity)} · {formatPercent(percent)}
      </Text>
      <Progress
        value={percent}
        color={full ? "warning" : "iris"}
        size="sm"
        aria-label={`Usage of ${storage.name}`}
      />
    </Stack>
  );
}

const UNITS = { GB: 1024 ** 3, TB: 1024 ** 4 } as const;
type Unit = keyof typeof UNITS;

/** An amount of bytes entered in GB or TB; what isn't touched is kept to the byte. */
function useSize(bytes: number | null) {
  const initialUnit: Unit = bytes !== null && bytes >= UNITS.TB ? "TB" : "GB";
  const [unit, setUnit] = useState<Unit>(initialUnit);
  const initial = bytes === null ? "" : Math.round((bytes / UNITS[initialUnit]) * 100) / 100;
  const [value, setValue] = useState<number | string>(initial);
  const untouched = value === initial && unit === initialUnit;
  return {
    value,
    setValue,
    unit,
    setUnit,
    bytes: untouched ? bytes : value === "" ? null : Math.round(Number(value) * UNITS[unit]),
  };
}

function SizeInput({
  label,
  description,
  size,
}: {
  label: string;
  description?: string;
  size: ReturnType<typeof useSize>;
}) {
  return (
    <Group gap="xs" align="flex-end" wrap="nowrap">
      <NumberInput
        flex={1}
        label={label}
        description={description}
        min={0.01}
        decimalScale={2}
        value={size.value}
        onChange={size.setValue}
      />
      <Select
        w={90}
        aria-label={`Unit of ${label}`}
        allowDeselect={false}
        data={Object.keys(UNITS)}
        value={size.unit}
        onChange={(unit) => unit && size.setUnit(unit as Unit)}
      />
    </Group>
  );
}

export function StorageModal({
  inventory,
  storage,
  initialPlace = null,
  onClose,
}: {
  inventory: Inventory;
  storage?: Storage;
  /** "d:<device>" or "c:<cluster>". */
  initialPlace?: string | null;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(storage?.name ?? "");
  const [kind, setKind] = useState<Storage["kind"]>(storage?.kind ?? "disk");
  const [place, setPlace] = useState(
    storage?.deviceId
      ? `d:${storage.deviceId}`
      : storage?.clusterId
        ? `c:${storage.clusterId}`
        : initialPlace,
  );
  const [locationId, setLocationId] = useState(storage?.locationId ?? null);
  const [hardwareId, setHardwareId] = useState(storage?.hardwareId ?? null);
  const [serviceIds, setServiceIds] = useState(storage?.serviceIds ?? []);
  const capacity = useSize(storage?.capacityBytes ?? null);
  const limit = useSize(storage?.warnAtBytes ?? null);
  const [percent, setPercent] = useState<number | string>(
    storage ? (storage.warnAtPercent ?? "") : DEFAULT_STORAGE_WARN_PERCENT,
  );
  const [notes, setNotes] = useState(storage?.notes ?? "");
  const delivered = storage?.delivered?.capacityBytes ?? null;
  const free = inventory.hardware.filter(
    (h) => h.id === storage?.hardwareId || unitsInUse(inventory, h.id) < h.quantity,
  );

  const save = useChange(async () => {
    const json = {
      name,
      kind,
      deviceId: place?.startsWith("d:") ? place.slice(2) : null,
      clusterId: place?.startsWith("c:") ? place.slice(2) : null,
      locationId: place ? null : locationId,
      hardwareId,
      serviceIds,
      capacityBytes: capacity.bytes,
      warnAtPercent: percent === "" ? null : Number(percent),
      warnAtBytes: limit.bytes,
      notes,
    };
    const storages = api.workspaces[":workspaceId"].storages;
    return send(
      storage
        ? storages[":storageId"].$put({ param: { workspaceId, storageId: storage.id }, json })
        : storages.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={storage ? `Edit ${storage.name}` : "Add storage"}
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
        label="Type"
        allowDeselect={false}
        data={STORAGE_KINDS.map((value) => ({ value, label: STORAGE_KIND_LABELS[value] }))}
        value={kind}
        onChange={(value) => value && setKind(value as Storage["kind"])}
      />
      <Select
        label="Attached to"
        description={
          storage?.attachmentFrom
            ? `From ${storage.attachmentFrom}`
            : "Empty: it stands alone at a provider"
        }
        disabled={Boolean(storage?.attachmentFrom)}
        clearable
        searchable
        data={[
          {
            group: "Devices",
            items: inventory.devices.map((d) => ({ value: `d:${d.id}`, label: d.name })),
          },
          {
            group: "Clusters",
            items: inventory.clusters.map((c) => ({ value: `c:${c.id}`, label: c.name })),
          },
        ]}
        value={place}
        onChange={setPlace}
      />
      {!place && (
        <Select
          label="Location"
          clearable
          data={inventory.locations.map((l) => ({ value: l.id, label: l.name }))}
          value={locationId}
          onChange={setLocationId}
        />
      )}
      <MultiSelect
        label="Used by"
        searchable
        data={inventory.services.map((s) => ({ value: s.id, label: serviceLabel(inventory, s) }))}
        value={serviceIds}
        onChange={setServiceIds}
      />
      {delivered === null ? (
        <SizeInput label="Capacity" description="Optional" size={capacity} />
      ) : (
        <Text size="sm" c="dimmed">
          Capacity: {formatBytes(delivered)}, from {storage?.delivered?.sourceName}
        </Text>
      )}
      {delivered !== null || capacity.bytes !== null ? (
        <NumberInput
          label="Warning from (%)"
          description="Empty: never"
          min={1}
          max={100}
          allowDecimal={false}
          value={percent}
          onChange={setPercent}
        />
      ) : (
        <SizeInput label="Warning from" description="Used space. Empty: never" size={limit} />
      )}
      {free.length > 0 && (
        <Select
          label="Hardware"
          clearable
          searchable
          data={free.map((h) => ({ value: h.id, label: hardwareName(h) }))}
          value={hardwareId}
          onChange={setHardwareId}
        />
      )}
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

import {
  Input,
  MultiSelect,
  SegmentedControl,
  Select,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { api } from "../api.ts";
import {
  type Device,
  type DeviceForm,
  type DeviceRole,
  hardwareName,
  type Inventory,
  mainLocationId,
  send,
  unitsInUse,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { DEVICE_ROLE_LABELS, FORM_LABELS, options } from "../labels.ts";
import { HardwareFields, hardwareBody, hardwareDraft } from "./hardware-fields.tsx";
import { FormModal } from "./ui.tsx";

type HardwareChoice = "none" | "existing" | "new";

export function DeviceModal({
  inventory,
  device,
  onClose,
}: {
  inventory: Inventory;
  /** Edited; without it a new one is created. */
  device?: Device;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(device?.name ?? "");
  const [form, setForm] = useState<DeviceForm>(device?.form ?? "physical");
  const [roles, setRoles] = useState<DeviceRole[]>(device?.roles ?? []);
  const [locationId, setLocationId] = useState(
    device ? device.locationId : mainLocationId(inventory),
  );
  const [notes, setNotes] = useState(device?.notes ?? "");
  // One select for both kinds of place: "d:<server>" or "c:<cluster>".
  const [runsOn, setRunsOn] = useState(
    device?.runsOnDeviceId
      ? `d:${device.runsOnDeviceId}`
      : device?.runsOnClusterId
        ? `c:${device.runsOnClusterId}`
        : null,
  );
  const [currentNodeId, setCurrentNodeId] = useState(device?.currentNodeId ?? null);
  const clusterId = runsOn?.startsWith("c:") ? runsOn.slice(2) : null;
  const nodes = inventory.devices.filter((d) => clusterId && d.nodeOfId === clusterId);
  const [choice, setChoice] = useState<HardwareChoice>(device?.hardwareId ? "existing" : "none");
  const [hardwareId, setHardwareId] = useState(device?.hardwareId ?? null);
  const [bought, setBought] = useState(hardwareDraft());

  const save = useChange(async () => {
    const json = {
      name,
      form,
      roles,
      locationId,
      notes,
      runsOnDeviceId: runsOn?.startsWith("d:") ? runsOn.slice(2) : null,
      runsOnClusterId: clusterId,
      currentNodeId: nodes.some((n) => n.id === currentNodeId) ? currentNodeId : null,
      hardwareId: choice === "existing" ? hardwareId : null,
    };
    if (device) {
      return send(
        api.workspaces[":workspaceId"].devices[":deviceId"].$put({
          param: { workspaceId, deviceId: device.id },
          json,
        }),
      );
    }
    return send(
      api.workspaces[":workspaceId"].devices.$post({
        param: { workspaceId },
        json: {
          ...json,
          ...(choice === "new" && { newHardware: hardwareBody({ ...bought, locationId }) }),
        },
      }),
    );
  }, onClose);

  // Hardware with a unit left, and what the device has now.
  const free = inventory.hardware.filter(
    (item) => item.id === device?.hardwareId || unitsInUse(inventory, item.id) < item.quantity,
  );

  return (
    <FormModal
      title={device ? `Edit ${device.name}` : "Add a device"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Input.Wrapper
        label="Form"
        description={device?.placementFrom && `Where it runs comes from ${device.placementFrom}.`}
      >
        <SegmentedControl
          fullWidth
          disabled={!!device?.placementFrom}
          data={options(FORM_LABELS)}
          value={form}
          onChange={(value) => setForm(value as DeviceForm)}
        />
      </Input.Wrapper>
      {form === "virtual" && (
        <Select
          label="Runs on"
          clearable
          disabled={!!device?.placementFrom}
          data={[
            {
              group: "Clusters",
              items: inventory.clusters.map((c) => ({ value: `c:${c.id}`, label: c.name })),
            },
            {
              group: "Servers",
              items: inventory.devices
                .filter((d) => d.roles.includes("server") && d.id !== device?.id)
                .map((d) => ({ value: `d:${d.id}`, label: d.name })),
            },
          ]}
          value={runsOn}
          onChange={setRunsOn}
        />
      )}
      {form === "virtual" && clusterId && (
        <Select
          label="Current node"
          description="For information, if you know it"
          clearable
          disabled={!!device?.placementFrom}
          data={nodes.map((n) => ({ value: n.id, label: n.name }))}
          value={currentNodeId}
          onChange={setCurrentNodeId}
        />
      )}
      <MultiSelect
        label="Roles"
        data={options(DEVICE_ROLE_LABELS)}
        value={roles}
        onChange={(value) => setRoles(value as DeviceRole[])}
      />
      <Select
        label="Location"
        clearable
        data={inventory.locations.map((l) => ({ value: l.id, label: l.name }))}
        value={locationId}
        onChange={setLocationId}
      />
      <Input.Wrapper label="Hardware">
        <SegmentedControl
          fullWidth
          data={[
            { value: "none", label: "Not linked" },
            { value: "existing", label: "In the inventory" },
            ...(device ? [] : [{ value: "new", label: "New" }]),
          ]}
          value={choice}
          onChange={(value) => setChoice(value as HardwareChoice)}
        />
      </Input.Wrapper>
      {choice === "existing" && (
        <Select
          label="Which"
          required
          searchable
          data={free.map((item) => ({
            value: item.id,
            label: `${hardwareName(item)} (${item.category})`,
          }))}
          value={hardwareId}
          onChange={setHardwareId}
        />
      )}
      {choice === "new" && (
        <>
          <Text size="sm" c="dimmed">
            It is added to the hardware inventory and linked to this device.
          </Text>
          <HardwareFields value={bought} onChange={setBought} locations={inventory.locations} />
        </>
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

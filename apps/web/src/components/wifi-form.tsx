import { MultiSelect, Select, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { api } from "../api.ts";
import { type Inventory, send, useChange, useWorkspaceId, type Wifi } from "../inventory.ts";
import { FormModal } from "./ui.tsx";

export function WifiModal({
  inventory,
  wifi,
  onClose,
}: {
  inventory: Inventory;
  wifi?: Wifi;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const networks = inventory.networks.filter((n) => n.kind !== "internet");
  const [ssid, setSsid] = useState(wifi?.ssid ?? "");
  const [networkId, setNetworkId] = useState(
    wifi?.networkId ?? networks.find((n) => n.kind === "lan")?.id ?? networks[0]?.id ?? null,
  );
  const [accessPointIds, setAccessPointIds] = useState(wifi?.accessPointIds ?? []);
  const [notes, setNotes] = useState(wifi?.notes ?? "");

  const save = useChange(async () => {
    const json = { ssid, networkId: networkId ?? "", accessPointIds, notes };
    const wifis = api.workspaces[":workspaceId"].wifis;
    return send(
      wifi
        ? wifis[":wifiId"].$put({ param: { workspaceId, wifiId: wifi.id }, json })
        : wifis.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={wifi ? `Edit ${wifi.ssid}` : "Add a Wi-Fi"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <TextInput
        label="Name (SSID)"
        required
        maxLength={32}
        data-autofocus
        value={ssid}
        onChange={(e) => setSsid(e.currentTarget.value)}
      />
      <Select
        label="Network"
        required
        allowDeselect={false}
        data={networks.map((n) => ({ value: n.id, label: n.name }))}
        value={networkId}
        onChange={setNetworkId}
      />
      <MultiSelect
        label="Access points"
        description="Devices with the role access point"
        searchable
        data={inventory.devices
          .filter((d) => d.roles.includes("access_point"))
          .map((d) => ({ value: d.id, label: d.name }))}
        value={accessPointIds}
        onChange={setAccessPointIds}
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

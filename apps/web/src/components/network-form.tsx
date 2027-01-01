import { NumberInput, Select, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { api } from "../api.ts";
import { type Network, send, useChange, useWorkspaceId } from "../inventory.ts";
import { NETWORK_KIND_LABELS, options } from "../labels.ts";
import { FormModal } from "./ui.tsx";

type Kind = "lan" | "provider" | "vpn";

export function NetworkModal({
  network,
  initialRange = "",
  onClose,
}: {
  network?: Network;
  initialRange?: string | undefined;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(network?.name ?? "");
  const [kind, setKind] = useState<Kind>((network?.kind as Kind) ?? "lan");
  const [ranges, setRanges] = useState(network?.ranges.join("\n") ?? initialRange);
  const [dhcpRanges, setDhcpRanges] = useState(network?.dhcpRanges.join("\n") ?? "");
  const delivered = network?.dhcp.filter((d) => d.source !== null) ?? [];
  const [vlanId, setVlanId] = useState<number | string>(network?.vlanId ?? "");

  const save = useChange(async () => {
    const json = {
      name,
      kind,
      ranges: ranges.split(/[\s,]+/).filter(Boolean),
      dhcpRanges: dhcpRanges.split(/[\n,]+/).filter((text) => text.trim() !== ""),
      vlanId: vlanId === "" ? null : Number(vlanId),
    };
    const networks = api.workspaces[":workspaceId"].networks;
    return send(
      network
        ? networks[":networkId"].$put({ param: { workspaceId, networkId: network.id }, json })
        : networks.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={network ? `Edit ${network.name}` : "Add a network"}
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
        allowDeselect={false}
        data={options(NETWORK_KIND_LABELS).filter((o) => o.value !== "internet")}
        value={kind}
        onChange={(value) => value && setKind(value as Kind)}
      />
      <Textarea
        label="Address ranges"
        description="One per line, IPv4 or IPv6, like 192.0.2.0/24"
        autosize
        minRows={2}
        value={ranges}
        onChange={(e) => setRanges(e.currentTarget.value)}
      />
      <Textarea
        label="DHCP ranges"
        description={
          delivered.length > 0
            ? `${delivered[0]?.source} says ${delivered.map((d) => d.range).join(", ")}. What you enter here only counts without it.`
            : "What the DHCP server hands out, one per line, like 192.0.2.100-192.0.2.199"
        }
        autosize
        minRows={1}
        value={dhcpRanges}
        onChange={(e) => setDhcpRanges(e.currentTarget.value)}
      />
      <NumberInput
        label="VLAN ID"
        min={1}
        max={4094}
        allowDecimal={false}
        value={vlanId}
        onChange={setVlanId}
      />
    </FormModal>
  );
}

/** Press `/`, type part of a name, address or MAC, land on the page (RAT-9). */

import { Spotlight, spotlight } from "@mantine/spotlight";
import { searchEntries } from "@ratatosk/core";
import {
  IconBox,
  IconCpu,
  IconDatabase,
  IconPlug,
  IconReceipt2,
  IconSearch,
  IconServer2,
  IconTopologyStar3,
  IconWifi,
  IconWorldWww,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { hardwareName, type Inventory, inventoryQuery, serviceLabel } from "./inventory.ts";

const LIMIT = 12;

export const openSearch = () => spotlight.open();

function entries(inventory: Inventory) {
  return [
    ...inventory.devices.map((device) => ({
      id: device.id,
      kind: "device" as const,
      name: device.name,
      terms: device.interfaces.flatMap((i) => [
        ...i.addresses.map((a) => a.address),
        ...(i.mac ? [i.mac] : []),
        i.hostname,
      ]),
    })),
    ...inventory.networks.map((network) => ({
      id: network.id,
      kind: "network" as const,
      name: network.name,
      terms: network.ranges,
    })),
    ...inventory.services.map((service) => ({
      id: service.id,
      kind: "service" as const,
      name: serviceLabel(inventory, service),
      terms: service.urls,
    })),
    ...inventory.domains.map((domain) => ({
      id: domain.id,
      kind: "domain" as const,
      name: domain.name,
      terms: [...domain.addresses, domain.cname],
    })),
    ...inventory.clusters.map((cluster) => ({
      id: cluster.id,
      kind: "cluster" as const,
      name: cluster.name,
      terms: [],
    })),
    ...inventory.wifis.map((wifi) => ({
      id: wifi.id,
      kind: "wifi" as const,
      name: wifi.ssid,
      terms: [],
    })),
    ...inventory.connectionPoints.map((point) => ({
      id: point.id,
      kind: "point" as const,
      name: point.name,
      terms: [],
    })),
    ...inventory.storages.map((storage) => ({
      id: storage.id,
      kind: "storage" as const,
      name: storage.name,
      terms: [],
    })),
    ...inventory.hardware.map((item) => ({
      id: item.id,
      kind: "hardware" as const,
      name: hardwareName(item),
      terms: [item.category, item.serialNumber],
    })),
  ];
}

const KINDS = {
  device: { label: "Device", icon: IconServer2 },
  network: { label: "Network", icon: IconTopologyStar3 },
  hardware: { label: "Hardware", icon: IconReceipt2 },
  service: { label: "Service", icon: IconBox },
  cluster: { label: "Cluster", icon: IconCpu },
  wifi: { label: "Wi-Fi", icon: IconWifi },
  point: { label: "Connection point", icon: IconPlug },
  storage: { label: "Storage", icon: IconDatabase },
  domain: { label: "Domain", icon: IconWorldWww },
} as const;

export function Search({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const inventory = useQuery(inventoryQuery(workspaceId));
  const found = inventory.data ? searchEntries(entries(inventory.data), query).slice(0, LIMIT) : [];

  const open = ({ kind, id }: (typeof found)[number]) => {
    if (kind === "device") {
      navigate({
        to: "/workspaces/$workspaceId/devices/$deviceId",
        params: { workspaceId, deviceId: id },
      });
    } else if (kind === "network") {
      navigate({
        to: "/workspaces/$workspaceId/networks/$networkId",
        params: { workspaceId, networkId: id },
      });
    } else if (kind === "service") {
      navigate({
        to: "/workspaces/$workspaceId/services/$serviceId",
        params: { workspaceId, serviceId: id },
      });
    } else if (kind === "storage") {
      navigate({
        to: "/workspaces/$workspaceId/storage/$storageId",
        params: { workspaceId, storageId: id },
      });
    } else if (kind === "domain") {
      navigate({ to: "/workspaces/$workspaceId/domains", params: { workspaceId } });
    } else if (kind === "wifi") {
      navigate({ to: "/workspaces/$workspaceId/wifi", params: { workspaceId } });
    } else if (kind === "point") {
      navigate({ to: "/workspaces/$workspaceId/connections", params: { workspaceId } });
    } else if (kind === "cluster") {
      navigate({ to: "/workspaces/$workspaceId/clusters", params: { workspaceId } });
    } else {
      navigate({
        to: "/workspaces/$workspaceId/hardware/$hardwareId",
        params: { workspaceId, hardwareId: id },
      });
    }
  };

  return (
    // Where `/` needs Shift (German keyboards), it arrives with it.
    <Spotlight.Root query={query} onQueryChange={setQuery} shortcut={["/", "shift+/"]}>
      <Spotlight.Search
        placeholder="Name, address, MAC address or hostname"
        aria-label="Search"
        leftSection={<IconSearch size={18} />}
      />
      <Spotlight.ActionsList>
        {found.map((entry) => {
          const { label, icon: Icon } = KINDS[entry.kind];
          return (
            <Spotlight.Action
              key={entry.id}
              label={entry.name}
              description={label}
              leftSection={<Icon size={18} stroke={1.5} />}
              onClick={() => open(entry)}
            />
          );
        })}
        {found.length === 0 && <Spotlight.Empty>Nothing found</Spotlight.Empty>}
      </Spotlight.ActionsList>
    </Spotlight.Root>
  );
}

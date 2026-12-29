/**
 * The areas of the app, in the order of the sidebar. An area that isn't built yet has `planned`: it
 * is shown by `PlannedPage`. When it is built, its route goes into `router.tsx` (a fixed path wins
 * over `/$section`) and `planned` is removed.
 */
import {
  IconBox,
  IconCpu,
  IconDatabase,
  IconLayoutDashboard,
  IconMap2,
  IconMapPin,
  IconPlugConnected,
  IconRadar2,
  IconReceipt2,
  IconRoute,
  IconServer2,
  IconSettings,
  IconTopologyStar3,
  IconWifi,
  IconWorldWww,
  type TablerIcon,
} from "@tabler/icons-react";

export interface Section {
  /** Last part of the path below the workspace; empty for its start page. */
  path: string;
  label: string;
  icon: TablerIcon;
  planned?: { text: string; milestone: string };
}

export const DASHBOARD: Section = {
  path: "",
  label: "Dashboard",
  icon: IconLayoutDashboard,
  planned: {
    text: "Everything from the internet down to your services, one row per layer: what is broken, what it affects, and what changed recently.",
    milestone: "0.3",
  },
};

export const SECTION_GROUPS: { label: string; sections: Section[] }[] = [
  {
    label: "Infrastructure",
    sections: [
      {
        path: "devices",
        label: "Devices",
        icon: IconServer2,
        planned: {
          text: "Servers, clients, routers, switches and access points in one list. A device can have several roles and is still one entry.",
          milestone: "0.2",
        },
      },
      {
        path: "clusters",
        label: "Clusters",
        icon: IconCpu,
        planned: {
          text: "Servers that run virtual devices together, and what runs on them.",
          milestone: "0.3",
        },
      },
      {
        path: "services",
        label: "Services",
        icon: IconBox,
        planned: {
          text: "What runs on your hosts, and in what: a container in Docker on a virtual machine in a cluster.",
          milestone: "0.3",
        },
      },
      {
        path: "storage",
        label: "Storage",
        icon: IconDatabase,
        planned: {
          text: "Disks, shares, volumes and buckets: where they are, which services use them and how full they are.",
          milestone: "0.6",
        },
      },
    ],
  },
  {
    label: "Network",
    sections: [
      {
        path: "networks",
        label: "Networks",
        icon: IconTopologyStar3,
        planned: {
          text: "Your LAN, provider networks and VPNs, with the addresses of every device in them.",
          milestone: "0.2",
        },
      },
      {
        path: "wifi",
        label: "Wi-Fi",
        icon: IconWifi,
        planned: {
          text: "Wireless networks, the access points that broadcast them and the devices that join.",
          milestone: "0.5",
        },
      },
      {
        path: "connections",
        label: "Connections",
        icon: IconRoute,
        planned: {
          text: "Which cable goes from where to where, wireless links between access points, and the line to your provider.",
          milestone: "0.5",
        },
      },
      {
        path: "map",
        label: "Map",
        icon: IconMap2,
        planned: {
          text: "Your network as a picture, by cables or by logical networks.",
          milestone: "0.5",
        },
      },
      {
        path: "domains",
        label: "Domains",
        icon: IconWorldWww,
        planned: {
          text: "DNS names and whether they still point where they should, for example to the host a service runs on.",
          milestone: "0.7",
        },
      },
    ],
  },
  {
    label: "Inventory",
    sections: [
      {
        path: "hardware",
        label: "Hardware",
        icon: IconReceipt2,
        planned: {
          text: "What you bought, from servers to cables, with price, purchase date and warranty.",
          milestone: "0.2",
        },
      },
      {
        path: "locations",
        label: "Locations",
        icon: IconMapPin,
        planned: { text: "Where your things are: at home or at a provider.", milestone: "0.2" },
      },
    ],
  },
  {
    label: "Setup",
    sections: [
      {
        path: "discovery",
        label: "Discovery",
        icon: IconRadar2,
        planned: {
          text: "Scan your network and turn what was found into devices with a few clicks.",
          milestone: "0.2",
        },
      },
      {
        path: "integrations",
        label: "Integrations",
        icon: IconPlugConnected,
        planned: {
          text: "Sources Ratatosk reads from: Proxmox VE, AdGuard Home, Hetzner and Healthchecks.",
          milestone: "0.4",
        },
      },
      { path: "settings", label: "Settings", icon: IconSettings },
    ],
  },
];

export const findSection = (path: string): Section | undefined =>
  SECTION_GROUPS.flatMap((group) => group.sections).find((section) => section.path === path);

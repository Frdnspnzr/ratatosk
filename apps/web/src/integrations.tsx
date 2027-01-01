/**
 * The integrations to choose from when adding a source, and what each one's settings ask for. A new
 * integration needs an entry here (and its name in `labels.ts`), nothing else in the UI.
 */
import { Alert, Code, Text } from "@mantine/core";
import type { SourceKind } from "@ratatosk/core";
import {
  IconCloud,
  IconHeartbeat,
  IconServer2,
  IconShieldCheck,
  IconTopologyStar3,
  type TablerIcon,
} from "@tabler/icons-react";
import type { ReactNode } from "react";

export interface Integration {
  icon: TablerIcon;
  /** What it brings, in one line. */
  description: string;
  /** Further words to find it by. */
  keywords: string;
  /** What to prepare in the other system. */
  hint: ReactNode;
  /** Left out: one fixed service. */
  address?: { placeholder: string; initial?: string };
  /** Left out: the credential says who it is. */
  username?: { label: string; placeholder?: string };
  /** What the credential is called there. */
  secret: string;
}

export const INTEGRATIONS: Record<SourceKind, Integration> = {
  proxmox: {
    icon: IconServer2,
    description: "Clusters, nodes, virtual machines and containers",
    keywords: "pve virtualization hypervisor vm lxc",
    hint: (
      <Text size="sm" c="dimmed">
        Create an API token that can only read: give a user and its token the role{" "}
        <Code>PVEAuditor</Code> on the path <Code>/</Code>.
      </Text>
    ),
    address: { placeholder: "https://pve.example.com:8006" },
    username: { label: "API token ID", placeholder: "ratatosk@pve!read" },
    secret: "Token secret",
  },
  adguard: {
    icon: IconShieldCheck,
    description: "DHCP leases",
    keywords: "dns ad blocker network",
    hint: (
      <Alert color="warning">
        AdGuard Home has no read-only accounts. Ratatosk stores a full login, encrypted, although it
        only reads.
      </Alert>
    ),
    address: { placeholder: "http://adguard.example.com" },
    username: { label: "User name" },
    secret: "Password",
  },
  hetzner: {
    icon: IconCloud,
    description: "Rented servers, volumes and Storage Boxes",
    keywords: "cloud hosting provider vps",
    hint: (
      <Text size="sm" c="dimmed">
        In the project, under Security, create an API token with the permission <Code>Read</Code>.
        It covers one project; add a source for each.
      </Text>
    ),
    secret: "API token",
  },
  healthchecks: {
    icon: IconHeartbeat,
    description: "The state of your jobs",
    keywords: "healthchecks.io cron monitoring checks ping",
    hint: (
      <Text size="sm" c="dimmed">
        In the project, under Settings, create a read-only API key. It covers one project; add a
        source for each.
      </Text>
    ),
    // The hosted service is the usual one; a self-hosted address replaces it.
    address: { placeholder: "https://healthchecks.io", initial: "https://healthchecks.io" },
    secret: "API key (read-only)",
  },
  tailscale: {
    icon: IconTopologyStar3,
    description: "Tailscale addresses of your devices",
    keywords: "vpn tailnet wireguard mesh overlay",
    hint: (
      <Text size="sm" c="dimmed">
        In the admin console, under Settings, Trust credentials, create an OAuth client with only
        the scope <Code>devices:core:read</Code>. It covers one tailnet; add a source for each.
      </Text>
    ),
    username: { label: "Client ID" },
    secret: "Client secret",
  },
};

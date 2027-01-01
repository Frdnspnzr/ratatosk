/** How sources are reached; tests replace it. */
import type { SourceKind } from "@ratatosk/core";
import { readAdGuard } from "../integrations/adguard/index.ts";
import type { Reading } from "../integrations/common.ts";
import { readHealthchecks } from "../integrations/healthchecks/index.ts";
import { readHetzner } from "../integrations/hetzner/index.ts";
import { readProxmox } from "../integrations/proxmox/index.ts";
import { readTailscale } from "../integrations/tailscale/index.ts";
import { type CertificateInfo, inspectCertificate, pinnedFetch } from "../integrations/tls.ts";

export interface SourceConnector {
  fetch(fingerprint: string | null): typeof fetch;
  inspect(url: string): Promise<CertificateInfo>;
}

export const sourceConnector = (plain: typeof fetch): SourceConnector => ({
  fetch: (fingerprint) => (fingerprint ? pinnedFetch(fingerprint) : plain),
  inspect: inspectCertificate,
});

const readers = {
  proxmox: readProxmox,
  adguard: readAdGuard,
  hetzner: readHetzner,
  healthchecks: readHealthchecks,
  tailscale: readTailscale,
} satisfies Record<SourceKind, unknown>;

export interface SourceSettings {
  kind: SourceKind;
  url: string;
  username: string;
  secret: string;
  fingerprint: string | null;
}

export function readSource(
  connector: SourceConnector,
  { kind, fingerprint, ...access }: SourceSettings,
): Promise<Reading> {
  return readers[kind]({ ...access, fetch: connector.fetch(fingerprint) });
}

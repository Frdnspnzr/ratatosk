import type { NetworkInterfaceInfo } from "node:os";
import type { ProbeInterface } from "@ratatosk/core";

/** Docker's own bridges and the host ends of its containers: not networks anyone documents. */
const DOCKER_INTERFACE = /^(docker\d+|br-[0-9a-f]{12}|veth.*)$/;
const NO_MAC = "00:00:00:00:00:00";

/** The host's interfaces that lead somewhere: no loopback, no Docker, no link-local addresses. */
export function reportedInterfaces(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): ProbeInterface[] {
  return Object.entries(interfaces).flatMap(([name, infos = []]) => {
    if (DOCKER_INTERFACE.test(name)) return [];
    const usable = infos.filter((info) => !info.internal && info.cidr && !isLinkLocal(info));
    const [first] = usable;
    if (!first) return [];
    return [
      {
        name,
        mac: first.mac === NO_MAC ? null : first.mac.toLowerCase(),
        addresses: usable.map((info) => info.cidr as string),
      },
    ];
  });
}

function isLinkLocal({ family, address }: NetworkInterfaceInfo): boolean {
  return family === "IPv6" ? /^fe[89ab]/i.test(address) : address.startsWith("169.254.");
}

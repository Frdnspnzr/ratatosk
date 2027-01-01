/** Networks (RAT-6): `/api/workspaces/:workspaceId/networks`. */
import {
  formatAddressSpan,
  formatCidr,
  parseAddressSpan,
  parseCidr,
  spanInRanges,
} from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, interfaces, networks, wifis } from "../db/schema.ts";
import { changeWorkspace, conflict, listNames, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";

/** A CIDR range, stored with the network's first address. */
const range = z.string().transform((value, context) => {
  const cidr = parseCidr(value);
  if (cidr) return formatCidr(cidr);
  context.addIssue({ code: "custom", message: "not a range like 192.0.2.0/24" });
  return z.NEVER;
});

const dhcpRange = z.string().transform((value, context) => {
  const span = parseAddressSpan(value);
  if (span) return formatAddressSpan(span);
  context.addIssue({ code: "custom", message: "not addresses like 192.0.2.100-192.0.2.199" });
  return z.NEVER;
});

const networkInput = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(["lan", "provider", "vpn"]),
  ranges: z.array(range).max(32).default([]),
  dhcpRanges: z.array(dhcpRange).max(32).default([]),
  vlanId: z.number().int().min(1).max(4094).nullable().default(null),
});

/** A DHCP server only hands out addresses of its network. */
function assertDhcpRanges({ ranges, dhcpRanges }: z.output<typeof networkInput>) {
  for (const text of dhcpRanges) {
    const span = parseAddressSpan(text);
    if (span && !spanInRanges(span, ranges)) {
      throw conflict("dhcp_outside", `The DHCP range ${text} is not in an address range of it.`);
    }
  }
}

const builtIn = () => conflict("built_in", "The internet is built in and stays as it is.");

export function networkRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/networks",
      requireWorkspaceRole("editor"),
      jsonBody(networkInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        assertDhcpRanges(c.req.valid("json"));
        const [row] = await db
          .insert(networks)
          .values({ ...c.req.valid("json"), workspaceId })
          .returning({ id: networks.id });
        return c.json({ id: (row as { id: string }).id }, 201);
      },
    )
    .put(
      "/:workspaceId/networks/:networkId",
      requireWorkspaceRole("editor"),
      jsonBody(networkInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const network = await findInWorkspace(
            tx,
            networks,
            workspaceId,
            c.req.param("networkId"),
            "Network",
          );
          if (network.kind === "internet") throw builtIn();
          assertDhcpRanges(c.req.valid("json"));
          await tx.update(networks).set(c.req.valid("json")).where(eq(networks.id, network.id));
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/networks/:networkId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const network = await findInWorkspace(
          tx,
          networks,
          workspaceId,
          c.req.param("networkId"),
          "Network",
        );
        if (network.kind === "internet") throw builtIn();
        const members = await tx
          .selectDistinct({ name: devices.name })
          .from(interfaces)
          .innerJoin(devices, eq(devices.id, interfaces.deviceId))
          .where(eq(interfaces.networkId, network.id))
          .orderBy(devices.name);
        if (members.length > 0) {
          throw conflict("in_use", `Still in use by ${listNames(members.map((m) => m.name))}.`);
        }
        const wireless = await tx
          .select({ name: wifis.ssid })
          .from(wifis)
          .where(eq(wifis.networkId, network.id))
          .orderBy(wifis.ssid);
        if (wireless.length > 0) {
          throw conflict("in_use", `It has the Wi-Fi ${listNames(wireless.map((w) => w.name))}.`);
        }
        await tx.delete(networks).where(eq(networks.id, network.id));
      });
      return c.body(null, 204);
    });
}

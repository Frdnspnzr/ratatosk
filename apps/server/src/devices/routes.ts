/** Devices and their interfaces (RAT-5, RAT-6): `/api/workspaces/:workspaceId/devices`. */
import { canBeGateway, interfaceRefOf } from "@ratatosk/core";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import {
  checks,
  devices,
  domains,
  interfaces,
  networks,
  services,
  storages,
} from "../db/schema.ts";
import { hardwareInput, insertHardware } from "../hardware/input.ts";
import { changeWorkspace, conflict, listNames, notFound, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { assertNoCycle } from "../lib/graph.ts";
import { jsonBody } from "../lib/validate.ts";
import { deliveredInterface, loadAddressing, shownAddresses } from "../sources/interfaces.ts";
import { deliveredPlacement, loadObjects } from "../sources/objects.ts";
import {
  assertDeviceLinks,
  assertInterface,
  assertRolesFree,
  deviceInput,
  interfaceInput,
  placementOf,
} from "./input.ts";

/** A new device may bring the hardware it was bought as, created in the same step. */
const newDevice = deviceInput.extend({ newHardware: hardwareInput.optional() });

export function deviceRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/devices",
      requireWorkspaceRole("editor"),
      jsonBody(newDevice),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { newHardware, ...input } = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const hardwareId = newHardware
            ? await insertHardware(tx, workspaceId, newHardware)
            : input.hardwareId;
          await assertDeviceLinks(tx, workspaceId, { ...input, hardwareId });
          const placement = await placementOf(tx, workspaceId, input);
          const [row] = await tx
            .insert(devices)
            .values({ ...input, ...placement, hardwareId, workspaceId })
            .returning({ id: devices.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/devices/:deviceId",
      requireWorkspaceRole("editor"),
      jsonBody(deviceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const current = await findInWorkspace(
            tx,
            devices,
            workspaceId,
            c.req.param("deviceId"),
            "Device",
          );
          const { id } = current;
          await assertDeviceLinks(tx, workspaceId, input, id);
          await assertRolesFree(tx, current, input.roles);
          if (!canBeGateway(input.roles)) {
            const gatewayOf = await tx
              .select({ name: networks.name })
              .from(interfaces)
              .innerJoin(networks, eq(networks.id, interfaces.networkId))
              .where(and(eq(interfaces.deviceId, id), eq(interfaces.gateway, true)));
            if (gatewayOf.length > 0) {
              throw conflict(
                "role_in_use",
                `It is the gateway of ${listNames(gatewayOf.map((n) => n.name))}, so it stays a router or internet gateway. Unmark that first.`,
              );
            }
          }
          const placement = await placementOf(tx, workspaceId, input);
          const delivered =
            current.form === "virtual"
              ? deliveredPlacement(id, await loadObjects(tx, workspaceId))
              : null;
          if (
            delivered &&
            (placement.runsOnDeviceId !== delivered.runsOnDeviceId ||
              placement.runsOnClusterId !== delivered.runsOnClusterId ||
              placement.currentNodeId !== delivered.currentNodeId)
          ) {
            throw conflict(
              "from_source",
              `Where it runs comes from ${delivered.source} and can't be changed here.`,
            );
          }
          await tx
            .update(devices)
            .set({ ...input, ...placement })
            .where(eq(devices.id, id));
          await assertNoCycle(tx, workspaceId, [id]);
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/devices/:deviceId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          devices,
          workspaceId,
          c.req.param("deviceId"),
          "Device",
        );
        const guests = await tx
          .select({ name: devices.name })
          .from(devices)
          .where(eq(devices.runsOnDeviceId, id));
        const hosted = await tx
          .select({ name: services.name })
          .from(services)
          .where(eq(services.hostId, id));
        const used = [...guests, ...hosted].map((row) => row.name);
        if (used.length > 0) {
          throw conflict("in_use", `${listNames(used)} run on it.`);
        }
        const attached = await tx
          .select({ name: storages.name })
          .from(storages)
          .where(eq(storages.deviceId, id))
          .orderBy(storages.name);
        if (attached.length > 0) {
          throw conflict(
            "in_use",
            `${listNames(attached.map((s) => s.name))} attached to it. Delete or move that first.`,
          );
        }
        const expected = await tx
          .select({ name: domains.name })
          .from(domains)
          .where(eq(domains.deviceId, id))
          .orderBy(domains.name);
        if (expected.length > 0) {
          throw conflict(
            "in_use",
            `${listNames(expected.map((d) => d.name))} should point at it. Change that first.`,
          );
        }
        await tx.delete(devices).where(eq(devices.id, id));
      });
      return c.body(null, 204);
    })
    .post(
      "/:workspaceId/devices/:deviceId/interfaces",
      requireWorkspaceRole("editor"),
      jsonBody(interfaceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const device = await findInWorkspace(
            tx,
            devices,
            workspaceId,
            c.req.param("deviceId"),
            "Device",
          );
          await assertInterface(tx, workspaceId, device, input);
          const [row] = await tx
            .insert(interfaces)
            .values({ ...input, deviceId: device.id, workspaceId })
            .returning({ id: interfaces.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/devices/:deviceId/interfaces/:interfaceId",
      requireWorkspaceRole("editor"),
      jsonBody(interfaceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const device = await findInWorkspace(
            tx,
            devices,
            workspaceId,
            c.req.param("deviceId"),
            "Device",
          );
          const current = await findInWorkspace(
            tx,
            interfaces,
            workspaceId,
            c.req.param("interfaceId"),
            "Interface",
          );
          if (current.deviceId !== device.id) throw notFound("Interface");
          await assertInterface(tx, workspaceId, device, input, current.id);
          const addressing = await loadAddressing(tx, workspaceId);
          const delivered = deliveredInterface(current, addressing);
          const [key, what] =
            delivered?.by === "network"
              ? (["networkId", "network"] as const)
              : (["mac", "MAC address"] as const);
          if (delivered && input[key] !== current[key]) {
            throw conflict("delivered", `Its ${what} comes from ${delivered.source}.`);
          }
          // What was entered and a source says too isn't offered for editing, so it stays.
          const said = shownAddresses(current, addressing).filter((a) => a.delivered);
          const isSaid = ({ address }: { address: string }) =>
            said.some((a) => a.address === address);
          const addresses = [
            ...current.addresses.filter(isSaid),
            ...input.addresses.filter((a) => !isSaid(a)),
          ];
          await tx
            .update(interfaces)
            .set({ ...input, addresses })
            .where(eq(interfaces.id, current.id));
        });
        return c.body(null, 204);
      },
    )
    .delete(
      "/:workspaceId/devices/:deviceId/interfaces/:interfaceId",
      requireWorkspaceRole("editor"),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const current = await findInWorkspace(
            tx,
            interfaces,
            workspaceId,
            c.req.param("interfaceId"),
            "Interface",
          );
          if (current.deviceId !== c.req.param("deviceId")) throw notFound("Interface");
          const own = await tx
            .select({ config: checks.config })
            .from(checks)
            .where(eq(checks.deviceId, current.deviceId));
          if (own.some((check) => interfaceRefOf(check.config)?.interfaceId === current.id)) {
            throw conflict(
              "in_use",
              "Checks take their target from it. Change or delete them first.",
            );
          }
          const delivered = deliveredInterface(current, await loadAddressing(tx, workspaceId));
          if (delivered) {
            throw conflict(
              "delivered",
              `It comes from ${delivered.source}, which would add it again. Remove it there or unassign the device.`,
            );
          }
          await tx.delete(interfaces).where(eq(interfaces.id, current.id));
        });
        return c.body(null, 204);
      },
    );
}

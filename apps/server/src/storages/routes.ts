/** Storage (RTK-23): `/api/workspaces/:workspaceId/storages`. */
import { DEFAULT_STORAGE_WARN_PERCENT, STORAGE_KINDS } from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import {
  clusters,
  devices,
  hardware,
  locations,
  serviceStorages,
  services,
  storages,
} from "../db/schema.ts";
import { linkedUnits } from "../hardware/input.ts";
import { changeWorkspace, conflict, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import { deliveredAttachment, loadObjects } from "../sources/objects.ts";
import type { Tx } from "../workspaces/create.ts";

const bytes = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().default(null);

const storageInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    kind: z.enum(STORAGE_KINDS),
    deviceId: z.uuid().nullable().default(null),
    clusterId: z.uuid().nullable().default(null),
    locationId: z.uuid().nullable().default(null),
    hardwareId: z.uuid().nullable().default(null),
    capacityBytes: bytes,
    warnAtPercent: z
      .number()
      .int()
      .min(1)
      .max(100)
      .nullable()
      .default(DEFAULT_STORAGE_WARN_PERCENT),
    warnAtBytes: bytes,
    notes: z.string().trim().max(5000).default(""),
    /** The services using it; left out: unchanged. */
    serviceIds: z.array(z.uuid()).max(500).optional(),
  })
  .refine((value) => value.deviceId === null || value.clusterId === null, {
    message: "it is attached to a device or a cluster, not both",
    path: ["clusterId"],
  });

type Input = Omit<z.output<typeof storageInput>, "serviceIds">;

async function assertLinks(tx: Tx, workspaceId: string, input: Input, storageId?: string) {
  if (input.deviceId) {
    await findInWorkspace(tx, devices, workspaceId, input.deviceId, "Device");
  }
  if (input.clusterId) {
    await findInWorkspace(tx, clusters, workspaceId, input.clusterId, "Cluster");
  }
  if (input.locationId) {
    await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
  }
  if (!input.hardwareId) return;
  const item = await findInWorkspace(tx, hardware, workspaceId, input.hardwareId, "Hardware");
  if ((await linkedUnits(tx, item.id, { storageId })) >= item.quantity) {
    throw conflict("units_in_use", `All ${item.quantity} of this hardware are linked already.`);
  }
}

/** Attached storage is where its device or cluster is, so it has no location of its own. */
const placed = (input: Input): Input =>
  input.deviceId || input.clusterId ? { ...input, locationId: null } : input;

async function setServices(
  tx: Tx,
  workspaceId: string,
  storageId: string,
  serviceIds: readonly string[] | undefined,
) {
  if (!serviceIds) return;
  for (const id of serviceIds) await findInWorkspace(tx, services, workspaceId, id, "Service");
  await tx.delete(serviceStorages).where(eq(serviceStorages.storageId, storageId));
  const values = [...new Set(serviceIds)].map((serviceId) => ({
    workspaceId,
    serviceId,
    storageId,
  }));
  if (values.length > 0) await tx.insert(serviceStorages).values(values);
}

export function storageRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/storages",
      requireWorkspaceRole("editor"),
      jsonBody(storageInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { serviceIds, ...input } = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          await assertLinks(tx, workspaceId, input);
          const [row] = await tx
            .insert(storages)
            .values({ ...placed(input), workspaceId })
            .returning({ id: storages.id });
          const storageId = (row as { id: string }).id;
          await setServices(tx, workspaceId, storageId, serviceIds);
          return storageId;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/storages/:storageId",
      requireWorkspaceRole("editor"),
      jsonBody(storageInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { serviceIds, ...input } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            storages,
            workspaceId,
            c.req.param("storageId"),
            "Storage",
          );
          await assertLinks(tx, workspaceId, input, id);
          const delivered = deliveredAttachment(id, await loadObjects(tx, workspaceId));
          if (delivered && (input.deviceId !== delivered.deviceId || input.clusterId)) {
            throw conflict(
              "from_source",
              `What it is attached to comes from ${delivered.source} and can't be changed here.`,
            );
          }
          await tx.update(storages).set(placed(input)).where(eq(storages.id, id));
          await setServices(tx, workspaceId, id, serviceIds);
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/storages/:storageId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          storages,
          workspaceId,
          c.req.param("storageId"),
          "Storage",
        );
        // Services that use it only lose the link.
        await tx.delete(storages).where(eq(storages.id, id));
      });
      return c.body(null, 204);
    });
}

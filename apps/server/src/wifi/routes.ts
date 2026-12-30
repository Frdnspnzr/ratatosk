/** Wi-Fi (RTK-20): `/api/workspaces/:workspaceId/wifis`. */
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, interfaces, networks, wifiAccessPoints, wifis } from "../db/schema.ts";
import { changeWorkspace, conflict, listNames, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";

const wifiInput = z.object({
  ssid: z.string().trim().min(1).max(32),
  networkId: z.uuid(),
  accessPointIds: z
    .array(z.uuid())
    .max(200)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  notes: z.string().trim().max(5000).default(""),
});
type WifiInput = z.output<typeof wifiInput>;

async function assertWifi(tx: Tx, workspaceId: string, input: WifiInput) {
  const network = await findInWorkspace(tx, networks, workspaceId, input.networkId, "Network");
  if (network.kind === "internet") {
    throw conflict("no_wifi", "A Wi-Fi belongs to a network of yours, not to the internet.");
  }
  for (const id of input.accessPointIds) {
    const device = await findInWorkspace(tx, devices, workspaceId, id, "Device");
    if (!device.roles.includes("access_point")) {
      throw conflict("role_missing", `${device.name} needs the role access point to broadcast.`);
    }
  }
}

async function setAccessPoints(tx: Tx, workspaceId: string, wifiId: string, ids: string[]) {
  await tx.delete(wifiAccessPoints).where(eq(wifiAccessPoints.wifiId, wifiId));
  if (ids.length > 0) {
    await tx
      .insert(wifiAccessPoints)
      .values(ids.map((deviceId) => ({ workspaceId, wifiId, deviceId })));
  }
}

const joined = (tx: Tx, wifiId: string) =>
  tx
    .selectDistinct({ name: devices.name })
    .from(interfaces)
    .innerJoin(devices, eq(devices.id, interfaces.deviceId))
    .where(eq(interfaces.wifiId, wifiId))
    .orderBy(devices.name);

export function wifiRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post("/:workspaceId/wifis", requireWorkspaceRole("editor"), jsonBody(wifiInput), async (c) => {
      const workspaceId = c.get("workspace").id;
      const input = c.req.valid("json");
      const id = await changeWorkspace(db, workspaceId, async (tx) => {
        await assertWifi(tx, workspaceId, input);
        const { accessPointIds, ...values } = input;
        const [row] = await tx
          .insert(wifis)
          .values({ ...values, workspaceId })
          .returning({ id: wifis.id });
        const wifiId = (row as { id: string }).id;
        await setAccessPoints(tx, workspaceId, wifiId, accessPointIds);
        return wifiId;
      });
      return c.json({ id }, 201);
    })
    .put(
      "/:workspaceId/wifis/:wifiId",
      requireWorkspaceRole("editor"),
      jsonBody(wifiInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const current = await findInWorkspace(
            tx,
            wifis,
            workspaceId,
            c.req.param("wifiId"),
            "Wi-Fi",
          );
          await assertWifi(tx, workspaceId, input);
          if (input.networkId !== current.networkId) {
            const members = await joined(tx, current.id);
            if (members.length > 0) {
              throw conflict(
                "in_use",
                `${listNames(members.map((m) => m.name))} joined it, so it stays in its network.`,
              );
            }
          }
          const { accessPointIds, ...values } = input;
          await tx.update(wifis).set(values).where(eq(wifis.id, current.id));
          await setAccessPoints(tx, workspaceId, current.id, accessPointIds);
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/wifis/:wifiId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          wifis,
          workspaceId,
          c.req.param("wifiId"),
          "Wi-Fi",
        );
        const members = await joined(tx, id);
        if (members.length > 0) {
          throw conflict("in_use", `${listNames(members.map((m) => m.name))} joined it.`);
        }
        await tx.delete(wifis).where(eq(wifis.id, id));
      });
      return c.body(null, 204);
    });
}

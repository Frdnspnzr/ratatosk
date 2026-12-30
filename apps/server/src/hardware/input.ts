import { HARDWARE_CONDITIONS } from "@ratatosk/core";
import { and, count, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { connections, devices, hardware, locations, storages } from "../db/schema.ts";
import { findInWorkspace } from "../lib/find.ts";
import { calendarDate } from "../lib/schemas.ts";
import type { Tx } from "../workspaces/create.ts";

const currencies = new Set(Intl.supportedValuesOf("currency"));
const shortText = z.string().trim().max(200).default("");

export const hardwareInput = z
  .object({
    category: z.string().trim().min(1).max(100),
    manufacturer: shortText,
    model: shortText,
    serialNumber: shortText,
    purchaseDate: calendarDate.nullable().default(null),
    priceMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().default(null),
    currency: z
      .string()
      .refine((code) => currencies.has(code), "unknown currency")
      .nullable()
      .default(null),
    seller: shortText,
    warrantyEnd: calendarDate.nullable().default(null),
    locationId: z.uuid().nullable().default(null),
    condition: z.enum(HARDWARE_CONDITIONS).default("in_use"),
    quantity: z.number().int().min(1).max(100_000).default(1),
    notes: z.string().trim().max(5000).default(""),
  })
  .refine((value) => value.priceMinor === null || value.currency !== null, {
    message: "a price needs a currency",
    path: ["currency"],
  });

export async function insertHardware(
  tx: Tx,
  workspaceId: string,
  input: z.output<typeof hardwareInput>,
): Promise<string> {
  if (input.locationId) {
    await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
  }
  const [row] = await tx
    .insert(hardware)
    .values({ ...input, workspaceId })
    .returning({ id: hardware.id });
  return (row as { id: string }).id;
}

/** How many units of it are taken: devices, cables and storages linked to it, except the one being saved. */
export async function linkedUnits(
  tx: Tx,
  hardwareId: string,
  except: {
    deviceId?: string | undefined;
    connectionId?: string | undefined;
    storageId?: string | undefined;
  } = {},
): Promise<number> {
  const [asDevices] = await tx
    .select({ n: count() })
    .from(devices)
    .where(
      and(
        eq(devices.hardwareId, hardwareId),
        except.deviceId ? ne(devices.id, except.deviceId) : undefined,
      ),
    );
  const [asCables] = await tx
    .select({ n: count() })
    .from(connections)
    .where(
      and(
        eq(connections.hardwareId, hardwareId),
        except.connectionId ? ne(connections.id, except.connectionId) : undefined,
      ),
    );
  const [asStorages] = await tx
    .select({ n: count() })
    .from(storages)
    .where(
      and(
        eq(storages.hardwareId, hardwareId),
        except.storageId ? ne(storages.id, except.storageId) : undefined,
      ),
    );
  return (asDevices?.n ?? 0) + (asCables?.n ?? 0) + (asStorages?.n ?? 0);
}

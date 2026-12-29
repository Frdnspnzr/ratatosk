/** Loading one row by an id from the client: always within the workspace (ADR 0027). */
import { and, eq } from "drizzle-orm";
import type {
  clusters,
  devices,
  hardware,
  interfaces,
  locations,
  networks,
  services,
} from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";
import { notFound } from "./domain.ts";
import { isUuid } from "./uuid.ts";

type Table =
  | typeof clusters
  | typeof devices
  | typeof hardware
  | typeof interfaces
  | typeof locations
  | typeof networks
  | typeof services;

export async function findInWorkspace<T extends Table>(
  tx: Tx,
  table: T,
  workspaceId: string,
  id: string,
  what: string,
): Promise<T["$inferSelect"]> {
  const [row] = isUuid(id)
    ? await tx
        .select()
        .from(table as Table)
        .where(and(eq(table.id, id), eq(table.workspaceId, workspaceId)))
    : [];
  if (!row) throw notFound(what);
  return row as T["$inferSelect"];
}

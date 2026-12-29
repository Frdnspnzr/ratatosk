/**
 * Creating a workspace: the one place where a workspace comes into existence, so it never exists
 * without its owner, and starter data for a new workspace is added in the same transaction whichever way the workspace is created.
 */
import {
  DEFAULT_LOCATION_NAME,
  INTERNET_NETWORK_NAME,
  SINGLE_PERSON_WORKSPACE_NAME,
} from "@ratatosk/core";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { locations, networks, workspaceMembers, workspaces } from "../db/schema.ts";

/** A transaction handle of {@link Database}. */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Creates a workspace with `ownerId` as its owner. Call inside a transaction. */
export async function createWorkspace(
  tx: Tx,
  { name, ownerId }: { name: string; ownerId: string },
): Promise<{ id: string; name: string }> {
  const [created] = await tx
    .insert(workspaces)
    .values({ name })
    .returning({ id: workspaces.id, name: workspaces.name });
  if (!created) throw new Error("workspace insert returned no row");
  await tx
    .insert(workspaceMembers)
    .values({ workspaceId: created.id, userId: ownerId, role: "owner" });
  // Every workspace starts with a location and the built-in network.
  await tx.insert(locations).values({ workspaceId: created.id, name: DEFAULT_LOCATION_NAME });
  await tx
    .insert(networks)
    .values({ workspaceId: created.id, name: INTERNET_NETWORK_NAME, kind: "internet", ranges: [] });
  return created;
}

/**
 * Single-person mode: gives the user their workspace if they have none yet. Never creates a
 * second one, also not for concurrent calls: they wait for each other on the user's row.
 */
export async function ensureOwnWorkspace(db: Database, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from users where id = ${userId} for update`);
    const [existing] = await tx
      .select({ id: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);
    if (existing) return;
    await createWorkspace(tx, { name: SINGLE_PERSON_WORKSPACE_NAME, ownerId: userId });
  });
}

/** What the domain's routes share: refusals with a reason, and writing one at a time. */
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Database } from "../db/client.ts";
import { workspaces } from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";

/** A request that can't be done; `message` is shown to the user. */
export class Refusal extends Error {
  readonly status: 404 | 409;
  readonly code: string;
  constructor(status: 404 | 409, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what: string) => new Refusal(404, "not_found", `${what} not found.`);
export const conflict = (code: string, message: string) => new Refusal(409, code, message);

export function refusals(error: Error, c: Context) {
  if (error instanceof Refusal) {
    return c.json({ error: error.code, message: error.message }, error.status);
  }
  if (error instanceof HTTPException) return error.getResponse();
  throw error;
}

/**
 * A transaction that changes a workspace's data. Changes wait for each other on the workspace's
 * row, so rules that span rows ("in use", "one gateway", "enough units") hold.
 */
export function changeWorkspace<T>(
  db: Database,
  workspaceId: string,
  change: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    return change(tx);
  });
}

/** "a, b and 3 more", for saying what uses something. */
export function listNames(names: readonly string[]): string {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

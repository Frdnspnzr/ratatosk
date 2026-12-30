/**
 * Healthchecks, hosted or self-hosted: the checks of one project, read with its API key. A
 * read-only key is enough, and names each check by a `unique_key` instead of its ping address.
 */
import type { ObjectState, ReadObject } from "@ratatosk/core";
import { z } from "zod";
import {
  cleanText,
  getJson,
  MAX_OBJECTS,
  type Reading,
  type SourceAccess,
  SourceError,
} from "../common.ts";

const answer = z.object({
  checks: z.array(
    z.object({
      name: z.string(),
      slug: z.string().optional(),
      status: z.string(),
      unique_key: z.string().optional(),
      uuid: z.string().optional(),
    }),
  ),
});

/** `new` and `paused` say nothing about whether the thing works. */
const STATES: Record<string, ObjectState> = { up: "up", grace: "late", down: "down" };

export async function readHealthchecks(access: SourceAccess): Promise<Reading> {
  // A character no header can carry would make `fetch` quote the key in its error.
  if (!/^[\x21-\x7e]+$/.test(access.secret)) {
    throw new SourceError("The API key has a space or an unusual character.");
  }
  const body = await getJson(access, "/api/v3/checks/", { "x-api-key": access.secret });
  const parsed = answer.safeParse(body);
  if (!parsed.success) throw new SourceError("Unexpected answer. Is this Healthchecks?");

  const objects: ReadObject[] = [];
  let writable = false;
  for (const check of parsed.data.checks.slice(0, MAX_OBJECTS)) {
    // Only a key that may change things gets the UUID.
    writable ||= check.uuid !== undefined;
    const key = check.unique_key ?? check.uuid;
    if (!key) throw new SourceError("Unexpected answer: a check without a key.");
    objects.push({
      externalId: `check/${key}`,
      kind: "healthcheck",
      name: cleanText(check.name) || cleanText(check.slug) || "Unnamed check",
      state: STATES[check.status] ?? "unknown",
      data: {},
    });
  }
  return {
    objects,
    warnings: writable
      ? ["This API key can also change checks. A read-only key of the project is enough."]
      : [],
  };
}

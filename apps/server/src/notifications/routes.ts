/** Channels (RAT-28): `/api/workspaces/:workspaceId/notifications`, for owners. */
import { CHANNEL_KINDS, isTimeZone, MAX_DELAY_MINUTES } from "@ratatosk/core";
import { and, asc, count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { notificationChannels, notificationMessages, notificationProblems } from "../db/schema.ts";
import { changeWorkspace, conflict, notFound, refusals } from "../lib/domain.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { isUuid } from "../lib/uuid.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";
import { KINDS } from "./kinds/index.ts";
import { DeliveryError } from "./kinds/kind.ts";
import { isFailing } from "./run.ts";

export const MAX_CHANNELS = 20;

const delay = z.number().int().min(0).max(MAX_DELAY_MINUTES).nullable();

/** Where a message goes: what a test needs. */
const destination = z.object({
  kind: z.enum(CHANNEL_KINDS),
  settings: z.record(z.string(), z.unknown()),
  /** Empty keeps the stored token, null removes it. */
  secret: z
    .string()
    .trim()
    .max(500)
    .regex(/^[\x21-\x7e]*$/)
    .nullable()
    .default(""),
});

const channelInput = destination.extend({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  timeZone: z.string().max(100).refine(isTimeZone, "not a time zone"),
  rules: z.object({ down: delay, warning: delay, unknown: delay, recovery: z.boolean() }),
});

type Row = typeof notificationChannels.$inferSelect;

const refused = (message: string) => conflict("refused", message);

export function notificationRoutes({
  db,
  now,
  secrets,
  fetch: outgoing,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  now: () => Date;
  secrets: SecretBox;
  fetch: typeof fetch;
  mw: ReturnType<typeof authMiddleware>;
}) {
  const find = async (tx: Tx | Database, workspaceId: string, id: string) => {
    const [row] = isUuid(id)
      ? await tx
          .select()
          .from(notificationChannels)
          .where(
            and(eq(notificationChannels.id, id), eq(notificationChannels.workspaceId, workspaceId)),
          )
      : [];
    if (!row) throw notFound("Channel");
    return row;
  };

  /**
   * The checked settings and the token to use: the one given, or the stored one, which only ever
   * goes where it was entered for.
   */
  function prepare(input: z.output<typeof destination>, stored: Row | undefined) {
    const kind = KINDS[input.kind];
    const parsed = kind.settings.safeParse(input.settings);
    if (!parsed.success) throw refused("Please check the server address and the topic.");
    const settings = parsed.data;
    let secret = input.secret ?? "";
    if (input.secret === "" && stored?.secret) {
      const same =
        stored.kind === input.kind &&
        kind.target(kind.settings.parse(stored.settings)) === kind.target(settings);
      if (!same) throw refused("Enter the access token again, or remove it.");
      try {
        secret = secrets.open(stored.secret);
      } catch {
        throw refused("The stored token can't be read. Enter it again.");
      }
    }
    return { kind, settings, secret };
  }

  /** A channel that is off has no open problems, nothing waiting and no history. */
  async function forget(tx: Tx, channelId: string) {
    await tx.delete(notificationProblems).where(eq(notificationProblems.channelId, channelId));
    await tx.delete(notificationMessages).where(eq(notificationMessages.channelId, channelId));
  }
  const cleared = { lastError: "", lastErrorAt: null };

  const shown = ({ secret, workspaceId: _, ...channel }: Row) => ({
    ...channel,
    hasSecret: secret !== "",
    failing: channel.enabled && isFailing(channel),
  });

  return (
    new Hono<SessionEnv>()
      .onError(refusals)
      .get("/:workspaceId/notifications/channels", requireWorkspaceRole("owner"), async (c) => {
        const rows = await db
          .select()
          .from(notificationChannels)
          .where(eq(notificationChannels.workspaceId, c.get("workspace").id))
          .orderBy(asc(notificationChannels.name), asc(notificationChannels.id));
        return c.json({ channels: rows.map(shown) });
      })
      // With the values of the form, before they are saved.
      .post(
        "/:workspaceId/notifications/test",
        requireWorkspaceRole("owner"),
        jsonBody(destination.extend({ channelId: z.uuid().optional() })),
        async (c) => {
          const input = c.req.valid("json");
          const stored = input.channelId
            ? await find(db, c.get("workspace").id, input.channelId)
            : undefined;
          const { kind, settings, secret } = prepare(input, stored);
          try {
            await kind.send(outgoing, settings, secret, {
              title: "Test from Ratatosk",
              body: "Notifications arrive here.",
              priority: "default",
              url: c.req.header("origin") ?? "",
            });
          } catch (error) {
            if (error instanceof DeliveryError) throw refused(error.message);
            throw error;
          }
          return c.body(null, 204);
        },
      )
      .post(
        "/:workspaceId/notifications/channels",
        requireWorkspaceRole("owner"),
        jsonBody(channelInput),
        async (c) => {
          const workspaceId = c.get("workspace").id;
          const { secret: _, settings: __, ...values } = c.req.valid("json");
          const { settings, secret } = prepare(c.req.valid("json"), undefined);
          const id = await changeWorkspace(db, workspaceId, async (tx) => {
            const [existing] = await tx
              .select({ n: count() })
              .from(notificationChannels)
              .where(eq(notificationChannels.workspaceId, workspaceId));
            if ((existing?.n ?? 0) >= MAX_CHANNELS) {
              throw conflict("too_many", `There can be ${MAX_CHANNELS} channels.`);
            }
            const [row] = await tx
              .insert(notificationChannels)
              .values({
                ...values,
                settings,
                secret: secret && secrets.seal(secret),
                workspaceId,
                createdAt: now(),
              })
              .returning({ id: notificationChannels.id });
            return (row as { id: string }).id;
          });
          return c.json({ id }, 201);
        },
      )
      .put(
        "/:workspaceId/notifications/channels/:channelId",
        requireWorkspaceRole("owner"),
        jsonBody(channelInput),
        async (c) => {
          const workspaceId = c.get("workspace").id;
          const input = c.req.valid("json");
          await changeWorkspace(db, workspaceId, async (tx) => {
            const stored = await find(tx, workspaceId, c.req.param("channelId"));
            const { settings, secret } = prepare(input, stored);
            const { secret: _, settings: __, ...values } = input;
            const sealed = secret && secrets.seal(secret);
            // Another way of sending: what went wrong with the old one says nothing any more.
            const changed =
              input.secret !== "" ||
              input.kind !== stored.kind ||
              JSON.stringify(settings) !==
                JSON.stringify(KINDS[stored.kind].settings.parse(stored.settings));
            if (!input.enabled) await forget(tx, stored.id);
            await tx
              .update(notificationChannels)
              .set({
                ...values,
                settings,
                secret: sealed,
                ...((changed || !input.enabled) && cleared),
              })
              .where(eq(notificationChannels.id, stored.id));
          });
          return c.body(null, 204);
        },
      )
      .post(
        "/:workspaceId/notifications/channels/:channelId/enabled",
        requireWorkspaceRole("owner"),
        jsonBody(z.object({ enabled: z.boolean() })),
        async (c) => {
          const workspaceId = c.get("workspace").id;
          const { enabled } = c.req.valid("json");
          await changeWorkspace(db, workspaceId, async (tx) => {
            const { id } = await find(tx, workspaceId, c.req.param("channelId"));
            if (!enabled) await forget(tx, id);
            await tx
              .update(notificationChannels)
              .set({ enabled, ...(!enabled && cleared) })
              .where(eq(notificationChannels.id, id));
          });
          return c.body(null, 204);
        },
      )
      .delete(
        "/:workspaceId/notifications/channels/:channelId",
        requireWorkspaceRole("owner"),
        async (c) => {
          const workspaceId = c.get("workspace").id;
          await changeWorkspace(db, workspaceId, async (tx) => {
            const { id } = await find(tx, workspaceId, c.req.param("channelId"));
            await tx.delete(notificationChannels).where(eq(notificationChannels.id, id));
          });
          return c.body(null, 204);
        },
      )
  );
}

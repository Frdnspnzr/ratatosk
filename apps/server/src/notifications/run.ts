/**
 * Once a minute (ADR 0116): for every channel, decide what is due and queue it as one message, then
 * send what is waiting, oldest first.
 */
import {
  applyRules,
  composeMessage,
  NOTIFICATION_KEEP_HOURS,
  type NoticeDetails,
} from "@ratatosk/core";
import { and, asc, eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { notificationChannels, notificationMessages, notificationProblems } from "../db/schema.ts";
import { changeWorkspace } from "../lib/domain.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { describeThings, type ThingDescription } from "../monitoring/status.ts";
import { KINDS } from "./kinds/index.ts";
import { DeliveryError } from "./kinds/kind.ts";

export interface NotifyDeps {
  db: Database;
  fetch: typeof fetch;
  secrets: SecretBox;
  now: () => Date;
  appUrl: string;
}

const PAGES: Record<ThingDescription["kind"], { path: string; own: boolean }> = {
  device: { path: "devices", own: true },
  service: { path: "services", own: true },
  storage: { path: "storage", own: true },
  cluster: { path: "clusters", own: false },
  domain: { path: "domains", own: false },
};

/** Decides what every switched-on channel of a workspace has to report, and queues it. */
export function queueNotifications(
  { db, now, appUrl }: Pick<NotifyDeps, "db" | "now" | "appUrl">,
  workspaceId: string,
) {
  const at = now();
  const dashboardUrl = `${appUrl.replace(/\/+$/, "")}/workspaces/${workspaceId}`;
  const urlOf = (id: string, kind: ThingDescription["kind"]) => {
    const { path, own } = PAGES[kind];
    return `${dashboardUrl}/${path}${own ? `/${id}` : ""}`;
  };
  // Under the workspace's lock, so a channel being switched off can't get anything back.
  return changeWorkspace(db, workspaceId, async (tx) => {
    const channels = await tx
      .select()
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.workspaceId, workspaceId),
          eq(notificationChannels.enabled, true),
        ),
      );
    if (channels.length === 0) return;
    const things = await describeThings(tx, workspaceId, at);
    for (const channel of channels) {
      const open = await tx
        .select()
        .from(notificationProblems)
        .where(eq(notificationProblems.channelId, channel.id));
      const result = applyRules(
        channel.rules,
        things,
        open.map((p) => ({ ...p, status: p.status as "down" | "warning" | "unknown" })),
        at,
      );
      await tx.delete(notificationProblems).where(eq(notificationProblems.channelId, channel.id));
      if (result.open.length > 0) {
        await tx
          .insert(notificationProblems)
          .values(
            result.open.map((problem) => ({ ...problem, workspaceId, channelId: channel.id })),
          );
      }
      if (result.notices.length === 0) continue;
      const details = result.notices.flatMap((notice): NoticeDetails[] => {
        const thing = things.get(notice.thingId);
        if (!thing) return [];
        const { name, reason, affects, kind } = thing;
        return [{ ...notice, name, reason, affects, url: urlOf(notice.thingId, kind) }];
      });
      await tx.insert(notificationMessages).values({
        workspaceId,
        channelId: channel.id,
        message: composeMessage(details, { timeZone: channel.timeZone, dashboardUrl }),
        createdAt: at,
      });
    }
  });
}

/** Sends what is waiting for one channel, in order; the first failure ends it until next time. */
async function deliver({ db, fetch, secrets, now }: NotifyDeps, channelId: string) {
  for (;;) {
    const [next] = await db
      .select()
      .from(notificationMessages)
      .where(eq(notificationMessages.channelId, channelId))
      .orderBy(asc(notificationMessages.createdAt), asc(notificationMessages.id))
      .limit(1);
    if (!next) return;
    const done = () => db.delete(notificationMessages).where(eq(notificationMessages.id, next.id));
    if (now().getTime() - next.createdAt.getTime() > NOTIFICATION_KEEP_HOURS * 3_600_000) {
      await done();
      continue;
    }
    // Read again for every message: it may have been changed or switched off meanwhile.
    const [channel] = await db
      .select()
      .from(notificationChannels)
      .where(eq(notificationChannels.id, channelId));
    if (!channel?.enabled) return;
    const record = (values: Partial<typeof notificationChannels.$inferInsert>) =>
      db
        .update(notificationChannels)
        // Not a change somebody made.
        .set({ ...values, updatedAt: channel.updatedAt })
        .where(eq(notificationChannels.id, channelId));
    const kind = KINDS[channel.kind];
    try {
      let secret = "";
      try {
        if (channel.secret) secret = secrets.open(channel.secret);
      } catch {
        throw new DeliveryError("The stored token can't be read. Enter it again.");
      }
      await kind.send(fetch, kind.settings.parse(channel.settings), secret, next.message);
    } catch (error) {
      if (!(error instanceof DeliveryError)) throw error;
      await record({ lastError: error.message, lastErrorAt: now() });
      return;
    }
    await done();
    await record({ lastSuccessAt: now() });
  }
}

/** Every workspace with a switched-on channel. Failures are reported and stop nothing else. */
export async function notifyAll(deps: NotifyDeps, failed: (error: unknown) => void) {
  const channels = () =>
    deps.db
      .select({ id: notificationChannels.id, workspaceId: notificationChannels.workspaceId })
      .from(notificationChannels)
      .where(eq(notificationChannels.enabled, true));
  const all = await channels();
  for (const workspaceId of new Set(all.map((c) => c.workspaceId))) {
    await queueNotifications(deps, workspaceId).catch(failed);
  }
  // Side by side: a server that doesn't answer holds up only its own channel.
  await Promise.all(all.map((channel) => deliver(deps, channel.id).catch(failed)));
}

/** Whether the last attempt to send through a channel failed. */
export const isFailing = (channel: { lastErrorAt: Date | null; lastSuccessAt: Date | null }) =>
  channel.lastErrorAt !== null &&
  (channel.lastSuccessAt === null || channel.lastErrorAt >= channel.lastSuccessAt);

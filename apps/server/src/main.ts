import { serve } from "@hono/node-server";
import { deriveUpdaterToken } from "@ratatosk/updater";
import pino from "pino";
import { createApp } from "./app.ts";
import { createAuth } from "./auth/auth.ts";
import { newInvitationToken } from "./auth/invitations.ts";
import { loadConfig } from "./config.ts";
import { createDatabase } from "./db/client.ts";
import { runMigrations } from "./db/migrate.ts";
import { users } from "./db/schema.ts";
import { createBackgroundJobs } from "./jobs.ts";
import { trustedProxies } from "./lib/client-ip.ts";
import { appOrigin } from "./lib/csrf.ts";
import { SecretBox } from "./lib/secret-box.ts";
import { registerStatusJob } from "./monitoring/job.ts";
import { sourceConnector } from "./sources/connect.ts";
import { registerSourceJob } from "./sources/job.ts";
import { UpdaterClient } from "./system/updater-client.ts";

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });

const { db, close } = createDatabase(config.DATABASE_URL);
await runMigrations(db);
log.info("database migrated");
log.info(
  { origin: appOrigin(config.APP_URL) },
  "state-changing requests are only accepted from this origin (APP_URL)",
);
const updater = config.UPDATER_URL
  ? new UpdaterClient(config.UPDATER_URL, deriveUpdaterToken(config.APP_SECRET))
  : undefined;
const [existing] = await db.select({ id: users.id }).from(users).limit(1);
const setupToken = existing ? undefined : (config.SETUP_TOKEN ?? newInvitationToken().token);
if (setupToken && !config.SETUP_TOKEN) {
  // Always visible, even with a restrictive LOG_LEVEL.
  console.info("First-run setup token:", setupToken);
}
const auth = createAuth({
  setupToken,
  db,
  secret: config.APP_SECRET,
  baseURL: config.APP_URL,
  breachCheck: config.PASSWORD_BREACH_CHECK
    ? {
        fetch: globalThis.fetch,
        onError: (error) => log.warn({ error }, "breached-password check unavailable, allowing"),
      }
    : undefined,
});
const secrets = new SecretBox(config.APP_SECRET);
const jobs = createBackgroundJobs(config, log);
await registerStatusJob(jobs, db, log);
const connector = sourceConnector(globalThis.fetch);
await registerSourceJob(jobs, { db, secrets, connector, now: () => new Date() }, log);
const app = createApp({
  db,
  auth,
  appUrl: config.APP_URL,
  version: config.APP_VERSION,
  webDist: config.WEB_DIST,
  updater,
  probeToken: config.PROBE_TOKEN,
  secrets,
  fetch: globalThis.fetch,
  connector,
  proxies: trustedProxies(config.TRUSTED_PROXIES),
  log,
});
const server = serve({ fetch: app.fetch, port: config.PORT }, ({ port }) => {
  log.info({ port, url: config.APP_URL, version: config.APP_VERSION }, "Ratatosk is listening");
});

async function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  server.close();
  await jobs.stop();
  await close();
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

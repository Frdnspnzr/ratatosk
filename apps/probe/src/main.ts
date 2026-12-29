import { hostname, networkInterfaces } from "node:os";
import { runCheck } from "./checks.ts";
import { reportedInterfaces } from "./interfaces.ts";
import { Probe } from "./probe.ts";
import { scan } from "./scan.ts";
import { systemCheckDeps, systemScanDeps } from "./system.ts";

const env = process.env;
const token = env.PROBE_TOKEN;
if (!token || token.length < 32) throw new Error("PROBE_TOKEN (>= 32 characters) is required");

const appUrl = env.PROBE_APP_URL || "http://127.0.0.1:3000";
const name = env.PROBE_NAME?.trim() || hostname();
const version = env.APP_VERSION || "dev";
const probe = new Probe({
  appUrl,
  token,
  report: () => ({ name, version, interfaces: reportedInterfaces(networkInterfaces()) }),
  fetch: globalThis.fetch,
  log: (message) => console.log(message),
  scan: (ranges) => scan(ranges, systemScanDeps),
  check: ({ config }) => runCheck(config, systemCheckDeps),
});
console.log(`Ratatosk probe ${version} "${name}" reports to ${appUrl}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => process.exit(0));
}

for (;;) {
  const seconds = await probe.report();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

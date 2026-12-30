/** Ping, TCP and HTTP(S) (RAT-12). They only ever read; the machine's parts are injected. */
import type { CheckOutcome, ProbeCheckConfig } from "@ratatosk/core";

export interface Answer {
  outcome: CheckOutcome;
  message: string;
}

export interface HttpAnswer {
  status: number;
  location: string | null;
  /** The start of the body, as far as it was asked for. */
  body: string;
  /** End of the server certificate's validity; null without TLS. */
  certificateEnds: Date | null;
}

export interface CheckDeps {
  /** Runs `ping` once; throws if it can't be started at all. */
  ping: (host: string) => Promise<{ code: number | null; output: string }>;
  /** Resolves once the port accepts a connection. */
  connect: (host: string, port: number) => Promise<void>;
  request: (
    url: string,
    options: { ignoreCertificate: boolean; body: boolean },
  ) => Promise<HttpAnswer>;
  now: () => Date;
}

const MAX_REDIRECTS = 5;
/** Mirrors `CERTIFICATE_WARNING_DAYS` and `isCheckHost`: the probe imports only types. */
const CERTIFICATE_WARNING_DAYS = 14;
const HOST = /^[a-z0-9_:][a-z0-9._:-]*$/i;

const answer = (outcome: CheckOutcome, message = ""): Answer => ({
  outcome,
  message: message.slice(0, 500),
});

export function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  return cause instanceof Error && cause.message ? cause.message : error.message;
}

async function ping(host: string, deps: CheckDeps): Promise<Answer> {
  if (!HOST.test(host)) return answer("unknown", "Not a host name or IP address.");
  let result: Awaited<ReturnType<CheckDeps["ping"]>>;
  try {
    result = await deps.ping(host);
  } catch (error) {
    return answer("unknown", `ping can't be run: ${errorText(error)}`);
  }
  if (result.code === 0) return answer("ok");
  if (/permission|not permitted|are you root/i.test(result.output)) {
    return answer(
      "unknown",
      "The probe isn't allowed to ping. Set the sysctl net.ipv4.ping_group_range on its host.",
    );
  }
  const line = result.output.trim().split("\n")[0] ?? "";
  return answer("failed", /^ping:/.test(line) ? line : "No answer.");
}

async function http(
  config: Extract<ProbeCheckConfig, { type: "http" }>,
  deps: CheckDeps,
): Promise<Answer> {
  const { expectedStatus, text, ignoreCertificate } = config;
  let url = config.url;
  let response: HttpAnswer;
  let ends: Date | null = null;
  for (let redirects = 0; ; redirects++) {
    if (!/^https?:\/\//i.test(url))
      return answer("failed", "Redirected to something else than HTTP.");
    response = await deps.request(url, { ignoreCertificate, body: text !== "" });
    // The certificate that expires first is the one to renew.
    const end = response.certificateEnds;
    if (end && (!ends || end < ends)) ends = end;
    const redirected = response.status >= 300 && response.status < 400 && response.location;
    // With an expected status, the first answer is the one that is judged.
    if (expectedStatus !== null || !redirected) break;
    if (redirects === MAX_REDIRECTS) return answer("failed", "Too many redirects.");
    url = new URL(response.location as string, url).href;
  }
  const { status, body } = response;
  const fine = expectedStatus === null ? status >= 200 && status < 300 : status === expectedStatus;
  if (!fine) return answer("failed", `Answered with status ${status}.`);
  if (text && !body.includes(text))
    return answer("failed", "The expected text isn't in the answer.");
  const warnDays = config.certificateWarningDays ?? CERTIFICATE_WARNING_DAYS;
  if (ends && warnDays > 0) {
    const days = Math.floor((ends.getTime() - deps.now().getTime()) / 86_400_000);
    if (days < warnDays) {
      return answer(
        "warning",
        days < 0 ? "The certificate has expired." : `The certificate expires in ${days} days.`,
      );
    }
  }
  return answer("ok");
}

export async function runCheck(config: ProbeCheckConfig, deps: CheckDeps): Promise<Answer> {
  try {
    switch (config.type) {
      case "ping":
        return await ping(config.host, deps);
      case "tcp":
        await deps.connect(config.host, config.port);
        return answer("ok");
      case "http":
        return await http(config, deps);
      default:
        return answer("unknown", "This probe is too old for this kind of check.");
    }
  } catch (error) {
    return answer("failed", errorText(error));
  }
}

/**
 * What integrations share (ADR 0103): they take an injected `fetch`, only ever read and know
 * nothing about the database.
 */
import type { ReadObject } from "@ratatosk/core";

/** A read that failed; `message` is shown to the user and never contains the credential. */
export class SourceError extends Error {}
/** The credential isn't valid, or not for this. */
export class RefusedError extends SourceError {}

export interface SourceAccess {
  /** Without a trailing slash. */
  url: string;
  username: string;
  secret: string;
  fetch: typeof fetch;
}

export interface Reading {
  objects: ReadObject[];
  warnings: string[];
  /** DHCP servers: what they hand out, in the spelling of `formatAddressSpan`. */
  dhcpRanges?: string[];
}

export const MAX_OBJECTS = 2000;
const TIMEOUT_MS = 10_000;

/** Names come from strangers on the network: no control characters, no endless ones. */
export const cleanText = (value: unknown) =>
  typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Cf}]/gu, "")
        .trim()
        .slice(0, 253)
    : "";

export const getJson = (
  access: SourceAccess,
  path: string,
  /** The `authorization` header, or whatever headers carry the credential. */
  credential: string | Record<string, string>,
) =>
  askJson(access, path, {
    headers: typeof credential === "string" ? { authorization: credential } : credential,
  });

/**
 * Exchanges an OAuth client (id and secret) for a short-lived token. The only request that isn't a
 * `GET` (ADR 0118): it changes nothing there.
 */
export const requestToken = (access: SourceAccess, path: string) =>
  askJson(access, path, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: access.username,
      client_secret: access.secret,
    }),
  });

async function askJson(
  { url, fetch }: SourceAccess,
  path: string,
  init: { method?: "POST"; headers?: Record<string, string>; body?: URLSearchParams },
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${url}${path}`, {
      ...init,
      headers: { ...init.headers, accept: "application/json" },
      // A redirect would carry the credential somewhere else.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError(`Couldn't reach it: ${reason(error)}`);
  }
  if (res.status === 401) throw new RefusedError("The credential was not accepted.");
  if (res.status === 403) throw new RefusedError(`Not allowed to read ${path}.`);
  if (res.status === 429) throw new SourceError("Too many requests: it asks to wait.");
  if (!res.ok) throw new SourceError(`${path} answered ${res.status}.`);
  try {
    return await res.json();
  } catch {
    throw new SourceError(`${path} didn't answer with JSON. Is the address right?`);
  }
}

function reason(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  if (error.name === "TimeoutError") return "no answer in time.";
  const cause = error.cause as { code?: string; message?: string } | undefined;
  return cleanText(cause?.code ?? cause?.message ?? error.message);
}

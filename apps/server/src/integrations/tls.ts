/**
 * Self-signed certificates are accepted by pinning their fingerprint, never by switching checks
 * off: the connection is compared with the pinned one before anything, the credential included,
 * is sent over it.
 */
import { request } from "node:http";
import { isIP } from "node:net";
import { connect, type TLSSocket } from "node:tls";
import { cleanText, SourceError } from "./common.ts";

export interface CertificateInfo {
  /** SHA-256, as `AA:BB:…`. */
  fingerprint: string;
  subject: string;
  issuer: string;
  validTo: string;
  /** Valid by itself: nothing has to be pinned. */
  trusted: boolean;
}

const MAX_ANSWER_BYTES = 16 * 1024 * 1024;

/** A TLS connection whose certificate the caller has to judge. */
function open(url: URL, signal?: AbortSignal | null): Promise<TLSSocket> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise((resolve, reject) => {
    const socket = connect({
      host,
      port: Number(url.port || 443),
      ...(!isIP(host) && { servername: host }),
      rejectUnauthorized: false,
    });
    const abort = () => socket.destroy(signal?.reason ?? new Error("aborted"));
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    socket.once("error", reject);
    socket.once("secureConnect", () => resolve(socket));
  });
}

export async function inspectCertificate(address: string): Promise<CertificateInfo> {
  const url = new URL(address);
  if (url.protocol !== "https:") throw new SourceError("Only https addresses have a certificate.");
  let socket: TLSSocket;
  try {
    socket = await open(url, AbortSignal.timeout(10_000));
  } catch (error) {
    throw new SourceError(`Couldn't reach it: ${cleanText((error as Error).message)}`);
  }
  const certificate = socket.getPeerCertificate();
  const trusted = socket.authorized;
  socket.destroy();
  return {
    fingerprint: certificate.fingerprint256,
    subject: cleanText(String(certificate.subject?.CN ?? "")),
    issuer: cleanText(String(certificate.issuer?.CN ?? certificate.issuer?.O ?? "")),
    validTo: new Date(certificate.valid_to).toISOString(),
    trusted,
  };
}

/** `fetch` for `GET` requests to exactly the server with this certificate. */
export function pinnedFetch(fingerprint: string): typeof fetch {
  return async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.protocol !== "https:") throw new SourceError("Only https can be pinned.");
    const socket = await open(url, init.signal);
    if (socket.getPeerCertificate().fingerprint256 !== fingerprint) {
      socket.destroy();
      throw new SourceError(
        "Its certificate is not the one you accepted. Edit the source to check the new one.",
      );
    }
    return new Promise<Response>((resolve, reject) => {
      const outgoing = request({
        createConnection: () => socket,
        path: `${url.pathname}${url.search}`,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          host: url.host,
          connection: "close",
        },
        signal: init.signal ?? undefined,
      });
      outgoing.on("error", reject);
      outgoing.on("response", (incoming) => {
        const chunks: Buffer[] = [];
        let size = 0;
        incoming.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES)
            outgoing.destroy(new SourceError("The answer is too large."));
          else chunks.push(chunk);
        });
        incoming.on("error", reject);
        incoming.on("end", () => {
          const status = incoming.statusCode ?? 502;
          const body = [204, 304].includes(status) ? null : Buffer.concat(chunks);
          resolve(new Response(body, { status }));
        });
      });
      outgoing.end();
    });
  };
}

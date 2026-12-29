/** Against a server on this machine: pinning is about the real handshake. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectCertificate, pinnedFetch } from "./tls.ts";

const directory = mkdtempSync(join(tmpdir(), "ratatosk-tls-"));
const received: (string | undefined)[] = [];
let server: Server;
let url: string;

beforeAll(async () => {
  const key = join(directory, "key.pem");
  const cert = join(directory, "cert.pem");
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2"],
      ...["-subj", "/CN=pve.example.com", "-keyout", key, "-out", cert],
    ],
    { stdio: "ignore" },
  );
  server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (request, response) => {
      received.push(request.headers.authorization);
      response.end(JSON.stringify({ path: request.url }));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("certificate pinning", () => {
  it("reports a self-signed certificate as not trusted, with its fingerprint", async () => {
    const info = await inspectCertificate(url);
    expect(info).toMatchObject({ subject: "pve.example.com", trusted: false });
    expect(info.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it("reads from the server with the accepted certificate", async () => {
    const { fingerprint } = await inspectCertificate(url);
    const res = await pinnedFetch(fingerprint)(`${url}/a?b=1`, {
      headers: { authorization: "secret" },
    });
    expect(await res.json()).toEqual({ path: "/a?b=1" });
  });

  it("sends nothing to a server with another one", async () => {
    received.length = 0;
    const other = Array(32).fill("00").join(":");
    await expect(pinnedFetch(other)(url, { headers: { authorization: "secret" } })).rejects.toThrow(
      "not the one you accepted",
    );
    expect(received).toEqual([]);
  });

  it("is what a plain fetch refuses", async () => {
    await expect(fetch(url)).rejects.toThrow();
  });
});

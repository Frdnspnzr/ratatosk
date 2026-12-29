/** The parts of scans and checks that touch the machine: sockets, processes, /proc, the resolver. */
import { execFile } from "node:child_process";
import { createSocket, type Socket } from "node:dgram";
import { Resolver } from "node:dns/promises";
import { readFile } from "node:fs/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { createConnection } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import type { TLSSocket } from "node:tls";
import type { CheckDeps, HttpAnswer } from "./checks.ts";
import { ptrAnswers, ptrQuery, reverseName } from "./mdns.ts";
import type { OwnAddress, ScanDeps } from "./scan.ts";

/** "Discard": nobody is expected to answer, the packet only has to be addressed. */
const DISCARD_PORT = 9;
const MDNS_ADDRESS = "224.0.0.251";
const MDNS_PORT = 5353;
const MDNS_WAIT_MS = 1500;

function own(): OwnAddress[] {
  return Object.values(networkInterfaces())
    .flatMap((infos) => infos ?? [])
    .filter((info) => info.family === "IPv4" && !info.internal && info.cidr)
    .map((info) => ({
      ip: info.address,
      mac: info.mac.toLowerCase(),
      prefix: Number(info.cidr?.split("/")[1]),
    }))
    .filter((entry) => entry.mac !== "00:00:00:00:00:00");
}

const send = (socket: Socket, data: Buffer, port: number, address: string) =>
  new Promise<void>((resolve) => socket.send(data, port, address, () => resolve()));

async function poke(ips: readonly string[]) {
  const socket = createSocket("udp4");
  socket.on("error", () => {});
  try {
    for (const ip of ips) await send(socket, Buffer.alloc(0), DISCARD_PORT, ip);
  } finally {
    socket.close();
  }
}

async function mdns(ips: readonly string[]): Promise<Map<string, string>> {
  const wanted = new Map(ips.map((ip) => [reverseName(ip), ip]));
  const names = new Map<string, string>();
  // One socket per interface, so the question goes out into each network.
  const sockets: Socket[] = [];
  await Promise.all(
    own().map(async ({ ip: address }) => {
      const socket = createSocket("udp4");
      sockets.push(socket);
      socket.on("message", (message) => {
        for (const [name, target] of ptrAnswers(message)) {
          const ip = wanted.get(name);
          if (ip) names.set(ip, target);
        }
      });
      try {
        // An interface that can't be used for this is left out; a failed bind only emits `error`.
        await new Promise<void>((resolve, reject) => {
          socket.once("error", reject);
          socket.bind(0, address, resolve);
        });
        socket.on("error", () => {});
        socket.setMulticastInterface(address);
      } catch {
        return;
      }
      for (const name of wanted.keys()) await send(socket, ptrQuery(name), MDNS_PORT, MDNS_ADDRESS);
    }),
  );
  await sleep(MDNS_WAIT_MS);
  for (const socket of sockets) socket.close();
  return names;
}

const resolver = new Resolver({ timeout: 1000, tries: 1 });

export const systemScanDeps: ScanDeps = {
  own,
  poke,
  arpTable: () => readFile("/proc/net/arp", "utf8"),
  sleep: (ms) => sleep(ms),
  reverse: async (ip) => {
    try {
      return (await resolver.reverse(ip))[0] ?? null;
    } catch {
      return null;
    }
  },
  mdns,
};

const CHECK_TIMEOUT_MS = 10_000;
const PING_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 512 * 1024;

const ping: CheckDeps["ping"] = (host) =>
  new Promise((resolve, reject) => {
    execFile("ping", ["-c", "1", host], { timeout: PING_TIMEOUT_MS }, (error, stdout, stderr) => {
      // A string code means it never ran (no such program).
      if (error && typeof error.code === "string") reject(error);
      else
        resolve({
          code: error ? ((error.code as number | undefined) ?? null) : 0,
          output: stderr || (error ? "" : stdout),
        });
    });
  });

const connect: CheckDeps["connect"] = (host, port) =>
  new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(CHECK_TIMEOUT_MS, () => fail(new Error("No answer in time.")));
    socket.once("error", fail);
    socket.once("connect", () => {
      socket.destroy();
      resolve();
    });
  });

const request: CheckDeps["request"] = (url, { ignoreCertificate, body }) =>
  new Promise<HttpAnswer>((resolve, reject) => {
    const send = url.toLowerCase().startsWith("https:") ? httpsRequest : httpRequest;
    const outgoing = send(url, {
      // A new connection every time, so the certificate is the one served now.
      agent: false,
      rejectUnauthorized: !ignoreCertificate,
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      headers: { "user-agent": "Ratatosk" },
    });
    outgoing.on("error", (error) =>
      reject(error.name === "AbortError" ? new Error("No answer in time.") : error),
    );
    outgoing.on("response", (response: IncomingMessage) => {
      const socket = response.socket as Partial<TLSSocket>;
      const validTo = socket.getPeerCertificate?.().valid_to;
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => {
        resolve({
          status: response.statusCode ?? 0,
          location: response.headers.location ?? null,
          body: Buffer.concat(chunks).toString("utf8"),
          certificateEnds: validTo ? new Date(validTo) : null,
        });
        outgoing.destroy();
      };
      if (!body) return done();
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= MAX_BODY_BYTES) done();
      });
      response.on("end", done);
      response.on("error", reject);
    });
    outgoing.end();
  });

export const systemCheckDeps: CheckDeps = { ping, connect, request, now: () => new Date() };

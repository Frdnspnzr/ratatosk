/** The parts of a scan that touch the machine (scan.ts): sockets, /proc and the resolver. */
import { createSocket, type Socket } from "node:dgram";
import { Resolver } from "node:dns/promises";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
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

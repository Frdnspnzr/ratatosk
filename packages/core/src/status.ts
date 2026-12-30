/** Status with causes (ADR 0104): own status first, then what depends on what. */
import type { CheckState } from "./checks.ts";

export const STATUSES = ["ok", "warning", "down", "affected", "unknown", "paused"] as const;
export type Status = (typeof STATUSES)[number];

/** The worst answer; null without any: the thing isn't monitored. */
export function worstState(states: readonly CheckState[]): CheckState | null {
  return (["down", "warning", "unknown", "ok"] as const).find((s) => states.includes(s)) ?? null;
}

export interface StatusThing {
  id: string;
  kind: "device" | "service" | "cluster" | "storage" | "domain";
  /** From its checks; null if it has none. */
  own: CheckState | null;
  paused: boolean;
  /** What it can't work without. */
  dependsOn: readonly string[];
  /** A cluster's nodes: it needs one of them, not all. */
  nodes?: readonly string[];
}

export interface ThingStatus {
  /** Null: not monitored, and nothing it depends on is broken. */
  status: Status | null;
  /** The things that are down by themselves and are why. Never the thing itself. */
  causes: string[];
}

/** Everything reachable along `next`, without the start itself. */
export function reachable(
  start: string,
  next: (id: string) => readonly string[],
): ReadonlySet<string> {
  const seen = new Set<string>();
  const queue = [start];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const other of next(id)) {
      if (!seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  seen.delete(start);
  return seen;
}

export function computeStatuses(things: readonly StatusThing[]): Map<string, ThingStatus> {
  const byId = new Map(things.map((thing) => [thing.id, thing]));
  const depends = new Map(
    things.map((t) => [t.id, reachable(t.id, (id) => byId.get(id)?.dependsOn ?? [])]),
  );
  // What a thing needs, without what needs it back: a cycle in broken data decides nothing.
  const upstream = new Map(
    things.map((t) => [
      t.id,
      [...(depends.get(t.id) ?? [])].flatMap((id) =>
        depends.get(id)?.has(t.id) ? [] : (byId.get(id) ?? []),
      ),
    ]),
  );
  const up = (thing: StatusThing) => upstream.get(thing.id) ?? [];
  const paused = (thing: StatusThing) => thing.paused || up(thing).some((other) => other.paused);

  const clusters = new Map<string, CheckState | null>();
  const broken = (thing: StatusThing) =>
    !paused(thing) &&
    (thing.kind === "cluster" ? clusters.get(thing.id) === "down" : thing.own === "down");
  const statusOf = (thing: StatusThing): Status | null => {
    if (paused(thing)) return "paused";
    if (up(thing).some(broken)) return "affected";
    return thing.kind === "cluster" ? (clusters.get(thing.id) ?? null) : thing.own;
  };
  const nodesOf = (cluster: StatusThing) =>
    (cluster.nodes ?? []).flatMap((id) => byId.get(id) ?? []);

  const clusterState = (cluster: StatusThing): CheckState | null => {
    const nodes = nodesOf(cluster)
      .map(statusOf)
      .filter((status) => status !== "paused");
    const lost = nodes.filter((status) => status === "down" || status === "affected").length;
    if (lost > 0) return lost === nodes.length ? "down" : "warning";
    const monitored = nodes.filter((status) => status !== null);
    if (monitored.length === 0) return null;
    return monitored.every((status) => status === "unknown") ? "unknown" : "ok";
  };
  // A cluster's state can change its nodes' (a node that runs on another cluster): repeat.
  for (let round = 0; round <= things.length; round++) {
    let changed = false;
    for (const cluster of things.filter((t) => t.kind === "cluster")) {
      const state = clusterState(cluster);
      changed ||= state !== (clusters.get(cluster.id) ?? null);
      clusters.set(cluster.id, state);
    }
    if (!changed) break;
  }

  const causesOf = (thing: StatusThing, seen: Set<string>): string[] => {
    if (seen.has(thing.id)) return [];
    seen.add(thing.id);
    const status = statusOf(thing);
    if (thing.kind === "cluster" && (status === "warning" || status === "down")) {
      return nodesOf(thing).flatMap((node) =>
        statusOf(node) === "down" ? [node.id] : causesOf(node, seen),
      );
    }
    if (status !== "affected") return [];
    return up(thing)
      .filter(broken)
      .flatMap((other) => {
        if (other.kind === "cluster") return causesOf(other, seen);
        return statusOf(other) === "down" ? [other.id] : [];
      });
  };

  return new Map(
    things.map((thing) => [
      thing.id,
      {
        status: statusOf(thing),
        causes: [...new Set(causesOf(thing, new Set()))].filter((id) => id !== thing.id),
      },
    ]),
  );
}

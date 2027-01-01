/** Everything monitored, by layers, and what needs attention (RAT-14). */

import { Anchor, Button, Card, Group, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { reachable } from "@ratatosk/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import classes from "../components/status.module.css";
import { StatusMark } from "../components/status.tsx";
import { Empty, ErrorAlert, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatDateTime, formatRelative } from "../format.ts";
import {
  type Inventory,
  type StatusReport,
  serviceLabel,
  useIsOwner,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";
import { STATUS_LABELS } from "../labels.ts";
import { useChannels } from "../notifications.ts";

type Status = keyof typeof STATUS_LABELS;
interface Thing {
  id: string;
  kind: "device" | "cluster" | "service" | "storage" | "domain";
  name: string;
  layer: string;
}

const LAYERS = [
  "Internet",
  "Network",
  "Hosts",
  "Virtual machines",
  "Storage",
  "Services",
  "Domains",
] as const;

function thingsOf(inventory: Inventory): Thing[] {
  const layerOf = (device: Inventory["devices"][number]) => {
    const roles: readonly string[] = device.roles;
    if (roles.includes("internet_gateway")) return "Internet";
    if (["router", "switch", "access_point"].some((r) => roles.includes(r))) return "Network";
    return device.form === "virtual" ? "Virtual machines" : "Hosts";
  };
  return [
    ...inventory.devices.map((d) => ({
      id: d.id,
      kind: "device" as const,
      name: d.name,
      layer: layerOf(d),
    })),
    ...inventory.clusters.map((c) => ({
      id: c.id,
      kind: "cluster" as const,
      name: c.name,
      layer: "Hosts",
    })),
    ...inventory.storages.map((s) => ({
      id: s.id,
      kind: "storage" as const,
      name: s.name,
      layer: "Storage",
    })),
    ...inventory.services.map((s) => ({
      id: s.id,
      kind: "service" as const,
      name: serviceLabel(inventory, s),
      layer: "Services",
    })),
    ...inventory.domains.map((d) => ({
      id: d.id,
      kind: "domain" as const,
      name: d.name,
      layer: "Domains",
    })),
  ];
}

/** The thing itself, what it needs and what needs it. */
function connectedTo(inventory: Inventory, id: string): ReadonlySet<string> {
  const needs = new Map<string, string[]>();
  const neededBy = new Map<string, string[]>();
  const add = (from: string, to: string | null) => {
    if (!to) return;
    needs.set(from, [...(needs.get(from) ?? []), to]);
    neededBy.set(to, [...(neededBy.get(to) ?? []), from]);
  };
  for (const d of inventory.devices) {
    add(d.id, d.runsOnDeviceId);
    add(d.id, d.runsOnClusterId);
    if (d.nodeOfId) add(d.nodeOfId, d.id);
  }
  for (const s of inventory.services) {
    add(s.id, s.hostId);
    add(s.id, s.parentId);
  }
  for (const s of inventory.storages) {
    add(s.id, s.deviceId);
    add(s.id, s.clusterId);
    for (const serviceId of s.serviceIds) add(serviceId, s.id);
  }
  for (const d of inventory.domains) {
    add(d.id, d.serviceId);
    add(d.id, d.deviceId);
  }
  return new Set([
    id,
    ...reachable(id, (x) => needs.get(x) ?? []),
    ...reachable(id, (x) => neededBy.get(x) ?? []),
  ]);
}

function ThingLink({ thing }: { thing: Thing }) {
  const workspaceId = useWorkspaceId();
  return (
    <Anchor
      size="sm"
      renderRoot={(props) =>
        thing.kind === "device" ? (
          <Link
            to="/workspaces/$workspaceId/devices/$deviceId"
            params={{ workspaceId, deviceId: thing.id }}
            {...props}
          />
        ) : thing.kind === "storage" ? (
          <Link
            to="/workspaces/$workspaceId/storage/$storageId"
            params={{ workspaceId, storageId: thing.id }}
            {...props}
          />
        ) : thing.kind === "service" ? (
          <Link
            to="/workspaces/$workspaceId/services/$serviceId"
            params={{ workspaceId, serviceId: thing.id }}
            {...props}
          />
        ) : thing.kind === "domain" ? (
          <Link to="/workspaces/$workspaceId/domains" params={{ workspaceId }} {...props} />
        ) : (
          <Link to="/workspaces/$workspaceId/clusters" params={{ workspaceId }} {...props} />
        )
      }
    >
      {thing.name}
    </Anchor>
  );
}

export function DashboardPage() {
  // Read here, not inside the render callback below: React Query only re-renders a component for
  // fields it read while rendering.
  const { data: report, isError } = useStatus();
  return (
    <Stack gap="lg">
      <PageHeader title="Dashboard" />
      {isError && <ErrorAlert>The status could not be loaded.</ErrorAlert>}
      <FailingChannels />
      <WithInventory>
        {(inventory) => (report ? <Overview inventory={inventory} report={report} /> : null)}
      </WithInventory>
    </Stack>
  );
}

/** Owners hear when notifications don't get through: nothing else would tell them. */
function FailingChannels() {
  const workspaceId = useWorkspaceId();
  const channels = useChannels(useIsOwner());
  const failing = channels.data?.channels.filter((channel) => channel.failing) ?? [];
  if (failing.length === 0) return null;
  return (
    <ErrorAlert>
      Notifications don't get through: {failing.map((channel) => channel.name).join(", ")}.{" "}
      <Anchor
        size="sm"
        renderRoot={(props) => (
          <Link to="/workspaces/$workspaceId/notifications" params={{ workspaceId }} {...props} />
        )}
      >
        See why
      </Anchor>
    </ErrorAlert>
  );
}

function Overview({ inventory, report }: { inventory: Inventory; report: StatusReport }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const things = thingsOf(inventory);
  const byId = new Map(things.map((t) => [t.id, t]));
  const statusOf = (id: string) => report.things[id]?.status ?? null;
  const monitored = things.filter((t) => statusOf(t.id) !== null);

  if (monitored.length === 0) {
    return (
      <Empty>
        Nothing is monitored yet. Add a check on the page of a device or a service, or a source
        under Integrations, and it shows up here.
      </Empty>
    );
  }

  const active = hovered ?? pinned;
  const connected = active ? connectedTo(inventory, active) : null;
  const selected = pinned ? byId.get(pinned) : undefined;

  return (
    <>
      <Attention inventory={inventory} report={report} byId={byId} />
      <Card withBorder padding="lg">
        <Stack gap="md" onKeyDown={(event) => event.key === "Escape" && setPinned(null)}>
          {LAYERS.map((layer) => {
            const row = monitored.filter((t) => t.layer === layer);
            if (row.length === 0) return null;
            return (
              <Group key={layer} align="flex-start" gap="md" role="group" aria-label={layer}>
                <Text size="xs" fw={600} c="dimmed" w={110} pt={9}>
                  {layer}
                </Text>
                <Group gap="xs" flex={1} miw={200}>
                  {row.map((thing) => {
                    const status = statusOf(thing.id) as Status;
                    return (
                      <UnstyledButton
                        key={thing.id}
                        className={classes.chip}
                        data-status={status}
                        data-dimmed={connected && !connected.has(thing.id) ? true : undefined}
                        aria-pressed={pinned === thing.id}
                        aria-label={`${thing.name}, ${STATUS_LABELS[status]}`}
                        onMouseEnter={() => setHovered(thing.id)}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(thing.id)}
                        onBlur={() => setHovered(null)}
                        onClick={() => setPinned(pinned === thing.id ? null : thing.id)}
                      >
                        <Group gap={8} wrap="nowrap">
                          <StatusMark status={status} />
                          <Text size="sm">{thing.name}</Text>
                        </Group>
                      </UnstyledButton>
                    );
                  })}
                </Group>
              </Group>
            );
          })}
          {selected && (
            <Group gap="sm" role="status">
              <Text size="sm" c="dimmed">
                Showing what is connected to
              </Text>
              <ThingLink thing={selected} />
              <Button size="xs" variant="subtle" color="gray" onClick={() => setPinned(null)}>
                Show everything
              </Button>
            </Group>
          )}
        </Stack>
      </Card>
      <Changes report={report} byId={byId} />
    </>
  );
}

function Attention({
  inventory,
  report,
  byId,
}: {
  inventory: Inventory;
  report: StatusReport;
  byId: Map<string, Thing>;
}) {
  const entries = Object.entries(report.things);
  const causes = entries.filter(
    ([id, s]) => s.status === "down" && byId.get(id)?.kind !== "cluster",
  );
  const warnings = entries.filter(([, s]) => s.status === "warning");
  const unknown = entries.filter(([, s]) => s.status === "unknown").length;
  const why = (id: string) =>
    [
      ...inventory.checks
        .filter(
          (c) => (c.deviceId ?? c.serviceId ?? c.storageId) === id && c.state !== "ok" && c.message,
        )
        .map((c) => c.message),
      ...(inventory.devices.find((d) => d.id === id)?.problems ?? []),
      ...(inventory.storages.find((s) => s.id === id)?.problems ?? []),
      ...(inventory.services.find((s) => s.id === id)?.problems ?? []),
      ...inventory.domains.flatMap((d) => (d.id === id && d.message ? d.message : [])),
    ].join(" · ");

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Title order={3}>Needs attention</Title>
        {causes.length + warnings.length === 0 && (
          <Text size="sm">
            {unknown > 0
              ? "Nothing is known to be broken."
              : "Nothing. Everything checked is fine."}
          </Text>
        )}
        {[...causes, ...warnings].map(([id, entry]) => {
          const thing = byId.get(id);
          if (!thing || !entry.status) return null;
          const affected = entries
            .filter(([, other]) => other.causes.includes(id) && other.status === "affected")
            .flatMap(([other]) => byId.get(other) ?? []);
          return (
            <Stack key={id} gap={4}>
              <Group gap="xs">
                <StatusMark status={entry.status} label />
                <ThingLink thing={thing} />
                <Text size="sm" c="dimmed">
                  {why(id)}
                </Text>
              </Group>
              {affected.length > 0 && (
                <Group gap="xs" pl="lg">
                  <Text size="xs" c="dimmed">
                    Affects
                  </Text>
                  {affected.map((other) => (
                    <ThingLink key={other.id} thing={other} />
                  ))}
                </Group>
              )}
            </Stack>
          );
        })}
        {unknown > 0 && (
          <Group gap="xs">
            <StatusMark status="unknown" />
            <Text size="sm" c="dimmed">
              {unknown === 1 ? "1 thing is" : `${unknown} things are`} unknown: there is no recent
              answer.
            </Text>
          </Group>
        )}
      </Stack>
    </Card>
  );
}

function Changes({ report, byId }: { report: StatusReport; byId: Map<string, Thing> }) {
  // Something that starts out fine is not news.
  const events = report.events
    .filter((e) => e.to !== null && !(e.from === null && e.to === "ok"))
    .slice(0, 10);
  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Title order={3}>Recent changes</Title>
        {events.length === 0 && <Text size="sm">None yet.</Text>}
        {events.map((event) => {
          const thing = byId.get(event.thingId);
          const to = event.to as Status;
          return (
            <Group key={event.id} gap="xs">
              <StatusMark status={to} />
              {thing ? <ThingLink thing={thing} /> : <Text size="sm">{event.thingName}</Text>}
              <Text size="sm">{STATUS_LABELS[to]}</Text>
              <Text size="xs" c="dimmed" title={formatDateTime(event.at)}>
                {formatRelative(event.at)}
              </Text>
            </Group>
          );
        })}
      </Stack>
    </Card>
  );
}

import { Button, Group, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api.ts";
import {
  inventoryQuery,
  send,
  serviceLabel,
  useCanEdit,
  useChange,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";
import { STATUS_LABELS } from "../labels.ts";
import classes from "./status.module.css";

type Status = keyof typeof STATUS_LABELS;

/** The shape of a status; give it a word next to it, or `label` to carry it in its name. */
export function StatusMark({ status, label }: { status: Status; label?: boolean }) {
  return (
    <span
      className={`${classes.mark} ${classes[status]}`}
      {...(label
        ? { role: "img", "aria-label": STATUS_LABELS[status], title: STATUS_LABELS[status] }
        : { "aria-hidden": true })}
    />
  );
}

export function StatusText({ status }: { status: Status }) {
  return (
    <Group gap={6} wrap="nowrap">
      <StatusMark status={status} />
      <Text size="sm">{STATUS_LABELS[status]}</Text>
    </Group>
  );
}

/** A thing's status and why, for its page. Nothing for what isn't monitored. */
export function ThingStatusLine({ id }: { id: string }) {
  const report = useStatus();
  const inventory = useQuery(inventoryQuery(useWorkspaceId())).data;
  const entry = report.data?.things[id];
  if (!entry?.status) return null;
  const names = new Map([
    ...[
      ...(inventory?.devices ?? []),
      ...(inventory?.clusters ?? []),
      ...(inventory?.storages ?? []),
      ...(inventory?.domains ?? []),
    ].map((thing) => [thing.id, thing.name] as const),
    ...(inventory
      ? inventory.services.map((s) => [s.id, serviceLabel(inventory, s)] as const)
      : []),
  ]);
  const causes = entry.causes.flatMap((cause) => names.get(cause) ?? []);
  return (
    <Group gap="xs">
      <StatusText status={entry.status} />
      {causes.length > 0 && (
        <Text size="sm" c="dimmed">
          because of {causes.join(", ")}
        </Text>
      )}
    </Group>
  );
}

/** Pausing is maintenance: the thing and what needs it stop counting. */
export function PauseButton({
  kind,
  thing,
}: {
  kind: "device" | "cluster" | "service" | "storage" | "domain";
  thing: { id: string; name: string; paused: boolean };
}) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const pause = useChange(() =>
    send(
      api.workspaces[":workspaceId"].pause.$post({
        param: { workspaceId },
        json: { kind, id: thing.id, paused: !thing.paused },
      }),
    ),
  );
  if (!canEdit) return null;
  return (
    <Button
      size="xs"
      variant="light"
      color="gray"
      loading={pause.isPending}
      aria-label={`${thing.paused ? "Resume" : "Pause"} ${thing.name}`}
      onClick={() => pause.mutate(undefined)}
    >
      {thing.paused ? "Resume" : "Pause"}
    </Button>
  );
}

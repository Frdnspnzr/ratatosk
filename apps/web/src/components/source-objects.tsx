/** What sources have found, and what to make of it (RAT-16). */
import {
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Select,
  Stack,
  Switch,
  Table,
  Text,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { api } from "../api.ts";
import {
  type Inventory,
  mainLocationId,
  send,
  serviceLabel,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { OBJECT_KIND_LABELS, objectStateLabel } from "../labels.ts";
import { ErrorAlert, FormModal } from "./ui.tsx";

const endpoint = api.workspaces[":workspaceId"]["source-objects"].$get;
export type SourceObject = InferResponseType<typeof endpoint, 200>["objects"][number];

export function useSourceObjects() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: ["workspace", workspaceId, "source-objects"],
    queryFn: async () => {
      const res = await endpoint({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 15_000,
  });
}

const assigned = (object: SourceObject) =>
  object.deviceId ?? object.clusterId ?? object.storageId ?? object.serviceId;
const isStorage = (object: SourceObject) =>
  object.kind === "volume" || object.kind === "storage_box";
const isCheck = (object: SourceObject) => object.kind === "healthcheck";
const targetKind = (object: SourceObject) =>
  object.kind === "cluster"
    ? "Cluster"
    : isStorage(object)
      ? "Storage"
      : isCheck(object)
        ? "Service"
        : "Device";
const targetsOf = (inventory: Inventory, object: SourceObject) =>
  object.kind === "cluster"
    ? inventory.clusters
    : isStorage(object)
      ? inventory.storages
      : isCheck(object)
        ? inventory.services.map((s) => ({ id: s.id, name: serviceLabel(inventory, s) }))
        : inventory.devices;

export function SourceObjects({
  inventory,
  objects,
}: {
  inventory: Inventory;
  objects: SourceObject[];
}) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [showIgnored, setShowIgnored] = useState(false);
  const [assigning, setAssigning] = useState<SourceObject | null>(null);

  const shown = objects.filter((object) => showIgnored || !object.ignored);
  const chosen = shown.filter((object) => selected.has(object.id));
  const open = chosen.filter((o) => !assigned(o) && !o.gone);
  // A check belongs to a service that exists.
  const creatable = open.filter((o) => !isCheck(o));
  const suggested = open.filter((o) => o.suggestion);
  // Several checks can go to one service in one step.
  const assignable =
    open.length === chosen.length && (open.length === 1 || open.every(isCheck)) ? open : [];
  const ignoredCount = objects.filter((o) => o.ignored).length;
  const [first] = chosen;
  const done = () => {
    setSelected(new Set());
    setAssigning(null);
  };

  const base = api.workspaces[":workspaceId"]["source-objects"];
  const create = useChange(
    () =>
      send(
        base.create.$post({
          param: { workspaceId },
          json: { ids: creatable.map((o) => o.id), locationId: mainLocationId(inventory) },
        }),
      ),
    done,
  );
  const assign = useChange(
    (assignments: { id: string; targetId: string | null }[]) =>
      send(base.assign.$post({ param: { workspaceId }, json: { assignments } })),
    done,
  );
  const ignore = useChange(
    (ignored: boolean) =>
      send(
        base.ignore.$post({
          param: { workspaceId },
          json: { ids: chosen.map((o) => o.id), ignored },
        }),
      ),
    done,
  );
  const allIgnored = chosen.length > 0 && chosen.every((o) => o.ignored);
  const error = create.error ?? assign.error ?? ignore.error;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Group gap="xs">
          {canEdit && (
            <>
              <Button
                size="xs"
                disabled={creatable.length === 0}
                loading={create.isPending}
                onClick={() => create.mutate(undefined)}
              >
                Create{creatable.length > 0 && ` (${creatable.length})`}
              </Button>
              <Button
                size="xs"
                variant="light"
                disabled={suggested.length === 0}
                loading={assign.isPending}
                onClick={() =>
                  assign.mutate(
                    suggested.map((o) => ({ id: o.id, targetId: o.suggestion as string })),
                  )
                }
              >
                Assign as suggested{suggested.length > 0 && ` (${suggested.length})`}
              </Button>
              <Button
                size="xs"
                variant="light"
                disabled={assignable.length === 0}
                onClick={() => setAssigning(first ?? null)}
              >
                Assign to …
              </Button>
              {chosen.length === 1 && first && assigned(first) && first.kind !== "lease" && (
                <Button
                  size="xs"
                  variant="light"
                  color="gray"
                  onClick={() => assign.mutate([{ id: first.id, targetId: null }])}
                >
                  Unassign
                </Button>
              )}
              <Button
                size="xs"
                variant="light"
                color="gray"
                disabled={chosen.length === 0}
                loading={ignore.isPending}
                onClick={() => ignore.mutate(!allIgnored)}
              >
                {allIgnored ? "Stop ignoring" : "Ignore"}
              </Button>
            </>
          )}
        </Group>
        <Switch
          label={`Show ignored (${ignoredCount})`}
          checked={showIgnored}
          onChange={(e) => setShowIgnored(e.currentTarget.checked)}
        />
      </Group>
      {error && <ErrorAlert>{error.message}</ErrorAlert>}
      <Card withBorder padding={0}>
        <Table.ScrollContainer minWidth={760}>
          <Table verticalSpacing="xs" horizontalSpacing="md">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={40}>
                  <Checkbox
                    aria-label="Select all objects"
                    checked={shown.length > 0 && chosen.length === shown.length}
                    indeterminate={chosen.length > 0 && chosen.length < shown.length}
                    onChange={() =>
                      setSelected(
                        new Set(chosen.length === shown.length ? [] : shown.map((o) => o.id)),
                      )
                    }
                  />
                </Table.Th>
                <Table.Th>Name</Table.Th>
                <Table.Th>Kind</Table.Th>
                <Table.Th>Address</Table.Th>
                <Table.Th>Source</Table.Th>
                <Table.Th>Assigned to</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((object) => (
                <Table.Tr key={object.id}>
                  <Table.Td>
                    <Checkbox
                      aria-label={`Select ${object.name}`}
                      checked={selected.has(object.id)}
                      onChange={() => toggle(object.id)}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs" wrap="nowrap">
                      <Text size="sm">{object.name}</Text>
                      {object.gone && (
                        <Badge variant="outline" color="unknown" tt="none" fw={500}>
                          Gone
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{OBJECT_KIND_LABELS[object.kind]}</Text>
                    {object.state && !object.gone && (
                      <Text size="xs" c="dimmed">
                        {objectStateLabel(object.kind, object.state)}
                        {object.node && ` · on ${object.node}`}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" ff="monospace">
                      {object.addresses[0] ?? "–"}
                    </Text>
                    {object.macs[0] && (
                      <Text size="xs" ff="monospace" c="dimmed">
                        {object.macs[0]}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{object.sourceName}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Assignment inventory={inventory} object={object} />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
      {assigning && (
        <AssignModal
          inventory={inventory}
          object={assigning}
          count={assignable.length}
          saving={assign}
          onAssign={(targetId) => assign.mutate(assignable.map(({ id }) => ({ id, targetId })))}
          onClose={() => {
            assign.reset();
            setAssigning(null);
          }}
        />
      )}
    </Stack>
  );
}

function Assignment({ inventory, object }: { inventory: Inventory; object: SourceObject }) {
  const workspaceId = useWorkspaceId();
  const targets = targetsOf(inventory, object);
  const target = targets.find((t) => t.id === assigned(object));
  if (target) {
    return (
      <Anchor
        size="sm"
        renderRoot={(props) =>
          object.kind === "cluster" ? (
            <Link to="/workspaces/$workspaceId/clusters" params={{ workspaceId }} {...props} />
          ) : isCheck(object) ? (
            <Link
              to="/workspaces/$workspaceId/services/$serviceId"
              params={{ workspaceId, serviceId: target.id }}
              {...props}
            />
          ) : isStorage(object) ? (
            <Link
              to="/workspaces/$workspaceId/storage/$storageId"
              params={{ workspaceId, storageId: target.id }}
              {...props}
            />
          ) : (
            <Link
              to="/workspaces/$workspaceId/devices/$deviceId"
              params={{ workspaceId, deviceId: target.id }}
              {...props}
            />
          )
        }
      >
        {target.name}
      </Anchor>
    );
  }
  const suggestion = targets.find((t) => t.id === object.suggestion);
  return (
    <Text size="sm" c="dimmed">
      {object.ignored ? "Ignored" : suggestion ? `Suggested: ${suggestion.name}` : "Nothing"}
    </Text>
  );
}

function AssignModal({
  inventory,
  object,
  count,
  saving,
  onAssign,
  onClose,
}: {
  inventory: Inventory;
  object: SourceObject;
  count: number;
  saving: { isPending: boolean; error: Error | null };
  onAssign: (targetId: string) => void;
  onClose: () => void;
}) {
  const [targetId, setTargetId] = useState(object.suggestion);
  return (
    <FormModal
      title={count > 1 ? `Assign ${count} checks` : `Assign ${object.name}`}
      onClose={onClose}
      onSubmit={() => targetId && onAssign(targetId)}
      saving={saving}
      submitLabel="Assign"
    >
      <Select
        label={targetKind(object)}
        required
        searchable
        data={targetsOf(inventory, object).map((t) => ({ value: t.id, label: t.name }))}
        value={targetId}
        onChange={setTargetId}
      />
    </FormModal>
  );
}

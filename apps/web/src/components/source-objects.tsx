/** What sources have found, and what to make of it (RAT-16, RAT-40). */
import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Menu,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import { matchesAddress, matchesWords } from "@ratatosk/core";
import { IconDots, IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { InferResponseType } from "hono/client";
import { useMemo, useRef, useState } from "react";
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
import classes from "./source-objects.module.css";
import { Empty, ErrorAlert, FormModal } from "./ui.tsx";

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

const isOpen = (object: SourceObject) => !assigned(object) && !object.gone;
// A check belongs to a service that exists.
const isCreatable = (object: SourceObject) => isOpen(object) && !isCheck(object);
// A lease belongs to whoever has its MAC address.
const isUnassignable = (object: SourceObject) => !!assigned(object) && object.kind !== "lease";

const NO_FILTERS = {
  name: "",
  address: "",
  kind: null as string | null,
  sourceId: null as string | null,
  assignment: "all" as "all" | "assigned" | "unassigned",
};
type Filters = typeof NO_FILTERS;

/** The kinds and sources there are, to choose from. */
function filterOptions(objects: readonly SourceObject[]) {
  const sorted = (values: Map<string, string>) =>
    [...values]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  return {
    kinds: sorted(new Map(objects.map((o) => [o.kind, OBJECT_KIND_LABELS[o.kind]]))),
    sources: sorted(new Map(objects.map((o) => [o.sourceId, o.sourceName]))),
  };
}

const matches = (object: SourceObject, filters: Filters) =>
  (!filters.kind || object.kind === filters.kind) &&
  (!filters.sourceId || object.sourceId === filters.sourceId) &&
  (filters.assignment === "all" || !!assigned(object) === (filters.assignment === "assigned")) &&
  matchesWords(filters.name, object.name) &&
  matchesAddress(filters.address, object.addresses, object.macs);

const ROW_HEIGHT = 56;

export function SourceObjects({
  inventory,
  objects,
  onlyUnassigned = false,
}: {
  inventory: Inventory;
  objects: SourceObject[];
  /** None of the objects is assigned, so there is nothing to filter by that. */
  onlyUnassigned?: boolean;
}) {
  const canEdit = useCanEdit();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [showIgnored, setShowIgnored] = useState(false);
  const [wanted, setWanted] = useState<Filters>(NO_FILTERS);
  const [assigning, setAssigning] = useState<SourceObject[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const available = useMemo(() => filterOptions(objects), [objects]);
  const { shown, filters } = useMemo(() => {
    // What a filter asks for may be gone with the last object that had it.
    const has = (list: { value: string }[], value: string | null) =>
      list.some((option) => option.value === value) ? value : null;
    const filters = {
      ...wanted,
      kind: has(available.kinds, wanted.kind),
      sourceId: has(available.sources, wanted.sourceId),
    };
    return {
      filters,
      shown: objects.filter((o) => (showIgnored || !o.ignored) && matches(o, filters)),
    };
  }, [objects, available, wanted, showIgnored]);
  const total = objects.filter((o) => showIgnored || !o.ignored).length;
  const ignoredCount = objects.filter((o) => o.ignored).length;
  const filtered =
    !!filters.name.trim() ||
    !!filters.address.trim() ||
    !!filters.kind ||
    !!filters.sourceId ||
    filters.assignment !== "all";

  // Only what is in view is changed by the buttons.
  const chosen = shown.filter((object) => selected.has(object.id));
  const open = chosen.filter(isOpen);
  const creatable = chosen.filter(isCreatable);
  const suggested = open.filter((o) => o.suggestion);
  // Several checks can go to one service in one step.
  const assignable =
    open.length === chosen.length && (open.length === 1 || open.every(isCheck)) ? open : [];
  const allIgnored = chosen.length > 0 && chosen.every((o) => o.ignored);

  const { create, assign, ignore, actions, error, isBusy, reset } = useObjectActions(
    inventory,
    (ids) => {
      setSelected((before) => new Set([...before].filter((id) => !ids.includes(id))));
      setAssigning(null);
    },
  );
  const openAssign = (list: SourceObject[]) => {
    reset();
    setAssigning(list);
  };

  const virtualizer = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => shown[index]?.id ?? index,
    overscan: 8,
  });
  const rows = virtualizer.getVirtualItems();
  const before = rows[0]?.start ?? 0;
  const after = virtualizer.getTotalSize() - (rows.at(-1)?.end ?? 0);

  const change = (next: Partial<Filters>) => {
    setWanted({ ...filters, ...next });
    scroller.current?.scrollTo?.({ top: 0 });
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };
  const toggleAll = () => {
    const next = new Set(selected);
    const all = chosen.length === shown.length;
    for (const { id } of shown) all ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  return (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} spacing="sm">
        <TextInput
          aria-label="Filter by name"
          placeholder="Name"
          leftSection={<IconSearch size={16} />}
          value={filters.name}
          onChange={(e) => change({ name: e.currentTarget.value })}
        />
        <TextInput
          aria-label="Filter by address"
          placeholder="IP address, range or MAC"
          leftSection={<IconSearch size={16} />}
          value={filters.address}
          onChange={(e) => change({ address: e.currentTarget.value })}
        />
        <Select
          aria-label="Filter by kind"
          placeholder="All kinds"
          clearable
          searchable
          data={available.kinds}
          value={filters.kind}
          onChange={(kind) => change({ kind })}
        />
        <Select
          aria-label="Filter by source"
          placeholder="All sources"
          clearable
          searchable
          data={available.sources}
          value={filters.sourceId}
          onChange={(sourceId) => change({ sourceId })}
        />
      </SimpleGrid>
      <Group justify="space-between">
        <Group gap="md">
          {!onlyUnassigned && (
            <SegmentedControl
              size="xs"
              aria-label="Filter by assignment"
              data={[
                { value: "all", label: "All" },
                { value: "assigned", label: "Assigned" },
                { value: "unassigned", label: "Not assigned" },
              ]}
              value={filters.assignment}
              onChange={(value) => change({ assignment: value as Filters["assignment"] })}
            />
          )}
          <Text size="sm" c="dimmed" role="status">
            {filtered ? `${shown.length} of ${total} objects` : `${total} objects`}
            {chosen.length > 0 && `, ${chosen.length} selected`}
          </Text>
          {filtered && (
            <Button
              size="compact-sm"
              variant="subtle"
              color="gray"
              onClick={() => change(NO_FILTERS)}
            >
              Clear filters
            </Button>
          )}
        </Group>
        <Switch
          label={`Show ignored (${ignoredCount})`}
          checked={showIgnored}
          onChange={(e) => setShowIgnored(e.currentTarget.checked)}
        />
      </Group>
      {canEdit && (
        <Group gap="xs">
          <Button
            size="xs"
            disabled={creatable.length === 0}
            loading={create.isPending}
            onClick={() => actions.create(creatable, chosen)}
          >
            Create{creatable.length > 0 && ` (${creatable.length})`}
          </Button>
          <Button
            size="xs"
            variant="light"
            disabled={suggested.length === 0}
            loading={assign.isPending}
            onClick={() => actions.assignSuggested(suggested, chosen)}
          >
            Assign as suggested{suggested.length > 0 && ` (${suggested.length})`}
          </Button>
          <Button
            size="xs"
            variant="light"
            disabled={assignable.length === 0}
            onClick={() => openAssign(assignable)}
          >
            Assign to …
          </Button>
          {chosen.length === 1 && chosen.every(isUnassignable) && (
            <Button
              size="xs"
              variant="light"
              color="gray"
              onClick={() => actions.assignTo(chosen, null)}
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
            onClick={() => actions.ignore(chosen, !allIgnored)}
          >
            {allIgnored ? "Stop ignoring" : "Ignore"}
          </Button>
        </Group>
      )}
      {error && !assigning && <ErrorAlert>{error.message}</ErrorAlert>}
      {shown.length === 0 ? (
        <Empty>
          {filtered ? "No object matches the filters." : "Every object here is ignored."}
        </Empty>
      ) : (
        <Card withBorder padding={0}>
          <div ref={scroller} className={classes.scroll}>
            <Table
              className={classes.table}
              verticalSpacing="xs"
              horizontalSpacing="md"
              aria-label="Objects"
              aria-rowcount={shown.length + 1}
            >
              <Table.Thead className={classes.head}>
                <Table.Tr aria-rowindex={1}>
                  {canEdit && (
                    <Table.Th w={52}>
                      <Checkbox
                        aria-label="Select all objects"
                        checked={chosen.length === shown.length}
                        indeterminate={chosen.length > 0 && chosen.length < shown.length}
                        onChange={toggleAll}
                      />
                    </Table.Th>
                  )}
                  <Table.Th>Name</Table.Th>
                  <Table.Th w="17%">Kind</Table.Th>
                  <Table.Th w="22%">Address</Table.Th>
                  <Table.Th w="13%">Source</Table.Th>
                  <Table.Th w="20%">Assigned to</Table.Th>
                  {canEdit && <Table.Th w={60} />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {before > 0 && <Spacer height={before} />}
                {rows.map(({ index, key }) => {
                  const object = shown[index];
                  return (
                    object && (
                      <Table.Tr
                        key={key}
                        ref={virtualizer.measureElement}
                        data-index={index}
                        aria-rowindex={index + 2}
                      >
                        {canEdit && (
                          <Table.Td>
                            <Checkbox
                              aria-label={`Select ${object.name}`}
                              checked={selected.has(object.id)}
                              onChange={() => toggle(object.id)}
                            />
                          </Table.Td>
                        )}
                        <ObjectCells object={object} address={filters.address} />
                        <Table.Td>
                          <Assignment
                            inventory={inventory}
                            object={object}
                            onAssign={canEdit ? () => openAssign([object]) : undefined}
                          />
                        </Table.Td>
                        {canEdit && (
                          <Table.Td>
                            <ObjectMenu
                              inventory={inventory}
                              object={object}
                              busy={isBusy(object.id)}
                              actions={actions}
                              onAssign={() => openAssign([object])}
                            />
                          </Table.Td>
                        )}
                      </Table.Tr>
                    )
                  );
                })}
                {after > 0 && <Spacer height={after} />}
              </Table.Tbody>
            </Table>
          </div>
        </Card>
      )}
      {assigning?.[0] && (
        <AssignModal
          inventory={inventory}
          object={assigning[0]}
          count={assigning.length}
          saving={assign}
          onAssign={(targetId) => actions.assignTo(assigning, targetId)}
          onClose={() => {
            reset();
            setAssigning(null);
          }}
        />
      )}
    </Stack>
  );
}

/** Takes the room of the rows that aren't in view. */
const Spacer = ({ height }: { height: number }) => (
  <tr aria-hidden className={classes.spacer}>
    <td colSpan={7} style={{ height }} />
  </tr>
);

/** The changes to objects. `onDone` gets the ids of those that were dealt with. */
function useObjectActions(inventory: Inventory, onDone: (ids: string[]) => void) {
  const workspaceId = useWorkspaceId();
  const base = api.workspaces[":workspaceId"]["source-objects"];
  const param = { workspaceId };
  const idsOf = (objects: readonly SourceObject[]) => objects.map((o) => o.id);

  const create = useChange((ids: string[]) =>
    send(base.create.$post({ param, json: { ids, locationId: mainLocationId(inventory) } })),
  );
  const assign = useChange((assignments: { id: string; targetId: string | null }[]) =>
    send(base.assign.$post({ param, json: { assignments } })),
  );
  const ignore = useChange((json: { ids: string[]; ignored: boolean }) =>
    send(base.ignore.$post({ param, json })),
  );
  /** Only the outcome of the last change is shown. */
  const reset = () => {
    for (const change of [create, assign, ignore]) if (!change.isPending) change.reset();
  };
  const done = (objects: readonly SourceObject[]) => ({ onSuccess: () => onDone(idsOf(objects)) });

  return {
    create,
    assign,
    ignore,
    reset,
    error: create.error ?? assign.error ?? ignore.error,
    isBusy: (id: string) =>
      (create.isPending && create.variables.includes(id)) ||
      (assign.isPending && assign.variables.some((a) => a.id === id)) ||
      (ignore.isPending && ignore.variables.ids.includes(id)),
    /** `chosen`: everything that was selected for it, if that is more than what it applies to. */
    actions: {
      create: (objects: SourceObject[], chosen = objects) => {
        reset();
        create.mutate(idsOf(objects), done(chosen));
      },
      assignSuggested: (objects: SourceObject[], chosen = objects) => {
        reset();
        assign.mutate(
          objects.map((o) => ({ id: o.id, targetId: o.suggestion })),
          done(chosen),
        );
      },
      assignTo: (objects: SourceObject[], targetId: string | null) => {
        reset();
        assign.mutate(
          objects.map(({ id }) => ({ id, targetId })),
          done(objects),
        );
      },
      ignore: (objects: SourceObject[], ignored: boolean) => {
        reset();
        ignore.mutate({ ids: idsOf(objects), ignored }, done(objects));
      },
    },
  };
}

/** What can be done with one object; only what applies to it. */
function ObjectMenu({
  inventory,
  object,
  busy,
  actions,
  onAssign,
}: {
  inventory: Inventory;
  object: SourceObject;
  busy: boolean;
  actions: ReturnType<typeof useObjectActions>["actions"];
  onAssign: () => void;
}) {
  const suggestion =
    isOpen(object) && targetsOf(inventory, object).find((t) => t.id === object.suggestion);
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <ActionIcon aria-label={`Actions for ${object.name}`} loading={busy}>
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {isCreatable(object) && (
          <Menu.Item onClick={() => actions.create([object])}>
            Create {targetKind(object).toLowerCase()}
          </Menu.Item>
        )}
        {suggestion && (
          <Menu.Item onClick={() => actions.assignSuggested([object])}>
            Assign to {suggestion.name}
          </Menu.Item>
        )}
        {isOpen(object) && <Menu.Item onClick={onAssign}>Assign to …</Menu.Item>}
        {isUnassignable(object) && (
          <Menu.Item onClick={() => actions.assignTo([object], null)}>Unassign</Menu.Item>
        )}
        <Menu.Item onClick={() => actions.ignore([object], !object.ignored)}>
          {object.ignored ? "Stop ignoring" : "Ignore"}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

/** Name, kind, address and source. Of several addresses, the one that was searched for. */
function ObjectCells({ object, address }: { object: SourceObject; address: string }) {
  const main = object.addresses.find((a) => matchesAddress(address, [a])) ?? object.addresses[0];
  const mac = object.macs.find((m) => matchesAddress(address, [], [m])) ?? object.macs[0];
  const more = object.addresses.length - 1;
  return (
    <>
      <Table.Td>
        <Group gap="xs" wrap="nowrap">
          <Text size="sm" truncate title={object.name}>
            {object.name}
          </Text>
          {object.gone && (
            <Badge variant="outline" color="unknown" tt="none" fw={500} flex="none">
              Gone
            </Badge>
          )}
        </Group>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{OBJECT_KIND_LABELS[object.kind]}</Text>
        {object.state && !object.gone && (
          <Text size="xs" c="dimmed" truncate>
            {objectStateLabel(object.kind, object.state)}
            {object.node && ` · on ${object.node}`}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Group gap={6} wrap="nowrap">
          <Text size="sm" ff="monospace" truncate title={main}>
            {main ?? "–"}
          </Text>
          {more > 0 && (
            <Text size="xs" c="dimmed" flex="none" title={object.addresses.join("\n")}>
              +{more}
            </Text>
          )}
        </Group>
        {mac && (
          <Text size="xs" ff="monospace" c="dimmed" truncate>
            {mac}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Text size="sm" truncate title={object.sourceName}>
          {object.sourceName}
        </Text>
      </Table.Td>
    </>
  );
}

function Assignment({
  inventory,
  object,
  onAssign,
}: {
  inventory: Inventory;
  object: SourceObject;
  /** Left out for who may only look. */
  onAssign: (() => void) | undefined;
}) {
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
  const text = object.ignored
    ? "Ignored"
    : suggestion
      ? `Suggested: ${suggestion.name}`
      : "Nothing";
  if (!onAssign || object.ignored || object.gone) {
    return (
      <Text size="sm" c="dimmed">
        {text}
      </Text>
    );
  }
  return (
    <Anchor
      component="button"
      type="button"
      size="sm"
      c="dimmed"
      ta="left"
      underline="always"
      aria-label={`${text}, assign ${object.name}`}
      onClick={onAssign}
    >
      {text}
    </Anchor>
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
        data-autofocus
        data={targetsOf(inventory, object).map((t) => ({ value: t.id, label: t.name }))}
        value={targetId}
        onChange={setTargetId}
      />
    </FormModal>
  );
}

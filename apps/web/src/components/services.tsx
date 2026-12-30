/** Services as trees (RAT-11), and their form. */
import { Anchor, Group, MultiSelect, Select, Stack, Textarea, TextInput } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import {
  type Inventory,
  type Service,
  send,
  serviceLabel,
  servicesIn,
  useChange,
  useStatus,
  useWorkspaceId,
} from "../inventory.ts";
import { StatusMark } from "./status.tsx";
import { FormModal } from "./ui.tsx";

/** `text` is for places where nothing around the link says which server is meant. */
export function ServiceLink({ service, text }: { service: Service; text?: string }) {
  const workspaceId = useWorkspaceId();
  const status = useStatus().data?.things[service.id]?.status;
  return (
    <Group gap={6} wrap="nowrap">
      {status && <StatusMark status={status} label />}
      <Anchor
        size="sm"
        renderRoot={(props) => (
          <Link
            to="/workspaces/$workspaceId/services/$serviceId"
            params={{ workspaceId, serviceId: service.id }}
            {...props}
          />
        )}
      >
        {text ?? service.name}
      </Anchor>
    </Group>
  );
}

/** Everything that runs in a host or service, to any depth. */
export function ServiceTree({ inventory, parentId }: { inventory: Inventory; parentId: string }) {
  const children = servicesIn(inventory, parentId);
  if (children.length === 0) return null;
  return (
    <Stack component="ul" gap={6} m={0} pl="lg" style={{ listStyle: "none" }}>
      {children.map((service) => (
        <li key={service.id}>
          <Stack gap={6}>
            <ServiceLink service={service} />
            <ServiceTree inventory={inventory} parentId={service.id} />
          </Stack>
        </li>
      ))}
    </Stack>
  );
}

export function ServiceModal({
  inventory,
  service,
  initialPlace = null,
  onClose,
}: {
  inventory: Inventory;
  service?: Service;
  /** "d:<device>" or "s:<service>". */
  initialPlace?: string | null;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(service?.name ?? "");
  const [place, setPlace] = useState(
    service?.hostId
      ? `d:${service.hostId}`
      : service?.parentId
        ? `s:${service.parentId}`
        : initialPlace,
  );
  const [managedById, setManagedBy] = useState(service?.managedById ?? null);
  const [urls, setUrls] = useState(service?.urls.join("\n") ?? "");
  const [notes, setNotes] = useState(service?.notes ?? "");
  const [storageIds, setStorageIds] = useState(
    inventory.storages.filter((s) => service && s.serviceIds.includes(service.id)).map((s) => s.id),
  );
  const others = inventory.services
    .filter((s) => s.id !== service?.id)
    .map((s) => ({ id: s.id, label: serviceLabel(inventory, s) }));

  const save = useChange(async () => {
    const json = {
      name,
      hostId: place?.startsWith("d:") ? place.slice(2) : null,
      parentId: place?.startsWith("s:") ? place.slice(2) : null,
      managedById,
      urls: urls.split(/\s+/).filter(Boolean),
      notes,
      storageIds,
    };
    const services = api.workspaces[":workspaceId"].services;
    return send(
      service
        ? services[":serviceId"].$put({ param: { workspaceId, serviceId: service.id }, json })
        : services.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={service ? `Edit ${serviceLabel(inventory, service)}` : "Add a service"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Select
        label="Runs in"
        required
        searchable
        data={[
          {
            group: "Servers",
            items: inventory.devices
              .filter((d) => d.roles.includes("server"))
              .map((d) => ({ value: `d:${d.id}`, label: d.name })),
          },
          { group: "Services", items: others.map((s) => ({ value: `s:${s.id}`, label: s.label })) },
        ]}
        value={place}
        onChange={setPlace}
      />
      <Select
        label="Managed by"
        description="For information only"
        clearable
        data={others.map((s) => ({ value: s.id, label: s.label }))}
        value={managedById}
        onChange={setManagedBy}
      />
      {inventory.storages.length > 0 && (
        <MultiSelect
          label="Storage"
          description="What it keeps its data on"
          searchable
          data={inventory.storages.map((s) => ({ value: s.id, label: s.name }))}
          value={storageIds}
          onChange={setStorageIds}
        />
      )}
      <Textarea
        label="URLs"
        description="One per line"
        autosize
        minRows={2}
        value={urls}
        onChange={(e) => setUrls(e.currentTarget.value)}
      />
      <Textarea
        label="Notes"
        autosize
        minRows={2}
        value={notes}
        onChange={(e) => setNotes(e.currentTarget.value)}
      />
    </FormModal>
  );
}

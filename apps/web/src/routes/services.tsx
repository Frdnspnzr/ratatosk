/** Services: what runs where, and a page per service (RAT-11). */
import { Anchor, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { ChecksCard } from "../components/checks.tsx";
import { DomainsCard } from "../components/domains.tsx";
import { ServiceLink, ServiceModal, ServiceTree } from "../components/services.tsx";
import { PauseButton, ThingStatusLine } from "../components/status.tsx";
import { StorageLink } from "../components/storages.tsx";
import { DeleteButton, Empty, PageHeader, WithInventory } from "../components/ui.tsx";
import {
  type Inventory,
  type Service,
  send,
  serviceLabel,
  servicesIn,
  useCanEdit,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { objectStateLabel } from "../labels.ts";

/** The checks of sources assigned to it, as their source says they are. */
function HealthchecksCard({ service }: { service: Service }) {
  const workspaceId = useWorkspaceId();
  if (service.sources.length === 0) return null;
  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={3}>Healthchecks</Title>
          <Anchor
            size="sm"
            renderRoot={(props) => (
              <Link
                to="/workspaces/$workspaceId/integrations"
                params={{ workspaceId }}
                {...props}
              />
            )}
          >
            Assign
          </Anchor>
        </Group>
        {service.sources.map((source) => (
          <Text key={source.objectId} size="sm">
            {source.name}
            <Text span c="dimmed">
              {" · "}
              {source.gone
                ? "Gone"
                : source.state
                  ? objectStateLabel(source.kind, source.state)
                  : "Known"}
              {" · "}
              {source.sourceName}
            </Text>
          </Text>
        ))}
      </Stack>
    </Card>
  );
}

function DeviceLink({ id, inventory }: { id: string; inventory: Inventory }) {
  const workspaceId = useWorkspaceId();
  const device = inventory.devices.find((d) => d.id === id);
  if (!device) return null;
  return (
    <Anchor
      fw={600}
      renderRoot={(props) => (
        <Link
          to="/workspaces/$workspaceId/devices/$deviceId"
          params={{ workspaceId, deviceId: id }}
          {...props}
        />
      )}
    >
      {device.name}
    </Anchor>
  );
}

export function ServicesPage() {
  return <WithInventory>{(inventory) => <List inventory={inventory} />}</WithInventory>;
}

function List({ inventory }: { inventory: Inventory }) {
  const canEdit = useCanEdit();
  const [adding, setAdding] = useState(false);
  const hosts = inventory.devices.filter((d) => servicesIn(inventory, d.id).length > 0);
  return (
    <Stack gap="lg">
      <PageHeader title="Services">
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add service
          </Button>
        )}
      </PageHeader>
      {hosts.length === 0 && (
        <Empty>No services yet. They run on devices with the role server.</Empty>
      )}
      {hosts.map((host) => (
        <Card key={host.id} withBorder padding="lg">
          <Stack gap="sm">
            <DeviceLink id={host.id} inventory={inventory} />
            <ServiceTree inventory={inventory} parentId={host.id} />
          </Stack>
        </Card>
      ))}
      {adding && <ServiceModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

export function ServicePage() {
  const { serviceId } = useParams({ strict: false }) as { serviceId: string };
  return (
    <WithInventory>
      {(inventory) => {
        const service = inventory.services.find((s) => s.id === serviceId);
        return service ? (
          // Keyed, so dialogs don't move along to another service.
          <Details key={service.id} inventory={inventory} service={service} />
        ) : (
          <Empty>There is no such service.</Empty>
        );
      }}
    </WithInventory>
  );
}

function Details({ inventory, service }: { inventory: Inventory; service: Service }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  const [dialog, setDialog] = useState<"edit" | "add" | null>(null);
  const deletion = useChange(
    () =>
      send(
        api.workspaces[":workspaceId"].services[":serviceId"].$delete({
          param: { workspaceId, serviceId: service.id },
        }),
      ),
    () => navigate({ to: "/workspaces/$workspaceId/services", params: { workspaceId } }),
  );
  const parent = inventory.services.find((s) => s.id === service.parentId);
  const manager = inventory.services.find((s) => s.id === service.managedById);
  const storages = inventory.storages.filter((s) => s.serviceIds.includes(service.id));

  return (
    <Stack gap="lg">
      <PageHeader title={service.name}>
        {canEdit && (
          <>
            <PauseButton kind="service" thing={service} />
            <Button size="xs" variant="light" onClick={() => setDialog("edit")}>
              Edit
            </Button>
            <DeleteButton what={serviceLabel(inventory, service)} deletion={deletion} />
          </>
        )}
      </PageHeader>
      <ThingStatusLine id={service.id} />
      <Card withBorder padding="lg">
        <Stack gap="sm">
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              Runs in
            </Text>
            {parent && <ServiceLink service={parent} text={serviceLabel(inventory, parent)} />}
            {service.hostId && <DeviceLink id={service.hostId} inventory={inventory} />}
          </Group>
          {manager && (
            <Group gap="xs">
              <Text size="sm" c="dimmed">
                Managed by
              </Text>
              <ServiceLink service={manager} text={serviceLabel(inventory, manager)} />
            </Group>
          )}
          {storages.length > 0 && (
            <Group gap="xs">
              <Text size="sm" c="dimmed">
                Storage
              </Text>
              {storages.map((storage) => (
                <StorageLink key={storage.id} storage={storage} />
              ))}
            </Group>
          )}
          {service.urls.map((url) => (
            <Anchor key={url} href={url} target="_blank" rel="noreferrer" size="sm">
              {url}
            </Anchor>
          ))}
          {service.notes && (
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {service.notes}
            </Text>
          )}
        </Stack>
      </Card>
      <Card withBorder padding="lg">
        <Stack gap="md">
          <Group justify="space-between">
            <Title order={3}>Runs inside</Title>
            {canEdit && (
              <Button
                size="xs"
                variant="light"
                leftSection={<IconPlus size={14} />}
                onClick={() => setDialog("add")}
              >
                Add service
              </Button>
            )}
          </Group>
          {servicesIn(inventory, service.id).length === 0 ? (
            <Text size="sm" c="dimmed">
              Nothing.
            </Text>
          ) : (
            <ServiceTree inventory={inventory} parentId={service.id} />
          )}
        </Stack>
      </Card>
      <HealthchecksCard service={service} />
      <DomainsCard inventory={inventory} target={{ serviceId: service.id }} />
      <ChecksCard
        target={{ serviceId: service.id, deviceId: null, storageId: null }}
        checks={inventory.checks}
        suggestions={service.urls.map((url) => ({
          type: "http" as const,
          url,
          expectedStatus: null,
          text: "",
          ignoreCertificate: false,
        }))}
      />
      {dialog === "edit" && (
        <ServiceModal inventory={inventory} service={service} onClose={() => setDialog(null)} />
      )}
      {dialog === "add" && (
        <ServiceModal
          inventory={inventory}
          initialPlace={`s:${service.id}`}
          onClose={() => setDialog(null)}
        />
      )}
    </Stack>
  );
}

/** DNS names and whether they still point where they should (RAT-26). */
import { Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import { DomainModal, expectationText } from "../components/domains.tsx";
import { PauseButton, ThingStatusLine } from "../components/status.tsx";
import { DeleteButton, Empty, ErrorAlert, PageHeader, WithInventory } from "../components/ui.tsx";
import { formatDateTime, formatRelative } from "../format.ts";
import {
  type Domain,
  type Inventory,
  send,
  useCanEdit,
  useChange,
  useIsOwner,
  useWorkspaceId,
} from "../inventory.ts";

export function DomainsPage() {
  return <WithInventory>{(inventory) => <List inventory={inventory} />}</WithInventory>;
}

function List({ inventory }: { inventory: Inventory }) {
  const isOwner = useIsOwner();
  const [adding, setAdding] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader title="Domains">
        {isOwner && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
            Add domain
          </Button>
        )}
      </PageHeader>
      {inventory.domains.length === 0 && (
        <Empty>
          No domain yet. Add a DNS name and where it should point; Ratatosk looks every five
          minutes.
        </Empty>
      )}
      {inventory.domains.map((domain) => (
        <DomainCard key={domain.id} inventory={inventory} domain={domain} />
      ))}
      {adding && <DomainModal inventory={inventory} onClose={() => setAdding(false)} />}
    </Stack>
  );
}

function DomainCard({ inventory, domain }: { inventory: Inventory; domain: Domain }) {
  const workspaceId = useWorkspaceId();
  const canEdit = useCanEdit();
  const isOwner = useIsOwner();
  const [editing, setEditing] = useState(false);
  const one = api.workspaces[":workspaceId"].domains[":domainId"];
  const param = { workspaceId, domainId: domain.id };
  const lookup = useChange(() => send(one.lookup.$post({ param })));
  const deletion = useChange(() => send(one.$delete({ param })));
  const found = domain.found && [...domain.found.cnames, ...domain.found.addresses];

  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Group justify="space-between">
          <Group gap="sm">
            <Title order={3}>{domain.name}</Title>
            <ThingStatusLine id={domain.id} />
          </Group>
          <Group gap="xs">
            {canEdit && (
              <Button
                size="xs"
                variant="light"
                color="gray"
                loading={lookup.isPending}
                aria-label={`Look up ${domain.name} now`}
                onClick={() => lookup.mutate(undefined)}
              >
                Look up now
              </Button>
            )}
            <PauseButton kind="domain" thing={domain} />
            {isOwner && (
              <>
                <Button
                  size="xs"
                  variant="light"
                  aria-label={`Edit ${domain.name}`}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </Button>
                <DeleteButton what={domain.name} deletion={deletion} />
              </>
            )}
          </Group>
        </Group>
        {domain.message && <Text size="sm">{domain.message}</Text>}
        <Text size="sm" c="dimmed">
          Should point at: {expectationText(inventory, domain)}
        </Text>
        <Text size="sm" c="dimmed">
          {found && found.length > 0 ? `Found: ${found.join(", ")} · ` : ""}
          Asks {domain.resolver ?? "a public resolver"}
          {domain.lookedUpAt && (
            <span title={formatDateTime(domain.lookedUpAt)}>
              {" · "}Looked up {formatRelative(domain.lookedUpAt)}
            </span>
          )}
        </Text>
        {domain.notes && (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {domain.notes}
          </Text>
        )}
        {lookup.error && <ErrorAlert>{lookup.error.message}</ErrorAlert>}
      </Stack>
      {editing && (
        <DomainModal inventory={inventory} domain={domain} onClose={() => setEditing(false)} />
      )}
    </Card>
  );
}

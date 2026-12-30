/** Domains: their form, and what points at a thing, for its page (RAT-26). */
import {
  Anchor,
  Card,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import {
  type Domain,
  type Inventory,
  send,
  serviceLabel,
  useChange,
  useWorkspaceId,
} from "../inventory.ts";
import { StatusMark } from "./status.tsx";
import { FormModal } from "./ui.tsx";

type Kind = "service" | "device" | "addresses" | "cname";

const kindOf = (domain: Domain): Kind =>
  domain.serviceId ? "service" : domain.deviceId ? "device" : domain.cname ? "cname" : "addresses";

/** Where it should point, in words. */
export function expectationText(inventory: Inventory, domain: Domain): string {
  if (domain.cname) return `CNAME to ${domain.cname}`;
  if (domain.addresses.length > 0) return domain.addresses.join(", ");
  const service = inventory.services.find((s) => s.id === domain.serviceId);
  if (service) return `Where ${serviceLabel(inventory, service)} runs`;
  const device = inventory.devices.find((d) => d.id === domain.deviceId);
  return device?.name ?? "";
}

export function DomainsCard({
  inventory,
  target,
}: {
  inventory: Inventory;
  target: { serviceId: string } | { deviceId: string };
}) {
  const workspaceId = useWorkspaceId();
  const pointing = inventory.domains.filter((d) =>
    "serviceId" in target ? d.serviceId === target.serviceId : d.deviceId === target.deviceId,
  );
  if (pointing.length === 0) return null;
  return (
    <Card withBorder padding="lg">
      <Stack gap="xs">
        <Title order={3}>Domains</Title>
        {pointing.map((domain) => (
          <Group key={domain.id} gap="xs">
            <StatusMark status={domain.paused ? "paused" : domain.state} label />
            <Anchor
              size="sm"
              renderRoot={(props) => (
                <Link to="/workspaces/$workspaceId/domains" params={{ workspaceId }} {...props} />
              )}
            >
              {domain.name}
            </Anchor>
            <Text size="sm" c="dimmed">
              {domain.message}
            </Text>
          </Group>
        ))}
      </Stack>
    </Card>
  );
}

export function DomainModal({
  inventory,
  domain,
  onClose,
}: {
  inventory: Inventory;
  domain?: Domain;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(domain?.name ?? "");
  const [kind, setKind] = useState<Kind>(domain ? kindOf(domain) : "service");
  const [serviceId, setServiceId] = useState(domain?.serviceId ?? null);
  const [deviceId, setDeviceId] = useState(domain?.deviceId ?? null);
  const [addresses, setAddresses] = useState(domain?.addresses.join("\n") ?? "");
  const [cname, setCname] = useState(domain?.cname ?? "");
  const [resolver, setResolver] = useState(domain?.resolver ?? "");
  const [notes, setNotes] = useState(domain?.notes ?? "");

  const save = useChange(async () => {
    const expectation =
      kind === "service"
        ? { type: kind, serviceId: serviceId ?? "" }
        : kind === "device"
          ? { type: kind, deviceId: deviceId ?? "" }
          : kind === "addresses"
            ? { type: kind, addresses: addresses.split(/[\s,]+/).filter(Boolean) }
            : { type: kind, cname };
    const json = { name, expectation, resolver: resolver.trim() || null, notes };
    const domains = api.workspaces[":workspaceId"].domains;
    return send(
      domain
        ? domains[":domainId"].$put({ param: { workspaceId, domainId: domain.id }, json })
        : domains.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={domain ? `Edit ${domain.name}` : "Add a domain"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      <TextInput
        label="Name"
        required
        data-autofocus
        placeholder="wiki.example.com"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Should point at
        </Text>
        <SegmentedControl
          fullWidth
          aria-label="Should point at"
          data={[
            { value: "service", label: "A service" },
            { value: "device", label: "A device" },
            { value: "addresses", label: "An address" },
            { value: "cname", label: "A CNAME" },
          ]}
          value={kind}
          onChange={(value) => setKind(value as Kind)}
        />
      </Stack>
      {kind === "service" && (
        <Select
          label="Service"
          description="The host it runs on, also after it has moved"
          required
          searchable
          data={inventory.services.map((s) => ({
            value: s.id,
            label: serviceLabel(inventory, s),
          }))}
          value={serviceId}
          onChange={setServiceId}
        />
      )}
      {kind === "device" && (
        <Select
          label="Device"
          description="Any of its addresses"
          required
          searchable
          data={inventory.devices.map((d) => ({ value: d.id, label: d.name }))}
          value={deviceId}
          onChange={setDeviceId}
        />
      )}
      {kind === "addresses" && (
        <Textarea
          label="Addresses"
          description="One per line, IPv4 or IPv6"
          required
          autosize
          minRows={2}
          value={addresses}
          onChange={(e) => setAddresses(e.currentTarget.value)}
        />
      )}
      {kind === "cname" && (
        <TextInput
          label="CNAME"
          required
          placeholder="home.example.org"
          value={cname}
          onChange={(e) => setCname(e.currentTarget.value)}
        />
      )}
      <TextInput
        label="Resolver"
        description="IP address of the DNS server to ask; empty asks a public one"
        value={resolver}
        onChange={(e) => setResolver(e.currentTarget.value)}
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

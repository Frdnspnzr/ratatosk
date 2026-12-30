/** The checks of a device or service (RAT-12). */
import {
  Button,
  Card,
  Checkbox,
  Group,
  Input,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  CERTIFICATE_WARNING_DAYS,
  type InterfaceRef,
  interfaceRefOf,
  resolveCheckConfig,
  type TargetInterface,
  targetAddress,
} from "@ratatosk/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import { formatRelative } from "../format.ts";
import { type Check, send, useChange, useIsOwner, useWorkspaceId } from "../inventory.ts";
import { CHECK_TYPE_LABELS, options } from "../labels.ts";
import { StatusMark } from "./status.tsx";
import { DeleteButton, ErrorAlert, FormModal } from "./ui.tsx";

type Config = Check["config"];
/** Exactly one of them is set. */
interface Target {
  deviceId: string | null;
  serviceId: string | null;
  storageId: string | null;
}

/** An interface a target can be taken from, with a name to choose it by. */
export type CheckInterface = TargetInterface & { label: string };

export function describeCheck(config: Config, interfaces: readonly CheckInterface[]) {
  const resolved = resolveCheckConfig(config, interfaces).config;
  const kind = config.type === "ping" ? "Ping" : config.type === "tcp" ? "TCP" : "HTTP";
  if (!resolved) return `${kind} (no target)`;
  return resolved.type === "ping"
    ? `Ping ${resolved.host}`
    : resolved.type === "tcp"
      ? `TCP ${resolved.host}:${resolved.port}`
      : resolved.url;
}

const BY_HAND = "hand";
const refValue = ({ interfaceId, use }: InterfaceRef) => `${use}:${interfaceId}`;

const targetOptions = (interfaces: readonly CheckInterface[]) => [
  { value: BY_HAND, label: "Enter it yourself" },
  ...interfaces.flatMap((entry) => {
    const address = targetAddress(entry);
    return [
      ...(address
        ? [{ value: `address:${entry.id}`, label: `${entry.label}: IP address (${address})` }]
        : []),
      ...(entry.hostname
        ? [
            {
              value: `hostname:${entry.id}`,
              label: `${entry.label}: host name (${entry.hostname})`,
            },
          ]
        : []),
    ];
  }),
];

function CheckModal({
  target,
  check,
  initial,
  interfaces,
  onClose,
}: {
  target: Target;
  interfaces: CheckInterface[];
  check?: Check;
  initial?: Config | undefined;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const config = check?.config ?? initial;
  const [type, setType] = useState<Config["type"]>(config?.type ?? "http");
  const ref = config && interfaceRefOf(config);
  const [source, setSource] = useState(ref ? refValue(ref) : BY_HAND);
  const [host, setHost] = useState(
    config && config.type !== "http" && typeof config.host === "string" ? config.host : "",
  );
  const [port, setPort] = useState<number | string>(config?.type === "tcp" ? config.port : "");
  const web = config?.type === "http" ? config : undefined;
  const [url, setUrl] = useState(typeof web?.url === "string" ? web.url : "");
  const linked = typeof web?.url === "object" ? web.url : undefined;
  const [scheme, setScheme] = useState<"http" | "https">(linked?.scheme ?? "https");
  const [webPort, setWebPort] = useState<number | string>(linked?.port ?? "");
  const [path, setPath] = useState(linked?.path ?? "");
  const [expectedStatus, setExpectedStatus] = useState<number | string>(web?.expectedStatus ?? "");
  const [text, setText] = useState(web?.text ?? "");
  const [ignoreCertificate, setIgnore] = useState(web?.ignoreCertificate ?? false);
  const [warningDays, setWarningDays] = useState<number | string>(
    web?.certificateWarningDays ?? CERTIFICATE_WARNING_DAYS,
  );
  const [interval, setSeconds] = useState<number | string>(check?.intervalSeconds ?? 60);

  const save = useChange(async () => {
    const [use, interfaceId] = source.split(":");
    const from =
      source === BY_HAND
        ? undefined
        : { interfaceId: interfaceId as string, use: use as InterfaceRef["use"] };
    const json = {
      ...target,
      probeId: check?.probeId ?? null,
      intervalSeconds: Number(interval) || 60,
      config:
        type === "ping"
          ? { type, host: from ?? host }
          : type === "tcp"
            ? { type, host: from ?? host, port: Number(port) }
            : {
                type,
                url: from
                  ? { ...from, scheme, port: webPort === "" ? null : Number(webPort), path }
                  : url,
                expectedStatus: expectedStatus === "" ? null : Number(expectedStatus),
                text,
                ignoreCertificate,
                certificateWarningDays:
                  warningDays === "" ? CERTIFICATE_WARNING_DAYS : Number(warningDays),
              },
    };
    const checks = api.workspaces[":workspaceId"].checks;
    return send(
      check
        ? checks[":checkId"].$put({ param: { workspaceId, checkId: check.id }, json })
        : checks.$post({ param: { workspaceId }, json }),
    );
  }, onClose);

  return (
    <FormModal
      title={check ? "Edit check" : "Add a check"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
    >
      <Input.Wrapper label="Kind">
        <SegmentedControl
          fullWidth
          data={options(CHECK_TYPE_LABELS)}
          value={type}
          onChange={(value) => setType(value as Config["type"])}
        />
      </Input.Wrapper>
      {(interfaces.length > 0 || source !== BY_HAND) && (
        <Select
          label="Target"
          description="Taken from an interface, it follows when that changes"
          data={targetOptions(interfaces)}
          value={source}
          onChange={(value) => setSource(value ?? BY_HAND)}
          allowDeselect={false}
        />
      )}
      {type === "http" ? (
        <>
          {source === BY_HAND ? (
            <TextInput
              label="URL"
              required
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
            />
          ) : (
            <>
              <Input.Wrapper label="Protocol">
                <SegmentedControl
                  fullWidth
                  data={[
                    { value: "https", label: "HTTPS" },
                    { value: "http", label: "HTTP" },
                  ]}
                  value={scheme}
                  onChange={(value) => setScheme(value as "http" | "https")}
                />
              </Input.Wrapper>
              <Group grow align="flex-start">
                <NumberInput
                  label="Port"
                  description="Empty: the usual one"
                  min={1}
                  max={65535}
                  allowDecimal={false}
                  value={webPort}
                  onChange={setWebPort}
                />
                <TextInput
                  label="Path"
                  description="Empty: /"
                  value={path}
                  onChange={(e) => setPath(e.currentTarget.value)}
                />
              </Group>
            </>
          )}
          <NumberInput
            label="Expected status"
            description="Empty: any success, after following redirects"
            min={100}
            max={599}
            allowDecimal={false}
            value={expectedStatus}
            onChange={setExpectedStatus}
          />
          <TextInput
            label="Expected text"
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          <NumberInput
            label="Warn before the certificate expires (days)"
            description="0: never warn, for short-lived certificates that renew themselves"
            min={0}
            max={365}
            allowDecimal={false}
            value={warningDays}
            onChange={setWarningDays}
          />
          <Checkbox
            label="Accept a certificate that can't be verified (self-signed)"
            checked={ignoreCertificate}
            onChange={(e) => setIgnore(e.currentTarget.checked)}
          />
        </>
      ) : (
        <Group grow>
          {source === BY_HAND && (
            <TextInput
              label="Host or IP address"
              required
              value={host}
              onChange={(e) => setHost(e.currentTarget.value)}
            />
          )}
          {type === "tcp" && (
            <NumberInput
              label="Port"
              required
              min={1}
              max={65535}
              allowDecimal={false}
              value={port}
              onChange={setPort}
            />
          )}
        </Group>
      )}
      <NumberInput
        label="Every … seconds"
        min={10}
        max={86400}
        allowDecimal={false}
        value={interval}
        onChange={setSeconds}
      />
    </FormModal>
  );
}

function CheckRow({
  target,
  check,
  interfaces,
}: {
  target: Target;
  check: Check;
  interfaces: CheckInterface[];
}) {
  const workspaceId = useWorkspaceId();
  const isOwner = useIsOwner();
  const [editing, setEditing] = useState(false);
  const deletion = useChange(() =>
    send(
      api.workspaces[":workspaceId"].checks[":checkId"].$delete({
        param: { workspaceId, checkId: check.id },
      }),
    ),
  );
  const name = describeCheck(check.config, interfaces);
  return (
    <Group justify="space-between" wrap="nowrap">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <StatusMark status={check.state} label />
        <div style={{ minWidth: 0 }}>
          <Text size="sm" truncate>
            {name}
          </Text>
          <Text size="xs" c="dimmed">
            {check.lastCheckedAt
              ? `Checked ${formatRelative(check.lastCheckedAt)}`
              : "Not checked yet"}
            {check.message && ` · ${check.message}`}
          </Text>
        </div>
      </Group>
      {isOwner && (
        <Group gap="xs" wrap="nowrap">
          <Button
            size="xs"
            variant="subtle"
            color="gray"
            aria-label={`Edit ${name}`}
            onClick={() => setEditing(true)}
          >
            Edit
          </Button>
          <DeleteButton what={name} deletion={deletion} />
        </Group>
      )}
      {editing && (
        <CheckModal
          target={target}
          check={check}
          interfaces={interfaces}
          onClose={() => setEditing(false)}
        />
      )}
    </Group>
  );
}

export function ChecksCard({
  target,
  checks,
  suggestions,
  interfaces = [],
}: {
  target: Target;
  checks: Check[];
  /** Offered from what is known about the thing, unless there is such a check. */
  suggestions: Config[];
  /** Of the device, to take targets from. */
  interfaces?: CheckInterface[];
}) {
  const workspaceId = useWorkspaceId();
  const isOwner = useIsOwner();
  const [adding, setAdding] = useState(false);
  const own = checks.filter(
    (c) =>
      c.deviceId === target.deviceId &&
      c.serviceId === target.serviceId &&
      c.storageId === target.storageId,
  );
  const have = new Set(own.map((c) => describeCheck(c.config, interfaces)));
  const accept = useChange((config: Config) =>
    send(
      api.workspaces[":workspaceId"].checks.$post({
        param: { workspaceId },
        json: { ...target, probeId: null, intervalSeconds: 60, config },
      }),
    ),
  );
  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={3}>Checks</Title>
          {isOwner && (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => setAdding(true)}
            >
              Add check
            </Button>
          )}
        </Group>
        {own.length === 0 && (
          <Text size="sm" c="dimmed">
            Nothing is checked, so there is no status.
          </Text>
        )}
        {own.map((check) => (
          <CheckRow key={check.id} target={target} check={check} interfaces={interfaces} />
        ))}
        {isOwner && (
          <Group gap="xs">
            {suggestions
              .filter((config) => !have.has(describeCheck(config, interfaces)))
              .map((config) => (
                <Button
                  key={describeCheck(config, interfaces)}
                  size="xs"
                  variant="default"
                  loading={accept.isPending && accept.variables === config}
                  onClick={() => accept.mutate(config)}
                >
                  Suggested: {describeCheck(config, interfaces)}
                </Button>
              ))}
          </Group>
        )}
        {accept.error && <ErrorAlert>{accept.error.message}</ErrorAlert>}
      </Stack>
      {adding && (
        <CheckModal
          target={target}
          interfaces={interfaces}
          initial={suggestions.find((config) => !have.has(describeCheck(config, interfaces)))}
          onClose={() => setAdding(false)}
        />
      )}
    </Card>
  );
}

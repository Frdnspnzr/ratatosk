/** The checks of a device or service (RTK-12). */
import {
  Button,
  Card,
  Checkbox,
  Group,
  Input,
  NumberInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { CERTIFICATE_WARNING_DAYS } from "@ratatosk/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../api.ts";
import { formatRelative } from "../format.ts";
import { type Check, send, useChange, useIsOwner, useWorkspaceId } from "../inventory.ts";
import { CHECK_TYPE_LABELS, options } from "../labels.ts";
import { StatusMark } from "./status.tsx";
import { DeleteButton, ErrorAlert, FormModal } from "./ui.tsx";

type Config = Check["config"];
type Target = { deviceId: string; serviceId: null } | { serviceId: string; deviceId: null };

export const describeCheck = (config: Config) =>
  config.type === "ping"
    ? `Ping ${config.host}`
    : config.type === "tcp"
      ? `TCP ${config.host}:${config.port}`
      : config.url;

function CheckModal({
  target,
  check,
  initial,
  onClose,
}: {
  target: Target;
  check?: Check;
  initial?: Config | undefined;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  const config = check?.config ?? initial;
  const [type, setType] = useState<Config["type"]>(config?.type ?? "http");
  const [host, setHost] = useState(config && config.type !== "http" ? config.host : "");
  const [port, setPort] = useState<number | string>(config?.type === "tcp" ? config.port : "");
  const web = config?.type === "http" ? config : undefined;
  const [url, setUrl] = useState(web?.url ?? "");
  const [expectedStatus, setExpectedStatus] = useState<number | string>(web?.expectedStatus ?? "");
  const [text, setText] = useState(web?.text ?? "");
  const [ignoreCertificate, setIgnore] = useState(web?.ignoreCertificate ?? false);
  const [warningDays, setWarningDays] = useState<number | string>(
    web?.certificateWarningDays ?? CERTIFICATE_WARNING_DAYS,
  );
  const [interval, setSeconds] = useState<number | string>(check?.intervalSeconds ?? 60);

  const save = useChange(async () => {
    const json = {
      ...target,
      probeId: check?.probeId ?? null,
      intervalSeconds: Number(interval) || 60,
      config:
        type === "ping"
          ? { type, host }
          : type === "tcp"
            ? { type, host, port: Number(port) }
            : {
                type,
                url,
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
      {type === "http" ? (
        <>
          <TextInput
            label="URL"
            required
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
          />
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
          <TextInput
            label="Host or IP address"
            required
            value={host}
            onChange={(e) => setHost(e.currentTarget.value)}
          />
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

function CheckRow({ target, check }: { target: Target; check: Check }) {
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
  const name = describeCheck(check.config);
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
      {editing && <CheckModal target={target} check={check} onClose={() => setEditing(false)} />}
    </Group>
  );
}

export function ChecksCard({
  target,
  checks,
  suggestions,
}: {
  target: Target;
  checks: Check[];
  /** Offered from what is known about the thing, unless there is such a check. */
  suggestions: Config[];
}) {
  const workspaceId = useWorkspaceId();
  const isOwner = useIsOwner();
  const [adding, setAdding] = useState(false);
  const own = checks.filter((c) =>
    target.deviceId ? c.deviceId === target.deviceId : c.serviceId === target.serviceId,
  );
  const have = new Set(own.map((c) => describeCheck(c.config)));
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
          <CheckRow key={check.id} target={target} check={check} />
        ))}
        {isOwner && (
          <Group gap="xs">
            {suggestions
              .filter((config) => !have.has(describeCheck(config)))
              .map((config) => (
                <Button
                  key={describeCheck(config)}
                  size="xs"
                  variant="default"
                  loading={accept.isPending && accept.variables === config}
                  onClick={() => accept.mutate(config)}
                >
                  Suggested: {describeCheck(config)}
                </Button>
              ))}
          </Group>
        )}
        {accept.error && <ErrorAlert>{accept.error.message}</ErrorAlert>}
      </Stack>
      {adding && (
        <CheckModal
          target={target}
          initial={suggestions.find((config) => !have.has(describeCheck(config)))}
          onClose={() => setAdding(false)}
        />
      )}
    </Card>
  );
}

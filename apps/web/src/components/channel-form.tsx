/** One notification channel: where to send and what is worth a message (RAT-28). */
import {
  Button,
  Checkbox,
  Fieldset,
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import {
  type ChannelRules,
  DEFAULT_DELAYS,
  DEFAULT_RULES,
  MAX_DELAY_MINUTES,
  PROBLEM_STATUSES,
} from "@ratatosk/core";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { send, useChange, useWorkspaceId } from "../inventory.ts";
import { STATUS_LABELS } from "../labels.ts";
import type { Channel } from "../notifications.ts";
import { CHANNEL_FORMS } from "./channels/kinds.ts";
import { ErrorAlert, FormModal } from "./ui.tsx";

const browserTimeZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function ChannelModal({
  channel,
  onClose,
}: {
  channel?: Channel | undefined;
  onClose: () => void;
}) {
  const workspaceId = useWorkspaceId();
  // The only kind so far; with a second one, a new channel asks which.
  const kind = channel?.kind ?? "ntfy";
  const form = CHANNEL_FORMS[kind];
  const [name, setName] = useState(channel?.name ?? "");
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  const [timeZone, setTimeZone] = useState(channel?.timeZone ?? browserTimeZone);
  const [rules, setRules] = useState<ChannelRules>(channel?.rules ?? DEFAULT_RULES);
  const [settings, setSettings] = useState(
    (channel?.settings as Record<string, string> | undefined) ?? form.defaults,
  );
  const [secret, setSecret] = useState<string | null>("");
  const zones = [...new Set([timeZone, "UTC", ...Intl.supportedValuesOf("timeZone")])].sort();

  const endpoints = api.workspaces[":workspaceId"].notifications;
  const json = { kind, name, enabled, timeZone, rules, settings, secret };
  const save = useChange(
    () =>
      send(
        channel
          ? endpoints.channels[":channelId"].$put({
              param: { workspaceId, channelId: channel.id },
              json,
            })
          : endpoints.channels.$post({ param: { workspaceId }, json }),
      ),
    onClose,
  );
  const test = useMutation({
    mutationFn: () =>
      send(
        endpoints.test.$post({
          param: { workspaceId },
          json: { kind, settings, secret, ...(channel && { channelId: channel.id }) },
        }),
      ),
  });

  return (
    <FormModal
      title={channel ? `Edit ${channel.name}` : `Add ${form.label} channel`}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Switch label="On" checked={enabled} onChange={(e) => setEnabled(e.currentTarget.checked)} />
      <form.Fields
        settings={settings}
        onChange={(next) => {
          setSettings(next);
          test.reset();
        }}
        secret={secret}
        onSecretChange={(next) => {
          setSecret(next);
          test.reset();
        }}
        hasSecret={channel?.hasSecret ?? false}
      />
      <Group gap="sm">
        <Button variant="default" size="xs" loading={test.isPending} onClick={() => test.mutate()}>
          Send test
        </Button>
        {test.isSuccess && (
          <Text size="sm" role="status">
            The test message was sent.
          </Text>
        )}
      </Group>
      {test.error && <ErrorAlert>{test.error.message}</ErrorAlert>}
      <Fieldset legend="Send a message when a thing is">
        <Stack gap="xs">
          {PROBLEM_STATUSES.map((status) => {
            const label = STATUS_LABELS[status];
            const delay = rules[status];
            return (
              <Group key={status} gap="sm" justify="space-between" mih={36}>
                <Checkbox
                  label={label}
                  checked={delay !== null}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      [status]: e.currentTarget.checked ? DEFAULT_DELAYS[status] : null,
                    })
                  }
                />
                {delay !== null && (
                  <NumberInput
                    aria-label={`${label} for longer than, in minutes`}
                    w={170}
                    min={0}
                    max={MAX_DELAY_MINUTES}
                    allowDecimal={false}
                    clampBehavior="strict"
                    suffix=" min or longer"
                    value={delay}
                    onChange={(value) =>
                      setRules({ ...rules, [status]: typeof value === "number" ? value : 0 })
                    }
                  />
                )}
              </Group>
            );
          })}
          <Checkbox
            label="OK again"
            description="At once, for problems this channel has reported"
            checked={rules.recovery}
            onChange={(e) => setRules({ ...rules, recovery: e.currentTarget.checked })}
          />
        </Stack>
      </Fieldset>
      <Select
        label="Time zone"
        description="Of the times in the messages"
        searchable
        allowDeselect={false}
        data={zones}
        value={timeZone}
        onChange={(value) => value && setTimeZone(value)}
      />
    </FormModal>
  );
}

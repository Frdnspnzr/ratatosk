/** The form of an ntfy channel: its settings and its token. */
import { Checkbox, PasswordInput, Text, TextInput } from "@mantine/core";
import type { KindForm } from "./kinds.ts";

export const NtfyFields: KindForm["Fields"] = ({
  settings,
  onChange,
  secret,
  onSecretChange,
  hasSecret,
}) => {
  const url = settings.url ?? "";
  return (
    <>
      <TextInput
        label="Server"
        required
        value={url}
        onChange={(e) => onChange({ ...settings, url: e.currentTarget.value })}
      />
      {/^https?:\/\/ntfy\.sh\/?$/i.test(url.trim()) && (
        <Text size="sm" c="warning">
          On ntfy.sh, anyone who knows the topic can read along. Choose one nobody can guess.
        </Text>
      )}
      <TextInput
        label="Topic"
        required
        description="Letters, digits, - and _"
        pattern="[-_A-Za-z0-9]{1,64}"
        value={settings.topic ?? ""}
        onChange={(e) => onChange({ ...settings, topic: e.currentTarget.value })}
      />
      <PasswordInput
        label="Access token (optional)"
        description={hasSecret ? "Empty keeps the stored one, for the same server" : undefined}
        autoComplete="off"
        disabled={secret === null}
        value={secret ?? ""}
        onChange={(e) => onSecretChange(e.currentTarget.value)}
      />
      {hasSecret && (
        <Checkbox
          label="Remove the stored token"
          checked={secret === null}
          onChange={(e) => onSecretChange(e.currentTarget.checked ? null : "")}
        />
      )}
    </>
  );
};

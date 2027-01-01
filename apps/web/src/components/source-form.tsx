/** Setting up a source: tested before it is saved, the credential never comes back (RAT-16). */
import {
  Alert,
  Button,
  Checkbox,
  Code,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { api } from "../api.ts";
import { formatDate } from "../format.ts";
import { INTEGRATIONS } from "../integrations.tsx";
import { send, useChange, useWorkspaceId } from "../inventory.ts";
import { SOURCE_KIND_LABELS } from "../labels.ts";
import { ErrorAlert, FormModal } from "./ui.tsx";

const listEndpoint = api.workspaces[":workspaceId"].sources.$get;
export type Source = InferResponseType<typeof listEndpoint, 200>["sources"][number];
type Certificate = InferResponseType<
  (typeof api.workspaces)[":workspaceId"]["sources"]["certificate"]["$post"],
  200
>;

/** The settings of one integration: for a new source, or for one that exists. */
export function SourceModal({
  kind,
  source,
  onBack,
  onClose,
}: {
  kind: Source["kind"];
  source?: Source;
  /** Back to choosing the integration. */
  onBack?: () => void;
  onClose: () => void;
}) {
  const { hint, address, username: user, secret: credential } = INTEGRATIONS[kind];
  const workspaceId = useWorkspaceId();
  const [name, setName] = useState(source?.name ?? "");
  const [url, setUrl] = useState(source?.url ?? address?.initial ?? "");
  const [username, setUsername] = useState(source?.username ?? "");
  const [secret, setSecret] = useState("");
  const [fingerprint, setFingerprint] = useState(source?.fingerprint ?? null);
  const sources = api.workspaces[":workspaceId"].sources;
  const json = { kind, name, url: address ? url : undefined, username, secret, fingerprint };

  const check = useMutation({
    mutationFn: () =>
      send<Certificate>(sources.certificate.$post({ param: { workspaceId }, json: { url } })),
    // Nothing to pin: a pin would only break at the next renewal.
    onSuccess: ({ trusted }) => {
      if (trusted) setFingerprint(null);
    },
  });
  const test = useMutation({
    mutationFn: () =>
      send<{ objects: number; warnings: string[] }>(
        sources.test.$post({
          param: { workspaceId },
          json: { ...json, ...(source && { sourceId: source.id }) },
        }),
      ),
  });
  const save = useChange(
    () =>
      send(
        source
          ? sources[":sourceId"].$put({ param: { workspaceId, sourceId: source.id }, json })
          : sources.$post({ param: { workspaceId }, json }),
      ),
    onClose,
  );
  const changeUrl = (value: string) => {
    setUrl(value);
    // A certificate belongs to an address.
    setFingerprint(null);
    check.reset();
  };
  const certificate = check.data;

  return (
    <FormModal
      title={source ? `Edit ${source.name}` : `Add ${SOURCE_KIND_LABELS[kind]}`}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      {onBack && (
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          leftSection={<IconArrowLeft size={14} />}
          style={{ alignSelf: "flex-start" }}
          onClick={onBack}
        >
          All integrations
        </Button>
      )}
      {hint}
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      {address && (
        <TextInput
          label="Address"
          required
          placeholder={address.placeholder}
          value={url}
          onChange={(e) => changeUrl(e.currentTarget.value)}
        />
      )}
      {address && url.startsWith("http:") && (
        <Text size="sm" c="warning">
          Without https, the credential crosses your network unencrypted.
        </Text>
      )}
      {user && (
        <TextInput
          label={user.label}
          required
          placeholder={user.placeholder}
          value={username}
          onChange={(e) => setUsername(e.currentTarget.value)}
        />
      )}
      <PasswordInput
        label={credential}
        description={
          source
            ? `Empty keeps the stored one${address ? ", for the same address" : ""}`
            : undefined
        }
        required={!source}
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.currentTarget.value)}
      />
      {address && url.startsWith("https:") && (
        <Stack gap="xs" align="flex-start">
          <Button
            size="xs"
            variant="default"
            loading={check.isPending}
            onClick={() => check.mutate()}
          >
            Check the certificate
          </Button>
          {certificate?.trusted && <Text size="sm">The certificate is valid.</Text>}
          {certificate && !certificate.trusted && (
            <Alert color="warning">
              <Stack gap="xs">
                <Text size="sm">
                  It can't be verified: {certificate.subject || "no name"}, issued by{" "}
                  {certificate.issuer || "nobody"}, valid until {formatDate(certificate.validTo)}.
                  Compare the SHA-256 fingerprint with the server's before you accept it.
                </Text>
                <Code block>{certificate.fingerprint}</Code>
                <Checkbox
                  label="Accept exactly this certificate"
                  checked={fingerprint === certificate.fingerprint}
                  onChange={(e) =>
                    setFingerprint(e.currentTarget.checked ? certificate.fingerprint : null)
                  }
                />
              </Stack>
            </Alert>
          )}
          {!certificate && fingerprint && (
            <Text size="sm" c="dimmed">
              Pinned to <Code>{fingerprint.slice(0, 23)}…</Code>
            </Text>
          )}
          {check.error && <ErrorAlert>{check.error.message}</ErrorAlert>}
        </Stack>
      )}
      <Group gap="sm">
        <Button size="xs" variant="light" loading={test.isPending} onClick={() => test.mutate()}>
          Test connection
        </Button>
        {test.data && (
          <Text size="sm" role="status">
            It works and has {test.data.objects} objects.
          </Text>
        )}
      </Group>
      {test.data?.warnings.map((warning) => (
        <Alert key={warning} color="warning">
          {warning}
        </Alert>
      ))}
      {test.error && <ErrorAlert>{test.error.message}</ErrorAlert>}
    </FormModal>
  );
}

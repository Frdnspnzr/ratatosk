/** Setting up a source: tested before it is saved, the credential never comes back (RAT-16). */
import {
  Alert,
  Button,
  Checkbox,
  Code,
  Group,
  Input,
  PasswordInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { api } from "../api.ts";
import { formatDate } from "../format.ts";
import { send, useChange, useWorkspaceId } from "../inventory.ts";
import { options, SOURCE_KIND_LABELS } from "../labels.ts";
import { ErrorAlert, FormModal } from "./ui.tsx";

const listEndpoint = api.workspaces[":workspaceId"].sources.$get;
export type Source = InferResponseType<typeof listEndpoint, 200>["sources"][number];
type Certificate = InferResponseType<
  (typeof api.workspaces)[":workspaceId"]["sources"]["certificate"]["$post"],
  200
>;

const FIELDS = {
  proxmox: {
    url: "https://pve.example.com:8006",
    username: "API token ID",
    usernamePlaceholder: "ratatosk@pve!read",
    secret: "Token secret",
  },
  adguard: {
    url: "http://adguard.example.com",
    username: "User name",
    usernamePlaceholder: "",
    secret: "Password",
  },
  // The API key says which project; there is no user.
  healthchecks: {
    url: "https://healthchecks.io",
    username: "",
    usernamePlaceholder: "",
    secret: "API key (read-only)",
  },
  // One fixed service: only its token is asked for.
  hetzner: { url: "", username: "", usernamePlaceholder: "", secret: "API token" },
} as const;

export function SourceModal({ source, onClose }: { source?: Source; onClose: () => void }) {
  const workspaceId = useWorkspaceId();
  const [kind, setKind] = useState<Source["kind"]>(source?.kind ?? "proxmox");
  const [name, setName] = useState(source?.name ?? "");
  const [url, setUrl] = useState(source?.url ?? "");
  const [username, setUsername] = useState(source?.username ?? "");
  const [secret, setSecret] = useState("");
  const [fingerprint, setFingerprint] = useState(source?.fingerprint ?? null);
  const fields = FIELDS[kind];
  const sources = api.workspaces[":workspaceId"].sources;
  const fixed = kind === "hetzner";
  const keyOnly = kind === "healthchecks";
  const json = { kind, name, url: fixed ? undefined : url, username, secret, fingerprint };

  const check = useMutation({
    mutationFn: () =>
      send<Certificate>(sources.certificate.$post({ param: { workspaceId }, json: { url } })),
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
      title={source ? `Edit ${source.name}` : "Add a source"}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      saving={save}
      size="lg"
    >
      {!source && (
        <Input.Wrapper label="Kind">
          <SegmentedControl
            fullWidth
            data={options(SOURCE_KIND_LABELS)}
            value={kind}
            onChange={(value) => {
              setKind(value as Source["kind"]);
              // The hosted service is the usual one; a self-hosted address replaces it.
              changeUrl(value === "healthchecks" ? FIELDS.healthchecks.url : "");
              test.reset();
            }}
          />
        </Input.Wrapper>
      )}
      {kind === "proxmox" ? (
        <Text size="sm" c="dimmed">
          Create an API token that can only read: give a user and its token the role{" "}
          <Code>PVEAuditor</Code> on the path <Code>/</Code>.
        </Text>
      ) : fixed ? (
        <Text size="sm" c="dimmed">
          In the project, under Security, create an API token with the permission <Code>Read</Code>.
          It covers one project; add a source for each.
        </Text>
      ) : keyOnly ? (
        <Text size="sm" c="dimmed">
          In the project, under Settings, create a read-only API key. It covers one project; add a
          source for each.
        </Text>
      ) : (
        <Alert color="warning">
          AdGuard Home has no read-only accounts. Ratatosk stores a full login, encrypted, although
          it only reads.
        </Alert>
      )}
      <TextInput
        label="Name"
        required
        data-autofocus
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      {!fixed && (
        <TextInput
          label="Address"
          required
          placeholder={fields.url}
          value={url}
          onChange={(e) => changeUrl(e.currentTarget.value)}
        />
      )}
      {!fixed && url.startsWith("http:") && (
        <Text size="sm" c="warning">
          Without https, the {keyOnly ? "key" : "password"} crosses your network unencrypted.
        </Text>
      )}
      {!fixed && !keyOnly && (
        <TextInput
          label={fields.username}
          required
          placeholder={fields.usernamePlaceholder}
          value={username}
          onChange={(e) => setUsername(e.currentTarget.value)}
        />
      )}
      <PasswordInput
        label={fields.secret}
        description={
          source ? `Empty keeps the stored one${fixed ? "" : ", for the same address"}` : undefined
        }
        required={!source}
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.currentTarget.value)}
      />
      {!fixed && url.startsWith("https:") && (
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

import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Code,
  CopyButton,
  Group,
  Loader,
  Paper,
  PasswordInput,
  PinInput,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { MIN_PASSWORD_LENGTH } from "@ratatosk/core";
import { IconAlertTriangle, IconCheck, IconCopy, IconDownload } from "@tabler/icons-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { type FormEvent, useState } from "react";
import { api } from "../api.ts";
import {
  changePassword,
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  meQuery,
  regenerateBackupCodes,
} from "../session.ts";
import { SessionsCard } from "./account-sessions.tsx";

/** Backup codes below this count get a hint to generate new ones. */
const LOW_BACKUP_CODES = 3;

const securityQuery = {
  queryKey: ["account-security"],
  queryFn: async () => {
    const res = await api.account.security.$get();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
} as const;

type View =
  | { kind: "idle" }
  | { kind: "password"; purpose: "enable" | "regenerate" | "disable" }
  | { kind: "scan"; uri: string; backupCodes: string[] }
  | { kind: "codes"; codes: string[] };

/** Account and security settings of the signed-in user. */
export function AccountPage() {
  const me = useQuery(meQuery);
  const security = useQuery(securityQuery);
  const [view, setView] = useState<View>({ kind: "idle" });

  const idle = () => {
    setView({ kind: "idle" });
    void security.refetch();
  };

  const enabled = security.data?.twoFactorEnabled ?? false;
  const remaining = security.data?.backupCodesRemaining ?? 0;

  return (
    <Stack gap="lg" maw={640}>
      <Title order={2}>Account & security</Title>
      {me.data && (
        <Text c="dimmed">
          Signed in as {me.data.user.name} ({me.data.user.email})
        </Text>
      )}

      <ChangePassword />

      <SessionsCard />

      <Paper withBorder p="lg" radius="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="nowrap">
            <Title order={3}>Two-factor authentication</Title>
            {security.data && (
              <Badge color={enabled ? "teal" : "gray"}>{enabled ? "Active" : "Not active"}</Badge>
            )}
          </Group>

          {security.isPending ? (
            <Loader size="sm" />
          ) : security.isError ? (
            <Alert color="red" icon={<IconAlertTriangle size={16} />}>
              That did not work. Please try again.
            </Alert>
          ) : view.kind === "idle" ? (
            <>
              <Text size="sm">
                In addition to your password, signing in asks for a code from an authenticator app
                (e.g. Aegis, 2FAS, Google Authenticator or your password manager).
              </Text>
              {enabled ? (
                <Stack gap="sm">
                  <Text size="sm">
                    {remaining === 1
                      ? `${remaining} backup code left.`
                      : `${remaining} backup codes left.`}
                  </Text>
                  {remaining <= LOW_BACKUP_CODES && (
                    <Alert color="orange" icon={<IconAlertTriangle size={16} />}>
                      Only a few backup codes are left. Generate new ones.
                    </Alert>
                  )}
                  <Group>
                    <Button
                      variant="default"
                      onClick={() => setView({ kind: "password", purpose: "regenerate" })}
                    >
                      Generate new backup codes
                    </Button>
                    <Button
                      variant="light"
                      color="red"
                      onClick={() => setView({ kind: "password", purpose: "disable" })}
                    >
                      Disable
                    </Button>
                  </Group>
                </Stack>
              ) : (
                <Group>
                  <Button onClick={() => setView({ kind: "password", purpose: "enable" })}>
                    Set up
                  </Button>
                </Group>
              )}
            </>
          ) : view.kind === "password" ? (
            <PasswordPrompt
              key={view.purpose}
              submitLabel={
                view.purpose === "enable"
                  ? "Continue"
                  : view.purpose === "regenerate"
                    ? "Generate new backup codes"
                    : "Disable two-factor authentication"
              }
              destructive={view.purpose === "disable"}
              hint={
                view.purpose === "regenerate"
                  ? "The current codes stop working."
                  : view.purpose === "disable"
                    ? "Afterwards the password alone is enough to sign in."
                    : undefined
              }
              onCancel={idle}
              onSubmit={async (password) => {
                if (view.purpose === "enable") {
                  const { totpURI, backupCodes } = await enableTwoFactor(password);
                  setView({ kind: "scan", uri: totpURI, backupCodes });
                } else if (view.purpose === "regenerate") {
                  setView({ kind: "codes", codes: await regenerateBackupCodes(password) });
                } else {
                  await disableTwoFactor(password);
                  idle();
                }
              }}
            />
          ) : view.kind === "scan" ? (
            <ScanStep
              uri={view.uri}
              onCancel={idle}
              onConfirmed={() => setView({ kind: "codes", codes: view.backupCodes })}
            />
          ) : (
            <BackupCodes codes={view.codes} onDone={idle} />
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}

/** Current + new password; signs out the other devices. */
export function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const mismatch = repeat !== "" && repeat !== next;
  const change = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setRepeat("");
    },
  });
  return (
    <Paper withBorder p="lg" radius="md">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!mismatch) change.mutate();
        }}
      >
        <Stack gap="sm">
          <Title order={3}>Change password</Title>
          <Text size="sm">
            Changing it signs out all other devices. The new password needs at least 12 characters
            and must not appear in known data breaches.
          </Text>
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            required
            value={current}
            onChange={(e) => setCurrent(e.currentTarget.value)}
          />
          <PasswordInput
            label="New password"
            description="At least 12 characters"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
            value={next}
            onChange={(e) => setNext(e.currentTarget.value)}
          />
          <PasswordInput
            label="Repeat new password"
            autoComplete="new-password"
            required
            error={mismatch ? "The two new passwords don't match." : undefined}
            value={repeat}
            onChange={(e) => setRepeat(e.currentTarget.value)}
          />
          {change.isError && (
            <Alert color="red" icon={<IconAlertTriangle size={16} />}>
              {change.error.message}
            </Alert>
          )}
          {change.isSuccess && (
            <Alert color="teal" icon={<IconCheck size={16} />}>
              The password was changed. All other devices are signed out.
            </Alert>
          )}
          <Group>
            <Button type="submit" loading={change.isPending} disabled={mismatch}>
              Change password
            </Button>
          </Group>
        </Stack>
      </form>
    </Paper>
  );
}

/** Asks for the password again before a security-relevant change. */
export function PasswordPrompt({
  submitLabel,
  destructive = false,
  hint,
  onSubmit,
  onCancel,
}: {
  submitLabel: string;
  destructive?: boolean;
  hint?: string | undefined;
  onSubmit: (password: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const submit = useMutation({ mutationFn: onSubmit });
  const handle = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate(password);
  };
  return (
    <form onSubmit={handle}>
      <Stack gap="sm">
        {hint && <Text size="sm">{hint}</Text>}
        <PasswordInput
          label="Password"
          description="Confirm with your password."
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
        />
        {submit.isError && (
          <Alert color="red" icon={<IconAlertTriangle size={16} />}>
            {submit.error.message}
          </Alert>
        )}
        <Group>
          <Button type="submit" {...(destructive && { color: "red" })} loading={submit.isPending}>
            {submitLabel}
          </Button>
          <Button variant="subtle" color="gray" onClick={onCancel}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** The secret of an otpauth URI, grouped in fours for typing it in by hand. */
const readableSecret = (uri: string) => {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  return secret.replace(/(.{4})/g, "$1 ").trim();
};

/** QR code + manual key, then a code from the app that activates the second factor. */
export function ScanStep({
  uri,
  onConfirmed,
  onCancel,
}: {
  uri: string;
  onConfirmed: () => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const confirm = useMutation({
    mutationFn: async (value: string) => {
      await confirmTwoFactor(value);
      onConfirmed();
    },
    onError: () => setCode(""),
  });
  const submit = (value: string) => {
    if (value.length === 6 && !confirm.isPending) confirm.mutate(value);
  };
  const secret = readableSecret(uri);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <Stack gap="md">
        <Stack gap="xs">
          <Text fw={600}>1. Scan the QR code</Text>
          <Text size="sm" c="dimmed">
            Scan the code with your authenticator app, or type the key in by hand.
          </Text>
          {/* Always dark on white, whatever the color scheme: scanners need the contrast. */}
          <Paper bg="white" p="sm" w="fit-content" withBorder>
            <QRCodeSVG
              value={uri}
              size={176}
              marginSize={0}
              bgColor="#ffffff"
              fgColor="#000000"
              title="QR code for the authenticator app"
            />
          </Paper>
          <Group gap="xs">
            <Text size="sm">Key:</Text>
            <Code>{secret}</Code>
            <CopyButton value={secret.replaceAll(" ", "")}>
              {({ copied, copy }) => (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={copy}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
              )}
            </CopyButton>
          </Group>
        </Stack>

        <Stack gap="xs">
          <Text fw={600}>2. Confirm a code</Text>
          <Text size="sm" c="dimmed">
            Enter the current 6-digit code from the app to finish the setup.
          </Text>
          <PinInput
            length={6}
            type="number"
            oneTimeCode
            inputMode="numeric"
            aria-label="6-digit code"
            value={code}
            onChange={setCode}
            onComplete={submit}
            error={confirm.isError}
          />
        </Stack>
        {confirm.isError && (
          <Alert color="red" icon={<IconAlertTriangle size={16} />}>
            {confirm.error.message}
          </Alert>
        )}
        <Group>
          <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>
            Activate
          </Button>
          <Button variant="subtle" color="gray" onClick={onCancel}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** Backup codes, shown once: copy or download them, then confirm they are saved. */
export function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const text = `${codes.join("\n")}\n`;

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ratatosk-backup-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Stack gap="sm">
      <Text fw={600}>Backup codes</Text>
      <Text size="sm">
        Keep these codes safe, e.g. in your password manager. Each works once, in case you lose your
        device. They are only shown now.
      </Text>
      <Paper withBorder p="sm">
        <SimpleGrid cols={2} spacing="xs">
          {codes.map((code) => (
            <Code key={code} fz="sm">
              {code}
            </Code>
          ))}
        </SimpleGrid>
      </Paper>
      <Group gap="xs">
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Button
              size="xs"
              variant="default"
              leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              onClick={copy}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          )}
        </CopyButton>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={download}
        >
          Download
        </Button>
      </Group>
      <Checkbox
        label="I have saved the codes"
        checked={saved}
        onChange={(e) => setSaved(e.currentTarget.checked)}
      />
      <Group>
        <Button disabled={!saved} onClick={onDone}>
          Done
        </Button>
      </Group>
    </Stack>
  );
}

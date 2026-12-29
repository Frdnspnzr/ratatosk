import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Group,
  PasswordInput,
  PinInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { MAX_USER_NAME_LENGTH, MIN_PASSWORD_LENGTH } from "@ratatosk/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { safeRedirect, signIn, signUp, verifyTwoFactor } from "../session.ts";

/** Email + password (+ name) form shared by setup, login and the invitation page. */
export function CredentialsForm({
  children,
  withName,
  submitLabel,
  initialEmail,
  onSubmit,
}: {
  children?: React.ReactNode;
  withName: boolean;
  submitLabel: string;
  initialEmail?: string | undefined;
  onSubmit: (values: { name: string; email: string; password: string }) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const submit = useMutation({ mutationFn: onSubmit });

  const handle = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate({ name: name.trim(), email: email.trim(), password });
  };

  return (
    <form onSubmit={handle}>
      <Stack gap="sm">
        {children}
        {withName && (
          <TextInput
            label="Name"
            autoComplete="name"
            required
            maxLength={MAX_USER_NAME_LENGTH}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
        )}
        <TextInput
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
        />
        <PasswordInput
          label="Password"
          description={withName ? "At least 12 characters" : undefined}
          autoComplete={withName ? "new-password" : "current-password"}
          minLength={withName ? MIN_PASSWORD_LENGTH : undefined}
          required
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
        />
        {submit.isError && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            {submit.error.message}
          </Alert>
        )}
        <Button type="submit" loading={submit.isPending}>
          {submitLabel}
        </Button>
      </Stack>
    </form>
  );
}

export function SetupPage() {
  const [setupToken, setSetupToken] = useState("");
  const router = useRouter();
  return (
    <Stack gap="md">
      <Title order={2}>Welcome to Ratatosk</Title>
      <Text c="dimmed">
        Create the first account. It becomes the owner of this installation and can invite more
        people later. After that, sign-up is closed.
      </Text>
      <CredentialsForm
        withName
        submitLabel="Create account"
        onSubmit={async (values) => {
          await signUp({ ...values, setupToken: setupToken.trim() });
          await router.navigate({ to: "/" });
        }}
      >
        <PasswordInput
          label="Setup token"
          description="Find the token in the server log (docker compose logs app) or in SETUP_TOKEN."
          required
          autoComplete="off"
          value={setupToken}
          onChange={(e) => setSetupToken(e.currentTarget.value)}
        />
      </CredentialsForm>
    </Stack>
  );
}

/**
 * Second login step for users with two-factor authentication: the 6-digit code of the
 * authenticator app, or a backup code. The password step already happened; the server holds a
 * short-lived challenge for this browser (ADR 0021).
 */
export function TwoFactorStep({
  onVerified,
  onCancel,
}: {
  onVerified: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const verify = useMutation({
    mutationFn: async (value: string) => {
      await verifyTwoFactor({ kind: backup ? "backup" : "totp", code: value, trustDevice });
      await onVerified();
    },
    onError: () => setCode(""),
  });

  const submit = (value: string) => {
    if (value.trim() && !verify.isPending) verify.mutate(value);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <Stack gap="sm">
        <Title order={3}>Two-factor code</Title>
        <Text c="dimmed" size="sm">
          {backup
            ? "Enter one of your backup codes. Each code works only once."
            : "Enter the 6-digit code from your authenticator app."}
        </Text>
        {backup ? (
          <TextInput
            key="backup"
            label="Backup code"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
          />
        ) : (
          <Group justify="center">
            <PinInput
              key="totp"
              length={6}
              type="number"
              oneTimeCode
              inputMode="numeric"
              autoFocus
              aria-label="Two-factor code"
              value={code}
              onChange={setCode}
              onComplete={submit}
              error={verify.isError}
            />
          </Group>
        )}
        <Checkbox
          label="Trust this device for 30 days"
          checked={trustDevice}
          onChange={(e) => setTrustDevice(e.currentTarget.checked)}
        />
        {verify.isError && (
          <Alert color="down" icon={<IconAlertTriangle size={16} />}>
            {verify.error.message}
          </Alert>
        )}
        <Button type="submit" loading={verify.isPending}>
          Verify
        </Button>
        <Group justify="space-between">
          <Anchor
            component="button"
            type="button"
            size="sm"
            onClick={() => {
              setBackup(!backup);
              setCode("");
              verify.reset();
            }}
          >
            {backup ? "Use the code from the authenticator app" : "Use a backup code"}
          </Anchor>
          <Anchor component="button" type="button" size="sm" onClick={onCancel}>
            Back to sign-in
          </Anchor>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Email + password and, for users with two-factor authentication, the second step.
 * `onSignedIn` runs once a session exists (after either step).
 */
export function SignInForm({
  submitLabel,
  initialEmail,
  onSignedIn,
}: {
  submitLabel: string;
  initialEmail?: string | undefined;
  onSignedIn: () => Promise<unknown>;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [secondStep, setSecondStep] = useState(false);
  if (secondStep) {
    return <TwoFactorStep onVerified={onSignedIn} onCancel={() => setSecondStep(false)} />;
  }
  return (
    <CredentialsForm
      withName={false}
      submitLabel={submitLabel}
      initialEmail={email}
      onSubmit={async (values) => {
        setEmail(values.email);
        const { twoFactorRequired } = await signIn(values);
        if (twoFactorRequired) setSecondStep(true);
        else await onSignedIn();
      }}
    />
  );
}

export function LoginPage({ redirect }: { redirect: string | undefined }) {
  const router = useRouter();
  return (
    <Stack gap="md">
      <Title order={2}>Log in</Title>
      <SignInForm
        submitLabel="Log in"
        onSignedIn={async () => {
          const target = safeRedirect(redirect);
          if (target) router.history.push(target);
          else await router.navigate({ to: "/" });
        }}
      />
    </Stack>
  );
}

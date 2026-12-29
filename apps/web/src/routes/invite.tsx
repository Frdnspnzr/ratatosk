import { Alert, Anchor, Button, Loader, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../api.ts";
import { ROLE_LABELS } from "../labels.ts";
import { authErrorMessage, meQuery, refreshSession, signOut } from "../session.ts";
import { CredentialsForm, SignInForm } from "./auth.tsx";

/** What an invitation link leads to: sign up (the only way once the instance is closed) or join. */
export function InvitePage() {
  const router = useRouter();
  const { token } = useParams({ strict: false }) as { token: string };
  const [mode, setMode] = useState<"new" | "existing">("new");

  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: async () => {
      const res = await api.invitations[":token"].$get({ param: { token } });
      return res.ok ? res.json() : null;
    },
    retry: false,
  });
  const me = useQuery(meQuery);

  const joined = async (workspaceId: string | null) => {
    await refreshSession();
    if (workspaceId)
      await router.navigate({ to: "/workspaces/$workspaceId", params: { workspaceId } });
    else await router.navigate({ to: "/" });
  };

  const accept = async () => {
    const res = await api.invitations[":token"].accept.$post({ param: { token } });
    if (res.status === 403)
      throw new Error("This invitation is meant for a different email address.");
    if (!res.ok) throw new Error("That didn't work. Please try again.");
    return joined((await res.json()).workspaceId);
  };
  const join = useMutation({ mutationFn: accept });

  if (invitation.isPending || me.isPending) return <Loader />;
  const info = invitation.data;
  if (!info) {
    return (
      <Alert color="warning" icon={<IconAlertTriangle size={16} />} title="Invitation invalid">
        This link has expired or was already used. Please ask for a new one.
      </Alert>
    );
  }

  const user = me.data;
  return (
    <Stack gap="md">
      <Title order={2}>
        {info.inviterName} invites you to the workspace “{info.workspaceName}” as{" "}
        {ROLE_LABELS[info.role]}.
      </Title>
      {info.email && <Text c="dimmed">This invitation is only valid for {info.email}.</Text>}

      {user ? (
        <Stack gap="sm">
          <Text>You are logged in as {user.user.name}.</Text>
          {join.isError && (
            <Alert color="down" icon={<IconAlertTriangle size={16} />}>
              {join.error.message}
            </Alert>
          )}
          <Button loading={join.isPending} onClick={() => join.mutate()}>
            Join
          </Button>
          <Anchor component="button" type="button" size="sm" onClick={() => signOut()}>
            Continue with another account
          </Anchor>
        </Stack>
      ) : mode === "new" ? (
        <Stack gap="sm">
          <CredentialsForm
            withName
            submitLabel="Create account and join"
            initialEmail={info.email ?? undefined}
            onSubmit={async (values) => {
              const res = await api.invitations[":token"]["sign-up"].$post({
                param: { token },
                json: values,
              });
              if (!res.ok) {
                const body = (await res.json().catch(() => ({}))) as { error?: string };
                throw new Error(authErrorMessage(body.error, res.status));
              }
              await joined((await res.json()).workspaceId);
            }}
          />
          <Anchor component="button" type="button" size="sm" onClick={() => setMode("existing")}>
            I already have an account
          </Anchor>
        </Stack>
      ) : (
        <Stack gap="sm">
          <SignInForm
            submitLabel="Log in and join"
            initialEmail={info.email ?? undefined}
            onSignedIn={accept}
          />
          <Anchor component="button" type="button" size="sm" onClick={() => setMode("new")}>
            I need a new account
          </Anchor>
        </Stack>
      )}
    </Stack>
  );
}

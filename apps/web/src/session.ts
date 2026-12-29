/** Session state: who is logged in, whether first-run setup is pending, and the auth calls. */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import { queryClient } from "./query-client.ts";

export const setupQuery = queryOptions({
  queryKey: ["setup"],
  queryFn: async () => (await api.setup.$get()).json(),
  staleTime: 60_000,
});

/** The logged-in user with their workspaces, or `null` when nobody is logged in. */
export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async () => {
    const res = await api.me.$get();
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
  staleTime: 30_000,
});

/**
 * Single-person mode (docs/platform.md#single-person-mode): the account has exactly one
 * workspace, and nothing about choosing, creating, sharing or deleting workspaces is shown.
 */
export function useSinglePerson(): boolean {
  return useQuery(meQuery).data?.singlePerson ?? false;
}

/** A failed auth call; `code` is better-auth's error code (e.g. `INVALID_CODE`), if it sent one. */
export class AuthError extends Error {
  code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

/** Posts to better-auth (`/api/auth/*`); throws an `AuthError` with a translated message. */
async function authCall<T = Record<string, unknown>>(
  path: string,
  body: Record<string, string | boolean>,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError("That didn't work. Please try again.");
  }
  if (res.ok) return (await res.json().catch(() => ({}))) as T;
  const payload = (await res.json().catch(() => ({}))) as {
    code?: string;
    retryAfterSeconds?: number;
  };
  throw new AuthError(
    authErrorMessage(payload.code, res.status, payload.retryAfterSeconds),
    payload.code,
  );
}

export function authErrorMessage(
  code: string | undefined,
  status: number,
  retryAfterSeconds?: number,
): string {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Email or password is wrong.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "There is already an account with this email.";
    case "PASSWORD_TOO_SHORT":
      return "The password is too short (at least 12 characters).";
    case "PASSWORD_COMPROMISED":
      return "This password appears in known data breaches. Please choose a different one.";
    case "INVALID_NAME":
      return "Please enter a name of at most 100 characters, without control characters.";
    case "INVALID_SETUP_TOKEN":
      return "Invalid setup token.";
    case "SIGNUP_CLOSED":
      return "Sign-up is closed. You need an invitation.";
    case "INVALID_CODE":
      return "That code is not correct.";
    case "INVALID_BACKUP_CODE":
      return "That backup code is not correct or was already used.";
    case "INVALID_TWO_FACTOR_COOKIE":
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "The sign-in has expired or there were too many wrong codes. Please sign in again.";
    case "SIGN_IN_LOCKED":
      return `Too many wrong passwords. Please try again in ${Math.ceil((retryAfterSeconds ?? 60) / 60)} minute(s).`;
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "Too many failed attempts. The account is locked for a while, please try again later.";
    case "ACCOUNT_DISABLED":
      return "This account has been disabled. Please contact the administrator.";
    case "INVALID_PASSWORD":
      return "The password is not correct.";
    default:
      if (status === 429) return "Too many requests. Please wait a moment.";
      return status === 401 ? "Email or password is wrong." : "That didn't work. Please try again.";
  }
}

/** After login/logout/sign-up: drop data of the previous session and reload who is who. */
export async function refreshSession() {
  queryClient.removeQueries({
    predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[0] !== "setup",
  });
  await Promise.all([
    queryClient.fetchQuery({ ...meQuery, staleTime: 0 }),
    queryClient.fetchQuery({ ...setupQuery, staleTime: 0 }),
  ]);
}

export async function signUp(input: {
  setupToken: string;
  name: string;
  email: string;
  password: string;
}) {
  await authCall("sign-up/email", input);
  await refreshSession();
}

/**
 * Signs in with email and password. For a user with two-factor authentication this does **not**
 * create a session: it returns `{ twoFactorRequired: true }` and the caller continues with
 * {@link verifyTwoFactor}.
 */
export async function signIn(input: { email: string; password: string }) {
  const res = await authCall<{ twoFactorRedirect?: boolean }>("sign-in/email", input);
  if (res.twoFactorRedirect) return { twoFactorRequired: true };
  await refreshSession();
  return { twoFactorRequired: false };
}

/** Second step of the login: a TOTP code or a backup code. Creates the session. */
export async function verifyTwoFactor(input: {
  kind: "totp" | "backup";
  code: string;
  trustDevice: boolean;
}) {
  const body = { code: input.code.trim(), trustDevice: input.trustDevice };
  await authCall(
    input.kind === "totp" ? "two-factor/verify-totp" : "two-factor/verify-backup-code",
    body,
  );
  await refreshSession();
}

export async function signOut() {
  await authCall("sign-out", {});
  await refreshSession();
}

// --- Account security (ADR 0021) ------------------------------------------------------

/** Starts the setup; the second factor only counts after {@link confirmTwoFactor}. */
export const enableTwoFactor = (password: string) =>
  authCall<{ totpURI: string; backupCodes: string[] }>("two-factor/enable", { password });

export async function confirmTwoFactor(code: string) {
  await authCall("two-factor/verify-totp", { code: code.trim() });
  await refreshSession();
}

export async function disableTwoFactor(password: string) {
  await authCall("two-factor/disable", { password });
  await refreshSession();
}

export async function regenerateBackupCodes(password: string) {
  const res = await authCall<{ backupCodes: string[] }>("two-factor/generate-backup-codes", {
    password,
  });
  return res.backupCodes;
}

/** Changes the password; every other device is signed out (`revokeOtherSessions`). */
export const changePassword = (currentPassword: string, newPassword: string) =>
  authCall("change-password", { currentPassword, newPassword, revokeOtherSessions: true });

/** Only follow redirects within this app. */
export const safeRedirect = (value: unknown) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : undefined;

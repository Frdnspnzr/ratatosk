/** ntfy (https://docs.ntfy.sh/publish/#publish-as-json). */
import type { Message, Priority } from "@ratatosk/core";
import { z } from "zod";
import { DeliveryError, type Kind } from "./kind.ts";

const TIMEOUT_MS = 10_000;
/** ntfy turns a longer message into an attachment. */
const MAX_MESSAGE_BYTES = 4000;
const PRIORITIES: Record<Priority, number> = { high: 4, default: 3, low: 2 };

const url = z
  .string()
  .trim()
  .max(500)
  .transform((value, context) => {
    const parsed = URL.canParse(value) ? new URL(value) : null;
    if (
      parsed &&
      /^https?:$/.test(parsed.protocol) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    ) {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
    }
    context.addIssue({ code: "custom", message: "not an http(s) address" });
    return z.NEVER;
  });

const settings = z.object({
  url,
  topic: z
    .string()
    .trim()
    .regex(/^[-_A-Za-z0-9]{1,64}$/),
});

export type NtfySettings = z.output<typeof settings>;

function shorten(text: string): string {
  if (Buffer.byteLength(text) <= MAX_MESSAGE_BYTES) return text;
  const cut = Buffer.from(text).subarray(0, MAX_MESSAGE_BYTES).toString("utf8");
  // A character cut in half decodes as the replacement character.
  return `${cut.replace(/\uFFFD+$/, "")}…`;
}

export const ntfy: Kind<NtfySettings> = {
  settings,
  target: (s) => s.url,
  async send(fetch, { url, topic }, token, message: Message) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token && { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({
          topic,
          title: message.title,
          message: shorten(message.body),
          priority: PRIORITIES[message.priority],
          click: message.url,
        }),
        // A redirect would carry the token somewhere else.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new DeliveryError(
        (error as Error).name === "TimeoutError"
          ? "The server didn't answer in time."
          : "The server couldn't be reached. Is the address right, and its certificate valid?",
      );
    }
    await res.body?.cancel();
    if (res.status === 401) throw new DeliveryError("The access token was not accepted.");
    if (res.status === 403) throw new DeliveryError("Not allowed to publish to this topic.");
    if (res.status === 429) throw new DeliveryError("Too many messages: the server asks to wait.");
    if (!res.ok) throw new DeliveryError(`The server answered ${res.status}.`);
  },
};

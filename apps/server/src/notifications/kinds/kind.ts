/**
 * What a kind of channel is (ADR 0116): its settings and their validation, and sending a finished
 * message. It knows nothing about rules, statuses or the database.
 */
import type { Message } from "@ratatosk/core";
import type { z } from "zod";

/** A message that wasn't delivered; `message` is shown to the user and never has the credential. */
export class DeliveryError extends Error {}

export interface Kind<S> {
  settings: z.ZodType<S>;
  /** Where the credential goes: a stored one is only used again for exactly the same. */
  target(settings: S): string;
  /** `secret` is empty without one. Throws `DeliveryError`. */
  send(
    fetch: typeof globalThis.fetch,
    settings: S,
    secret: string,
    message: Message,
  ): Promise<void>;
}

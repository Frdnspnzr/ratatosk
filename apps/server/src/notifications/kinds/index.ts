/** Every kind of channel; a new one is a module here and changes nothing about the rules. */
import type { ChannelKind } from "@ratatosk/core";
import type { Kind } from "./kind.ts";
import { ntfy } from "./ntfy.ts";

// A kind only ever gets the settings its own schema has parsed.
export const KINDS: Record<ChannelKind, Kind<Record<string, unknown>>> = { ntfy };

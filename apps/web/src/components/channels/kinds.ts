/** The kinds of channels and their forms; a new kind adds a module and an entry here. */
import type { ChannelKind } from "@ratatosk/core";
import type { ComponentType } from "react";
import { NtfyFields } from "./ntfy.tsx";

export interface KindForm {
  label: string;
  /** What a new channel starts with. */
  defaults: Record<string, string>;
  /** Where it sends to, for the list. */
  summary: (settings: Record<string, string>) => string;
  Fields: ComponentType<{
    settings: Record<string, string>;
    onChange: (settings: Record<string, string>) => void;
    /** Empty keeps the stored one; null removes it. */
    secret: string | null;
    onSecretChange: (secret: string | null) => void;
    hasSecret: boolean;
  }>;
}

export const CHANNEL_FORMS: Record<ChannelKind, KindForm> = {
  ntfy: {
    label: "ntfy",
    defaults: { url: "https://ntfy.sh", topic: "" },
    summary: (settings) => `${settings.url}/${settings.topic}`,
    Fields: NtfyFields,
  },
};

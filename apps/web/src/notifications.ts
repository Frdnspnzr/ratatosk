/** The workspace's notification channels, which only its owners can read. */
import { useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";
import { useWorkspaceId } from "./inventory.ts";

const listEndpoint = api.workspaces[":workspaceId"].notifications.channels.$get;
export type Channel = InferResponseType<typeof listEndpoint, 200>["channels"][number];

export function useChannels(enabled = true) {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: ["workspace", workspaceId, "channels"],
    queryFn: async () => {
      const res = await listEndpoint({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 30_000,
    enabled,
  });
}

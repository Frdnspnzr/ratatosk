import type { Api } from "@ratatosk/server/api";
import { hc } from "hono/client";

export const api = hc<Api>("/api");

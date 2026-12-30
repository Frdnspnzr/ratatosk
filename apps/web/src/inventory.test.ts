import { describe, expect, it } from "vitest";
import { type Inventory, serviceLabel } from "./inventory.ts";

const inventory = {
  devices: [
    { id: "d1", name: "apphost" },
    { id: "d2", name: "media" },
  ],
  services: [
    { id: "s1", name: "Docker", hostId: "d1", parentId: null },
    { id: "s2", name: "Docker", hostId: "d2", parentId: null },
    { id: "s3", name: "Portainer", hostId: null, parentId: "s2" },
    { id: "s4", name: "Agent", hostId: null, parentId: "s3" },
  ],
} as unknown as Inventory;

describe("serviceLabel", () => {
  const labels = inventory.services.map((service) => serviceLabel(inventory, service));

  it("tells services of the same name apart by their server", () => {
    expect(labels.slice(0, 2)).toEqual(["Docker (apphost)", "Docker (media)"]);
  });

  it("names the server of a nested service", () => {
    expect(labels.slice(2)).toEqual(["Portainer (media)", "Agent (media)"]);
  });
});

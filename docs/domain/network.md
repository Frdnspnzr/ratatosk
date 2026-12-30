# Network: connections, Wi-Fi, the way to the internet, map

Terms as in the [glossary](../../GLOSSARY.md), the model in
[ADR 0110](../adr/0110-connections-without-ports.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
devices ──< connections >── connection_points >── locations
   │             └──> hardware (cables, optional)
   ├──< interfaces >── wifis >── networks
   └──< wifi_access_points >── wifis
```

## API

The inventory returns `connectionPoints`, `connections` (with ends `a` and `b` as
`{ type: "device" | "point", id }`) and `wifis` (with `accessPointIds`); interfaces carry `wifiId`.
Changes go to `…/connections`, `…/connection-points` and `…/wifis`, with the same rules as the rest
of the [inventory](inventory.md#api).

## Rules

Refused with `409`:

- A connection needs two different ends. A wireless link can't end at a wall socket or patch panel.
- Devices and cables linked to hardware together stay within its quantity.
- A connection point with connections can't be deleted.
- Only devices with the role access point broadcast a Wi-Fi, and the role stays while they do.
- An interface joins only a Wi-Fi of its own network. A Wi-Fi that was joined can't be deleted or
  moved to another network; a network with a Wi-Fi can't be deleted.

Deleting a device removes its connections. Cable type, length, color and hardware are dropped when a
connection is saved as a wireless link.

## Way to the internet

`waysToInternet` in [`packages/core`](../../packages/core/src/topology.ts) gives the ways to a
provider line, shortest first (at most five are listed). Without one, it gives how far the
documentation gets: to a gateway or router if it reaches one, else to the farthest thing. A virtual
device starts at its host, or at the node its cluster says it is on, or at any node.

## Map

`physicalMap` draws connections and Wi-Fi (a Wi-Fi as one thing between access points and the
devices that joined); `logicalMap` draws networks and their devices. The picture is laid out with
dagre and drawn with React Flow; the list beside it has the same content for keyboard and screen
readers.

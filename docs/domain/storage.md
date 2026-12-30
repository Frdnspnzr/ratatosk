# Storage

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
devices, clusters, locations ──< storages >── hardware (optional)
services ──< service_storages >── storages ──< checks
                                  storages ──< source_objects (assignment)
```

## API

The inventory returns `storages`, each with `serviceIds`, `delivered` (size and usage as a source
says them) and `attachmentFrom`. Changes go to `/api/workspaces/:workspaceId/storages` (role
editor). Which storages a service uses can be set from either side (`serviceIds` of a storage,
`storageIds` of a service); leaving the field out changes nothing.

## Rules

- A storage is attached to a device or to a cluster, or stands alone; only then has it a location of
  its own.
- A device or cluster with storage attached can't be deleted. Deleting a storage removes it from the
  services that used it.
- Hardware counts storages among its linked units.
- What a source says goes before what was entered, and where a source says a volume is attached
  can't be changed by hand.

## Status

As [ADR 0104](../adr/0104-status-model.md) says: a storage is Affected when its device or cluster is
down, and a service is Affected when a storage it uses is down. Own status comes from checks, from
the source's object and from the usage, which only ever warns
([ADR 0111](../adr/0111-storage-and-hetzner.md)).

Usage is only known where a source delivers it (Hetzner Storage Boxes). Unknown usage is shown as
missing, never as empty. There is no history of it yet (RTK-36).

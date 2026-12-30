---

id: RTK-23
title: Storage
type: Feature
status: Implemented
priority: high
labels: [Storage]
milestone: "0.6"
blocked_by: [RTK-11, RTK-13]
---

From a USB disk to a bucket: what holds data, where it is, who uses it, is it full?

## Acceptance criteria

- Types: disk, network share, volume, storage box, bucket, other.
- Attached to a device or cluster, or standing alone at a provider.
- Used by any number of services; a service can use several.
- Capacity is optional; without one a warning limit can be set by hand.
- Failure makes the services using it Affected. A full storage warns only for itself.

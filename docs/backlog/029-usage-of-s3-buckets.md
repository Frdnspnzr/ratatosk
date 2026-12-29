---

id: RTK-29
title: Usage of S3 buckets
type: Feature
status: Backlog
priority: low
labels: [Integrations, Storage]
milestone: "later"
blocked_by: [RTK-23]
---

The provider doesn't report the usage of a bucket, so it has to be counted.

## Acceptance criteria

- Sums up object sizes over the S3 API, at most once a day.
- Works with any S3-compatible provider and a read-only key.

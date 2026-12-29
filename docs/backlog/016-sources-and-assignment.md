---

id: RTK-16
title: Sources and assignment
type: Feature
status: Implemented
priority: high
labels: [Integrations]
milestone: "0.4"
blocked_by: [RTK-13]
---

The frame around integrations: configure a source, see its objects, assign them.

## Acceptance criteria

- Sources are configured in the UI and tested before saving; credentials are encrypted and never sent back to the browser.
- Unassigned objects appear in Discovery. Matches with existing devices are suggested by MAC address, then by name.
- Fields from a source are read-only and show where they come from.
- Every metric shows its source, which can be changed; a metric without one says so.
- An object that disappears is marked as gone, never deleted.
- A source that can't be reached makes its values Unknown and shows the error.

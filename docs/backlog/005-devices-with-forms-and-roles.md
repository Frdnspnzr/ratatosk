---

id: RTK-5
title: Devices with forms and roles
type: Feature
status: Implemented
priority: high
labels: [Devices]
milestone: "0.2"
blocked_by: [RTK-4]
---

The core of the model ([ADR 0102](../adr/0102-devices-forms-and-roles.md)): one entry per device, whatever it does.

## Acceptance criteria

- Create, edit and delete devices with name, form, roles, location and notes.
- One list grouped by location, filtered by role and form, all roles visible as pills.
- A device page with one section per role.
- Roles can be added and removed at any time; removing one that is in use is refused with the reason.
- The demo data contains a router that is also gateway, switch and access point.

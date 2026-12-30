---

id: RTK-19
title: Connections
type: Feature
status: Implemented
priority: high
labels: [Networks]
milestone: "0.5"
blocked_by: [RTK-5]
---

Which cable goes from where to where, without ports.

## Acceptance criteria

- Cables and wireless links between two ends; an end is a device or a connection point.
- Connection points: wall socket, patch panel, provider line.
- Cables with optional type, length, color, label and linked hardware.
- A device page lists what it is connected to.

## Notes

Connections have no ports; a connection point passes from any of its cables to any other (ADR 0110).

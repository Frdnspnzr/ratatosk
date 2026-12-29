---

id: RTK-8
title: Scan the network and create devices quickly
type: Feature
status: Backlog
priority: high
labels: [Discovery]
milestone: "0.2"
blocked_by: [RTK-2, RTK-6]
---

Entering a home network by hand takes an evening. Scan it, tick what is wanted, done.

## Acceptance criteria

- "Scan now" lets the probe scan the networks it is in by ARP, up to a /22. There is no automatic scan.
- The result lists IP, MAC, hostname (reverse DNS, mDNS), vendor and whether the device is already known.
- Several rows can be named, given roles and created at once, or assigned to an existing device.
- Rows can be ignored; ignored ones stay hidden until asked for.
- Randomized MAC addresses are marked as private and don't count as new devices again and again.

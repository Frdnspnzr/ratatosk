---

id: RTK-17
title: Proxmox VE
type: Feature
status: Implemented
priority: high
labels: [Integrations]
milestone: "0.4"
blocked_by: [RTK-16]
---

Nodes, virtual machines and containers with status, CPU, memory and disk.

## Acceptance criteria

- Works with an API token that can only read; the needed permissions are documented and checked.
- Delivers clusters, nodes, VMs and containers with their current node.
- Disk usage of VMs through the guest agent if available, otherwise shown as unavailable.
- Self-signed certificates are accepted by pinning their fingerprint, not by switching checks off.

## Notes

The API reports no disk usage for VMs. `agent/get-fsinfo` does and needs `VM.GuestAgent.Audit`.

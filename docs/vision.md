# Vision

## The problem

A home network with a few servers, a Proxmox cluster and some rented machines grows until nobody
knows it by heart. What did this switch cost, and is it still under warranty? Which cable goes
where? What runs on that VM, and what breaks when it is gone? The answers are spread over a
hypervisor, a router, a DNS server, a hosting console and a monitoring tool, or are written down
nowhere.

Existing tools cover a part each. IP address managers document networks but don't know whether
anything works. Monitoring tools know whether something works but not what it is. And several of them
force one device into one category, while a consumer router is a router, switch, access point,
gateway and NAS in a single box.

## Product principles

1. **One thing is one entry.** A device exists once, whatever it does. Roles describe what it
   does; they never split it.
2. **Model what you care about, abstract the rest.** Cables at home matter, ports don't. A rented
   server is "a server in these networks"; how the data centre is wired is not our business.
3. **Causes, not symptoms.** When a disk dies, the dashboard shows the disk and what depends on it,
   not a dozen unrelated errors.
4. **Say what is unknown.** A value nobody can deliver is shown as missing, never as fine.
5. **Reality is read, not changed.** Integrations read. Nothing in your infrastructure changes
   because Ratatosk looked at it, and nothing you entered is deleted because a source forgot it.
6. **Self-hosting is boring.** One `docker compose up`, updates from the UI, backups before every
   update, signed images. Everything except infrastructure settings is configured in the UI.

## Hard requirements

They don't all have to exist on day one, but no decision may make them impossible. Status is
updated as work lands; the plan is in the [backlog](backlog/README.md).

| ID  | Requirement                                                                                                                                   | Status        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| R1  | Runs in Docker on any Linux host, including an LXC. Updates from the UI, backup first, only images built by this repository's CI.             | Done          |
| R2  | Data belongs to a workspace, so a hosted version for many customers stays possible ([ADR 0027](adr/0027-workspace-as-isolation-boundary.md)). | Done          |
| R3  | Hardware inventory: purchase date, price, warranty and more for anything bought, cables included.                                             | Done          |
| R4  | Devices, physical, virtual or hosted, each with any number of roles, interfaces, MAC and IP addresses.                                        | Done          |
| R5  | Logical networks: LAN and Wi-Fi sharing one address space, provider networks, VPN overlays, the internet.                                     | Done          |
| R6  | Discovery of the network Ratatosk runs in, on demand, with quick creation of what was found.                                                  | Done          |
| R7  | Services on hosts or inside other services; clusters whose virtual hosts run on any node.                                                     | Done          |
| R8  | Monitoring with a dashboard that shows at a glance what is broken and what it affects.                                                        | Done          |
| R9  | Integrations deliver objects, metrics, checks and addresses that are assigned to anything they fit; more can be added later.                  | Planned (0.4) |
| R10 | Physical connections, cable or wireless, without ports; the way from a device to the internet.                                                | Planned (0.5) |
| R11 | Storage is a first-class thing, from a USB disk to a bucket, with usage and warnings.                                                         | Planned (0.6) |
| R12 | Domains are monitored against where they should point, including "wherever this service runs".                                                | Planned (0.7) |

Integrations planned from the start, all read-only: Proxmox VE, AdGuard Home, Hetzner, Healthchecks.

## Non-goals (for now)

- Offering Ratatosk as a hosted service.
- Changing infrastructure: DNS records, DHCP leases, virtual machines. Simple Proxmox actions may
  come later.
- Port-level documentation, rack plans, power planning.
- A dashboard builder. Grafana does that better.
- A public API or MCP server.
- Languages other than English ([ADR 0101](adr/0101-english-only-ui.md)).
- Third-party plugins loaded at runtime ([ADR 0103](adr/0103-integrations.md)).

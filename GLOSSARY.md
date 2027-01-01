# Glossary

The terms of the domain. Code, database, UI and documentation use them with exactly this meaning.

## Things

**Device**: anything that takes part in a network and has its own identity there: a server, a
phone, a switch, a virtual machine. It exists once, whatever it does.
_Avoid_: machine, node (except cluster node), asset.

**Form**: how a device exists. Exactly one of _physical_, _virtual_ (runs on a server or cluster) or
_hosted_ (rented; what is underneath is not documented).

**Role**: something a device does. Any number of _server_, _client_, _appliance_, _router_,
_internet gateway_, _switch_, _access point_, _storage_. Roles enable features: only servers carry
services, only access points broadcast Wi-Fi. A device that is only a client is not monitored.
_Avoid_: type, kind, category (for devices).

**Appliance**: a device with a function of its own that runs no software of one's choosing: a
wallbox, an energy monitor, a 3D printer. It can be checked, but carries no services.

**Host**: a device with the role server, seen from the services running on it.

**Hardware**: something that was bought, with purchase data and a quantity. A device, a storage or
a cable can be linked to it, none has to be.
_Avoid_: asset, inventory item.

**Location**: where something is: a home, an office, a provider's data centre.

**Cluster**: a group of servers that run virtual devices together. A virtual device can run on the
cluster without anyone caring on which **node**.

**Service**: software that runs and that someone cares about. It _runs in_ a host or in another
service (Homarr in Docker) and can be _managed by_ another service (Dockge). "Managed by" is
information only.

**Storage**: a place that holds data: disk, network share, volume, storage box, bucket. It is attached
to a device or cluster or stands alone at a provider, and is used by any number of services. Its
capacity is optional: a bucket has none.

## Network

**Network**: an address space, with one or more IPv4 or IPv6 ranges: a LAN, a provider's private
network, a VPN. The internet is a built-in network.

**Interface**: a device's presence in exactly one network, with an optional MAC address and any
number of IP addresses. An IPv6 address can also be a whole range that belongs to the device, like
the `/64` a provider assigns to a server.

**DHCP range**: the addresses of a network its DHCP server hands out. Said by a source or entered.

**Lease**: an address a DHCP server has given to a MAC address: a _static lease_ for good, a
_dynamic lease_ for a while.

**Address map**: a picture of an address range, one field per address, that shows which are in use.
It shows each device by its **main role**: the first that fits of _gateway_, _router_, _access
point_, _switch_, _storage_, _server_, _appliance_, _client_. Computed, never entered.

**Wi-Fi**: a wireless access to a network, named by its SSID, broadcast by one or more access
points. Devices join the Wi-Fi as a whole, not a certain access point.

**Connection**: a physical link between two ends: a _cable_ or a _wireless link_ (mesh). An end is a
device or a **connection point**.
_Avoid_: link, wire, uplink.

**Connection point**: a passive end of a connection: a wall socket, a patch panel, the
**provider line** where the documented world ends and the internet begins.

**Way**: how a device reaches the provider line, over connections, Wi-Fi and the host it runs on.
Computed, never entered.

**Domain**: a DNS name with an expectation where it points: at a service's current host, at a
device, or at a fixed value.

## Monitoring

**Source**: a configured integration: where to read and with which credential.
_Avoid_: connection (that is a physical link), account.

**Object**: what a source has found: a cluster, node, virtual machine, container or lease. It is
_assigned_ to a device or cluster, and _gone_ once the source no longer has it.

**Integration**: a module that knows an external system (Proxmox, Hetzner) or a technique (ping,
HTTP). It finds objects, delivers metrics, offers checks or delivers addresses, each only if it can.
A configured integration is a **source**; its objects are assigned to devices, services,
storages or clusters.

**Check**: one question asked regularly, with an answer that has a status: does this URL respond,
does this Healthchecks check succeed?

**Metric**: a measured value (CPU, memory, disk usage) of a device or storage. Every metric has one
source at a time.

**Status**: _OK_, _Warning_, _Down_, _Affected_ (works by itself or can't be told, but something it
depends on is down), _Unknown_ (no answer about it) or _Paused_ (maintenance).

**Cause**: the thing that is down by itself, as opposed to what it affects.

**Channel**: one place notifications go to, with its own rules about what is worth a message. It
has a _kind_ (ntfy).
_Avoid_: notifier, subscription.

**Notification**: a message a channel sends because something broke or works again. One message can
be about several things.
_Avoid_: alert, alarm.

**Probe**: the part of Ratatosk that sits in a network to scan it and to run active checks there. It
connects to the app, never the other way round.

**Discovery**: scanning a network on demand and offering what was found for quick creation, together
with objects from integrations that nobody has assigned yet.

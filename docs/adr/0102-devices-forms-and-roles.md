# 0102 — A device has one form and many roles; hardware is separate

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Servers, clients and network gear share almost everything: a name, interfaces, addresses, a
location. The obvious model, one table or type per category, fails for common devices. A FRITZ!Box is
an internet gateway, router, switch, access point and, with a disk attached, a NAS. Split into
several entries it is no longer visible that they are one box; forced into one category, the others
can't be modelled.

A second mix-up is the thing in the network and the thing that was bought. A rented server was never
bought. A cable was bought but is no device. A spare disk in a drawer is neither used nor in a
network.

## Decision

- There is one entity **device**. It has exactly one **form** (physical, virtual, hosted) and any
  number of **roles** (server, client, router, internet gateway, switch, access point, storage).
- Roles enable features and sections in the UI. They can be added and removed at any time.
- **Hardware** is its own entity with purchase data and a quantity. Devices, storages and cables link
  to it optionally.
- The UI has one device list with filters for role and form, not one menu entry per category. All roles
  are shown wherever a device appears.

## Consequences

- One device is one entry, one page, one status.
- Rules depend on roles and must be checked when roles change: removing "server" from a device that
  carries services, or "access point" from one that broadcasts a Wi-Fi, is refused with the reason.
- The device page is composed from sections, which is more work than one page per category.

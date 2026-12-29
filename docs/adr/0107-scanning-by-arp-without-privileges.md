# 0107 — Scanning by ARP, without privileges

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Discovery needs the IP and MAC address of everything in a network. ARP answers both, also for devices
that drop pings and have no open port. Sending ARP requests oneself needs a raw socket, so the
`CAP_NET_RAW` capability and a native module or an external tool such as `arp-scan` in the image. The
probe reads what strangers send it and has no capabilities ([ADR 0105](0105-probe.md)).

## Decision

- The probe sends an empty UDP packet to the discard port of every address. To send it, the kernel
  has to resolve the address by ARP itself. The probe then reads the answers from `/proc/net/arp`.
  Addresses go out in batches of 256, because the kernel's neighbour table holds 1024 entries by
  default.
- Only networks the probe is in, a /22 at most. The probe checks this itself and doesn't trust the
  app's request.
- Hostnames come from reverse DNS and from multicast DNS (one-shot PTR questions), with a small
  encoder of our own, so the probe stays without dependencies.
- The app asks, the probe collects the job with its next report (every 5 seconds) and posts the
  result. There is no automatic scan.
- One row per MAC address is kept between scans, so ignoring and assigning last. A randomized
  (locally administered) address that is new is matched to an earlier randomized one with the same
  hostname, or, where a name is missing, the same IP address, if that one didn't answer this time.
- Vendors are looked up in the app, from the IEEE registry packaged as `oui-data`.

## Consequences

- No capability, no native code. It works on Linux only, which is what the image is.
- A scan takes about 15 seconds for a /22 plus name lookups. An entry the kernel still remembers can
  list a device that left a moment ago.
- IPv6 isn't scanned. Addresses can be added by hand.
- The matching of randomized addresses is a guess: two phones with the same name that are never seen
  together count as one.

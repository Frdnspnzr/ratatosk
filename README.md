<img src="apps/web/public/logo.svg" alt="" width="128" align="right">

# Ratatosk

Self-hosted documentation and monitoring for your own infrastructure: the hardware you bought, the
devices in your networks, the services running on them, and whether any of it is broken right now.

In Norse mythology, Ratatosk is the squirrel that runs up and down the world tree Yggdrasil and
carries messages between its ends.

**Status:** early development. Accounts, deployment and updates work, and so does the inventory:
devices, networks, hardware, locations and a scan of your own network. So do clusters, services and
monitoring with ping, TCP and HTTP checks on a dashboard, Proxmox VE, AdGuard Home, Hetzner,
Healthchecks and Tailscale as sources, and domains that are watched against where they should point. The goal is in
[docs/vision.md](docs/vision.md).

## Quick start (Docker)

```sh
cp .env.example .env    # set APP_URL, APP_SECRET, POSTGRES_PASSWORD and PROBE_TOKEN
docker compose up -d
open http://localhost:3000
```

Works on any Linux host with Docker and the Compose plugin, including a Proxmox LXC. Images are
published to `ghcr.io/frdnspnzr/ratatosk`: `latest` (stable releases), `beta`, `edge` (every commit
on `main`). Every image is signed by CI, and the built-in updater only installs signed ones.
Details: [docs/operations/deployment.md](docs/operations/deployment.md).

## Development

```sh
corepack enable          # uses the pnpm version pinned in package.json
pnpm install
pnpm demo                # complete instance with demo data, no Docker
```

More in [docs/development.md](docs/development.md). All documentation: [docs/](docs/README.md).

## License

[GNU Affero General Public License v3.0 or later](LICENSE): use, change and run it, also
commercially; whoever runs a modified version for others offers them its source. Contributions are
accepted under the same license. Why: [ADR 0033](docs/adr/0033-license-agpl.md).

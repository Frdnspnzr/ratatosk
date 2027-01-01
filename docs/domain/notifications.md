# Notifications

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts). Design:
[ADR 0116](../adr/0116-notifications-from-state.md).

```
workspaces ──< notification_channels ──< notification_problems   (reported, not ended)
                                     └──< notification_messages  (waiting to be sent)
```

## API

Under `/api/workspaces/:workspaceId/notifications`, for **owners** only: `…/channels` (list, create,
change, delete), `…/channels/:id/enabled` and `…/test`, which sends with the values given before
they are saved. A workspace has at most 20 channels.

## Rules of a channel

| Status     | On by default | Default delay          |
| ---------- | ------------- | ---------------------- |
| Down       | yes           | longer than 5 minutes  |
| Warning    | no            | longer than 15 minutes |
| Unknown    | no            | longer than 15 minutes |
| Back to OK | yes           | at once                |

Pure functions in [`notifications.ts`](../../packages/core/src/notifications.ts). A job applies them
once a minute, so delays are accurate to about a minute.

- What counts is the status shown in the app, for devices, clusters, services, storages and domains,
  without special cases: a cluster in Warning is reported although the cause is a node.
- Affected and Paused are never reported. The message about the cause names what it affects.
- The time counts per status and starts again with every change of status.
- Until a thing is OK again, a channel reports a status only if it differs from the last one it
  reported for that thing. Down → Unknown → Down is one message; Warning → Down is a second one if
  Down is selected.
- Back to OK is only sent for a problem the channel has reported, and only for a real OK. Pausing
  keeps the problem open. If the thing is deleted or no longer monitored, the problem ends silently.
- Problems that already exist when a channel is created, switched on or gets another status selected
  are reported by the same rules.
- A channel that is switched off forgets its open problems and waiting messages.

## Messages

Everything due for a channel in the same run is one message.

- One thing: `Down: nas`, then since when, the reason, what it affects (three names "and n more")
  and a link. A cluster's reason are the nodes that cause it.
- A recovery: `OK: nas`, from when to when and how long.
- Several: a summary as title (`3 down, 1 warning`), a short entry per thing (at most 20, "and 12
  more") and a link to the dashboard.
- Times are in the channel's time zone.

## Delivery

Waiting messages are in the database and survive restarts. A failed one is retried every minute for
24 hours, then dropped; messages of a channel stay in order and keep their times. The channel shows
its last success and error; while the last attempt failed, the dashboard tells the owners.

## Kinds

Each kind is a module: settings and their validation in
[`notifications/kinds/`](../../apps/server/src/notifications/kinds), its form in
`apps/web/src/components/channels/`. A new kind also adds its name to `CHANNEL_KINDS`.

A stored credential is encrypted with `SecretBox`, never sent to a browser and only used for the
server it was entered for.

### ntfy

Server URL (`https://ntfy.sh` unless changed), topic and an optional access token. Messages are
[published as JSON](https://docs.ntfy.sh/publish/#publish-as-json); redirects are refused. Priority:
Down high, Warning and Unknown default, OK low; a message about several things takes the highest.
On ntfy.sh anyone who knows the topic can read along. Plain `http` is allowed for servers in the own
network; over `https` the certificate has to be valid.

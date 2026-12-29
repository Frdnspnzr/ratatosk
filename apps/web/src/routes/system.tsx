import {
  Accordion,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Code,
  Container,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  Title,
  Typography,
} from "@mantine/core";
import type { Changes, Channel, CommitNote, UpdaterStatus } from "@ratatosk/updater";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconClockPause,
  IconRefresh,
  IconRocket,
  IconShieldOff,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import Markdown from "react-markdown";
import { api } from "../api.ts";
import { formatDate, formatDateTime } from "../format.ts";
import { fetchSystem, type SystemInfo, systemQueryKey } from "./system-query.ts";

const CHANNELS: Channel[] = ["stable", "beta", "dev"];
const CHANNEL_LABELS: Record<Channel, string> = { stable: "Stable", beta: "Beta", dev: "Dev" };
const CHANNEL_HINTS: Record<Channel, string> = {
  stable: "Official releases only.",
  beta: "Releases and pre-releases (betas).",
  dev: "Every new state of main, without waiting for a release.",
};

export function SystemPage() {
  const queryClient = useQueryClient();
  /** Version that was running when we started an update; set until the new one answers. */
  const [updatingFrom, setUpdatingFrom] = useState<string | null>(null);

  const system = useQuery({
    queryKey: systemQueryKey,
    queryFn: fetchSystem,
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (updatingFrom || query.state.status === "error") return 2000;
      if (data?.updater.kind === "unreachable") return 5000;
      if (data?.updater.kind === "ok" && isBusy(data.updater.status)) return 2000;
      return false;
    },
  });

  // The new version is up: reload so the browser gets its frontend too.
  useEffect(() => {
    if (updatingFrom && system.data && system.data.version !== updatingFrom) {
      window.location.reload();
    }
    if (
      updatingFrom &&
      system.data?.updater.kind === "ok" &&
      system.data.updater.status.state === "failed"
    ) {
      setUpdatingFrom(null);
    }
  }, [updatingFrom, system.data]);

  const setData = (data: SystemInfo) => queryClient.setQueryData(systemQueryKey, data);
  const check = useMutation({
    mutationFn: async () => (await api.admin.system.check.$post()).json(),
    onSuccess: setData,
  });
  const update = useMutation({
    mutationFn: async () => (await api.admin.system.update.$post()).json(),
    onMutate: () => setUpdatingFrom(system.data?.version ?? null),
    onSuccess: setData,
  });
  const channel = useMutation({
    mutationFn: async (value: Channel) =>
      (await api.admin.system.channel.$post({ json: { channel: value } })).json(),
    onSuccess: (data) => {
      if ("updater" in data) setData(data);
    },
  });

  return (
    <Container size="sm" py="md">
      <Stack gap="lg">
        <Title order={2}>System</Title>

        <Card withBorder padding="lg">
          <Group justify="space-between">
            <div>
              <Text size="sm" c="dimmed">
                Running version
              </Text>
              <Text fw={600} ff="monospace">
                {system.data?.version ?? "…"}
              </Text>
            </div>
            {updatingFrom && (
              <Badge color="blue" variant="light" leftSection={<Loader size={10} color="blue" />}>
                {system.isError ? "Restarting …" : "Updating"}
              </Badge>
            )}
          </Group>
        </Card>

        {system.isError && !updatingFrom && (
          <Alert color="red" icon={<IconAlertTriangle />} title="Server unreachable">
            {String(system.error)}
          </Alert>
        )}

        {system.data && (
          <UpdatesCard
            info={system.data.updater}
            checking={check.isPending}
            updating={update.isPending || updatingFrom !== null}
            switchingTo={channel.isPending ? channel.variables : null}
            onCheck={() => check.mutate()}
            onUpdate={() => update.mutate()}
            onChannel={(value) => channel.mutate(value)}
          />
        )}
      </Stack>
    </Container>
  );
}

function UpdatesCard({
  info,
  checking,
  updating,
  switchingTo,
  onCheck,
  onUpdate,
  onChannel,
}: {
  info: SystemInfo["updater"];
  checking: boolean;
  updating: boolean;
  switchingTo: Channel | null;
  onCheck: () => void;
  onUpdate: () => void;
  onChannel: (channel: Channel) => void;
}) {
  const formatTime = (iso: string | null) => (iso ? formatDateTime(iso) : "—");

  if (info.kind === "unconfigured") {
    return (
      <Alert color="gray" title="Updating from the UI is not set up">
        This needs the <Code>updater</Code> service from the bundled <Code>compose.yaml</Code> (see
        docs/operations/deployment.md).
      </Alert>
    );
  }
  if (info.kind === "unreachable") {
    return <Alert color="orange" icon={<IconAlertTriangle />} title="Updater unreachable" />;
  }

  const { status } = info;
  const busy = isBusy(status) || checking || updating || switchingTo !== null;
  // Optional: during an update the app may briefly talk to the previous updater.
  const migrations = status.available?.migrations as
    | NonNullable<UpdaterStatus["available"]>["migrations"]
    | undefined;
  const blocked = (migrations?.problems.length ?? 0) > 0;
  // Optional too: an updater from before signature verification doesn't report it.
  const verification = status.verification as UpdaterStatus["verification"] | undefined;
  const rejected = verification?.rejected ?? null;

  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <Group justify="space-between" align="flex-start">
          <div>
            <Title order={4}>Updates</Title>
            <Text size="sm" c="dimmed">
              Last checked: {formatTime(status.lastCheckedAt)}
            </Text>
          </div>
          <StateBadge status={status} />
        </Group>

        <ChannelPicker
          status={status}
          switchingTo={switchingTo}
          disabled={busy}
          onChange={onChannel}
        />

        {status.behind && (
          <Alert color="gray" icon={<IconClockPause />}>
            The channel is at <Code>{status.behind.version}</Code>, your version is newer. Database
            migrations only go forward, so it stays installed until the channel catches up.
          </Alert>
        )}

        {status.available ? (
          <Alert color="teal" icon={<IconRocket />} title="New version available">
            <Text size="sm">
              <Code>{status.current?.version}</Code> → <Code>{status.available.version}</Code>
            </Text>
            {migrations && migrations.pending.length > 0 && (
              <Text size="sm" mt={4}>
                {migrations.pending.length === 1
                  ? `Brings ${migrations.pending.length} database migration.`
                  : `Brings ${migrations.pending.length} database migrations.`}
              </Text>
            )}
            <Text size="sm" c="dimmed" mt={4}>
              The database is backed up before the update. The app is briefly unavailable while it
              restarts.
            </Text>
          </Alert>
        ) : (
          status.current && (
            <Text size="sm">
              <IconCircleCheck size={16} style={{ verticalAlign: "text-bottom" }} /> Up to date (
              <Code>{status.current.version}</Code>)
            </Text>
          )
        )}

        {blocked && (
          <Alert
            color="red"
            icon={<IconAlertTriangle />}
            title="Update blocked: no valid migration path"
          >
            <Stack gap={4}>
              <Text size="sm">
                The database can't be migrated safely to this version, so the update won't run and
                your version stays as it is.
              </Text>
              {migrations?.problems.map((problem) => (
                <Text key={problem} size="sm" ff="monospace">
                  {problem}
                </Text>
              ))}
            </Stack>
          </Alert>
        )}

        {rejected && (
          <Alert
            color="red"
            icon={<IconShieldOff />}
            title="Update refused: the image isn't signed by this project"
          >
            <Stack gap={4}>
              <Text size="sm">
                The newest image of this channel has no valid signature from the release workflow of
                this repository, so it was neither run nor installed. Your version stays as it is.
              </Text>
              <Text size="sm" ff="monospace" style={{ overflowWrap: "anywhere" }}>
                {rejected.reason}
              </Text>
            </Stack>
          </Alert>
        )}

        {verification?.enabled === false && (
          <Alert color="orange" icon={<IconShieldOff />} title="Signature check is switched off">
            The updater installs whatever it pulls. This is meant for forks and locally built
            images; remove <Code>UPDATER_VERIFY=false</Code> from <Code>.env</Code> otherwise.
          </Alert>
        )}

        {status.lastError && status.state === "failed" && !rejected && (
          <Alert color="red" icon={<IconAlertTriangle />} title="Error">
            {status.lastError}
          </Alert>
        )}

        <Group>
          <Button
            variant="default"
            leftSection={<IconRefresh size={16} />}
            loading={checking || status.state === "checking"}
            disabled={busy}
            onClick={onCheck}
          >
            Check for updates
          </Button>
          {status.available && !blocked && (
            <Button
              leftSection={<IconRocket size={16} />}
              loading={updating || status.state === "updating"}
              disabled={busy}
              onClick={onUpdate}
            >
              Update now
            </Button>
          )}
        </Group>

        {status.available && (
          <ChangesView changes={status.available.changes} channel={status.channel} />
        )}

        {status.lastUpdate && (
          <Text size="sm" c="dimmed">
            Last update {formatTime(status.lastUpdate.finishedAt ?? status.lastUpdate.startedAt)}:{" "}
            <Code>{status.lastUpdate.from}</Code> → <Code>{status.lastUpdate.to}</Code>{" "}
            {status.lastUpdate.ok === true && "succeeded"}
            {status.lastUpdate.ok === false &&
              (status.lastUpdate.rolledBack ? "failed, rolled back automatically" : "failed")}
            {status.lastUpdate.backupFile && (
              <>
                {" · "}
                Backup <Code>{status.lastUpdate.backupFile}</Code>
              </>
            )}
          </Text>
        )}

        {status.log.length > 0 && (
          <Accordion variant="contained">
            <Accordion.Item value="log">
              <Accordion.Control>Log</Accordion.Control>
              <Accordion.Panel>
                <Code block>{status.log.slice(-50).join("\n")}</Code>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )}
      </Stack>
    </Card>
  );
}

function ChannelPicker({
  status,
  switchingTo,
  disabled,
  onChange,
}: {
  status: UpdaterStatus;
  switchingTo: Channel | null;
  disabled: boolean;
  onChange: (channel: Channel) => void;
}) {
  const value = switchingTo ?? status.channel;
  const readonly = status.channelBlocker === "env_readonly";
  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>
        Update channel
      </Text>
      <Group gap="sm" wrap="nowrap">
        <SegmentedControl
          value={value ?? ""}
          disabled={disabled || readonly}
          onChange={(next) => onChange(next as Channel)}
          data={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))}
        />
        {switchingTo && <Loader size="xs" />}
      </Group>
      <Text size="sm" c="dimmed">
        {readonly ? (
          <>
            To switch, the updater has to be able to write <Code>.env</Code>: in{" "}
            <Code>compose.yaml</Code> on the server, replace <Code>.:/project:ro</Code> with{" "}
            <Code>.:/project</Code> for the <Code>updater</Code> and run{" "}
            <Code>docker compose up -d</Code>.
          </>
        ) : value ? (
          CHANNEL_HINTS[value]
        ) : (
          <>
            Follows the image tag in <Code>.env</Code>. Pick a channel and the updater pins the
            installed version.
          </>
        )}
      </Text>
    </Stack>
  );
}

/** Release notes (and commits) between the running version and the available one. */
function ChangesView({ changes, channel }: { changes: Changes; channel: Channel | null }) {
  const commits = <CommitList commits={changes.commits} repository={changes.repository} />;
  const showReleases = channel !== "dev" && changes.releases.length > 0;

  let body: ReactNode;
  if (showReleases) {
    body = (
      <>
        {changes.releases.map((release) => (
          <Card key={release.tag} withBorder padding="md">
            <Group gap="xs" mb="xs">
              <Title order={5}>{release.name}</Title>
              {release.prerelease && (
                <Badge size="sm" variant="light" color="grape">
                  Beta
                </Badge>
              )}
              <Text size="sm" c="dimmed">
                {formatDate(release.publishedAt)}
              </Text>
            </Group>
            <ReleaseNotes markdown={release.body} />
          </Card>
        ))}
        {changes.commits.length > 0 && (
          <Accordion variant="contained">
            <Accordion.Item value="commits">
              <Accordion.Control>
                {changes.commits.length === 1
                  ? `All changes (${changes.commits.length} commit)`
                  : `All changes (${changes.commits.length} commits)`}
              </Accordion.Control>
              <Accordion.Panel>{commits}</Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )}
      </>
    );
  } else if (changes.commits.length > 0) {
    body = (
      <>
        <Text size="sm" c="dimmed">
          {changes.commits.length === 1
            ? `${changes.commits.length} commit`
            : `${changes.commits.length} commits`}
        </Text>
        {commits}
      </>
    );
  } else {
    body = (
      <Text size="sm" c="dimmed">
        {changes.known
          ? "Same code as your version, only labelled for another channel."
          : "It's not known which changes came after your version."}
      </Text>
    );
  }

  return (
    <Stack gap="sm">
      <Title order={5}>What's new</Title>
      {body}
    </Stack>
  );
}

function ReleaseNotes({ markdown }: { markdown: string }) {
  return (
    <Typography fz="sm">
      <Markdown
        components={{
          // GitHub's generated notes use ## per category; keep them below the release title.
          h1: ({ children }) => <Title order={6}>{children}</Title>,
          h2: ({ children }) => <Title order={6}>{children}</Title>,
          h3: ({ children }) => <Title order={6}>{children}</Title>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {markdown}
      </Markdown>
    </Typography>
  );
}

function CommitList({ commits, repository }: { commits: CommitNote[]; repository: string | null }) {
  return (
    <Stack gap={4}>
      {commits.map((commit) => (
        <Group key={commit.sha} gap="xs" wrap="nowrap" align="baseline">
          <Code style={{ flexShrink: 0 }}>{commit.sha.slice(0, 7)}</Code>
          <Text size="sm" style={{ flex: 1, minWidth: 0 }}>
            {linkPullRequests(commit.subject, repository)}
          </Text>
          <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
            {formatDate(commit.date)}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}

/** Turns "(#35)" in a squash-merge subject into a link to the pull request. */
function linkPullRequests(subject: string, repository: string | null): ReactNode {
  if (!repository) return subject;
  return subject.split(/(#\d+)/).map((part, i) => {
    const pr = /^#(\d+)$/.exec(part)?.[1];
    if (!pr) return part;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
      <Anchor key={i} href={`https://github.com/${repository}/pull/${pr}`} target="_blank">
        {part}
      </Anchor>
    );
  });
}

function StateBadge({ status }: { status: UpdaterStatus }) {
  switch (status.state) {
    case "checking":
      return <Badge variant="light">Checking …</Badge>;
    case "updating":
      return <Badge variant="light">Updating …</Badge>;
    case "failed":
      return (
        <Badge color="red" variant="light">
          Error
        </Badge>
      );
    default:
      return status.available ? (
        <Badge color="teal">Update available</Badge>
      ) : (
        <Badge color="gray" variant="light">
          Up to date
        </Badge>
      );
  }
}

function isBusy(status: UpdaterStatus) {
  return status.state === "checking" || status.state === "updating";
}

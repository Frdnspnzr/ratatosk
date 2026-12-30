/** CPU, memory and disk of a device: now, over time and where it comes from (RTK-15). */
import "@mantine/charts/styles.css";
import { CompositeChart } from "@mantine/charts";
import {
  Button,
  Card,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { HistoryRange } from "@ratatosk/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { api } from "../api.ts";
import { formatCurveTime, formatDateTime, formatPercent, formatRate } from "../format.ts";
import { send, useCanEdit, useChange, useWorkspaceId } from "../inventory.ts";
import { METRIC_LABELS, options, RANGE_LABELS } from "../labels.ts";
import { ErrorAlert, FormModal } from "./ui.tsx";

const endpoint = api.workspaces[":workspaceId"].devices[":deviceId"].metrics.$get;
type MetricData = InferResponseType<typeof endpoint, 200>["metrics"][number];

export function MetricsCard({ deviceId }: { deviceId: string }) {
  const workspaceId = useWorkspaceId();
  const [range, setRange] = useState<HistoryRange>("day");
  const metrics = useQuery({
    queryKey: ["workspace", workspaceId, "metrics", deviceId, range],
    queryFn: async () => {
      const res = await endpoint({ param: { workspaceId, deviceId }, query: { range } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
  return (
    <Card withBorder padding="lg">
      <Stack gap="lg">
        <Group justify="space-between">
          <Title order={3}>Metrics</Title>
          <SegmentedControl
            size="xs"
            data={options(RANGE_LABELS)}
            value={range}
            onChange={(value) => setRange(value as HistoryRange)}
          />
        </Group>
        {metrics.isError && <ErrorAlert>The metrics could not be loaded.</ErrorAlert>}
        {metrics.data?.metrics.map((metric) => (
          <MetricRow key={metric.metric} deviceId={deviceId} data={metric} range={range} />
        ))}
      </Stack>
    </Card>
  );
}

function useSettings(deviceId: string, data: MetricData, onDone?: () => void) {
  const workspaceId = useWorkspaceId();
  return useChange(
    (change: Partial<Pick<MetricData, "sourceObjectId" | "warnAt" | "downAt">>) =>
      send(
        api.workspaces[":workspaceId"].devices[":deviceId"].metrics[":metric"].$put({
          param: { workspaceId, deviceId, metric: data.metric },
          json: {
            sourceObjectId: data.sourceObjectId,
            warnAt: data.warnAt,
            downAt: data.downAt,
            ...change,
          },
        }),
      ),
    onDone,
  );
}

function MetricRow({
  deviceId,
  data,
  range,
}: {
  deviceId: string;
  data: MetricData;
  range: HistoryRange;
}) {
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const change = useSettings(deviceId, data);
  const label = METRIC_LABELS[data.metric];
  // Network metrics are bytes per second; the rest are shares of a whole.
  const rate = data.metric === "network_in" || data.metric === "network_out";
  const format = rate ? formatRate : formatPercent;
  const source = data.candidates.find((c) => c.id === data.sourceObjectId);
  const points = data.points.map((p) => ({
    at: p.at,
    avg: p.avg,
    range: p.min === null || p.max === null ? null : [p.min, p.max],
  }));
  const measured = data.points.some((p) => p.avg !== null);

  return (
    <Stack gap={6} role="group" aria-label={label}>
      <Group justify="space-between" gap="sm">
        <Group gap="sm" align="baseline">
          <Text fw={600}>{label}</Text>
          {data.value !== null && <Text fw={600}>{format(data.value)}</Text>}
          <Text size="sm" c="dimmed">
            {!source
              ? "No source"
              : data.unavailable
                ? `Unavailable: ${data.unavailable}`
                : data.candidates.length === 1
                  ? `From ${source.label}`
                  : ""}
          </Text>
        </Group>
        {canEdit && source && (!rate || data.candidates.length > 1) && (
          <Group gap="xs">
            {data.candidates.length > 1 && (
              <Select
                size="xs"
                aria-label={`Source of ${label}`}
                allowDeselect={false}
                data={data.candidates.map((c) => ({ value: c.id, label: c.label }))}
                value={data.sourceObjectId}
                onChange={(sourceObjectId) => sourceObjectId && change.mutate({ sourceObjectId })}
              />
            )}
            {!rate && (
              <Button
                size="xs"
                variant="subtle"
                color="gray"
                aria-label={`Thresholds of ${label}`}
                onClick={() => setEditing(true)}
              >
                Thresholds
              </Button>
            )}
          </Group>
        )}
      </Group>
      {measured && (
        <CompositeChart
          h={120}
          data={points}
          dataKey="at"
          series={[
            { name: "range", label: "Lowest to highest", type: "area", color: "iris.4" },
            { name: "avg", label: "Average", type: "line", color: "iris.4" },
          ]}
          curveType="linear"
          withDots={false}
          connectNulls={false}
          strokeWidth={2}
          areaProps={{ strokeWidth: 0, fillOpacity: 0.2 }}
          yAxisProps={
            rate
              ? { width: 80, tickFormatter: formatRate }
              : { domain: [0, 100], ticks: [0, 50, 100], width: 44 }
          }
          xAxisProps={{
            tickFormatter: (at: number) => (Number.isFinite(at) ? formatCurveTime(at, range) : ""),
            minTickGap: 32,
          }}
          unit={rate ? "" : " %"}
          // Also called while nothing is hovered, then without a time.
          tooltipProps={{
            labelFormatter: (at) =>
              Number.isFinite(Number(at)) ? formatDateTime(new Date(Number(at))) : "",
          }}
          valueFormatter={(value: number | number[]) => {
            const one = (v: number) => (rate ? formatRate(v) : `${Math.round(v)}`);
            return Array.isArray(value) ? value.map(one).join(" – ") : one(value);
          }}
        />
      )}
      {!measured && source && (
        <Text size="sm" c="dimmed">
          Nothing measured in this time.
        </Text>
      )}
      {change.error && <ErrorAlert>{change.error.message}</ErrorAlert>}
      {editing && (
        <ThresholdModal deviceId={deviceId} data={data} onClose={() => setEditing(false)} />
      )}
    </Stack>
  );
}

function ThresholdModal({
  deviceId,
  data,
  onClose,
}: {
  deviceId: string;
  data: MetricData;
  onClose: () => void;
}) {
  const [warnAt, setWarnAt] = useState<number | string>(data.warnAt ?? "");
  const [downAt, setDownAt] = useState<number | string>(data.downAt ?? "");
  const save = useSettings(deviceId, data, onClose);
  const number = (value: number | string) => (value === "" ? null : Number(value));
  return (
    <FormModal
      title={`Thresholds of ${METRIC_LABELS[data.metric]}`}
      onClose={onClose}
      onSubmit={() => save.mutate({ warnAt: number(warnAt), downAt: number(downAt) })}
      saving={save}
    >
      {[
        { label: "Warning from (%)", value: warnAt, set: setWarnAt },
        { label: "Down from (%)", value: downAt, set: setDownAt },
      ].map((field) => (
        <NumberInput
          key={field.label}
          label={field.label}
          description="Empty: never"
          min={1}
          max={100}
          allowDecimal={false}
          value={field.value}
          onChange={field.set}
        />
      ))}
    </FormModal>
  );
}

/** The address map of a network: who has which address of its ranges. */
import {
  Card,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { useElementSize, useLocalStorage } from "@mantine/hooks";
import {
  type AddressMap,
  type AddressUse,
  addressMap,
  addressUses,
  type Cidr,
  cidrSize,
  countOf,
  formatCidr,
  formatIp,
  freeSpans,
  isIn,
  MAP_ROLES,
  type MapRole,
  type MapSection,
  mapParts,
  mapSections,
  parseAddressSpan,
  parseCidr,
  sectionAddresses,
  shortAddress,
} from "@ratatosk/core";
import {
  IconAccessPoint,
  IconDatabase,
  IconDeviceLaptop,
  IconPlug,
  IconQuestionMark,
  IconRouter,
  IconServer,
  IconSwitch3,
  IconWorld,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, type ReactNode, type SyntheticEvent, useMemo, useRef, useState } from "react";
import { formatNumber, formatRelative } from "../format.ts";
import { type Inventory, type Network, useWorkspaceId } from "../inventory.ts";
import { ASSIGNMENT_LABELS, MAP_ROLE_LABELS } from "../labels.ts";
import classes from "./address-map.module.css";
import { WARNING_LABELS } from "./ui.tsx";

const ROLE_ICONS: Record<MapRole, typeof IconWorld> = {
  gateway: IconWorld,
  router: IconRouter,
  access_point: IconAccessPoint,
  switch: IconSwitch3,
  storage: IconDatabase,
  server: IconServer,
  appliance: IconPlug,
  client: IconDeviceLaptop,
  unknown: IconQuestionMark,
};

type Order = "address" | "role";

/** One map per address range of the network. */
export function AddressMaps({ inventory, network }: { inventory: Inventory; network: Network }) {
  const [order, setOrder] = useLocalStorage<Order>({
    key: "address-map-order",
    defaultValue: "address",
  });
  const uses = useMemo(
    () => addressUses(network.id, inventory.devices, network.seen),
    [inventory.devices, network],
  );
  return network.ranges.map((range) => {
    const cidr = parseCidr(range);
    return (
      cidr && (
        <RangeMap
          key={range}
          cidr={cidr}
          uses={uses}
          dhcp={network.dhcp}
          order={order}
          onOrder={setOrder}
        />
      )
    );
  });
}

function RangeMap({
  cidr,
  uses,
  dhcp,
  order,
  onOrder,
}: {
  cidr: Cidr;
  uses: readonly AddressUse[];
  dhcp: Network["dhcp"];
  order: Order;
  onOrder: (order: Order) => void;
}) {
  const range = formatCidr(cidr);
  const [complete, setComplete] = useState(false);
  const [wantedPart, setPart] = useState<string | null>(null);

  const { whole, parts } = useMemo(() => {
    const cidr = parseCidr(range) as Cidr;
    const spans = dhcp.flatMap((d) => parseAddressSpan(d.range) ?? []);
    return {
      whole: addressMap(cidr, uses, spans),
      parts: mapParts(cidr).map((part) => ({
        name: formatCidr(part),
        build: () => addressMap(part, uses, spans, cidr),
      })),
    };
  }, [range, uses, dhcp]);
  const part = parts.find((p) => p.name === wantedPart) ?? parts[0];
  const inParts = complete && parts.length > 1;
  const map = useMemo(() => (inParts && part ? part.build() : whole), [inParts, part, whole]);
  const sections = useMemo(() => mapSections(map, { order, complete }), [map, order, complete]);
  const shownDhcp = dhcp.filter((d) => {
    const span = parseAddressSpan(d.range);
    return span?.family === cidr.family && isIn(span.start, [spanOf(whole)]);
  });

  return (
    <Card withBorder component="section" aria-label={`Address map of ${range}`}>
      <Stack gap="md">
        <Group justify="space-between" gap="sm">
          <Group gap="sm" align="baseline">
            <Title order={3}>Address map</Title>
            <Text size="sm" ff="monospace" c="dimmed">
              {range}
            </Text>
          </Group>
          <Group gap="md">
            {!whole.small && whole.drawable && (
              <Switch
                size="sm"
                label={`Show all ${formatNumber(whole.size)} addresses`}
                checked={complete}
                onChange={(e) => setComplete(e.currentTarget.checked)}
              />
            )}
            <SegmentedControl
              size="xs"
              aria-label="Order of the addresses"
              data={[
                { value: "address", label: "By address" },
                { value: "role", label: "By role" },
              ]}
              value={order}
              onChange={(value) => onOrder(value as Order)}
            />
          </Group>
        </Group>
        {shownDhcp.length > 0 && (
          <Text size="sm" c="dimmed">
            DHCP range&ensp;
            {shownDhcp.map(({ range: text, source }, i) => (
              <span key={text}>
                {i > 0 && ", "}
                <Text span inherit ff="monospace" c="var(--mantine-color-text)">
                  {text.replace("-", " – ")}
                </Text>
                {source && ` from ${source}`}
              </span>
            ))}
          </Text>
        )}
        {inParts && (
          <Select
            label="Part"
            description="All at once would be too long for one page."
            maw={280}
            allowDeselect={false}
            searchable
            data={parts.map((p) => p.name)}
            value={part?.name ?? null}
            onChange={setPart}
          />
        )}
        {sections.length > 0 ? (
          <Cells
            map={map}
            // Another order or part starts at its top again.
            key={`${order} ${complete} ${inParts && part?.name}`}
            sections={sections}
            order={order}
          />
        ) : (
          <Text size="sm" c="dimmed">
            None of its addresses is in use.
          </Text>
        )}
        <Legend map={whole} />
        {!whole.drawable && (
          <Text size="xs" c="dimmed">
            This range is too big to draw, so only the addresses in use are shown.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

const spanOf = ({ cidr }: AddressMap) => ({
  start: cidr.value,
  end: cidr.value + cidrSize(cidr) - 1n,
});

type Row = { section: MapSection; from: number | null };

const ROW_HEIGHT = 36;
const HEADING_HEIGHT = 40;
/** From here on only the rows in view are rendered. */
const MANY_ROWS = 300;

/** How many addresses fit next to each other: steps of two in order of address, like the numbers. */
function columnsFor(width: number, characters: number, byAddress: boolean): number {
  const fitting = Math.max(1, Math.floor(width / (20 + characters * 6.7)));
  if (width === 0) return 16;
  if (!byAddress) return Math.min(16, fitting);
  return [16, 8, 4].find((columns) => columns <= fitting) ?? 2;
}

function Cells({
  map,
  sections,
  order,
}: {
  map: AddressMap;
  sections: readonly MapSection[];
  order: Order;
}) {
  const { ref, width } = useElementSize();
  const [pointed, setPointed] = useState<{ element: HTMLElement; value: bigint } | null>(null);
  const byAddress = order === "address" && map.drawable;
  // Below a heading that says which 256 addresses they are, the last number is enough.
  const labelRange = useMemo(
    () => (byAddress ? { ...map.cidr, prefix: map.cidr.family === 4 ? 24 : 120 } : map.cidr),
    [byAddress, map.cidr],
  );
  const characters = useMemo(
    () =>
      map.drawable
        ? shortAddress(labelRange, spanOf(map).end).length
        : Math.max(...map.used.map((value) => shortAddress(labelRange, value).length)),
    [map, labelRange],
  );
  const columns = columnsFor(width, characters, byAddress);
  const rows = useMemo(() => {
    // One block needs no heading: the title says it.
    const plain = sections.length === 1 && sections[0]?.kind !== "span";
    const single = plain || (sections.length === 1 && !sections[0]?.collapsed);
    return sections.flatMap((section): Row[] => [
      ...(single ? [] : [{ section, from: null }]),
      ...(section.collapsed
        ? []
        : Array.from({ length: Math.ceil(Number(section.size) / columns) }, (_, i) => ({
            section,
            from: i * columns,
          }))),
    ]);
  }, [sections, columns]);

  const point = (event: SyntheticEvent) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>("[data-address]");
    setPointed(element && { element, value: BigInt(element.dataset.address as string) });
  };
  const leave = () => setPointed(null);
  const draw = ({ section, from }: Row) =>
    from === null ? (
      <SectionHeading map={map} section={section} />
    ) : (
      <CellRow map={map} section={section} from={from} columns={columns} labelRange={labelRange} />
    );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: one tooltip for all addresses below
    <div
      ref={ref}
      onPointerOver={point}
      onPointerLeave={leave}
      onFocus={point}
      onBlur={leave}
      onScrollCapture={leave}
    >
      {rows.length > MANY_ROWS ? (
        <ScrollingRows rows={rows} draw={draw} />
      ) : (
        rows.map((row) => <div key={`${row.section.key} ${row.from}`}>{draw(row)}</div>)
      )}
      {pointed?.element.isConnected && (
        <Tooltip
          target={pointed.element}
          opened
          withArrow
          label={<Details map={map} value={pointed.value} />}
        />
      )}
    </div>
  );
}

function ScrollingRows({ rows, draw }: { rows: readonly Row[]; draw: (row: Row) => ReactNode }) {
  const scroller = useRef<HTMLElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => (rows[index]?.from === null ? HEADING_HEIGHT : ROW_HEIGHT),
    overscan: 8,
  });
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard
    <section ref={scroller} className={classes.scroll} tabIndex={0} aria-label="Addresses">
      <div className={classes.all} style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(({ index, key, start }) => (
          <div key={key} className={classes.placed} style={{ transform: `translateY(${start}px)` }}>
            {rows[index] && draw(rows[index])}
          </div>
        ))}
      </div>
    </section>
  );
}

function sectionTitle({ cidr }: AddressMap, { kind, spans, size }: MapSection): string {
  if (kind === "used") return "In use";
  if (kind === "reserved") return "Reserved";
  if (kind === "free_dhcp") return "Free, in the DHCP range";
  if (kind === "free") return "Free";
  if (kind !== "span") return MAP_ROLE_LABELS[kind];
  const { start, end } = spans[0] as { start: bigint; end: bigint };
  const first = formatIp({ family: cidr.family, value: start });
  return size === 256n && start % 256n === 0n
    ? `${first}/${cidr.family === 4 ? 24 : 120}`
    : `${first} – ${formatIp({ family: cidr.family, value: end })}`;
}

function SectionHeading({ map, section }: { map: AddressMap; section: MapSection }) {
  const { kind, spans, size, used, collapsed } = section;
  const isRange = kind === "span";
  const span = spans[0];
  const onlyDhcp =
    isRange && span && map.dhcp.some((d) => d.start <= span.start && d.end >= span.end);
  return (
    <div className={classes.heading} data-collapsed={collapsed || undefined}>
      {(MAP_ROLES as readonly string[]).includes(kind) && <Swatch role={kind as MapRole} />}
      <Text size="sm" fw={isRange ? 400 : 600} {...(isRange && { ff: "monospace" })}>
        {sectionTitle(map, section)}
      </Text>
      <Text size="sm" c="dimmed">
        {!isRange
          ? formatNumber(size)
          : collapsed
            ? `${formatNumber(size)} addresses, none in use${onlyDhcp ? ", in the DHCP range" : ""}`
            : `${formatNumber(used)} in use`}
      </Text>
    </div>
  );
}

const CellRow = memo(function CellRow({
  map,
  section,
  from,
  columns,
  labelRange,
}: {
  map: AddressMap;
  section: MapSection;
  from: number;
  columns: number;
  labelRange: Cidr;
}) {
  return (
    <div className={classes.row} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
      {sectionAddresses(section, from, columns).map((value) => (
        <Cell key={String(value)} map={map} value={value} label={shortAddress(labelRange, value)} />
      ))}
    </div>
  );
});

function Cell({ map, value, label }: { map: AddressMap; value: bigint; label: string }) {
  const workspaceId = useWorkspaceId();
  const uses = map.uses.get(value);
  const use = uses?.[0];
  const dhcp = map.dhcp.find(({ start, end }) => value >= start && value <= end);
  const frame = {
    className: classes.cell,
    "data-address": String(value),
    "data-dhcp": dhcp ? true : undefined,
    "data-first": dhcp?.start === value || undefined,
    "data-last": dhcp?.end === value || undefined,
  };
  if (!use) {
    return (
      <span {...frame} aria-hidden>
        <span className={classes.tile} data-reserved={map.reserved.includes(value) || undefined}>
          {label}
        </span>
      </span>
    );
  }
  const Icon = ROLE_ICONS[use.role];
  const content = (
    <span
      className={classes.tile}
      data-role={use.role}
      data-assignment={use.assignment ?? undefined}
      data-gone={use.gone || undefined}
      data-twice={isUsedTwice(uses) || undefined}
    >
      <Icon size={12} className={classes.icon} aria-hidden />
      {label}
    </span>
  );
  const name = [
    formatIp({ family: map.cidr.family, value }),
    use.name || "unknown device",
    MAP_ROLE_LABELS[use.role],
    use.assignment && ASSIGNMENT_LABELS[use.assignment],
    isUsedTwice(uses) && WARNING_LABELS.duplicate,
  ]
    .filter(Boolean)
    .join(", ");
  return use.deviceId ? (
    <Link
      to="/workspaces/$workspaceId/devices/$deviceId"
      params={{ workspaceId, deviceId: use.deviceId }}
      aria-label={name}
      {...frame}
    >
      {content}
    </Link>
  ) : (
    <Link
      to="/workspaces/$workspaceId/discovery"
      params={{ workspaceId }}
      aria-label={name}
      {...frame}
    >
      {content}
    </Link>
  );
}

const isUsedTwice = (uses: readonly AddressUse[] = []) => uses.filter((u) => !u.gone).length > 1;

/** What the tooltip says about an address. */
function Details({ map, value }: { map: AddressMap; value: bigint }) {
  const uses = map.uses.get(value) ?? [];
  const inDhcp = isIn(value, map.dhcp);
  return (
    <Stack gap={6} py={2}>
      <Text size="sm" ff="monospace" fw={600}>
        {formatIp({ family: map.cidr.family, value })}
      </Text>
      {uses.length === 0 && (
        <Text size="xs">
          {map.reserved.includes(value)
            ? `Reserved: ${value === spanOf(map).start ? "network" : "broadcast"} address`
            : inDhcp
              ? "Free, in the DHCP range"
              : "Free"}
        </Text>
      )}
      {uses.map((use) => (
        <div key={`${use.deviceId} ${use.mac} ${use.name}`}>
          <Text size="sm" fw={600}>
            {use.name || "Unknown device"}
          </Text>
          <Text size="xs">
            {use.deviceId ? MAP_ROLE_LABELS[use.role] : "Not documented yet"}
            {use.assignment && ` · ${ASSIGNMENT_LABELS[use.assignment]}`}
            {use.source && ` · from ${use.source}`}
            {use.gone && ", which no longer has it"}
          </Text>
          {use.mac && (
            <Text size="xs" ff="monospace">
              {use.mac}
            </Text>
          )}
          {use.seenAt && <Text size="xs">Found by a scan {formatRelative(use.seenAt)}</Text>}
        </div>
      ))}
      {uses.length > 0 && inDhcp && <Text size="xs">In the DHCP range</Text>}
    </Stack>
  );
}

function Swatch({ role, assignment }: { role?: MapRole; assignment?: AddressUse["assignment"] }) {
  const Icon = role && ROLE_ICONS[role];
  return (
    <span
      className={`${classes.tile} ${classes.swatch}`}
      data-role={role ?? "client"}
      data-assignment={assignment ?? undefined}
      aria-hidden
    >
      {Icon && <Icon size={12} />}
    </span>
  );
}

/** Only what the map shows; free addresses with their number. */
function Legend({ map }: { map: AddressMap }) {
  const shown = [...map.uses.values()].flatMap((uses) => uses[0] ?? []);
  const free = useMemo(() => map.drawable && freeSpans(map), [map]);
  const count = (matches: (use: AddressUse) => boolean) => shown.filter(matches).length;
  const entry = (label: string, mark: ReactNode, number: number | bigint) => (
    <Group key={label} gap={6} wrap="nowrap" role="listitem">
      {mark}
      <Text size="xs">
        {label}{" "}
        <Text span inherit c="dimmed">
          {formatNumber(number)}
        </Text>
      </Text>
    </Group>
  );
  return (
    <Stack gap={8}>
      <Group className={classes.legend} role="list" aria-label="Roles">
        {MAP_ROLES.filter((role) => shown.some((use) => use.role === role)).map((role) =>
          entry(
            MAP_ROLE_LABELS[role],
            <Swatch role={role} />,
            count((use) => use.role === role),
          ),
        )}
      </Group>
      <Group className={classes.legend} role="list" aria-label="Assignment">
        {(["static", "static_lease", "dynamic"] as const).map((assignment) => {
          // Set up on the device, or nobody says: either way, no DHCP server knows it.
          const number = count((use) => (use.assignment ?? "static") === assignment);
          const label = assignment === "static" ? "No lease" : ASSIGNMENT_LABELS[assignment];
          return number > 0 && entry(label, <Swatch assignment={assignment} />, number);
        })}
        {free &&
          map.dhcp.length > 0 &&
          entry(
            "Free, in the DHCP range",
            <span className={`${classes.swatch} ${classes.band}`} aria-hidden />,
            countOf(free.dhcp),
          )}
        {free &&
          entry(
            "Free",
            <span className={`${classes.tile} ${classes.swatch}`} aria-hidden />,
            countOf(free.other),
          )}
        {map.reserved.length > 0 &&
          entry(
            "Reserved",
            <span className={`${classes.tile} ${classes.swatch}`} data-reserved aria-hidden />,
            map.reserved.length,
          )}
      </Group>
    </Stack>
  );
}

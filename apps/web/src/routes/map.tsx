/** The network as a picture, and the same as a list (RAT-22). */
import "@xyflow/react/dist/style.css";
import { graphlib, layout } from "@dagrejs/dagre";
import { Anchor, Card, Group, List, Paper, SegmentedControl, Stack, Text } from "@mantine/core";
import {
  logicalMap,
  type MapEdge,
  type MapNode,
  type NetworkMap,
  physicalMap,
} from "@ratatosk/core";
import {
  IconPlug,
  IconServer2,
  IconTopologyStar3,
  IconWifi,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Controls,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
} from "@xyflow/react";
import { useState } from "react";
import { StatusMark } from "../components/status.tsx";
import { Empty, PageHeader, WithInventory } from "../components/ui.tsx";
import { type Inventory, useStatus, useWorkspaceId } from "../inventory.ts";
import classes from "./map.module.css";

const WIDTH = 200;
const HEIGHT = 48;

const ICONS: Record<MapNode["type"], TablerIcon> = {
  device: IconServer2,
  point: IconPlug,
  wifi: IconWifi,
  network: IconTopologyStar3,
};
const TYPE_LABELS = {
  device: "Device",
  point: "Connection point",
  wifi: "Wi-Fi",
  network: "Network",
} as const;
const EDGE_LABELS: Record<MapEdge["kind"], string> = {
  cable: "cable",
  wireless: "wireless link",
  wifi: "Wi-Fi",
  interface: "",
};
const EDGE_CLASSES: Record<MapEdge["kind"], string | undefined> = {
  cable: undefined,
  wireless: classes.wireless,
  wifi: classes.wifiEdge,
  interface: undefined,
};

type ThingNode = Node<{ node: MapNode }, "thing">;

function Thing({ data: { node } }: NodeProps<ThingNode>) {
  const status = useStatus().data?.things[node.id]?.status;
  const Icon = ICONS[node.type];
  return (
    <Paper
      withBorder
      px="sm"
      className={`${classes.node} ${node.type === "wifi" ? classes.wifi : ""}`}
      title={`${TYPE_LABELS[node.type]} ${node.name}`}
    >
      <Handle type="target" position={Position.Left} className={classes.handle} />
      <Group h="100%" gap="xs" wrap="nowrap">
        <Icon size={18} stroke={1.5} />
        <Text size="sm" truncate flex={1}>
          {node.name}
        </Text>
        {status && <StatusMark status={status} label />}
      </Group>
      <Handle type="source" position={Position.Right} className={classes.handle} />
    </Paper>
  );
}

const nodeTypes = { thing: Thing };

/** Columns from left to right, the internet side first. */
function arrange(map: NetworkMap): { nodes: ThingNode[]; edges: Edge[] } {
  const graph = new graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 16, ranksep: 90 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of map.nodes) graph.setNode(node.id, { width: WIDTH, height: HEIGHT });
  for (const edge of map.edges) graph.setEdge(edge.source, edge.target);
  layout(graph);
  return {
    nodes: map.nodes.map((node) => {
      const { x = 0, y = 0 } = graph.node(node.id);
      return {
        id: node.id,
        type: "thing",
        position: { x: x - WIDTH / 2, y: y - HEIGHT / 2 },
        width: WIDTH,
        height: HEIGHT,
        data: { node },
      };
    }),
    edges: map.edges.map(({ id, source, target, kind }) => ({
      id,
      source,
      target,
      className: EDGE_CLASSES[kind] ?? "",
    })),
  };
}

function NodeLink({ node }: { node: Pick<MapNode, "id" | "type" | "name"> }) {
  const workspaceId = useWorkspaceId();
  return (
    <Anchor
      size="sm"
      renderRoot={(props) =>
        node.type === "device" ? (
          <Link
            to="/workspaces/$workspaceId/devices/$deviceId"
            params={{ workspaceId, deviceId: node.id }}
            {...props}
          />
        ) : node.type === "network" ? (
          <Link
            to="/workspaces/$workspaceId/networks/$networkId"
            params={{ workspaceId, networkId: node.id }}
            {...props}
          />
        ) : node.type === "wifi" ? (
          <Link to="/workspaces/$workspaceId/wifi" params={{ workspaceId }} {...props} />
        ) : (
          <Link to="/workspaces/$workspaceId/connections" params={{ workspaceId }} {...props} />
        )
      }
    >
      {node.name}
    </Anchor>
  );
}

function Picture({ map }: { map: NetworkMap }) {
  const workspaceId = useWorkspaceId();
  const navigate = useNavigate();
  const { nodes, edges } = arrange(map);
  const open = ({ id, data: { node } }: ThingNode) => {
    if (node.type === "device") {
      navigate({
        to: "/workspaces/$workspaceId/devices/$deviceId",
        params: { workspaceId, deviceId: id },
      });
    } else if (node.type === "network") {
      navigate({
        to: "/workspaces/$workspaceId/networks/$networkId",
        params: { workspaceId, networkId: id },
      });
    } else if (node.type === "wifi") {
      navigate({ to: "/workspaces/$workspaceId/wifi", params: { workspaceId } });
    } else {
      navigate({ to: "/workspaces/$workspaceId/connections", params: { workspaceId } });
    }
  };
  return (
    <Card withBorder padding={0}>
      <section className={classes.canvas} aria-label="Map. The list shows the same.">
        <ReactFlow
          forceColorMode="dark"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => open(node)}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
          minZoom={0.1}
          nodesDraggable={false}
          nodesConnectable={false}
          // Keyboard and screen readers get the list instead.
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </section>
    </Card>
  );
}

/** Per thing, what it is drawn connected to. */
function MapList({ map, view }: { map: NetworkMap; view: View }) {
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const heads = map.nodes.filter((node) => view === "physical" || node.type === "network");
  return (
    <Card withBorder padding="lg">
      <List listStyleType="none" spacing="md">
        {heads.map((head) => {
          const neighbours = map.edges.flatMap((edge) => {
            const other =
              edge.source === head.id ? edge.target : edge.target === head.id ? edge.source : null;
            const node = other ? byId.get(other) : undefined;
            return node ? [{ edge, node }] : [];
          });
          return (
            <List.Item key={head.id}>
              <Group gap="xs">
                <NodeLink node={head} />
                <Text size="xs" c="dimmed">
                  {TYPE_LABELS[head.type]}
                </Text>
              </Group>
              <List withPadding listStyleType="disc">
                {neighbours.map(({ edge, node }) => (
                  <List.Item key={edge.id}>
                    <Group gap="xs">
                      <NodeLink node={node} />
                      <Text size="xs" c="dimmed">
                        {EDGE_LABELS[edge.kind]}
                      </Text>
                    </Group>
                  </List.Item>
                ))}
              </List>
              {neighbours.length === 0 && (
                <Text size="sm" c="dimmed">
                  No devices
                </Text>
              )}
            </List.Item>
          );
        })}
      </List>
    </Card>
  );
}

type View = "physical" | "logical";
type Shown = "picture" | "list";

export function MapPage() {
  return <WithInventory>{(inventory) => <Maps inventory={inventory} />}</WithInventory>;
}

function Maps({ inventory }: { inventory: Inventory }) {
  const [view, setView] = useState<View>("physical");
  const [shown, setShown] = useState<Shown>("picture");
  const map =
    view === "physical" ? physicalMap(inventory) : logicalMap(inventory, inventory.networks);
  return (
    <Stack gap="lg">
      <PageHeader title="Map">
        <SegmentedControl
          aria-label="View"
          value={view}
          onChange={(value) => setView(value as View)}
          data={[
            { value: "physical", label: "Physical" },
            { value: "logical", label: "Logical" },
          ]}
        />
        <SegmentedControl
          aria-label="Shown as"
          value={shown}
          onChange={(value) => setShown(value as Shown)}
          data={[
            { value: "picture", label: "Picture" },
            { value: "list", label: "List" },
          ]}
        />
      </PageHeader>
      {view === "physical" && (
        <Text size="sm" c="dimmed">
          Solid lines are cables, dashed ones wireless links, dotted ones Wi-Fi.
        </Text>
      )}
      {map.nodes.length === 0 ? (
        <Empty>
          {view === "physical"
            ? "Nothing to draw yet. Add connections or a Wi-Fi."
            : "Nothing to draw yet. Add devices to your networks."}
        </Empty>
      ) : shown === "picture" ? (
        // Keyed, so each view is fitted to the screen anew.
        <Picture key={view} map={map} />
      ) : (
        <MapList map={map} view={view} />
      )}
      {map.unconnected.length > 0 && (
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            {view === "physical" ? "Nothing documented as connected:" : "In no network:"}
          </Text>
          {map.unconnected.map((device) => (
            <NodeLink key={device.id} node={{ ...device, type: "device" }} />
          ))}
        </Group>
      )}
    </Stack>
  );
}

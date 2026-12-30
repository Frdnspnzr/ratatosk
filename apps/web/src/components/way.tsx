/** A device's way to the internet (RTK-21). */
import { Button, Card, Stack, Text, Timeline, Title } from "@mantine/core";
import { type WayStep, waysToInternet } from "@ratatosk/core";
import { useState } from "react";
import type { Device, Inventory } from "../inventory.ts";
import { VIA_LABELS } from "../labels.ts";
import { EndLink } from "./connections.tsx";

function Way({ inventory, way }: { inventory: Inventory; way: WayStep[] }) {
  return (
    <Timeline bulletSize={12} lineWidth={2} active={way.length}>
      {way.map((step) => {
        const wifi = inventory.wifis.find((w) => w.id === step.wifiId);
        return (
          <Timeline.Item key={step.id}>
            {step.via && (
              <Text size="xs" c="dimmed">
                {VIA_LABELS[step.via]}
                {wifi && ` ${wifi.ssid}`}
              </Text>
            )}
            <EndLink inventory={inventory} end={step} />
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}

export function WayCard({ inventory, device }: { inventory: Inventory; device: Device }) {
  const [all, setAll] = useState(false);
  const { ways, more, end } = waysToInternet(inventory, device.id);
  const [shortest, ...others] = ways;
  const hasLine = inventory.connectionPoints.some((p) => p.kind === "provider_line");
  // How a rented server is wired is the provider's business.
  const rented = device.form === "hosted" && !shortest && (end?.length ?? 0) < 2;

  return (
    <Card withBorder padding="lg">
      <Stack gap="md" align="flex-start">
        <Title order={3}>Way to the internet</Title>
        {shortest ? (
          <Way inventory={inventory} way={shortest} />
        ) : rented ? (
          <Text size="sm" c="dimmed">
            Rented: its provider connects it.
          </Text>
        ) : (
          <>
            <Text size="sm">
              {hasLine
                ? "No way to a provider line is documented."
                : "No provider line is documented yet. Add it under Connections."}
            </Text>
            {end && end.length > 1 ? (
              <>
                <Way inventory={inventory} way={end} />
                <Text size="sm" c="dimmed">
                  It ends here.
                </Text>
              </>
            ) : (
              <Text size="sm" c="dimmed">
                Nothing leads on from this device.
              </Text>
            )}
          </>
        )}
        {others.length > 0 && (
          <>
            <Button
              size="xs"
              variant="subtle"
              aria-expanded={all}
              onClick={() => setAll((value) => !value)}
            >
              {all
                ? "Hide other ways"
                : `Show ${more ? `${others.length} of the` : others.length} other ${others.length === 1 ? "way" : "ways"}`}
            </Button>
            {all &&
              others.map((way) => (
                <Way
                  key={way.map((step) => `${step.id}:${step.via}`).join()}
                  inventory={inventory}
                  way={way}
                />
              ))}
          </>
        )}
      </Stack>
    </Card>
  );
}

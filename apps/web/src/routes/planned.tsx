import { Badge, Card, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import type { Section } from "../sections.ts";

/** Stands in for an area that isn't built yet and says what it is going to be. */
export function PlannedPage({ section }: { section: Section }) {
  const Icon = section.icon;
  return (
    <Stack gap="lg">
      <Title order={1}>{section.label}</Title>
      <Card withBorder py={56} px="lg">
        <Stack align="center" gap="sm" maw={460} mx="auto">
          <ThemeIcon size={52} radius="lg" variant="light">
            <Icon size={26} stroke={1.5} />
          </ThemeIcon>
          <Text ta="center">{section.planned?.text}</Text>
          {section.planned && (
            <Badge variant="outline" color="gray" tt="none" fw={500}>
              Planned for version {section.planned.milestone}
            </Badge>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}

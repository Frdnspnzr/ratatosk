/** Adding a source: first which integration, then the settings of exactly that one (RAT-40). */
import { Badge, Combobox, Group, Modal, Stack, Text, TextInput, useCombobox } from "@mantine/core";
import { matchesWords, SOURCE_KINDS, type SourceKind } from "@ratatosk/core";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { INTEGRATIONS } from "../integrations.tsx";
import { SOURCE_KIND_LABELS } from "../labels.ts";
import classes from "./add-source.module.css";
import { type Source, SourceModal } from "./source-form.tsx";

const SORTED = [...SOURCE_KINDS].sort((a, b) =>
  SOURCE_KIND_LABELS[a].localeCompare(SOURCE_KIND_LABELS[b]),
);

export function AddSource({
  sources,
  onClose,
}: {
  sources: readonly Source[];
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SourceKind | null>(null);
  if (kind) return <SourceModal kind={kind} onBack={() => setKind(null)} onClose={onClose} />;
  return <IntegrationPicker sources={sources} onPick={setKind} onClose={onClose} />;
}

function IntegrationPicker({
  sources,
  onPick,
  onClose,
}: {
  sources: readonly Source[];
  onPick: (kind: SourceKind) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const combobox = useCombobox({ opened: true });
  const found = SORTED.filter((kind) => {
    const { description, keywords } = INTEGRATIONS[kind];
    return matchesWords(query, `${SOURCE_KIND_LABELS[kind]} ${description} ${keywords}`);
  });
  // Enter takes the first match.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the list changes
  useEffect(() => {
    combobox.selectFirstOption();
  }, [query]);

  return (
    <Modal opened onClose={onClose} title="Add a source" size="lg">
      <Combobox store={combobox} onOptionSubmit={(value) => onPick(value as SourceKind)}>
        <Stack gap="sm">
          <Combobox.EventsTarget>
            <TextInput
              data-autofocus
              aria-label="Search integrations"
              placeholder="Search integrations"
              leftSection={<IconSearch size={16} />}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </Combobox.EventsTarget>
          <Combobox.Options aria-label="Integrations" className={classes.options}>
            {found.map((kind) => {
              const { icon: Icon, description } = INTEGRATIONS[kind];
              const count = sources.filter((source) => source.kind === kind).length;
              return (
                <Combobox.Option key={kind} value={kind} p="sm" className={classes.option}>
                  <Group gap="md" wrap="nowrap">
                    <Icon size={22} stroke={1.5} className={classes.icon} />
                    <div className={classes.text}>
                      <Text size="sm" fw={600}>
                        {SOURCE_KIND_LABELS[kind]}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {description}
                      </Text>
                    </div>
                    {count > 0 && (
                      <Badge variant="light" color="gray" tt="none" fw={500}>
                        {count} added
                      </Badge>
                    )}
                  </Group>
                </Combobox.Option>
              );
            })}
            {found.length === 0 && (
              <Combobox.Empty>No integration matches “{query.trim()}”.</Combobox.Empty>
            )}
          </Combobox.Options>
        </Stack>
      </Combobox>
    </Modal>
  );
}

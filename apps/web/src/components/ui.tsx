/** The parts the inventory's pages share. */
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { type Inventory, inventoryQuery, useWorkspaceId } from "../inventory.ts";
import { DEVICE_ROLE_LABELS } from "../labels.ts";

export function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <Alert color="down" icon={<IconAlertTriangle size={16} />}>
      {children}
    </Alert>
  );
}

/** Renders a page once the inventory is there. */
export function WithInventory({ children }: { children: (inventory: Inventory) => ReactNode }) {
  const inventory = useQuery(inventoryQuery(useWorkspaceId()));
  if (inventory.data) return children(inventory.data);
  if (inventory.isError) return <ErrorAlert>This page could not be loaded.</ErrorAlert>;
  return <Loader aria-label="Loading" />;
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Group justify="space-between" gap="sm">
      <Title order={1}>{title}</Title>
      <Group gap="sm">{children}</Group>
    </Group>
  );
}

/** Roles are pills, wherever a device appears, always all of them (docs/design.md). */
export function RolePills({ roles }: { roles: readonly (keyof typeof DEVICE_ROLE_LABELS)[] }) {
  return (
    <Group gap={4}>
      {roles.map((role) => (
        <Badge key={role} variant="light" color="gray" tt="none" fw={500}>
          {DEVICE_ROLE_LABELS[role]}
        </Badge>
      ))}
    </Group>
  );
}

export function Warning({ label }: { label: string }) {
  return (
    <Tooltip label={label}>
      <Badge
        color="warning"
        variant="light"
        tt="none"
        fw={500}
        leftSection={<IconAlertTriangle size={11} />}
      >
        {label}
      </Badge>
    </Tooltip>
  );
}

export const WARNING_LABELS = {
  outside: "Outside the range",
  duplicate: "Used twice",
} as const;

export function Empty({ children }: { children: ReactNode }) {
  return (
    <Card withBorder py={40} px="lg">
      <Text ta="center" c="dimmed">
        {children}
      </Text>
    </Card>
  );
}

interface Saving {
  isPending: boolean;
  error: Error | null;
}

/** A dialog with a form. Mount it when it opens, so its fields start fresh. */
export function FormModal({
  title,
  onClose,
  onSubmit,
  saving,
  submitLabel = "Save",
  size,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  saving: Saving;
  submitLabel?: string;
  size?: string;
  children: ReactNode;
}) {
  return (
    <Modal opened onClose={onClose} title={title} size={size ?? "md"}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Stack gap="sm">
          {children}
          {saving.error && <ErrorAlert>{saving.error.message}</ErrorAlert>}
          <Group justify="flex-end" mt="xs">
            <Button variant="subtle" color="gray" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving.isPending}>
              {submitLabel}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

type Deletion = Saving & { mutate: (input: undefined) => void; reset: () => void };

/** Asks before something is deleted and shows why the server refuses. */
export function DeleteModal({
  what,
  note,
  deletion,
  opened,
  onClose,
}: {
  what: string;
  note?: string | undefined;
  deletion: Deletion;
  opened: boolean;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={`Delete ${what}?`}>
      <Stack gap="sm">
        <Text size="sm">{note ?? "This can't be undone."}</Text>
        {deletion.error && <ErrorAlert>{deletion.error.message}</ErrorAlert>}
        <Group justify="flex-end">
          <Button variant="subtle" color="gray" onClick={onClose}>
            Cancel
          </Button>
          <Button
            color="down"
            loading={deletion.isPending}
            onClick={() => deletion.mutate(undefined)}
          >
            Delete
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** A delete button that asks first. */
export function DeleteButton({
  what,
  note,
  deletion,
}: {
  what: string;
  note?: string;
  deletion: Deletion;
}) {
  const [opened, modal] = useDisclosure(false);
  return (
    <>
      <Button
        size="xs"
        variant="light"
        color="down"
        aria-label={`Delete ${what}`}
        onClick={() => {
          deletion.reset();
          modal.open();
        }}
      >
        Delete
      </Button>
      <DeleteModal
        what={what}
        note={note}
        deletion={deletion}
        opened={opened}
        onClose={modal.close}
      />
    </>
  );
}

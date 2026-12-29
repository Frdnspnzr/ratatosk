/** The fields of a piece of hardware, used on its own and when creating a device with it. */

import { Autocomplete, Group, NumberInput, Select, Textarea, TextInput } from "@mantine/core";
import { moneyToInput, parseMoney } from "@ratatosk/core";
import type { Hardware, Location } from "../inventory.ts";
import { CONDITION_LABELS, options } from "../labels.ts";

const CATEGORIES = [
  "Access point",
  "Cable",
  "Computer",
  "Disk",
  "Laptop",
  "Phone",
  "Router",
  "Server",
  "Switch",
];
const CURRENCIES = Intl.supportedValuesOf("currency");

export interface HardwareDraft {
  category: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  purchaseDate: string;
  price: string;
  currency: string;
  seller: string;
  warrantyEnd: string;
  locationId: string | null;
  condition: keyof typeof CONDITION_LABELS;
  quantity: number | string;
  notes: string;
}

export function hardwareDraft(item?: Hardware): HardwareDraft {
  const currency = item?.currency ?? "EUR";
  return {
    category: item?.category ?? "",
    manufacturer: item?.manufacturer ?? "",
    model: item?.model ?? "",
    serialNumber: item?.serialNumber ?? "",
    purchaseDate: item?.purchaseDate ?? "",
    price: item?.priceMinor == null ? "" : moneyToInput(item.priceMinor, currency),
    currency,
    seller: item?.seller ?? "",
    warrantyEnd: item?.warrantyEnd ?? "",
    locationId: item?.locationId ?? null,
    condition: item?.condition ?? "in_use",
    quantity: item?.quantity ?? 1,
    notes: item?.notes ?? "",
  };
}

/** What the API takes; throws if the price can't be read. */
export function hardwareBody({ price, ...draft }: HardwareDraft) {
  const priceMinor = price.trim() === "" ? null : parseMoney(price, draft.currency);
  if (price.trim() !== "" && priceMinor === null) {
    throw new Error(`"${price}" is not an amount in ${draft.currency}.`);
  }
  return {
    ...draft,
    priceMinor,
    purchaseDate: draft.purchaseDate || null,
    warrantyEnd: draft.warrantyEnd || null,
    quantity: Number(draft.quantity) || 1,
  };
}

export function HardwareFields({
  value,
  onChange,
  locations,
}: {
  value: HardwareDraft;
  onChange: (value: HardwareDraft) => void;
  locations: Location[];
}) {
  const set = (change: Partial<HardwareDraft>) => onChange({ ...value, ...change });
  const text = (field: keyof HardwareDraft) => ({
    value: value[field] as string,
    onChange: (event: { currentTarget: { value: string } }) =>
      set({ [field]: event.currentTarget.value }),
  });
  return (
    <>
      <Group grow>
        <Autocomplete
          label="Category"
          required
          data={CATEGORIES}
          value={value.category}
          onChange={(category) => set({ category })}
        />
        <TextInput label="Manufacturer" {...text("manufacturer")} />
      </Group>
      <Group grow>
        <TextInput label="Model" {...text("model")} />
        <TextInput label="Serial number" {...text("serialNumber")} />
      </Group>
      <Group grow>
        <TextInput label="Price" inputMode="decimal" {...text("price")} />
        <Select
          label="Currency"
          searchable
          allowDeselect={false}
          data={CURRENCIES}
          value={value.currency}
          onChange={(currency) => currency && set({ currency })}
        />
      </Group>
      <Group grow>
        <TextInput label="Purchase date" type="date" {...text("purchaseDate")} />
        <TextInput label="Warranty ends" type="date" {...text("warrantyEnd")} />
      </Group>
      <Group grow>
        <TextInput label="Seller" {...text("seller")} />
        <NumberInput
          label="Quantity"
          min={1}
          allowDecimal={false}
          value={value.quantity}
          onChange={(quantity) => set({ quantity })}
        />
      </Group>
      <Group grow>
        <Select
          label="Location"
          clearable
          data={locations.map((l) => ({ value: l.id, label: l.name }))}
          value={value.locationId}
          onChange={(locationId) => set({ locationId })}
        />
        <Select
          label="Condition"
          allowDeselect={false}
          data={options(CONDITION_LABELS)}
          value={value.condition}
          onChange={(condition) =>
            condition && set({ condition: condition as HardwareDraft["condition"] })
          }
        />
      </Group>
      <Textarea label="Notes" autosize minRows={2} {...text("notes")} />
    </>
  );
}

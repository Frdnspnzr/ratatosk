/** Money is stored as integer minor units (cents) with an ISO 4217 currency code. */

/** How many decimals the currency has: 2 for EUR, 0 for JPY. */
export function currencyDecimals(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/** "1299.90" or "1299,9" → 129990. Null if it isn't an amount the currency can express. */
export function parseMoney(text: string, currency: string): number | null {
  const match = text.trim().match(/^(\d+)(?:[.,](\d+))?$/);
  if (!match) return null;
  const decimals = currencyDecimals(currency);
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return null;
  const minor = Number(`${match[1]}${fraction.padEnd(decimals, "0")}`);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** 129990 → "1299.90", for editing. */
export function moneyToInput(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  return (minor / 10 ** decimals).toFixed(decimals);
}

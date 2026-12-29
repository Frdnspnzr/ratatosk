/**
 * Prints the backlog (docs/backlog/README.md) and fails if an item is malformed.
 *
 *   pnpm backlog              open items by milestone
 *   pnpm backlog 0.2          one milestone
 *   pnpm backlog --all        finished items too
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const STATUSES: Record<string, string[]> = {
  Feature: ["Backlog", "In Progress", "Implemented", "Cancelled"],
  Issue: ["New", "In Progress", "Resolved", "Wont fix"],
  Task: ["Backlog", "In Progress", "Done", "Cancelled"],
};
const PRIORITIES = ["high", "medium", "low"];
const CLOSED = ["Implemented", "Cancelled", "Resolved", "Wont fix", "Done"];
const FIELDS = ["id", "title", "type", "status", "priority", "labels", "milestone", "blocked_by"];

const dir = fileURLToPath(new URL("../docs/backlog/", import.meta.url));
const errors: string[] = [];

/** The front matter is a flat list of `key: value`; no YAML parser needed. */
function read(file: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(join(dir, file), "utf8"))?.[1];
  const fields: Record<string, string> = {};
  for (const line of block?.split("\n") ?? []) {
    const colon = line.indexOf(":");
    fields[line.slice(0, colon)] = line
      .slice(colon + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1");
  }
  for (const field of FIELDS) {
    if (fields[field] === undefined) errors.push(`${file}: ${field} is missing`);
  }
  return fields;
}
const list = (value = "") =>
  value
    .slice(1, -1)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

const items = readdirSync(dir)
  .filter((file) => /^\d{3}-.*\.md$/.test(file))
  .sort()
  .map((file) => ({ file, fields: read(file) }));
const byId = new Map(items.map((item) => [item.fields.id, item.fields]));
if (byId.size !== items.length) errors.push("an id is used twice");

for (const { file, fields } of items) {
  if (fields.id !== `RTK-${Number(file.slice(0, 3))}`) errors.push(`${file}: id is ${fields.id}`);
  if (!STATUSES[fields.type ?? ""]?.includes(fields.status ?? ""))
    errors.push(`${file}: ${fields.type} can't be "${fields.status}"`);
  if (!PRIORITIES.includes(fields.priority ?? "")) errors.push(`${file}: unknown priority`);
  for (const id of list(fields.blocked_by))
    if (!byId.has(id)) errors.push(`${file}: blocked by unknown ${id}`);
}
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

const args = process.argv.slice(2);
const all = args.includes("--all");
const only = args.find((arg) => !arg.startsWith("--"));
const isClosed = (id: string) => CLOSED.includes(byId.get(id)?.status ?? "");

for (const milestone of [...new Set(items.map((item) => item.fields.milestone))].sort()) {
  if (only && milestone !== only) continue;
  const shown = items.filter(
    ({ fields }) => fields.milestone === milestone && (all || !isClosed(fields.id ?? "")),
  );
  if (shown.length === 0) continue;
  console.log(`\n${milestone}`);
  for (const { fields } of shown) {
    const blockers = list(fields.blocked_by).filter((id) => !isClosed(id));
    console.log(
      `  ${fields.id?.padEnd(7)}${fields.status?.padEnd(13)}${fields.priority?.padEnd(8)}` +
        `${fields.title}${blockers.length > 0 ? `  (after ${blockers.join(", ")})` : ""}`,
    );
  }
}

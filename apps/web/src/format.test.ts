import { expect, it } from "vitest";
import { formatCalendarDate, formatRelative } from "./format.ts";

it("formats past and future times relative to a fixed instant", () => {
  const relative = (seconds: number) => formatRelative(new Date(seconds * 1000), 0);
  expect(relative(0)).toBe("now");
  expect(relative(-300)).toBe("5 minutes ago");
  expect(relative(7200)).toBe("in 2 hours");
  expect(relative(-86400)).toBe("yesterday");
});

it("never shifts calendar dates", () => {
  expect(formatCalendarDate("2026-03-01")).toBe("1 Mar 2026");
});

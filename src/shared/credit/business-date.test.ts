import { describe, expect, it } from "vitest";

import {
  addBusinessDays,
  addDays,
  businessDate,
  daysBetween,
  toDateOnly,
  toUtcDate,
} from "./business-date.js";

describe("businessDate", () => {
  it("returns the calendar date in America/Recife", () => {
    expect(businessDate(new Date("2026-11-27T15:00:00Z"))).toBe("2026-11-27");
  });

  it("keeps the previous day late in the evening in Recife, even when it is already the next day in UTC", () => {
    expect(businessDate(new Date("2026-11-28T01:30:00Z"))).toBe("2026-11-27");
  });
});

describe("toDateOnly", () => {
  it("returns the UTC date in YYYY-MM-DD format", () => {
    expect(toDateOnly(new Date("2026-02-03T15:00:00Z"))).toBe("2026-02-03");
  });

  it("uses the UTC day on both sides of midnight", () => {
    expect(toDateOnly(new Date("2026-11-27T23:59:59.999Z"))).toBe("2026-11-27");
    expect(toDateOnly(new Date("2026-11-28T00:00:00.001Z"))).toBe("2026-11-28");
  });
});

describe("toUtcDate", () => {
  it("returns midnight UTC on the given date", () => {
    expect(toUtcDate("2026-02-03")).toEqual(new Date("2026-02-03T00:00:00Z"));
  });

  it.each(["2026-02-03", "0001-01-01"])(
    "preserves %s when converted back to a date string",
    (date) => {
      expect(toDateOnly(toUtcDate(date))).toBe(date);
    },
  );
});

describe("daysBetween", () => {
  it("counts whole days between two dates", () => {
    expect(daysBetween("2026-11-17", "2026-11-27")).toBe(10);
  });

  it("counts across months", () => {
    expect(daysBetween("2026-10-28", "2026-11-27")).toBe(30);
  });
});

// Question 20 (provisional): business days are Monday to Friday, without
// holidays.
describe("addBusinessDays", () => {
  it("skips the weekend: Thursday plus 5 business days is the next Thursday", () => {
    expect(addBusinessDays("2026-12-03", 5)).toBe("2026-12-10");
  });

  it("moves from Friday to Monday with one business day", () => {
    expect(addBusinessDays("2026-12-04", 1)).toBe("2026-12-07");
  });

  it("starts counting on Monday when the date is a Saturday", () => {
    expect(addBusinessDays("2026-12-05", 5)).toBe("2026-12-11");
  });

  it("counts across months", () => {
    expect(addBusinessDays("2026-11-30", 5)).toBe("2026-12-07");
  });

  it("returns the same date for zero days", () => {
    expect(addBusinessDays("2026-12-03", 0)).toBe("2026-12-03");
  });
});

describe("addDays", () => {
  it("goes back 365 days, the start of the revenue window", () => {
    expect(addDays("2026-12-09", -365)).toBe("2025-12-09");
  });

  it("crosses a leap day", () => {
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2028-12-09", -365)).toBe("2027-12-10");
  });

  it("goes forward across the end of a month and a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

/**
 * Tests for recurring task generation: the ON CONFLICT clause that must match
 * the partial unique index, and which occurrence the minute check generates.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { parseISO, format } from "date-fns";
import {
  createDbClient,
  eq,
  users,
  taskSeries,
  tasks,
  type DbClient,
} from "@open-sunsama/database";
import { insertSeriesInstance } from "../task-generator.js";
import {
  findDueOccurrence,
  findFirstOccurrenceOnOrAfter,
  type RecurrencePattern,
} from "../utils.js";

describe("insertSeriesInstance", () => {
  it("repeats the partial index predicate in ON CONFLICT", () => {
    const db = drizzle.mock() as unknown as DbClient;
    const { sql } = insertSeriesInstance(db, {
      userId: "00000000-0000-0000-0000-000000000001",
      title: "Standup",
      scheduledDate: "2026-09-24",
      seriesId: "00000000-0000-0000-0000-000000000002",
    }).toSQL();

    expect(sql).toContain(
      'on conflict ("series_id","scheduled_date") where "tasks"."series_id" IS NOT NULL do nothing'
    );
  });
});

describe("findDueOccurrence", () => {
  const daily: RecurrencePattern = {
    recurrenceType: "daily",
    frequency: 1,
    daysOfWeek: null,
    dayOfMonth: null,
    weekOfMonth: null,
    dayOfWeekMonthly: null,
  };
  const due = (last: string, series: RecurrencePattern, today: string) => {
    const result = findDueOccurrence(last, series, parseISO(today));
    return result ? format(result, "yyyy-MM-dd") : null;
  };

  it("returns today when the next occurrence is today", () => {
    expect(due("2026-09-23", daily, "2026-09-24")).toBe("2026-09-24");
  });

  it("returns null when the next occurrence is in the future", () => {
    expect(due("2026-09-24", daily, "2026-09-24")).toBeNull();
  });

  it("skips missed occurrences instead of backfilling them", () => {
    expect(due("2026-02-11", daily, "2026-09-24")).toBe("2026-09-24");
  });

  it("returns null when a skipped-ahead weekly series isn't due today", () => {
    // Mondays only; 2026-09-24 is a Thursday
    const weekly = { ...daily, recurrenceType: "weekly", daysOfWeek: [1] };
    expect(due("2026-07-06", weekly, "2026-09-24")).toBeNull();
    expect(due("2026-07-06", weekly, "2026-09-28")).toBe("2026-09-28");
  });

  it("skips weekends for weekday series", () => {
    const weekdays = { ...daily, recurrenceType: "weekdays" };
    expect(due("2026-02-11", weekdays, "2026-09-26")).toBeNull(); // Saturday
    expect(due("2026-02-11", weekdays, "2026-09-28")).toBe("2026-09-28");
  });

  it("returns null for a pattern that never advances", () => {
    expect(
      due("2026-09-01", { ...daily, frequency: 0 }, "2026-09-24")
    ).toBeNull();
  });
});

describe("findFirstOccurrenceOnOrAfter", () => {
  const base: RecurrencePattern = {
    recurrenceType: "daily",
    frequency: 1,
    daysOfWeek: null,
    dayOfMonth: null,
    weekOfMonth: null,
    dayOfWeekMonthly: null,
  };
  const first = (anchor: string, series: RecurrencePattern) =>
    format(findFirstOccurrenceOnOrAfter(anchor, series), "yyyy-MM-dd");

  it("advances a Sunday anchor to Monday for a Mon-Fri weekly rule", () => {
    // 2026-11-29 is Sunday; 2026-11-30 is Monday (issue #257)
    const monFri: RecurrencePattern = {
      ...base,
      recurrenceType: "weekly",
      daysOfWeek: [1, 2, 3, 4, 5],
    };
    expect(first("2026-11-29", monFri)).toBe("2026-11-30");
    expect(first("2026-11-30", monFri)).toBe("2026-11-30");
  });

  it("wraps to the next week without skipping frequency intervals on the first occurrence", () => {
    // 2026-12-04 is Friday; Mon/Wed every 2 weeks starts on Monday 2026-12-07
    const biweeklyMonWed: RecurrencePattern = {
      ...base,
      recurrenceType: "weekly",
      frequency: 2,
      daysOfWeek: [3, 1],
    };
    expect(first("2026-12-04", biweeklyMonWed)).toBe("2026-12-07");
  });

  it("skips weekends for weekdays recurrence", () => {
    const weekdays: RecurrencePattern = { ...base, recurrenceType: "weekdays" };
    expect(first("2026-11-28", weekdays)).toBe("2026-11-30"); // Sat -> Mon
    expect(first("2026-11-29", weekdays)).toBe("2026-11-30"); // Sun -> Mon
    expect(first("2026-11-30", weekdays)).toBe("2026-11-30"); // Mon -> Mon
  });

  it("picks this month or next month for monthly_date and clamps short months", () => {
    const fifteenth: RecurrencePattern = {
      ...base,
      recurrenceType: "monthly_date",
      dayOfMonth: 15,
    };
    expect(first("2026-11-10", fifteenth)).toBe("2026-11-15");
    expect(first("2026-11-15", fifteenth)).toBe("2026-11-15");
    expect(first("2026-11-20", fifteenth)).toBe("2026-12-15");

    const thirtyFirst: RecurrencePattern = {
      ...base,
      recurrenceType: "monthly_date",
      dayOfMonth: 31,
    };
    expect(first("2026-02-01", thirtyFirst)).toBe("2026-02-28");
  });

  it("picks this month or next month for monthly_weekday", () => {
    // First Monday of Nov 2026 is Nov 2; first Monday of Dec 2026 is Dec 7
    const firstMonday: RecurrencePattern = {
      ...base,
      recurrenceType: "monthly_weekday",
      weekOfMonth: 1,
      dayOfWeekMonthly: 1,
    };
    expect(first("2026-11-01", firstMonday)).toBe("2026-11-02");
    expect(first("2026-11-02", firstMonday)).toBe("2026-11-02");
    expect(first("2026-11-03", firstMonday)).toBe("2026-12-07");
  });
});

// Runs against a migrated database when TEST_DATABASE_URL is set.
const testDbUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDbUrl)("insertSeriesInstance against Postgres", () => {
  let db: DbClient;
  let userId: string;
  let seriesId: string;

  beforeAll(async () => {
    db = createDbClient(testDbUrl);
    const [user] = await db
      .insert(users)
      .values({
        email: `recurring-test-${Date.now()}@example.com`,
        passwordHash: "x",
      })
      .returning();
    userId = user!.id;
    const [series] = await db
      .insert(taskSeries)
      .values({
        userId,
        title: "Standup",
        recurrenceType: "daily",
        timezone: "UTC",
        startDate: "2026-09-23",
      })
      .returning();
    seriesId = series!.id;
  });

  afterAll(async () => {
    if (userId) await db.delete(users).where(eq(users.id, userId));
    await db.$client.end();
  });

  it("inserts once and turns a duplicate into a no-op", async () => {
    const values = {
      userId,
      title: "Standup",
      scheduledDate: "2026-01-15",
      seriesId,
      seriesInstanceNumber: 2,
    };

    const first = await insertSeriesInstance(db, values);
    const second = await insertSeriesInstance(db, values);

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
    const rows = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.seriesId, seriesId));
    expect(rows).toHaveLength(1);
  });

  it("generates today's instance and skips jobs for past dates", async () => {
    process.env.DATABASE_URL = testDbUrl;
    const { processGenerateRecurringTask } =
      await import("../task-generator.js");
    const run = (targetDate: string) =>
      processGenerateRecurringTask({
        data: { seriesId, targetDate, instanceNumber: 3 },
      } as Parameters<typeof processGenerateRecurringTask>[0]);
    const today = new Date().toISOString().slice(0, 10); // test user is on UTC

    await run("2026-02-12");
    await run(today);
    await run(today);

    const rows = await db
      .select({ scheduledDate: tasks.scheduledDate })
      .from(tasks)
      .where(eq(tasks.seriesId, seriesId));
    expect(rows.map((r) => r.scheduledDate).sort()).toEqual(
      ["2026-01-15", today].sort()
    );
    const [series] = await db
      .select({ lastGeneratedDate: taskSeries.lastGeneratedDate })
      .from(taskSeries)
      .where(eq(taskSeries.id, seriesId));
    expect(series!.lastGeneratedDate).toBe(today);
  });
});

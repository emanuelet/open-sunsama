/**
 * Tests for rollover batch processor: recurring series conflict handling,
 * manual rollover parity, and per-user isolation in timezone rollover batches.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createDbClient,
  and,
  eq,
  inArray,
  users,
  notificationPreferences,
  taskSeries,
  tasks,
  rolloverLogs,
  type DbClient,
} from "@open-sunsama/database";
import {
  isSeriesDateUniqueViolation,
  processUserBatchRollover,
  rolloverUserTasks,
  selectTasksForRollover,
  type RolloverCandidateTask,
} from "../batch-processor.js";

describe("selectTasksForRollover", () => {
  it("skips recurring tasks when targetDate already has an instance of the same series", () => {
    const candidates: RolloverCandidateTask[] = [
      { id: "r1", scheduledDate: "2026-12-12", seriesId: "series-1" },
      { id: "r2", scheduledDate: "2026-12-11", seriesId: "series-1" },
      { id: "t1", scheduledDate: "2026-12-12", seriesId: null },
    ];

    const selected = selectTasksForRollover(
      candidates,
      new Set(["series-1"]),
      "2026-12-13"
    );

    expect(selected.map((t) => t.id)).toEqual(["t1"]);
  });

  it("keeps only the first (newest) candidate per recurring series when targetDate has no instance", () => {
    const candidates: RolloverCandidateTask[] = [
      { id: "r-new", scheduledDate: "2026-12-12", seriesId: "series-1" },
      { id: "t1", scheduledDate: "2026-12-12", seriesId: null },
      { id: "r-old", scheduledDate: "2026-12-05", seriesId: "series-1" },
      { id: "r-other", scheduledDate: "2026-12-10", seriesId: "series-2" },
    ];

    const selected = selectTasksForRollover(
      candidates,
      new Set(),
      "2026-12-13"
    );

    expect(selected.map((t) => t.id)).toEqual(["r-new", "t1", "r-other"]);
  });

  it("keeps all recurring tasks when rolling over to backlog (scheduledDate = null)", () => {
    const candidates: RolloverCandidateTask[] = [
      { id: "r1", scheduledDate: "2026-12-12", seriesId: "series-1" },
      { id: "r2", scheduledDate: "2026-12-11", seriesId: "series-1" },
    ];

    const selected = selectTasksForRollover(
      candidates,
      new Set(["series-1"]),
      null
    );

    expect(selected.map((t) => t.id)).toEqual(["r1", "r2"]);
  });
});

describe("isSeriesDateUniqueViolation", () => {
  it("matches Drizzle-wrapped PostgresError on tasks_series_date_unique_idx", () => {
    const err = {
      message: "Failed query",
      cause: {
        code: "23505",
        constraint_name: "tasks_series_date_unique_idx",
      },
    };
    expect(isSeriesDateUniqueViolation(err)).toBe(true);
  });

  it("matches direct PostgresError with constraint property", () => {
    const err = {
      code: "23505",
      constraint: "tasks_series_date_unique_idx",
    };
    expect(isSeriesDateUniqueViolation(err)).toBe(true);
  });

  it("returns false for other Postgres errors or unrelated constraints", () => {
    expect(
      isSeriesDateUniqueViolation({
        cause: { code: "23505", constraint_name: "tasks_pkey" },
      })
    ).toBe(false);
    expect(
      isSeriesDateUniqueViolation({
        cause: {
          code: "08006",
          constraint_name: "tasks_series_date_unique_idx",
        },
      })
    ).toBe(false);
    expect(isSeriesDateUniqueViolation(new Error("connection reset"))).toBe(
      false
    );
  });
});

const testDbUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDbUrl)("processUserBatchRollover against Postgres", () => {
  let db: DbClient;
  const createdUserIds: string[] = [];
  const testTimezone = "UTC";
  const targetDate = "2099-06-15";
  const rolloverFromDate = "2099-06-14";

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    db = createDbClient(testDbUrl!);
    await db
      .delete(rolloverLogs)
      .where(
        and(
          eq(rolloverLogs.timezone, testTimezone),
          eq(rolloverLogs.rolloverDate, rolloverFromDate)
        )
      );
  });

  afterAll(async () => {
    await db
      .delete(rolloverLogs)
      .where(
        and(
          eq(rolloverLogs.timezone, testTimezone),
          eq(rolloverLogs.rolloverDate, rolloverFromDate)
        )
      );
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await db.$client.end();
  });

  it("rolls over healthy users and non-conflicting tasks when another user in the batch has a recurring series already on targetDate", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // User A has next_day rollover, a daily recurring series that already has
    // a completed instance on targetDate, two past incomplete instances of that
    // series, and one regular incomplete task from yesterday.
    const [userA] = await db
      .insert(users)
      .values({
        email: `rollover-user-a-${suffix}@example.com`,
        passwordHash: "x",
        timezone: testTimezone,
      })
      .returning();
    createdUserIds.push(userA!.id);

    // User B is in the same timezone batch with next_day rollover and a normal task.
    const [userB] = await db
      .insert(users)
      .values({
        email: `rollover-user-b-${suffix}@example.com`,
        passwordHash: "x",
        timezone: testTimezone,
      })
      .returning();
    createdUserIds.push(userB!.id);

    // User C has two past incomplete instances of a weekly series and NO instance on targetDate.
    const [userC] = await db
      .insert(users)
      .values({
        email: `rollover-user-c-${suffix}@example.com`,
        passwordHash: "x",
        timezone: testTimezone,
      })
      .returning();
    createdUserIds.push(userC!.id);

    await db.insert(notificationPreferences).values([
      {
        userId: userA!.id,
        rolloverDestination: "next_day",
        rolloverPosition: "top",
      },
      {
        userId: userB!.id,
        rolloverDestination: "next_day",
        rolloverPosition: "top",
      },
      {
        userId: userC!.id,
        rolloverDestination: "next_day",
        rolloverPosition: "top",
      },
    ]);

    const [seriesA] = await db
      .insert(taskSeries)
      .values({
        userId: userA!.id,
        title: "Daily Habit",
        recurrenceType: "daily",
        timezone: testTimezone,
        startDate: "2099-06-10",
      })
      .returning();

    const [seriesC] = await db
      .insert(taskSeries)
      .values({
        userId: userC!.id,
        title: "Weekly Review",
        recurrenceType: "weekly",
        daysOfWeek: [1],
        timezone: testTimezone,
        startDate: "2099-06-01",
      })
      .returning();

    // User A tasks: today's completed recurring instance + 2 past recurring + 1 regular yesterday task
    const [aTodayRecurring, aPrevRecurring1, aPrevRecurring2, aRegular] =
      await db
        .insert(tasks)
        .values([
          {
            userId: userA!.id,
            title: "Daily Habit",
            scheduledDate: targetDate,
            seriesId: seriesA!.id,
            position: 0,
            completedAt: new Date(),
          },
          {
            userId: userA!.id,
            title: "Daily Habit",
            scheduledDate: "2099-06-14",
            seriesId: seriesA!.id,
            position: 0,
          },
          {
            userId: userA!.id,
            title: "Daily Habit",
            scheduledDate: "2099-06-13",
            seriesId: seriesA!.id,
            position: 0,
          },
          {
            userId: userA!.id,
            title: "Regular task A",
            scheduledDate: "2099-06-14",
            position: 1,
          },
        ])
        .returning();

    // User B task: regular yesterday task
    const [bRegular] = await db
      .insert(tasks)
      .values({
        userId: userB!.id,
        title: "Regular task B",
        scheduledDate: "2099-06-14",
        position: 0,
      })
      .returning();

    // User C tasks: 2 past instances of weekly series, none on targetDate
    const [cOlderRecurring, cNewerRecurring] = await db
      .insert(tasks)
      .values([
        {
          userId: userC!.id,
          title: "Weekly Review",
          scheduledDate: "2099-06-07",
          seriesId: seriesC!.id,
          position: 0,
        },
        {
          userId: userC!.id,
          title: "Weekly Review",
          scheduledDate: "2099-06-14",
          seriesId: seriesC!.id,
          position: 0,
        },
      ])
      .returning();

    await processUserBatchRollover({
      data: {
        timezone: testTimezone,
        targetDate,
        userIds: [userA!.id, userB!.id, userC!.id],
        batchNumber: 1,
        totalBatches: 1,
      },
    } as Parameters<typeof processUserBatchRollover>[0]);

    const afterTasks = await db
      .select({ id: tasks.id, scheduledDate: tasks.scheduledDate })
      .from(tasks)
      .where(
        inArray(tasks.id, [
          aTodayRecurring!.id,
          aPrevRecurring1!.id,
          aPrevRecurring2!.id,
          aRegular!.id,
          bRegular!.id,
          cOlderRecurring!.id,
          cNewerRecurring!.id,
        ])
      );
    const byId = new Map(afterTasks.map((t) => [t.id, t.scheduledDate]));

    // User A: today's recurring stays, past recurring skipped (no collision), regular rolled over
    expect(byId.get(aTodayRecurring!.id)).toBe(targetDate);
    expect(byId.get(aPrevRecurring1!.id)).toBe("2099-06-14");
    expect(byId.get(aPrevRecurring2!.id)).toBe("2099-06-13");
    expect(byId.get(aRegular!.id)).toBe(targetDate);

    // User B: rolled over cleanly despite User A's recurring tasks
    expect(byId.get(bRegular!.id)).toBe(targetDate);

    // User C: most recent recurring instance rolled over, older one left behind (no collision)
    expect(byId.get(cNewerRecurring!.id)).toBe(targetDate);
    expect(byId.get(cOlderRecurring!.id)).toBe("2099-06-07");

    // Rollover log marked completed
    const [log] = await db
      .select()
      .from(rolloverLogs)
      .where(
        and(
          eq(rolloverLogs.timezone, testTimezone),
          eq(rolloverLogs.rolloverDate, rolloverFromDate)
        )
      );
    expect(log?.status).toBe("completed");
    expect(log?.tasksRolledOver).toBe(3);
  });

  it("rolls multiple recurring instances to backlog cleanly without constraint violations", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const [userD] = await db
      .insert(users)
      .values({
        email: `rollover-user-d-${suffix}@example.com`,
        passwordHash: "x",
        timezone: testTimezone,
      })
      .returning();
    createdUserIds.push(userD!.id);

    const [seriesD] = await db
      .insert(taskSeries)
      .values({
        userId: userD!.id,
        title: "Backlog Habit",
        recurrenceType: "daily",
        timezone: testTimezone,
        startDate: "2099-06-10",
      })
      .returning();

    const [d1, d2] = await db
      .insert(tasks)
      .values([
        {
          userId: userD!.id,
          title: "Backlog Habit",
          scheduledDate: "2099-06-13",
          seriesId: seriesD!.id,
          position: 0,
        },
        {
          userId: userD!.id,
          title: "Backlog Habit",
          scheduledDate: "2099-06-14",
          seriesId: seriesD!.id,
          position: 0,
        },
      ])
      .returning();

    const result = await rolloverUserTasks(db, {
      userId: userD!.id,
      targetDate,
      destination: "backlog",
      position: "top",
    });

    expect(result.newScheduledDate).toBeNull();
    expect(result.rolledTaskIds.sort()).toEqual([d1!.id, d2!.id].sort());

    const rows = await db
      .select({ id: tasks.id, scheduledDate: tasks.scheduledDate })
      .from(tasks)
      .where(inArray(tasks.id, [d1!.id, d2!.id]));
    expect(rows.every((r) => r.scheduledDate === null)).toBe(true);
  });
});

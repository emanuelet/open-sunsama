/**
 * Batch processor for user task rollover
 * Handles updating tasks and creating rollover logs for batches of users
 * Respects user rollover settings (destination and position)
 */
import type { Job } from "pg-boss";
import {
  getDb,
  and,
  asc,
  desc,
  lt,
  isNull,
  isNotNull,
  inArray,
  sql,
  eq,
  type DbClient,
} from "@open-sunsama/database";
import { min, max } from "drizzle-orm";
import {
  tasks,
  rolloverLogs,
  notificationPreferences,
} from "@open-sunsama/database/schema";
import type {
  RolloverDestination,
  RolloverPosition,
} from "@open-sunsama/database/schema";
import { format, subDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { type UserBatchRolloverPayload } from "./utils.js";

// Default rollover settings for users without preferences
const DEFAULT_ROLLOVER_DESTINATION: RolloverDestination = "backlog";
const DEFAULT_ROLLOVER_POSITION: RolloverPosition = "top";

// Position gap to prevent collisions on re-runs
const POSITION_GAP = 1000;

interface UserRolloverSettings {
  userId: string;
  rolloverDestination: RolloverDestination;
  rolloverPosition: RolloverPosition;
}

export interface RolloverCandidateTask {
  id: string;
  scheduledDate: string | null;
  seriesId: string | null;
}

/**
 * Filter candidate tasks to avoid violating tasks_series_date_unique_idx
 * (UNIQUE (series_id, scheduled_date) WHERE series_id IS NOT NULL).
 *
 * Candidates must be ordered newest scheduledDate first so when multiple past
 * instances of a recurring series exist and targetDate has none, only the most
 * recent instance rolls over. Rolling to backlog (newScheduledDate === null)
 * never collides because Postgres treats NULLs as distinct in unique indexes.
 */
export function selectTasksForRollover<T extends RolloverCandidateTask>(
  candidateTasks: T[],
  existingSeriesIdsOnTarget: ReadonlySet<string>,
  newScheduledDate: string | null
): T[] {
  if (newScheduledDate === null) {
    return candidateTasks;
  }

  const claimedSeriesIds = new Set(existingSeriesIdsOnTarget);
  const eligible: T[] = [];

  for (const task of candidateTasks) {
    if (task.seriesId) {
      if (claimedSeriesIds.has(task.seriesId)) {
        continue;
      }
      claimedSeriesIds.add(task.seriesId);
    }
    eligible.push(task);
  }

  return eligible;
}

/**
 * Detect Postgres unique constraint violation (23505) on tasks_series_date_unique_idx,
 * handling both raw PostgresError and DrizzleQueryError (which wraps it in .cause).
 */
export function isSeriesDateUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as {
    code?: string;
    constraint?: string;
    constraint_name?: string;
    cause?: {
      code?: string;
      constraint?: string;
      constraint_name?: string;
    };
  };
  const pgErr = err.cause ?? err;
  const constraint = pgErr.constraint_name ?? pgErr.constraint;
  return (
    pgErr.code === "23505" && constraint === "tasks_series_date_unique_idx"
  );
}

/**
 * Fetch rollover settings for a batch of users
 * Returns settings keyed by userId, with defaults for users without preferences
 */
async function getUserRolloverSettings(
  db: DbClient,
  userIds: string[]
): Promise<Map<string, UserRolloverSettings>> {
  const preferences = await db
    .select({
      userId: notificationPreferences.userId,
      rolloverDestination: notificationPreferences.rolloverDestination,
      rolloverPosition: notificationPreferences.rolloverPosition,
    })
    .from(notificationPreferences)
    .where(inArray(notificationPreferences.userId, userIds));

  const settingsMap = new Map<string, UserRolloverSettings>();

  // First, set defaults for all users
  for (const userId of userIds) {
    settingsMap.set(userId, {
      userId,
      rolloverDestination: DEFAULT_ROLLOVER_DESTINATION,
      rolloverPosition: DEFAULT_ROLLOVER_POSITION,
    });
  }

  // Override with actual preferences where they exist
  for (const pref of preferences) {
    settingsMap.set(pref.userId, {
      userId: pref.userId,
      rolloverDestination: pref.rolloverDestination as RolloverDestination,
      rolloverPosition: pref.rolloverPosition as RolloverPosition,
    });
  }

  return settingsMap;
}

/**
 * Get min/max position for a user's tasks in target destination
 * Used to calculate non-colliding positions for rolled-over tasks
 */
async function getPositionBounds(
  db: DbClient,
  userId: string,
  scheduledDate: string | null
): Promise<{ minPos: number; maxPos: number }> {
  const result = await db
    .select({
      minPos: min(tasks.position),
      maxPos: max(tasks.position),
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        scheduledDate
          ? eq(tasks.scheduledDate, scheduledDate)
          : isNull(tasks.scheduledDate)
      )
    );

  return {
    minPos: result[0]?.minPos ?? 0,
    maxPos: result[0]?.maxPos ?? 0,
  };
}

/**
 * Roll over incomplete past tasks for a single user.
 * Shared by both the midnight batch worker and POST /tasks/rollover so recurring
 * series conflicts are skipped consistently everywhere.
 */
export async function rolloverUserTasks(
  db: DbClient,
  params: {
    userId: string;
    targetDate: string;
    destination: RolloverDestination;
    position: RolloverPosition;
    candidateTasks?: RolloverCandidateTask[];
  }
): Promise<{ rolledTaskIds: string[]; newScheduledDate: string | null }> {
  const { userId, targetDate, destination, position } = params;
  const newScheduledDate = destination === "next_day" ? targetDate : null;

  const candidateTasks =
    params.candidateTasks ??
    (await db
      .select({
        id: tasks.id,
        scheduledDate: tasks.scheduledDate,
        seriesId: tasks.seriesId,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          lt(tasks.scheduledDate, targetDate),
          isNull(tasks.completedAt),
          isNotNull(tasks.scheduledDate)
        )
      )
      .orderBy(desc(tasks.scheduledDate), asc(tasks.position)));

  if (candidateTasks.length === 0) {
    return { rolledTaskIds: [], newScheduledDate };
  }

  const existingSeriesIds = new Set<string>();
  if (newScheduledDate !== null) {
    const candidateSeriesIds = [
      ...new Set(
        candidateTasks
          .map((t) => t.seriesId)
          .filter((id): id is string => id !== null)
      ),
    ];

    if (candidateSeriesIds.length > 0) {
      // Check all tasks on targetDate (completed or incomplete) because
      // tasks_series_date_unique_idx applies regardless of completedAt.
      const existingOnTarget = await db
        .select({ seriesId: tasks.seriesId })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            eq(tasks.scheduledDate, newScheduledDate),
            inArray(tasks.seriesId, candidateSeriesIds)
          )
        );
      for (const row of existingOnTarget) {
        if (row.seriesId) existingSeriesIds.add(row.seriesId);
      }
    }
  }

  const eligibleTasks = selectTasksForRollover(
    candidateTasks,
    existingSeriesIds,
    newScheduledDate
  );

  if (eligibleTasks.length === 0) {
    return { rolledTaskIds: [], newScheduledDate };
  }

  const { minPos, maxPos } = await getPositionBounds(
    db,
    userId,
    newScheduledDate
  );

  const basePosition =
    position === "top"
      ? minPos - eligibleTasks.length * POSITION_GAP - POSITION_GAP
      : maxPos + POSITION_GAP;

  const results = await Promise.all(
    eligibleTasks.map(async (task, index) => {
      try {
        await db
          .update(tasks)
          .set({
            scheduledDate: newScheduledDate,
            position: basePosition + index * POSITION_GAP,
            updatedAt: new Date(),
          })
          .where(eq(tasks.id, task.id));
        return task.id;
      } catch (err) {
        // Guard against a concurrent recurring-task-check inserting the same
        // (series_id, scheduled_date) between our SELECT and UPDATE.
        if (task.seriesId && isSeriesDateUniqueViolation(err)) {
          console.warn(
            `[Rollover] Skipped recurring task ${task.id} (series ${task.seriesId}) for user ${userId}: ${newScheduledDate} already has an instance`
          );
          return null;
        }
        throw err;
      }
    })
  );

  const rolledTaskIds = results.filter((id): id is string => id !== null);
  return { rolledTaskIds, newScheduledDate };
}

/**
 * Process a batch of users for task rollover
 * Updates all incomplete tasks scheduled before targetDate based on user preferences.
 * Isolates errors per user so one user's failure never blocks the rest of the timezone batch.
 */
export async function processUserBatchRollover(
  job: Job<UserBatchRolloverPayload>
): Promise<void> {
  const { timezone, targetDate, userIds, batchNumber, totalBatches } = job.data;
  const db = getDb();
  const startTime = Date.now();
  const zonedTargetDate = toZonedTime(
    new Date(targetDate + "T12:00:00Z"),
    timezone
  );
  const rolloverFromDate = format(subDays(zonedTargetDate, 1), "yyyy-MM-dd");

  let totalTasksRolledOver = 0;
  const userErrors: string[] = [];

  try {
    // Fetch user rollover settings
    const userSettings = await getUserRolloverSettings(db, userIds);

    // Fetch all incomplete past tasks for this batch in a single query,
    // ordered newest scheduledDate first so recurring dedup keeps the latest instance.
    const tasksToRollover = await db
      .select({
        id: tasks.id,
        userId: tasks.userId,
        scheduledDate: tasks.scheduledDate,
        seriesId: tasks.seriesId,
      })
      .from(tasks)
      .where(
        and(
          inArray(tasks.userId, userIds),
          lt(tasks.scheduledDate, targetDate),
          isNull(tasks.completedAt),
          isNotNull(tasks.scheduledDate) // Don't touch backlog tasks (null scheduledDate)
        )
      )
      .orderBy(desc(tasks.scheduledDate), asc(tasks.position));

    const tasksByUser = new Map<string, RolloverCandidateTask[]>();
    for (const task of tasksToRollover) {
      const userTasks = tasksByUser.get(task.userId) || [];
      userTasks.push({
        id: task.id,
        scheduledDate: task.scheduledDate,
        seriesId: task.seriesId,
      });
      tasksByUser.set(task.userId, userTasks);
    }

    // Roll over each user independently so one user error cannot abort the batch
    for (const [userId, candidateTasks] of tasksByUser) {
      const settings = userSettings.get(userId) ?? {
        userId,
        rolloverDestination: DEFAULT_ROLLOVER_DESTINATION,
        rolloverPosition: DEFAULT_ROLLOVER_POSITION,
      };

      try {
        const { rolledTaskIds } = await rolloverUserTasks(db, {
          userId,
          targetDate,
          destination: settings.rolloverDestination,
          position: settings.rolloverPosition,
          candidateTasks,
        });
        totalTasksRolledOver += rolledTaskIds.length;
      } catch (userError) {
        const msg =
          userError instanceof Error ? userError.message : String(userError);
        console.error(
          `[Rollover] Failed to roll over tasks for user ${userId} in ${timezone}:`,
          userError
        );
        userErrors.push(`user ${userId}: ${msg}`);
      }
    }

    const durationMs = Date.now() - startTime;
    const usersSucceeded = userIds.length - userErrors.length;

    if (userErrors.length === 0) {
      await db
        .insert(rolloverLogs)
        .values({
          timezone,
          rolloverDate: rolloverFromDate,
          usersProcessed: usersSucceeded,
          tasksRolledOver: totalTasksRolledOver,
          durationMs,
          status: "completed",
        })
        .onConflictDoUpdate({
          target: [rolloverLogs.timezone, rolloverLogs.rolloverDate],
          set: {
            usersProcessed: sql`${rolloverLogs.usersProcessed} + ${usersSucceeded}`,
            tasksRolledOver: sql`${rolloverLogs.tasksRolledOver} + ${totalTasksRolledOver}`,
            durationMs: sql`${rolloverLogs.durationMs} + ${durationMs}`,
            status:
              totalBatches === 1
                ? "completed"
                : sql`CASE WHEN ${rolloverLogs.status} = 'failed' THEN 'partial' ELSE ${rolloverLogs.status} END`,
          },
        });

      console.log(
        `[Rollover] Batch ${batchNumber}/${totalBatches}: Rolled ${totalTasksRolledOver} tasks for ${usersSucceeded} users in ${timezone} (${durationMs}ms)`
      );
      return;
    }

    // Some users failed while others succeeded: record partial progress, then
    // rethrow outside this try/catch so PG Boss retries only the remaining tasks.
    const truncatedError = userErrors.join("; ").slice(0, 500);
    const partialStatus = usersSucceeded > 0 ? "partial" : "failed";

    await db
      .insert(rolloverLogs)
      .values({
        timezone,
        rolloverDate: rolloverFromDate,
        usersProcessed: usersSucceeded,
        tasksRolledOver: totalTasksRolledOver,
        durationMs,
        status: partialStatus,
        errorMessage: truncatedError,
      })
      .onConflictDoUpdate({
        target: [rolloverLogs.timezone, rolloverLogs.rolloverDate],
        set: {
          usersProcessed: sql`${rolloverLogs.usersProcessed} + ${usersSucceeded}`,
          tasksRolledOver: sql`${rolloverLogs.tasksRolledOver} + ${totalTasksRolledOver}`,
          durationMs: sql`${rolloverLogs.durationMs} + ${durationMs}`,
          status: sql`CASE WHEN ${rolloverLogs.usersProcessed} + ${usersSucceeded} > 0 THEN 'partial' ELSE 'failed' END`,
          errorMessage: sql`LEFT(COALESCE(${rolloverLogs.errorMessage}, '') || '; ' || ${truncatedError}, 2000)`,
        },
      })
      .catch((logError) => {
        console.error("[Rollover] Failed to log partial error:", logError);
      });
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : String(error);

    console.error(
      `[Rollover] Batch ${batchNumber}/${totalBatches} failed for ${timezone}:`,
      error
    );

    const truncatedError = errorMessage.slice(0, 500);

    await db
      .insert(rolloverLogs)
      .values({
        timezone,
        rolloverDate: rolloverFromDate,
        usersProcessed: 0,
        tasksRolledOver: 0,
        durationMs,
        status: "failed",
        errorMessage: truncatedError,
      })
      .onConflictDoUpdate({
        target: [rolloverLogs.timezone, rolloverLogs.rolloverDate],
        set: {
          status: sql`CASE WHEN ${rolloverLogs.usersProcessed} > 0 THEN 'partial' ELSE 'failed' END`,
          errorMessage: sql`LEFT(COALESCE(${rolloverLogs.errorMessage}, '') || '; ' || ${truncatedError}, 2000)`,
        },
      })
      .catch((logError) => {
        console.error("[Rollover] Failed to log error:", logError);
      });

    throw error; // PG Boss will retry
  }

  if (userErrors.length > 0) {
    throw new Error(
      `Rollover failed for ${userErrors.length}/${userIds.length} users in ${timezone}: ${userErrors[0]}`
    );
  }
}

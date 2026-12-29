import { format } from "date-fns";
import type { CalendarEvent } from "@open-sunsama/types";

export interface CalendarEventTaskSeed {
  title: string;
  scheduledDate: string;
}

/**
 * Derive initial AddTaskModal values from a synced calendar event.
 * All-day events are stored at UTC midnight, so their calendar day is
 * the UTC date portion rather than the local timezone date.
 */
export function calendarEventTaskSeed(
  event: Pick<CalendarEvent, "title" | "startTime" | "isAllDay">
): CalendarEventTaskSeed {
  const start = new Date(event.startTime);
  const scheduledDate = event.isAllDay
    ? start.toISOString().slice(0, 10)
    : format(start, "yyyy-MM-dd");

  return {
    title: event.title,
    scheduledDate,
  };
}

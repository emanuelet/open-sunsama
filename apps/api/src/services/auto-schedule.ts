/**
 * Slot finding for POST /time-blocks/auto-schedule.
 *
 * Works in minutes since local midnight on the day being scheduled. Time
 * blocks are already stored that way; calendar events are instants, so
 * `eventsToBusy` turns them into the user's local time first.
 */
import { formatInTimeZone } from 'date-fns-tz';
import type { LocalDayWindow } from '../lib/calendar-day-window.js';

/** Minutes since local midnight, end exclusive. */
export interface BusyInterval {
  start: number;
  end: number;
}

export interface ScheduleEvent {
  startTime: Date;
  endTime: Date;
  isAllDay: boolean;
  status: string | null;
  responseStatus: string | null;
}

const DAY_MINUTES = 24 * 60;
/** Blocks are saved as HH:MM, so 23:59 is the latest a slot can end. */
const LAST_MINUTE = DAY_MINUTES - 1;

/**
 * The parts of `window`'s first day taken by meetings. All-day events,
 * declined meetings and cancelled ones don't take up time, matching the
 * projected tasks on the board's calendar.
 */
export function eventsToBusy(events: ScheduleEvent[], window: LocalDayWindow): BusyInterval[] {
  const minuteOfDay = (instant: Date) => {
    const [hours, minutes] = formatInTimeZone(instant, window.timezone, 'HH:mm').split(':').map(Number);
    return hours! * 60 + minutes!;
  };

  return events
    .filter((event) => !event.isAllDay && event.status !== 'cancelled' && event.responseStatus !== 'declined')
    .filter((event) => event.startTime < window.end && event.endTime > window.start)
    .map((event) => ({
      // Meetings that cross midnight only take up their part of this day.
      start: event.startTime <= window.start ? 0 : minuteOfDay(event.startTime),
      end: event.endTime >= window.end ? DAY_MINUTES : minuteOfDay(event.endTime),
    }))
    .filter((interval) => interval.end > interval.start);
}

/** The first start at or after `from` that is free for `durationMins` and ends by `until`. */
function firstGap(busy: BusyInterval[], durationMins: number, from: number, until: number): number | null {
  let start = from;
  for (const interval of [...busy].sort((a, b) => a.start - b.start)) {
    if (interval.end <= start) continue;
    if (interval.start - start >= durationMins) break;
    start = interval.end;
  }
  return start + durationMins <= until ? start : null;
}

/**
 * Picks the start for a new block: the first gap inside working hours, or
 * else the first gap later that day. Always returns a start. On a day with no
 * gap left, it goes after the last time block even if a meeting is there.
 */
export function findAutoScheduleStart({
  blocks,
  meetings,
  durationMins,
  workStart,
  workEnd,
  earliestStart,
}: {
  blocks: BusyInterval[];
  meetings: BusyInterval[];
  durationMins: number;
  workStart: number;
  workEnd: number;
  /** For today: the current time, so nothing is planned in the past. */
  earliestStart?: number;
}): number {
  // Round up to the next 15 minutes for clean start times.
  const from = Math.max(workStart, Math.ceil((earliestStart ?? 0) / 15) * 15);
  const busy = [...blocks, ...meetings];

  return (
    firstGap(busy, durationMins, from, workEnd) ??
    firstGap(busy, durationMins, Math.max(from, workEnd), LAST_MINUTE) ??
    Math.max(from, blocks.length > 0 ? 0 : workEnd, ...blocks.map((block) => block.end))
  );
}

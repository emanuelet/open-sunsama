import * as React from "react";
import {
  addMinutes,
  endOfDay,
  format,
  isSameDay,
  isToday,
  startOfDay,
} from "date-fns";
import type { CalendarEvent, TimeBlock } from "@open-sunsama/types";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { isTimeBlockCompleted } from "@/components/calendar/time-block";
import { declinedEventClass } from "@/lib/declined-event";
import { isNotReplied } from "@/lib/event-response";
import { ScrollArea } from "@/components/ui";
import {
  HOUR_HEIGHT,
  TIMELINE_START_HOUR,
  TIMELINE_END_HOUR,
  SNAP_INTERVAL,
  calculateYFromTime,
  calculateTimeFromY,
  snapToInterval,
} from "@/hooks/calendar-dnd-utils";
import {
  useCalendarEvents,
  useUpdateCalendarEvent,
} from "@/hooks/useCalendars";
import {
  useTimeBlocksForDateRange,
  useMoveTimeBlock,
  useCascadeResizeTimeBlock,
} from "@/hooks/useTimeBlocks";
import { useMoveTask } from "@/hooks/useTasks";
import { useWorkSessions } from "@/hooks/useWorkSessions";
import {
  WorkSessionBlock,
  sessionsOnDay,
} from "@/components/calendar/work-session-block";
import type { LayoutResult } from "@/components/calendar/event-layout";
import { formatHourLabel, timePattern } from "@/lib/time-format";
import { useMobileTouchDrag } from "./use-mobile-touch-drag";
import { useMobileTouchCreate } from "./use-mobile-touch-create";

/**
 * Chips here aren't packed into lanes, so actual time always takes the right
 * half of the column and the planned block under it stays readable.
 */
const ACTUAL_TIME_LANE: LayoutResult = { lane: 1, columnCount: 2 };
const BLOCK_DRAG_PREFIX = "block:";

interface MobileMultiDayViewProps {
  /** Days to show side by side (3 for the 3-day view, 7 for the week). */
  days: Date[];
  /** Per-calendar read-only map so editable external events support touch drag. */
  calendarReadOnlyById?: Map<string, boolean>;
  /** Tap a column header to drop into the single-day timeline for that date. */
  onSelectDate: (date: Date) => void;
  onEventClick: (event: CalendarEvent) => void;
  onBlockClick: (block: TimeBlock) => void;
  /** Tap or long-press-drag on empty space creates a new block/event. */
  onTimeSlotClick?: (date: Date, startTime: Date, endTime: Date) => void;
  className?: string;
}

/** Minutes from the top of the timeline for a given instant on `day`. */
function minutesFromTop(day: Date, time: Date) {
  const start = startOfDay(day);
  const mins = (time.getTime() - start.getTime()) / 60000;
  return mins - TIMELINE_START_HOUR * 60;
}

/** Chip geometry: clamped to the visible window, with a readable minimum. */
function chipStyle(day: Date, start: Date, end: Date) {
  const topMins = Math.max(minutesFromTop(day, start), 0);
  const endMins = Math.min(
    minutesFromTop(day, end),
    (TIMELINE_END_HOUR + 1 - TIMELINE_START_HOUR) * 60
  );
  const height = Math.max(((endMins - topMins) / 60) * HOUR_HEIGHT, 16);
  return { top: (topMins / 60) * HOUR_HEIGHT, height };
}

/**
 * The 3-day and week modes of the mobile calendar.
 * Supports tapping chips to inspect, long-pressing any time block or editable
 * calendar event to reschedule within or across days, and tapping or
 * long-press-dragging empty space to create a new time block.
 */
export function MobileMultiDayView({
  days,
  calendarReadOnlyById,
  onSelectDate,
  onEventClick,
  onBlockClick,
  onTimeSlotClick,
  className,
}: MobileMultiDayViewProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const hours = React.useMemo(
    () =>
      Array.from(
        { length: TIMELINE_END_HOUR - TIMELINE_START_HOUR + 1 },
        (_, i) => i + TIMELINE_START_HOUR
      ),
    []
  );

  const rangeStart = days[0] ?? new Date();
  const rangeEnd = days[days.length - 1] ?? rangeStart;
  const rangeFrom = startOfDay(rangeStart).toISOString();
  const rangeTo = endOfDay(rangeEnd).toISOString();

  const { data: events = [] } = useCalendarEvents(rangeFrom, rangeTo);
  const { data: blocks = [] } = useTimeBlocksForDateRange(
    startOfDay(rangeStart),
    endOfDay(rangeEnd)
  );
  const { data: sessions = [] } = useWorkSessions(rangeFrom, rangeTo);

  const updateCalendarEvent = useUpdateCalendarEvent();
  const moveTimeBlock = useMoveTimeBlock();
  const cascadeResizeTimeBlock = useCascadeResizeTimeBlock();
  const moveTask = useMoveTask();

  const touchDrag = useMobileTouchDrag({
    onCommit: (id, startTime, endTime, mode) => {
      if (id.startsWith(BLOCK_DRAG_PREFIX)) {
        const blockId = id.slice(BLOCK_DRAG_PREFIX.length);
        if (mode === "move") {
          moveTimeBlock.mutate({ id: blockId, startTime, endTime });
          const block = blocks.find((b) => b.id === blockId);
          const dropDate = format(startTime, "yyyy-MM-dd");
          if (
            block?.taskId &&
            format(new Date(block.startTime), "yyyy-MM-dd") !== dropDate
          ) {
            moveTask.mutate({ id: block.taskId, targetDate: dropDate });
          }
        } else {
          cascadeResizeTimeBlock.mutate({ id: blockId, startTime, endTime });
        }
        return;
      }
      updateCalendarEvent.mutate({
        id,
        rangeFrom,
        rangeTo,
        patch: {
          startTime,
          endTime,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
    },
  });

  const touchCreate = useMobileTouchCreate(
    onTimeSlotClick
      ? (day, start, end) => onTimeSlotClick(day, start, end)
      : undefined
  );

  // Scroll to the working day (08:00) on mount, like the day view does.
  React.useEffect(() => {
    const viewport = scrollRef.current?.querySelector(
      "[data-radix-scroll-area-viewport]"
    );
    if (viewport) {
      viewport.scrollTop = Math.max((8 - TIMELINE_START_HOUR) * HOUR_HEIGHT, 0);
    }
  }, []);

  const handleEmptyColumnClick = (
    e: React.MouseEvent<HTMLDivElement>,
    day: Date
  ) => {
    const target = e.target as HTMLElement;
    if (
      target.closest("button, [data-time-block], [data-external-event]") ||
      !e.currentTarget.contains(target)
    ) {
      return;
    }
    if (
      touchDrag.isDragging ||
      touchDrag.justEndedDrag ||
      touchCreate.shouldIgnoreClick()
    ) {
      return;
    }
    if (!onTimeSlotClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickedTime = calculateTimeFromY(e.clientY - rect.top, day);
    const snappedStart = snapToInterval(clickedTime, SNAP_INTERVAL);
    const snappedEnd = addMinutes(snappedStart, 60);
    onTimeSlotClick(day, snappedStart, snappedEnd);
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      {/* Day headers — tap one to open that day full-width */}
      <div className="flex shrink-0 border-b bg-background">
        <div className="w-10 shrink-0 border-r bg-muted/30" />
        {days.map((day) => (
          <button
            key={day.toISOString()}
            onClick={() => onSelectDate(day)}
            className={cn(
              "flex-1 border-r border-border/40 py-1.5 text-center last:border-r-0 active:bg-muted",
              isToday(day) && "bg-primary/5"
            )}
          >
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {format(day, "EEE")}
            </div>
            <div
              className={cn(
                "mx-auto mt-0.5 grid h-6 w-6 place-items-center rounded-full text-[13px] font-semibold tabular-nums",
                isToday(day) && "bg-primary text-primary-foreground"
              )}
            >
              {format(day, "d")}
            </div>
          </button>
        ))}
      </div>

      <ScrollArea className="flex-1" ref={scrollRef}>
        <div className="flex" style={{ minHeight: hours.length * HOUR_HEIGHT }}>
          {/* Hour gutter */}
          <div className="w-10 shrink-0 border-r bg-muted/30">
            {hours.map((hour) => (
              <div
                key={hour}
                className="relative border-b border-border/50"
                style={{ height: HOUR_HEIGHT }}
              >
                <span className="absolute -top-1.5 right-1 text-[9px] font-medium tabular-nums text-muted-foreground">
                  {formatHourLabel(hour)}
                </span>
              </div>
            ))}
          </div>

          {/* One column per day */}
          {days.map((day) => {
            const dayEvents = events.filter(
              (event) =>
                !event.isAllDay && isSameDay(new Date(event.startTime), day)
            );
            const dayBlocks = blocks.filter((block) =>
              isSameDay(new Date(block.startTime), day)
            );
            const nowTop = isToday(day)
              ? (minutesFromTop(day, new Date()) / 60) * HOUR_HEIGHT
              : null;

            const showDragPreview =
              touchDrag.dragState &&
              isSameDay(touchDrag.dragState.dayDate, day);
            const showCreatePreview =
              touchCreate.range && isSameDay(touchCreate.range.day, day);

            return (
              <div
                key={day.toISOString()}
                data-day-column
                data-day={day.toISOString()}
                className={cn(
                  "relative flex-1 border-r border-border/40 last:border-r-0 select-none touch-pan-y",
                  isToday(day) && "bg-primary/3"
                )}
                style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}
                onClick={(e) => handleEmptyColumnClick(e, day)}
                onTouchStart={(e) => touchCreate.handleTouchStart(e, day)}
                onTouchMove={touchCreate.handleTouchMove}
                onTouchEnd={touchCreate.handleTouchEnd}
                onTouchCancel={touchCreate.handleTouchEnd}
                onContextMenu={(e) => e.preventDefault()}
              >
                {hours.map((hour) => (
                  <div
                    key={hour}
                    className="border-b border-border/30"
                    style={{ height: HOUR_HEIGHT }}
                  />
                ))}

                {dayBlocks.map((block) => {
                  const { top, height } = chipStyle(
                    day,
                    new Date(block.startTime),
                    new Date(block.endTime)
                  );
                  const dragId = `${BLOCK_DRAG_PREFIX}${block.id}`;
                  const isThisDragging =
                    touchDrag.dragState?.eventId === dragId;
                  const isCompleted = isTimeBlockCompleted(block);
                  return (
                    <button
                      key={block.id}
                      type="button"
                      data-time-block
                      data-completed={isCompleted ? "true" : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (touchDrag.justEndedDrag) return;
                        onBlockClick(block);
                      }}
                      onTouchStart={(e) =>
                        touchDrag.handleTouchStart(
                          dragId,
                          day,
                          new Date(block.startTime),
                          new Date(block.endTime),
                          e
                        )
                      }
                      onTouchMove={touchDrag.handleTouchMove}
                      onTouchEnd={touchDrag.handleTouchEnd}
                      onTouchCancel={touchDrag.handleTouchEnd}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{
                        top,
                        height,
                        WebkitTouchCallout: "none",
                        WebkitUserSelect: "none",
                      }}
                      className={cn(
                        "absolute inset-x-0.5 z-10 overflow-hidden rounded border-l-2 border-primary bg-primary/15 px-1 text-left text-[10px] leading-tight text-foreground active:brightness-95 select-none",
                        isCompleted && !isThisDragging && "opacity-55",
                        isThisDragging &&
                          "opacity-50 scale-[1.02] shadow-md z-20"
                      )}
                    >
                      <span className="flex min-w-0 items-start gap-1">
                        {isCompleted && (
                          <span
                            aria-hidden="true"
                            className="mt-0.5 flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"
                          >
                            <Check className="h-1.5 w-1.5" strokeWidth={3.5} />
                          </span>
                        )}
                        <span
                          className={cn(
                            "min-w-0 line-clamp-2",
                            isCompleted && "line-through text-muted-foreground"
                          )}
                        >
                          {block.title}
                        </span>
                      </span>
                    </button>
                  );
                })}

                {dayEvents.map((event) => {
                  const { top, height } = chipStyle(
                    day,
                    new Date(event.startTime),
                    new Date(event.endTime)
                  );
                  const canEdit =
                    !(calendarReadOnlyById?.get(event.calendarId) ?? true) &&
                    !event.isAllDay;
                  const isThisDragging =
                    touchDrag.dragState?.eventId === event.id;
                  return (
                    <button
                      key={event.id}
                      type="button"
                      data-external-event
                      onClick={(e) => {
                        e.stopPropagation();
                        if (touchDrag.justEndedDrag) return;
                        onEventClick(event);
                      }}
                      onTouchStart={
                        canEdit
                          ? (e) =>
                              touchDrag.handleTouchStart(
                                event.id,
                                day,
                                new Date(event.startTime),
                                new Date(event.endTime),
                                e
                              )
                          : undefined
                      }
                      onTouchMove={
                        canEdit ? touchDrag.handleTouchMove : undefined
                      }
                      onTouchEnd={
                        canEdit ? touchDrag.handleTouchEnd : undefined
                      }
                      onTouchCancel={
                        canEdit ? touchDrag.handleTouchEnd : undefined
                      }
                      onContextMenu={(e) => e.preventDefault()}
                      style={{
                        top,
                        height,
                        WebkitTouchCallout: "none",
                        WebkitUserSelect: "none",
                      }}
                      className={cn(
                        "absolute inset-x-0.5 z-9 overflow-hidden rounded border-l-2 border-muted-foreground/40 px-1 text-left text-[10px] leading-tight text-foreground active:brightness-95 select-none",
                        // Not replied: an outline instead of the fill.
                        isNotReplied(event)
                          ? "bg-background ring-1 ring-inset ring-muted-foreground/40"
                          : "bg-muted/70",
                        declinedEventClass(event),
                        isThisDragging &&
                          "opacity-50 scale-[1.02] shadow-md z-20"
                      )}
                    >
                      <span className="line-clamp-2">{event.title}</span>
                    </button>
                  );
                })}

                {showDragPreview && touchDrag.dragState && (
                  <div
                    className="pointer-events-none absolute inset-x-0.5 z-30 rounded border-2 border-dashed border-primary bg-primary/15 px-1 py-0.5"
                    style={{
                      top: calculateYFromTime(touchDrag.dragState.previewStart),
                      height: Math.max(
                        ((touchDrag.dragState.previewEnd.getTime() -
                          touchDrag.dragState.previewStart.getTime()) /
                          3_600_000) *
                          HOUR_HEIGHT,
                        16
                      ),
                    }}
                  >
                    <span className="block truncate text-[9px] font-semibold text-primary">
                      {format(touchDrag.dragState.previewStart, timePattern())}
                    </span>
                  </div>
                )}

                {showCreatePreview && touchCreate.range && (
                  <div
                    className="pointer-events-none absolute inset-x-0.5 z-30 rounded border-2 border-dashed border-primary bg-primary/15 px-1 py-0.5"
                    style={{
                      top: calculateYFromTime(touchCreate.range.start),
                      height: Math.max(
                        ((touchCreate.range.end.getTime() -
                          touchCreate.range.start.getTime()) /
                          3_600_000) *
                          HOUR_HEIGHT,
                        16
                      ),
                    }}
                  >
                    <span className="block truncate text-[9px] font-semibold text-primary">
                      {format(touchCreate.range.start, timePattern())}
                    </span>
                  </div>
                )}

                {sessionsOnDay(sessions, day).map((session) => (
                  <WorkSessionBlock
                    key={session.id}
                    session={session}
                    displayDate={day}
                    blocks={blocks}
                    layout={ACTUAL_TIME_LANE}
                  />
                ))}

                {nowTop !== null && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                    style={{ top: nowTop }}
                  >
                    <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-red-500" />
                    <div className="h-px flex-1 bg-red-500" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}

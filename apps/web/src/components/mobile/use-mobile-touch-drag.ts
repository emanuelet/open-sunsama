import * as React from "react";
import { addMinutes, differenceInMinutes } from "date-fns";
import {
  TIMELINE_END_HOUR,
  MIN_BLOCK_DURATION,
  calculateTimeFromY,
  snapToInterval,
} from "@/hooks/useCalendarDnd";
import {
  calculateScrolledMoveTopPx,
  type EventDragMode,
} from "@/components/calendar/multi-day-event-drag";

const TIMELINE_END_MINUTE = (TIMELINE_END_HOUR + 1) * 60;
/** ms to wait before a hold becomes a drag instead of a tap. */
const LONG_PRESS_MS = 400;
/** px the finger can wander pre-long-press before we abort (treat as scroll). */
const SCROLL_ABORT_PX = 10;

function minutesFromMidnight(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

export interface MobileEventDragState {
  eventId: string;
  /** Day the dragged item currently previews on (may change across columns in multi-day view). */
  dayDate: Date;
  /** Column / timeline element where the drag started. */
  originTimelineEl: HTMLElement;
  /** Column / timeline element the finger is currently over. */
  currentTimelineEl: HTMLElement;
  /** Viewport-relative top of `originTimelineEl` captured at drag start. */
  originTopAtStart: number;
  /** Y of the touch at drag-start, used to compute grab offset within the item. */
  startY: number;
  initialStart: Date;
  initialEnd: Date;
  mode: EventDragMode;
  /** Live preview times, updated on each touchmove. */
  previewStart: Date;
  previewEnd: Date;
}

export interface MobileTouchDragOptions {
  /** Fired when the user lifts their finger after a real drag or resize. */
  onCommit: (
    eventId: string,
    startTime: Date,
    endTime: Date,
    mode: EventDragMode
  ) => void;
}

interface PendingPress {
  eventId: string;
  dayDate: Date;
  initialStart: Date;
  initialEnd: Date;
  timelineEl: HTMLElement;
  startX: number;
  startY: number;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Long-press-to-drag and edge-handle resize for mobile calendar items
 * (both external calendar events and time blocks) across 1-day, 3-day,
 * and 7-day views.
 *
 * - Tap = open detail sheet (normal onClick fires).
 * - Long-press (400ms still finger) = enter move mode (cross-day when inside
 *   `[data-day-column]` columns).
 * - Dragging a top/bottom resize handle enters resize mode immediately.
 * - Moving >10px before the long-press fires cancels the timer so normal
 *   vertical scrolling stays natural.
 */
export function useMobileTouchDrag(options: MobileTouchDragOptions) {
  const [dragState, setDragStateRaw] =
    React.useState<MobileEventDragState | null>(null);
  const dragStateRef = React.useRef<MobileEventDragState | null>(null);
  const setDragState = React.useCallback(
    (next: MobileEventDragState | null) => {
      dragStateRef.current = next;
      setDragStateRaw(next);
    },
    []
  );

  const [justEndedDrag, setJustEndedDrag] = React.useState(false);

  const optionsRef = React.useRef(options);
  React.useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const pendingRef = React.useRef<PendingPress | null>(null);

  const cancelPending = React.useCallback(() => {
    if (pendingRef.current) {
      clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
    }
  }, []);

  React.useEffect(() => cancelPending, [cancelPending]);

  const findTimelineEl = (target: HTMLElement): HTMLElement | null =>
    target.closest<HTMLElement>("[data-day-column], [data-mobile-timeline]");

  const handleTouchStart = React.useCallback(
    (
      eventId: string,
      dayDate: Date,
      eventStart: Date,
      eventEnd: Date,
      e: React.TouchEvent
    ) => {
      const touch = e.touches[0];
      if (!touch) return;
      if ((e.target as HTMLElement).closest?.("[data-resize]")) return;
      const timelineEl = findTimelineEl(e.currentTarget as HTMLElement);
      if (!timelineEl) return;
      cancelPending();
      pendingRef.current = {
        eventId,
        dayDate,
        initialStart: eventStart,
        initialEnd: eventEnd,
        timelineEl,
        startX: touch.clientX,
        startY: touch.clientY,
        timer: setTimeout(() => {
          const pending = pendingRef.current;
          if (!pending) return;
          const originRect = pending.timelineEl.getBoundingClientRect();
          try {
            navigator.vibrate?.(15);
          } catch {
            /* ignore */
          }
          setDragState({
            eventId: pending.eventId,
            dayDate: pending.dayDate,
            originTimelineEl: pending.timelineEl,
            currentTimelineEl: pending.timelineEl,
            originTopAtStart: originRect.top,
            startY: pending.startY,
            initialStart: pending.initialStart,
            initialEnd: pending.initialEnd,
            mode: "move",
            previewStart: pending.initialStart,
            previewEnd: pending.initialEnd,
          });
          pendingRef.current = null;
        }, LONG_PRESS_MS),
      };
    },
    [cancelPending, setDragState]
  );

  /** Start resizing immediately from a dedicated top/bottom edge handle. */
  const handleResizeTouchStart = React.useCallback(
    (
      eventId: string,
      dayDate: Date,
      eventStart: Date,
      eventEnd: Date,
      edge: "top" | "bottom",
      e: React.TouchEvent
    ) => {
      const touch = e.touches[0];
      if (!touch) return;
      e.stopPropagation();
      cancelPending();
      const timelineEl = findTimelineEl(e.currentTarget as HTMLElement);
      if (!timelineEl) return;
      const originRect = timelineEl.getBoundingClientRect();
      try {
        navigator.vibrate?.(10);
      } catch {
        /* ignore */
      }
      setDragState({
        eventId,
        dayDate,
        originTimelineEl: timelineEl,
        currentTimelineEl: timelineEl,
        originTopAtStart: originRect.top,
        startY: touch.clientY,
        initialStart: eventStart,
        initialEnd: eventEnd,
        mode: edge === "top" ? "resize-top" : "resize-bottom",
        previewStart: eventStart,
        previewEnd: eventEnd,
      });
    },
    [cancelPending, setDragState]
  );

  const handleTouchMove = React.useCallback(
    (e: React.TouchEvent) => {
      const pending = pendingRef.current;
      if (!pending) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dx = touch.clientX - pending.startX;
      const dy = touch.clientY - pending.startY;
      if (dx * dx + dy * dy > SCROLL_ABORT_PX * SCROLL_ABORT_PX) {
        cancelPending();
      }
    },
    [cancelPending]
  );

  const handleTouchEnd = React.useCallback(() => {
    cancelPending();
  }, [cancelPending]);

  const isDragging = dragState !== null;
  React.useEffect(() => {
    if (!isDragging) return;

    const handleMove = (e: TouchEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const touch = e.touches[0];
      if (!touch) return;
      e.preventDefault();

      let nextDayDate = ds.dayDate;
      let nextTimelineEl = ds.currentTimelineEl;
      if (
        ds.mode === "move" &&
        ds.originTimelineEl.hasAttribute("data-day-column")
      ) {
        const hit = document.elementFromPoint(touch.clientX, touch.clientY);
        const col = hit?.closest<HTMLElement>("[data-day-column]") ?? null;
        if (col?.dataset.day) {
          const parsed = new Date(col.dataset.day);
          if (!Number.isNaN(parsed.getTime())) {
            nextDayDate = parsed;
            nextTimelineEl = col;
          }
        }
      }

      const activeEl =
        ds.mode === "move" ? nextTimelineEl : ds.originTimelineEl;
      const activeTop = activeEl.getBoundingClientRect().top;
      const relativeY = touch.clientY - activeTop;
      const originalDuration = differenceInMinutes(
        ds.initialEnd,
        ds.initialStart
      );

      let previewStart: Date;
      let previewEnd: Date;

      if (ds.mode === "move") {
        const newTopPx = calculateScrolledMoveTopPx({
          clientY: touch.clientY,
          activeColumnTop: activeTop,
          startY: ds.startY,
          originColumnTop: ds.originTopAtStart,
          initialStart: ds.initialStart,
        });
        const rawStart = calculateTimeFromY(Math.max(0, newTopPx), nextDayDate);
        let snappedStart = snapToInterval(rawStart);
        const sameDay =
          snappedStart.getDate() === nextDayDate.getDate() &&
          snappedStart.getMonth() === nextDayDate.getMonth() &&
          snappedStart.getFullYear() === nextDayDate.getFullYear();
        const startMins = minutesFromMidnight(snappedStart);
        const maxStart = TIMELINE_END_MINUTE - originalDuration;
        if (!sameDay || startMins > maxStart) {
          const dayBase = new Date(
            nextDayDate.getFullYear(),
            nextDayDate.getMonth(),
            nextDayDate.getDate(),
            0,
            0,
            0,
            0
          );
          snappedStart = addMinutes(dayBase, Math.max(0, maxStart));
        }
        previewStart = snappedStart;
        previewEnd = addMinutes(snappedStart, originalDuration);
      } else if (ds.mode === "resize-top") {
        const rawStart = calculateTimeFromY(Math.max(0, relativeY), ds.dayDate);
        let snappedStart = snapToInterval(rawStart);
        if (
          differenceInMinutes(ds.initialEnd, snappedStart) < MIN_BLOCK_DURATION
        ) {
          snappedStart = addMinutes(ds.initialEnd, -MIN_BLOCK_DURATION);
        }
        previewStart = snappedStart;
        previewEnd = ds.initialEnd;
      } else {
        const rawEnd = calculateTimeFromY(Math.max(0, relativeY), ds.dayDate);
        let snappedEnd = snapToInterval(rawEnd);
        if (
          differenceInMinutes(snappedEnd, ds.initialStart) < MIN_BLOCK_DURATION
        ) {
          snappedEnd = addMinutes(ds.initialStart, MIN_BLOCK_DURATION);
        }
        const crossedMidnight =
          snappedEnd.getDate() !== ds.dayDate.getDate() ||
          snappedEnd.getMonth() !== ds.dayDate.getMonth() ||
          snappedEnd.getFullYear() !== ds.dayDate.getFullYear();
        if (crossedMidnight) {
          const dayBase = new Date(
            ds.dayDate.getFullYear(),
            ds.dayDate.getMonth(),
            ds.dayDate.getDate(),
            0,
            0,
            0,
            0
          );
          snappedEnd = addMinutes(dayBase, TIMELINE_END_MINUTE - 15);
          if (
            differenceInMinutes(snappedEnd, ds.initialStart) <
            MIN_BLOCK_DURATION
          ) {
            snappedEnd = addMinutes(ds.initialStart, MIN_BLOCK_DURATION);
          }
        }
        previewStart = ds.initialStart;
        previewEnd = snappedEnd;
      }

      setDragState({
        ...ds,
        dayDate: nextDayDate,
        currentTimelineEl: nextTimelineEl,
        previewStart,
        previewEnd,
      });
    };

    const handleEnd = () => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const changed =
        ds.previewStart.getTime() !== ds.initialStart.getTime() ||
        ds.previewEnd.getTime() !== ds.initialEnd.getTime();
      if (changed) {
        optionsRef.current.onCommit(
          ds.eventId,
          ds.previewStart,
          ds.previewEnd,
          ds.mode
        );
      }
      // Suppress the synthetic trailing click whenever a long-press or resize
      // drag engaged so lifting the finger doesn't unexpectedly open the sheet
      // (350ms covers iOS Safari's delayed synthetic click after touchend).
      setJustEndedDrag(true);
      setTimeout(() => setJustEndedDrag(false), 350);
      setDragState(null);
    };

    const handleCancel = () => {
      setDragState(null);
    };

    document.addEventListener("touchmove", handleMove, { passive: false });
    document.addEventListener("touchend", handleEnd);
    document.addEventListener("touchcancel", handleCancel);
    return () => {
      document.removeEventListener("touchmove", handleMove);
      document.removeEventListener("touchend", handleEnd);
      document.removeEventListener("touchcancel", handleCancel);
    };
  }, [isDragging, setDragState]);

  return {
    dragState,
    handleTouchStart,
    handleResizeTouchStart,
    handleTouchMove,
    handleTouchEnd,
    isDragging,
    justEndedDrag,
  };
}

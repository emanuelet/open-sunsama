import * as React from "react";
import { addMinutes, startOfDay } from "date-fns";
import { HOUR_HEIGHT, SNAP_INTERVAL } from "@/hooks/useCalendarDnd";

/** Hold duration before sweeping out a new block on empty calendar space. */
const LONG_PRESS_CREATE_MS = 300;
/** Movement before long-press fires cancels create so normal scrolling works. */
const SCROLL_ABORT_PX = 10;

export interface MobileCreateRange {
  day: Date;
  start: Date;
  end: Date;
}

interface PendingCreate {
  day: Date;
  column: HTMLElement;
  startX: number;
  startY: number;
  anchor: Date;
  timer: ReturnType<typeof setTimeout>;
}

function snapYToDay(column: HTMLElement, clientY: number, day: Date): Date {
  const y = clientY - column.getBoundingClientRect().top;
  const lastMinute = addMinutes(startOfDay(day), 1439);
  const minutes =
    Math.round(
      ((Math.max(0, Math.min(24 * HOUR_HEIGHT, y)) / HOUR_HEIGHT) * 60) /
        SNAP_INTERVAL
    ) * SNAP_INTERVAL;
  const snapped = addMinutes(startOfDay(day), minutes);
  return snapped > lastMinute ? lastMinute : snapped;
}

/**
 * Long-press and drag on empty space in a mobile calendar column to sweep out
 * a new time block/event range while keeping quick swipes free for scrolling.
 */
export function useMobileTouchCreate(
  onCreate: ((day: Date, start: Date, end: Date) => void) | undefined
) {
  const [range, setRangeRaw] = React.useState<MobileCreateRange | null>(null);
  const rangeRef = React.useRef<MobileCreateRange | null>(null);
  const setRange = React.useCallback((next: MobileCreateRange | null) => {
    rangeRef.current = next;
    setRangeRaw(next);
  }, []);

  const activeRef = React.useRef<{
    day: Date;
    column: HTMLElement;
    anchor: Date;
  } | null>(null);
  const pendingRef = React.useRef<PendingCreate | null>(null);
  const suppressClickRef = React.useRef(false);
  const onCreateRef = React.useRef(onCreate);
  onCreateRef.current = onCreate;

  const cancelPending = React.useCallback(() => {
    if (pendingRef.current) {
      clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
    }
  }, []);

  React.useEffect(() => cancelPending, [cancelPending]);

  const computeRange = React.useCallback(
    (column: HTMLElement, day: Date, anchor: Date, clientY: number): MobileCreateRange => {
      const lastMinute = addMinutes(startOfDay(day), 1439);
      const here = snapYToDay(column, clientY, day);
      const start = here < anchor ? here : anchor;
      let end = here < anchor ? anchor : here;
      if (end.getTime() - start.getTime() < SNAP_INTERVAL * 60_000) {
        end = new Date(
          Math.min(addMinutes(start, SNAP_INTERVAL).getTime(), lastMinute.getTime())
        );
      }
      return { day, start, end };
    },
    []
  );

  const isCreating = range !== null;
  React.useEffect(() => {
    if (!isCreating) return;

    const handleMove = (e: TouchEvent) => {
      const active = activeRef.current;
      if (!active) return;
      const touch = e.touches[0];
      if (!touch) return;
      e.preventDefault();
      setRange(computeRange(active.column, active.day, active.anchor, touch.clientY));
    };

    const handleEnd = () => {
      const finalRange = rangeRef.current;
      activeRef.current = null;
      setRange(null);
      if (finalRange) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 350);
        onCreateRef.current?.(finalRange.day, finalRange.start, finalRange.end);
      }
    };

    const handleCancel = () => {
      activeRef.current = null;
      setRange(null);
    };

    document.addEventListener("touchmove", handleMove, { passive: false });
    document.addEventListener("touchend", handleEnd);
    document.addEventListener("touchcancel", handleCancel);
    return () => {
      document.removeEventListener("touchmove", handleMove);
      document.removeEventListener("touchend", handleEnd);
      document.removeEventListener("touchcancel", handleCancel);
    };
  }, [computeRange, isCreating, setRange]);

  const handleTouchStart = React.useCallback(
    (e: React.TouchEvent<HTMLElement>, day: Date) => {
      if (!onCreateRef.current) return;
      const touch = e.touches[0];
      if (!touch) return;
      const target = e.target as HTMLElement;
      if (
        !e.currentTarget.contains(target) ||
        target.closest(
          "button, a, input, textarea, select, [role=button], [data-time-block], [data-external-event], [data-all-day-event], [data-projected-task]"
        )
      ) {
        return;
      }
      const column = e.currentTarget;
      const anchor = snapYToDay(column, touch.clientY, day);
      cancelPending();
      pendingRef.current = {
        day,
        column,
        startX: touch.clientX,
        startY: touch.clientY,
        anchor,
        timer: setTimeout(() => {
          const pending = pendingRef.current;
          if (!pending) return;
          pendingRef.current = null;
          activeRef.current = {
            day: pending.day,
            column: pending.column,
            anchor: pending.anchor,
          };
          try {
            navigator.vibrate?.(15);
          } catch {
            /* ignore */
          }
          const initialEnd = new Date(
            Math.min(
              addMinutes(pending.anchor, 30).getTime(),
              addMinutes(startOfDay(pending.day), 1439).getTime()
            )
          );
          setRange({
            day: pending.day,
            start: pending.anchor,
            end: initialEnd,
          });
        }, LONG_PRESS_CREATE_MS),
      };
    },
    [cancelPending, setRange]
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

  return {
    range,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    shouldIgnoreClick: () => suppressClickRef.current,
  };
}

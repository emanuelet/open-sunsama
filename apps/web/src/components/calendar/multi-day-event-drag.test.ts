import { describe, it, expect } from "vitest";
import { HOUR_HEIGHT } from "@/hooks/useCalendarDnd";
import { calculateScrolledMoveTopPx } from "./multi-day-event-drag";

describe("calculateScrolledMoveTopPx", () => {
  it("starts moving from the event's current time even when the timeline is scrolled", () => {
    // Timeline viewport starts at y=100, scrolled down 640px (10 hours), so the
    // column's getBoundingClientRect().top is 100 - 640 = -540.
    // Event starts at 10:00 AM (top = 10 * HOUR_HEIGHT = 640px).
    // User grabs 16px inside the event (clientY = 100 + 16 = 116).
    const initialStart = new Date(2026, 11, 4, 10, 0, 0);
    const originColumnTop = 100 - 10 * HOUR_HEIGHT;
    const startY = 116;

    // Zero movement must keep top at 10:00 AM (not jump to 0 / 12:00 AM)
    expect(
      calculateScrolledMoveTopPx({
        clientY: startY,
        activeColumnTop: originColumnTop,
        startY,
        originColumnTop,
        initialStart,
      })
    ).toBe(10 * HOUR_HEIGHT);

    // Dragging down 32px (30 minutes) moves top to 10:30 AM
    expect(
      calculateScrolledMoveTopPx({
        clientY: startY + HOUR_HEIGHT / 2,
        activeColumnTop: originColumnTop,
        startY,
        originColumnTop,
        initialStart,
      })
    ).toBe(10.5 * HOUR_HEIGHT);
  });

  it("accounts for mid-drag scroll via the live activeColumnTop", () => {
    const initialStart = new Date(2026, 11, 4, 9, 0, 0);
    const originColumnTop = -400;
    const startY = 190; // 14px inside 9:00 AM (9*64=576 -> 576 + (-400) = 176)

    // Viewport scrolls down another 128px (2 hours) while pointer stays at clientY=190
    const scrolledColumnTop = originColumnTop - 2 * HOUR_HEIGHT;
    expect(
      calculateScrolledMoveTopPx({
        clientY: startY,
        activeColumnTop: scrolledColumnTop,
        startY,
        originColumnTop,
        initialStart,
      })
    ).toBe(11 * HOUR_HEIGHT);
  });
});

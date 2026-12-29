import { describe, expect, it } from "vitest";
import { format } from "date-fns";
import { calendarEventTaskSeed } from "./calendar-event-task";

describe("calendarEventTaskSeed", () => {
  it("uses the UTC date portion for all-day events stored at UTC midnight", () => {
    expect(
      calendarEventTaskSeed({
        title: "Audition day",
        startTime: "2026-12-18T00:00:00.000Z",
        isAllDay: true,
      })
    ).toEqual({
      title: "Audition day",
      scheduledDate: "2026-12-18",
    });
  });

  it("uses the local date for timed events", () => {
    const localDate = new Date(2026, 11, 18, 15, 30, 0);
    expect(
      calendarEventTaskSeed({
        title: "Design review",
        startTime: localDate.toISOString(),
        isAllDay: false,
      })
    ).toEqual({
      title: "Design review",
      scheduledDate: format(localDate, "yyyy-MM-dd"),
    });
  });
});

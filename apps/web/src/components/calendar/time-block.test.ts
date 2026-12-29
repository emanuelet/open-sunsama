import { describe, expect, it } from "vitest";
import { blockTooltip, isTimeBlockCompleted } from "./time-block";

describe("blockTooltip", () => {
  it("shows the title, then the start and end time", () => {
    expect(
      blockTooltip(
        "Write report",
        new Date(2026, 9, 26, 9, 0),
        new Date(2026, 9, 26, 10, 30)
      )
    ).toBe("Write report\n9:00 AM – 10:30 AM");
  });

  it("uses PM for afternoon blocks", () => {
    expect(
      blockTooltip(
        "Chores",
        new Date(2026, 9, 26, 19, 0),
        new Date(2026, 9, 26, 19, 30)
      )
    ).toBe("Chores\n7:00 PM – 7:30 PM");
  });

  it("notes when the linked task is completed", () => {
    expect(
      blockTooltip(
        "Ship release",
        new Date(2026, 9, 26, 14, 0),
        new Date(2026, 9, 26, 15, 0),
        true
      )
    ).toBe("Ship release (completed)\n2:00 PM – 3:00 PM");
  });
});

describe("isTimeBlockCompleted", () => {
  it("returns true when a linked task has completedAt", () => {
    expect(
      isTimeBlockCompleted({
        taskId: "task-1",
        taskCompletedAt: new Date("2026-12-08T10:00:00Z"),
      })
    ).toBe(true);
  });

  it("returns false when a linked task is still incomplete", () => {
    expect(
      isTimeBlockCompleted({ taskId: "task-1", taskCompletedAt: null })
    ).toBe(false);
    expect(isTimeBlockCompleted({ taskId: "task-1" })).toBe(false);
  });

  it("returns false for standalone blocks without a taskId", () => {
    expect(isTimeBlockCompleted({ taskId: null, taskCompletedAt: null })).toBe(
      false
    );
    expect(
      isTimeBlockCompleted({
        taskId: null,
        taskCompletedAt: new Date("2026-12-08T10:00:00Z"),
      })
    ).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { filtersToSearchParams, transformTimeBlock } from "./time-blocks.js";

const baseRaw = {
  id: "block-1",
  userId: "user-1",
  taskId: "task-1",
  title: "Draft quarterly plan",
  description: null,
  date: "2026-12-08",
  startTime: "09:00",
  endTime: "10:00",
  durationMins: 60,
  color: "#3B82F6",
  position: 0,
  createdAt: "2026-12-08T08:00:00.000Z",
  updatedAt: "2026-12-08T08:00:00.000Z",
};

describe("transformTimeBlock", () => {
  it("populates taskCompletedAt from the joined task when completed", () => {
    const block = transformTimeBlock({
      ...baseRaw,
      task: { id: "task-1", completedAt: "2026-12-08T09:45:00.000Z" },
    });
    expect(block.taskCompletedAt).toEqual(new Date("2026-12-08T09:45:00.000Z"));
  });

  it("sets taskCompletedAt to null when the joined task is incomplete or absent", () => {
    expect(
      transformTimeBlock({ ...baseRaw, task: { id: "task-1", completedAt: null } }).taskCompletedAt
    ).toBeNull();
    expect(
      transformTimeBlock({ ...baseRaw, taskId: null, task: null }).taskCompletedAt
    ).toBeNull();
  });
});

describe("filtersToSearchParams", () => {
  it("maps startTimeFrom and startTimeTo to API from/to YYYY-MM-DD query params", () => {
    const params = filtersToSearchParams({
      startTimeFrom: new Date(2026, 11, 25, 0, 0, 0),
      startTimeTo: new Date(2026, 11, 26, 23, 59, 59),
    });
    expect(params).toMatchObject({
      from: "2026-12-25",
      to: "2026-12-26",
      limit: 500,
    });
  });

  it("preserves date-only YYYY-MM-DD strings without timezone shift", () => {
    const params = filtersToSearchParams({
      startTimeFrom: "2026-12-25",
      startTimeTo: "2026-12-26",
    });
    expect(params.from).toBe("2026-12-25");
    expect(params.to).toBe("2026-12-26");
  });
});

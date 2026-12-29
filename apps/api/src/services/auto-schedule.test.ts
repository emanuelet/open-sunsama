/**
 * Unit tests for auto-schedule: a task goes in the first real gap of the
 * user's day, around both time blocks and meetings.
 */
import { describe, it, expect } from 'vitest';
import { localDayWindow } from '../lib/calendar-day-window.js';
import { eventsToBusy, findAutoScheduleStart, type ScheduleEvent } from './auto-schedule.js';

const at = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours! * 60 + minutes!;
};
const busy = (start: string, end: string) => ({ start: at(start), end: at(end) });

const find = (options: Partial<Parameters<typeof findAutoScheduleStart>[0]> = {}) =>
  findAutoScheduleStart({
    blocks: [],
    meetings: [],
    durationMins: 60,
    workStart: at('09:00'),
    workEnd: at('18:00'),
    ...options,
  });

describe('findAutoScheduleStart', () => {
  it('starts an empty day at the start of work', () => {
    expect(find()).toBe(at('09:00'));
  });

  it('does not book over a meeting', () => {
    expect(find({ meetings: [busy('09:00', '10:00')] })).toBe(at('10:00'));
  });

  it('steps over time blocks and meetings together, in any order', () => {
    expect(
      find({
        blocks: [busy('11:30', '12:00'), busy('09:00', '10:00')],
        meetings: [busy('10:30', '11:30')],
      })
    ).toBe(at('12:00'));
  });

  it('uses a gap that fits exactly', () => {
    expect(find({ blocks: [busy('09:00', '10:00')], meetings: [busy('11:00', '12:00')] })).toBe(at('10:00'));
  });

  it('is not pulled back by a short meeting inside a longer one', () => {
    expect(find({ meetings: [busy('09:00', '12:00'), busy('09:30', '10:00')] })).toBe(at('12:00'));
  });

  it('rounds the current time up to the next 15 minutes', () => {
    expect(find({ earliestStart: at('13:07') })).toBe(at('13:15'));
    expect(find({ earliestStart: at('07:10') })).toBe(at('09:00'));
  });

  it('uses the first gap after work when working hours are full', () => {
    expect(find({ meetings: [busy('09:00', '18:00'), busy('18:30', '19:00')] })).toBe(at('19:00'));
    expect(find({ meetings: [busy('09:00', '18:00'), busy('21:00', '22:00')] })).toBe(at('18:00'));
  });

  it('still places the task after the last block when the day has no gap', () => {
    expect(find({ blocks: [busy('09:00', '17:30')], meetings: [busy('17:00', '24:00')] })).toBe(at('17:30'));
  });
});

describe('eventsToBusy', () => {
  const event = (start: string, end: string, extra: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
    startTime: new Date(start),
    endTime: new Date(end),
    isAllDay: false,
    status: 'confirmed',
    responseStatus: 'accepted',
    ...extra,
  });
  const newYork = localDayWindow('2030-01-15', '2030-01-15', 'America/New_York');

  it("converts meetings to the user's local time", () => {
    expect(eventsToBusy([event('2030-01-15T14:00:00Z', '2030-01-15T15:30:00Z')], newYork)).toEqual([
      busy('09:00', '10:30'),
    ]);
  });

  it('reads the clock correctly after a daylight-saving change', () => {
    const springForward = localDayWindow('2030-03-10', '2030-03-10', 'America/New_York');
    expect(eventsToBusy([event('2030-03-10T13:00:00Z', '2030-03-10T14:00:00Z')], springForward)).toEqual([
      busy('09:00', '10:00'),
    ]);
  });

  it('keeps only the part of a meeting that falls on the day', () => {
    expect(
      eventsToBusy(
        [event('2030-01-15T04:00:00Z', '2030-01-15T06:00:00Z'), event('2030-01-16T04:00:00Z', '2030-01-16T06:00:00Z')],
        newYork
      )
    ).toEqual([busy('00:00', '01:00'), busy('23:00', '24:00')]);
  });

  it('ignores all-day, declined, cancelled and other-day events', () => {
    const [start, end] = ['2030-01-15T14:00:00Z', '2030-01-15T15:00:00Z'] as const;
    expect(
      eventsToBusy(
        [
          event('2030-01-15T00:00:00Z', '2030-01-16T00:00:00Z', { isAllDay: true }),
          event(start, end, { responseStatus: 'declined' }),
          event(start, end, { status: 'cancelled' }),
          event('2030-01-16T14:00:00Z', '2030-01-16T15:00:00Z'),
        ],
        newYork
      )
    ).toEqual([]);
  });

  it('counts tentative and unanswered meetings', () => {
    const [start, end] = ['2030-01-15T14:00:00Z', '2030-01-15T15:00:00Z'] as const;
    expect(
      eventsToBusy(
        [event(start, end, { responseStatus: 'needsAction' }), event(start, end, { status: 'tentative' })],
        newYork
      )
    ).toHaveLength(2);
  });
});

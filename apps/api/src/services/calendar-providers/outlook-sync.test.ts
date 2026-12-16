/**
 * Unit tests for Outlook rolling calendarView/delta window tracking (issue #260).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { OutlookCalendarProvider } from "./outlook.js";
import {
  encodeOutlookSyncToken,
  parseOutlookSyncToken,
  isOutlookWindowCovered,
  formatUtcCompactDate,
  MAX_OUTLOOK_SYNC_TOKEN_LENGTH,
} from "./outlook-helpers.js";

describe("Outlook sync token window helpers", () => {
  it("encodes and parses a windowed deltaLink", () => {
    const url =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=abc";
    const token = encodeOutlookSyncToken(url, "20261127", "20270103");
    expect(token).toBe(`20261127:20270103|${url}`);
    expect(parseOutlookSyncToken(token!)).toEqual({
      windowStart: "20261127",
      windowEnd: "20270103",
      url,
    });
  });

  it("returns null for legacy bare URLs without window metadata", () => {
    const legacy =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=old";
    expect(parseOutlookSyncToken(legacy)).toBeNull();
    expect(parseOutlookSyncToken(undefined)).toBeNull();
  });

  it("returns null instead of exceeding varchar(500)", () => {
    const hugeUrl = `https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=${"x".repeat(MAX_OUTLOOK_SYNC_TOKEN_LENGTH)}`;
    expect(encodeOutlookSyncToken(hugeUrl, "20261127", "20270103")).toBeNull();
  });

  it("checks whether a stored window covers the requested [timeMin, timeMax] range", () => {
    const stored = { windowStart: "20261104", windowEnd: "20270304" };
    expect(
      isOutlookWindowCovered(
        stored,
        new Date("2026-11-27T00:00:00Z"),
        new Date("2027-01-03T23:59:59Z")
      )
    ).toBe(true);
    // Future horizon moved past stored windowEnd
    expect(
      isOutlookWindowCovered(
        stored,
        new Date("2027-02-26T00:00:00Z"),
        new Date("2027-03-05T23:59:59Z")
      )
    ).toBe(false);
    // Wider sync asks earlier than stored windowStart
    expect(
      isOutlookWindowCovered(
        stored,
        new Date("2026-11-01T00:00:00Z"),
        new Date("2027-01-03T23:59:59Z")
      )
    ).toBe(false);
  });
});

describe("OutlookCalendarProvider.listEvents sliding window", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("reuses a stored deltaLink when its window still covers the requested range and preserves original window bounds", async () => {
    const storedUrl =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=tok1";
    const nextUrl =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=tok2";
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ value: [], "@odata.deltaLink": nextUrl }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OutlookCalendarProvider();
    const storedToken = encodeOutlookSyncToken(
      storedUrl,
      "20261104",
      "20270304"
    )!;
    const result = await provider.listEvents("access-token", "cal-1", {
      syncToken: storedToken,
      timeMin: new Date("2026-11-27T00:00:00Z"),
      timeMax: new Date("2027-01-03T23:59:59Z"),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(storedUrl);
    expect(result.isFullSync).toBe(false);
    // Must keep the ORIGINAL 20261104:20270304 window, not pretend Graph expanded it.
    expect(result.nextSyncToken).toBe(`20261104:20270304|${nextUrl}`);
  });

  it("starts a fresh windowed delta when the requested timeMax moves past the stored window", async () => {
    const staleUrl =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=stale";
    const freshDelta =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=fresh";
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ value: [], "@odata.deltaLink": freshDelta }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OutlookCalendarProvider();
    const staleToken = encodeOutlookSyncToken(
      staleUrl,
      "20261127",
      "20270103"
    )!;
    const timeMin = new Date("2026-11-28T00:00:00Z");
    const timeMax = new Date("2027-01-04T23:59:59Z");
    const result = await provider.listEvents("access-token", "cal-1", {
      syncToken: staleToken,
      timeMin,
      timeMax,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]![0]);
    expect(calledUrl).toContain("/me/calendars/cal-1/calendarView/delta?");
    expect(calledUrl).toContain(
      `startDateTime=${encodeURIComponent(timeMin.toISOString())}`
    );
    expect(calledUrl).toContain(
      `endDateTime=${encodeURIComponent(timeMax.toISOString())}`
    );
    expect(result.isFullSync).toBe(true);
    expect(result.nextSyncToken).toBe(
      `${formatUtcCompactDate(timeMin)}:${formatUtcCompactDate(timeMax)}|${freshDelta}`
    );
  });

  it("upgrades legacy untagged Outlook delta links with a fresh windowed delta", async () => {
    const legacyUrl =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=legacy";
    const freshDelta =
      "https://graph.microsoft.com/v1.0/me/calendars/cal-1/calendarView/delta?$deltatoken=upgraded";
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ value: [], "@odata.deltaLink": freshDelta }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OutlookCalendarProvider();
    const timeMin = new Date("2026-11-27T00:00:00Z");
    const timeMax = new Date("2027-01-03T23:59:59Z");
    const result = await provider.listEvents("access-token", "cal-1", {
      syncToken: legacyUrl,
      timeMin,
      timeMax,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain("startDateTime=");
    expect(result.isFullSync).toBe(true);
    expect(result.nextSyncToken).toBe(`20261127:20270103|${freshDelta}`);
  });
});

describe("OutlookCalendarProvider.getAuthUrl", () => {
  const originalClientId = process.env.MICROSOFT_CLIENT_ID;

  afterEach(() => {
    if (originalClientId === undefined) {
      delete process.env.MICROSOFT_CLIENT_ID;
    } else {
      process.env.MICROSOFT_CLIENT_ID = originalClientId;
    }
  });

  it("requests User.Read alongside calendar and offline_access scopes so /v1.0/me succeeds in OAuth callback", () => {
    process.env.MICROSOFT_CLIENT_ID = "test-client-id";
    const provider = new OutlookCalendarProvider();
    const url = new URL(
      provider.getAuthUrl(
        "state-123",
        "https://api.opensunsama.com/calendar/oauth/outlook/callback"
      )
    );

    const scopes = (url.searchParams.get("scope") ?? "").split(" ");
    expect(scopes).toContain("User.Read");
    expect(scopes).toContain("Calendars.Read");
    expect(scopes).toContain("Calendars.ReadWrite");
    expect(scopes).toContain("offline_access");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.opensunsama.com/calendar/oauth/outlook/callback"
    );
  });
});

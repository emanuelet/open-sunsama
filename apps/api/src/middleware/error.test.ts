import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { ValidationError } from "@open-sunsama/utils";
import { errorHandler, isDatabaseError, toSafeErrorMessage } from "./error.js";

function createApp(thrower: () => never) {
  const app = new Hono();
  app.onError(errorHandler);
  app.get("/boom", () => {
    thrower();
  });
  return app;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isDatabaseError", () => {
  it("detects DrizzleQueryError by name, query field, or message prefix", () => {
    const named = new Error("insert failed");
    named.name = "DrizzleQueryError";
    expect(isDatabaseError(named)).toBe(true);

    const withQuery = Object.assign(new Error("db fail"), {
      query: 'insert into "calendars"',
    });
    expect(isDatabaseError(withQuery)).toBe(true);

    const prefixed = new Error(
      'Failed query: insert into "calendars" ("color") values ($1)\nparams: #800080FF'
    );
    expect(isDatabaseError(prefixed)).toBe(true);

    expect(isDatabaseError(new Error("Something else went wrong"))).toBe(false);
    expect(isDatabaseError(null)).toBe(false);
  });
});

describe("toSafeErrorMessage", () => {
  it("hides unexpected error messages when NODE_ENV is unset or production", () => {
    vi.stubEnv("NODE_ENV", "");
    expect(toSafeErrorMessage(new Error("secret detail"))).toBe(
      "Internal server error"
    );

    vi.stubEnv("NODE_ENV", "production");
    expect(toSafeErrorMessage(new Error("secret detail"))).toBe(
      "Internal server error"
    );
  });

  it("never leaks raw Drizzle SQL queries even in development or test mode", () => {
    vi.stubEnv("NODE_ENV", "development");
    const drizzleErr = new Error(
      'Failed query: insert into "calendars" ("id", "color") values (default, $1)\nparams: #800080FF'
    );
    expect(toSafeErrorMessage(drizzleErr)).toBe("Internal server error");

    vi.stubEnv("NODE_ENV", "test");
    expect(toSafeErrorMessage(drizzleErr)).toBe("Internal server error");
  });

  it("returns non-database error messages in development mode", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(toSafeErrorMessage(new Error("custom dev failure"))).toBe(
      "custom dev failure"
    );
  });
});

describe("errorHandler", () => {
  it("masks raw SQL errors in HTTP 500 responses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "development");

    const app = createApp(() => {
      throw new Error(
        'Failed query: insert into "calendars" ("id", "color") values (default, $1)\nparams: #800080FF'
      );
    });

    const res = await app.request("/boom");
    expect(res.status).toBe(500);
    const body = (await res.json()) as {
      success: boolean;
      error: { code: string; message: string };
    };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).toBe("Internal server error");
    expect(JSON.stringify(body)).not.toContain("Failed query");
    expect(JSON.stringify(body)).not.toContain("calendars");
  });

  it("masks unexpected errors when NODE_ENV is unset (e.g. default container env)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "");

    const app = createApp(() => {
      throw new Error("Unexpected internal stack detail");
    });

    const res = await app.request("/boom");
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toBe("Internal server error");
  });

  it("preserves structured AppError responses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");

    const app = createApp(() => {
      throw new ValidationError("Invalid CalDAV credentials", {
        credentials: ["Invalid password"],
      });
    });

    const res = await app.request("/boom");
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: {
        code: string;
        message: string;
        errors: Record<string, string[]>;
      };
    };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toBe("Invalid CalDAV credentials");
    expect(body.error.errors).toEqual({ credentials: ["Invalid password"] });
  });
});

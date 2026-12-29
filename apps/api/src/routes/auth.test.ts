import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Database from "@open-sunsama/database";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@open-sunsama/database", async (importOriginal) => ({
  ...(await importOriginal<typeof Database>()),
  getDb,
}));

import { errorHandler } from "../middleware/error.js";
import { authRouter } from "./auth.js";

const app = new Hono();
app.route("/auth", authRouter);
app.onError(errorHandler);

const register = () =>
  app.request("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "new-user@example.com",
      password: "Str0ng-Passw0rd!",
      name: "New User",
    }),
  });

/** A database where the email is already taken, so an open sign-up answers 409. */
const takenEmailDb = {
  select: () => ({
    from: () => ({ where: () => ({ limit: async () => [{ id: "user-1" }] }) }),
  }),
};

describe("POST /auth/register with DISABLE_SIGNUP", () => {
  beforeEach(() => {
    getDb.mockReset().mockReturnValue(takenEmailDb);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["true", "TRUE", "1"])("refuses sign-up when it is %s", async (v) => {
    vi.stubEnv("DISABLE_SIGNUP", v);
    const response = await register();
    expect(response.status).toBe(403);
    expect(getDb).not.toHaveBeenCalled();
  });

  it.each(["", "false", "0"])("allows sign-up when it is '%s'", async (v) => {
    vi.stubEnv("DISABLE_SIGNUP", v);
    const response = await register();
    expect(response.status).toBe(409);
    expect(getDb).toHaveBeenCalled();
  });
});

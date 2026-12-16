import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type * as CryptoNs from "node:crypto";
import { errorHandler } from "../middleware/error.js";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), timingSafeEqual: vi.fn() }));
vi.mock("@open-sunsama/database", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDb: mocks.getDb,
}));
// Pass through to the real implementation, but record that it was used.
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof CryptoNs>();
  mocks.timingSafeEqual.mockImplementation(actual.timingSafeEqual);
  return { ...actual, timingSafeEqual: mocks.timingSafeEqual };
});
import { releasesRouter } from "./releases.js";

const SECRET = "correct-release-secret";
const release = {
  version: "1.2.3",
  platform: "linux",
  downloadUrl: "https://example.com/app.dmg",
  fileSize: 10,
  fileName: "app.dmg",
};
const app = new Hono().route("/releases", releasesRouter).onError(errorHandler);

const post = (secret?: string) =>
  app.request("/releases", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(secret === undefined ? {} : { "X-Release-Secret": secret }),
    },
    body: JSON.stringify(release),
  });

function chain(rows: unknown[]) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit", "insert", "values"])
    q[m] = () => q;
  q.returning = async () => rows;
  q.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve([]).then(resolve);
  return q;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RELEASE_SECRET", SECRET);
  mocks.getDb.mockReturnValue(chain([{ id: "rel_1", ...release }]));
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /releases secret check", () => {
  it("accepts the right secret, comparing it with timingSafeEqual", async () => {
    const res = await post(SECRET);
    expect(res.status).toBe(201);
    expect(mocks.timingSafeEqual).toHaveBeenCalled();
  });

  it("rejects a wrong secret of the same length", async () => {
    const res = await post("X".repeat(SECRET.length));
    expect(res.status).toBe(401);
  });

  it("rejects a secret of a different length without throwing", async () => {
    for (const secret of ["x", SECRET + "extra", SECRET.slice(0, -1)]) {
      const res = await post(secret);
      expect(res.status).toBe(401);
    }
  });

  it("rejects a missing header, and any secret when none is configured", async () => {
    expect((await post()).status).toBe(401);
    vi.stubEnv("RELEASE_SECRET", "");
    expect((await post("")).status).toBe(401);
    expect((await post(SECRET)).status).toBe(401);
  });
});

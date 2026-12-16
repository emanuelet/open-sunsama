/**
 * Unit tests for normalizing CalDAV calendar colors to #RRGGBB.
 */
import { describe, it, expect } from "vitest";
import { normalizeCalDavColor } from "./icloud-helpers.js";

describe("normalizeCalDavColor", () => {
  it("drops the alpha from #RRGGBBAA", () => {
    expect(normalizeCalDavColor("#B14BC9FF")).toBe("#B14BC9");
  });

  it("passes #RRGGBB through, uppercased", () => {
    expect(normalizeCalDavColor("#3b82f6")).toBe("#3B82F6");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeCalDavColor(" #3B82F6 ")).toBe("#3B82F6");
  });

  it.each([undefined, null, 0xb14bc9])("returns null for %s", (value) => {
    expect(normalizeCalDavColor(value)).toBeNull();
  });

  it.each(["purple", "#FFF", "#12345", "#GGGGGG"])(
    "returns null for %s",
    (value) => {
      expect(normalizeCalDavColor(value)).toBeNull();
    }
  );
});

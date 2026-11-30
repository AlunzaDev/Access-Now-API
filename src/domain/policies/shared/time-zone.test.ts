import { describe, expect, it } from "vitest";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "./time-zone";

describe("time zone", () => {
  it("accepts IANA zones and rejects anything else", () => {
    expect(isValidTimeZone(DEFAULT_TIME_ZONE)).toBe(true);
    expect(isValidTimeZone("America/Tijuana")).toBe(true);
    expect(isValidTimeZone("America/Cancun")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(5)).toBe(false);
  });
});

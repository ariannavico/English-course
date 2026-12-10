import { describe, expect, it } from "vitest";
import { exercises } from "@/data";
import { EXERCISE_COUNT } from "@/services/contentCounts";

describe("content counts", () => {
  it("matches the exercises actually authored", () => {
    // The app shell uses this number instead of importing the archive, which
    // would put the whole of it into the first page load. If exercises are
    // added or removed, update EXERCISE_COUNT to match.
    expect(EXERCISE_COUNT).toBe(exercises.length);
  });
});

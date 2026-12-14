import { describe, expect, it } from "vitest";
import { dictationHint, onPhone, readyToJudge } from "../features/shadowing/dictation";

describe("repeating by dictation — knowing whose keyboard has a microphone", () => {
  it("counts her iPhone as a phone", () => {
    expect(onPhone({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)" })).toBe(true);
  });

  it("counts an iPad that calls itself a Mac", () => {
    expect(onPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", maxTouchPoints: 5 })).toBe(true);
  });

  it("leaves a real desktop out of it", () => {
    expect(onPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", maxTouchPoints: 0 })).toBe(false);
  });

  it("points her at the keyboard's own microphone on a phone", () => {
    const hint = dictationHint({ userAgent: "iPhone" });
    expect(hint).toContain("tastiera");
    expect(hint).toContain("🎤");
  });

  it("does not promise a microphone where the keyboard has none", () => {
    const hint = dictationHint({ userAgent: "Mozilla/5.0 (Macintosh)" });
    expect(hint).toContain("Scrivi");
  });

  it("judges nothing until something was said", () => {
    expect(readyToJudge("   ")).toBe(false);
    expect(readyToJudge("\n")).toBe(false);
    expect(readyToJudge(" I went to the park ")).toBe(true);
  });
});

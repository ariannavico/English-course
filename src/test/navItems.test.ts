import { describe, expect, it } from "vitest";
import { navItems } from "@/components/layout/navItems";

describe("navigation structure", () => {
  it("is the two surfaces, then the cross-section tools", () => {
    expect(navItems.map((i) => i.to)).toEqual([
      "/dashboard",
      "/explore",
      "/daily",
      "/review",
      "/shadow",
    ]);
  });

  it("groups the tools under one heading, below the surfaces", () => {
    const [dashboard, explore, review, shadow] = navItems;
    expect(dashboard.group).toBeUndefined();
    expect(explore.group).toBeUndefined();
    expect(review.group).toBe("Allenamento");
    // Only the first item of a group carries the heading.
    expect(shadow.group).toBeUndefined();
  });

  it("routes are unique and absolute", () => {
    const routes = navItems.map((i) => i.to);
    expect(new Set(routes).size, "duplicate route in nav").toBe(routes.length);
    for (const r of routes) expect(r.startsWith("/"), r).toBe(true);
  });

  it("labels are unique and non-empty", () => {
    const labels = navItems.map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const l of labels) expect(l.length).toBeGreaterThan(0);
  });
});

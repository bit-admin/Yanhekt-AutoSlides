import { describe, expect, it } from "vitest";
import { ALL_DOCS, DOC_SECTIONS, docBySlug, sectionOf } from "./index";

describe("docs catalogue", () => {
  it("gives every entry a unique, URL-safe slug", () => {
    const slugs = ALL_DOCS.map((d) => d.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/);
  });

  it("finds each entry and its section by slug", () => {
    for (const section of DOC_SECTIONS) {
      for (const entry of section.entries) {
        expect(docBySlug(entry.slug)).toBe(entry);
        expect(sectionOf(entry.slug)).toBe(section);
      }
    }
    expect(docBySlug("missing")).toBeUndefined();
  });

  it("fills both languages of every guide string", () => {
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        if ("en" in record || "zh" in record) {
          expect(typeof record.en === "string" && record.en.length > 0).toBe(true);
          expect(typeof record.zh === "string" && record.zh.length > 0).toBe(true);
          return;
        }
        Object.values(record).forEach(walk);
      }
    };
    walk(DOC_SECTIONS);
  });

  it("links guides only to https addresses or in-app paths", () => {
    for (const doc of ALL_DOCS) {
      if (doc.kind !== "guide") continue;
      for (const step of doc.steps) {
        for (const link of step.links ?? []) expect(link.href).toMatch(/^(https:\/\/|\/)/);
      }
    }
  });
});

import { describe, expect, it } from "vitest";
import { ABOUT_FIELDS, GROUP_NOTICE_TOKEN, defaultTexts, parseParts, parsePolicy } from "./site-text";

describe("policy text", () => {
  it("splits headings and paragraphs, with the section ids the pages had", () => {
    expect(parsePolicy(defaultTexts("terms").body).map(section => section.id)).toEqual(["booking-terms", "cancellation-policy", "refund-policy", "group-ticketing-terms", "liability"]);
    expect(parsePolicy("Intro\r\n\r\nMore\n## A\n\n\nOne\ntwo\n\n## B")).toEqual([
      { heading: null, paragraphs: ["Intro", "More"] }, { heading: "A", id: "a", paragraphs: ["One\ntwo"] }, { heading: "B", id: "b", paragraphs: [] }]);
    expect(parsePolicy("")).toEqual([]);
  });

  it("links only to this site's pages; everything else stays plain text", () => {
    expect(parseParts("See [Refunds](/refund-policy) or {email}.")).toEqual([
      { kind: "text", text: "See " }, { kind: "link", text: "Refunds", to: "/refund-policy" }, { kind: "text", text: " or " }, { kind: "email" }, { kind: "text", text: "." }]);
    for (const bad of ["[x](javascript:alert(1))", "[x](//evil.example)", "[x](/\\evil.example)", "[x](https://evil.example)", "<b>x</b>", "{password}"]) {
      expect(parseParts(bad)).toEqual([{ kind: "text", text: bad }]);
    }
  });

  it("keeps the group fare notice in the default Terms, and every page has text", () => {
    expect(defaultTexts("terms").body.split(GROUP_NOTICE_TOKEN)).toHaveLength(2);
    for (const slug of ["about", "terms", "privacy", "refund"] as const) expect(Object.values(defaultTexts(slug)).every(text => text.trim())).toBe(true);
    expect(Object.keys(defaultTexts("about"))).toEqual(ABOUT_FIELDS.map(field => field.key));
    expect(defaultTexts("about", true).tagline).toContain("Umrah");
    expect(Object.entries(defaultTexts("about")).some(([key, text]) => key !== "service_umrah" && text.includes("Umrah"))).toBe(false);
  });
});

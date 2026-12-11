import { describe, expect, it } from "vitest";
import { buildApplicationCalendar } from "./application-calendar";

const input = { applicationId: "app-1", title: "Data Engineer", company: "Example" };
const now = new Date("2026-12-11T18:00:00Z");

describe("application calendar", () => {
  it("exports the three saved dates as UTC events with stable IDs", () => {
    const tracker = {
      deadline_at: "2026-12-12T10:30:00-05:00",
      interview_at: "2026-12-13T17:00:00Z",
      next_action_at: "2026-12-14T08:00:00+01:00",
    };
    const calendar = buildApplicationCalendar({ ...input, tracker }, now)!;
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(calendar).toContain("DTSTART:20261212T153000Z");
    expect(calendar).toContain("DTSTART:20261213T170000Z");
    expect(calendar).toContain("DTSTART:20261214T070000Z");
    expect(calendar).toContain("UID:app-1-interview_at@applyai.local");
    expect(calendar).toContain("DTSTAMP:20261211T180000Z");
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(calendar.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("ignores missing, ambiguous local and invalid dates", () => {
    expect(buildApplicationCalendar(input, now)).toBeNull();
    expect(buildApplicationCalendar({ ...input, tracker: {
      deadline_at: "invalid", interview_at: "2026-12-13T17:00:00",
    } }, now)).toBeNull();
    const calendar = buildApplicationCalendar({ ...input, tracker: {
      deadline_at: "invalid", next_action_at: "2026-12-14T08:00:00Z",
    } }, now)!;
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it("escapes injected properties and folds long Unicode lines by UTF-8 bytes", () => {
    const calendar = buildApplicationCalendar({
      ...input, title: "Engineer, Lead;\\\r\nATTENDEE:unexpected" + "界".repeat(80),
      tracker: { interview_at: "2026-12-13T17:00:00Z" },
    }, now)!;
    expect(calendar).not.toContain("\r\nATTENDEE:");
    expect(calendar.replace(/\r\n /g, "")).toContain("Engineer\\, Lead\\;\\\\\\nATTENDEE:unexpected");
    for (const line of calendar.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });
});

type TrackerDates = {
  deadline_at?: string | null;
  interview_at?: string | null;
  next_action_at?: string | null;
};

type CalendarInput = {
  applicationId: string;
  title: string;
  company: string;
  tracker?: TrackerDates | null;
};

function calendarDate(value?: string | null): string | null {
  if (!value || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;").replace(/,/g, "\\,");
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

export function buildApplicationCalendar(input: CalendarInput, now = new Date()): string | null {
  const fields = [
    ["deadline_at", "Application deadline"],
    ["interview_at", "Interview"],
    ["next_action_at", "Next action"],
  ] as const;
  const stamp = calendarDate(now.toISOString())!;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ApplyAI//Application calendar//EN", "CALSCALE:GREGORIAN"];
  let count = 0;
  for (const [field, label] of fields) {
    const start = calendarDate(input.tracker?.[field]);
    if (!start) continue;
    count++;
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + encodeURIComponent(input.applicationId) + "-" + field + "@applyai.local",
      "DTSTAMP:" + stamp,
      "DTSTART:" + start,
      "SUMMARY:" + escapeText(label + ": " + input.title + " at " + input.company),
      "CLASS:PRIVATE",
      "END:VEVENT",
    );
  }
  if (!count) return null;
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function downloadApplicationCalendar(calendar: string): void {
  const url = URL.createObjectURL(new Blob([calendar], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "applyai-application.ics";
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Allow the browser to consume the object URL before releasing it.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

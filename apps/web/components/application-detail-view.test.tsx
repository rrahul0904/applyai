import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationDetailView } from "@/components/application-detail-view";
import { api } from "@/lib/api/client";

const { successMock, errorMock } = vi.hoisted(() => ({
  successMock: vi.fn(),
  errorMock: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: successMock,
    error: errorMock,
  },
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    applications: {
      detail: vi.fn(),
      updateStatus: vi.fn(),
      addNote: vi.fn(),
      deleteNote: vi.fn(),
      updateTracker: vi.fn(),
    },
    jobs: { detail: vi.fn() },
  },
}));

const application = {
  id: "application-1",
  job_id: "job-1",
  current_status: "APPLIED",
  created_at: "2026-07-20T00:00:00Z",
  updated_at: "2026-07-28T00:00:00Z",
  events: [
    {
      id: "event-1",
      from_status: null,
      to_status: "PREPARING",
      created_at: "2026-07-20T00:00:00Z",
    },
    {
      id: "event-2",
      from_status: "PREPARING",
      to_status: "APPLIED",
      created_at: "2026-07-21T00:00:00Z",
    },
  ],
  tracker: {
    deadline_at: null,
    interview_at: null,
    next_action_at: null,
    offer_minimum: null,
    offer_maximum: null,
    offer_currency: "USD",
    offer_notes: null,
    source_channel: null,
    priority: "MEDIUM",
    updated_at: null,
  },
  notes: [
    {
      id: "note-1",
      body: "Recruiter follow-up on Friday",
      created_at: "2026-07-22T00:00:00Z",
      updated_at: "2026-07-22T00:00:00Z",
    },
  ],
} as Awaited<ReturnType<typeof api.applications.detail>>;

const job = {
  id: "job-1",
  title: "Senior Data Engineer",
  company_name: "ApplyAI Labs",
  data_origin: "GREENHOUSE_PUBLIC_API",
  location: "Boston, MA",
  work_mode: "HYBRID",
  employment_type: "FULL_TIME",
  seniority: "SENIOR",
  minimum_compensation: 180000,
  maximum_compensation: 220000,
  compensation_provenance: "EMPLOYER_DISCLOSED",
  description: "Build reliable data products.",
  requirements: [],
  skills: [],
  saved: true,
  posted_at: "2026-07-20T00:00:00Z",
  last_seen_at: "2026-07-28T00:00:00Z",
  source_url: "https://example.com/jobs/job-1",
  status: "ACTIVE",
} as Awaited<ReturnType<typeof api.jobs.detail>>;

function renderApplicationDetail() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ApplicationDetailView applicationId="application-1" />
    </QueryClientProvider>,
  );
}

describe("ApplicationDetailView", () => {
  beforeEach(() => {
    vi.mocked(api.applications.detail).mockResolvedValue(application);
    vi.mocked(api.jobs.detail).mockResolvedValue(job);
    vi.mocked(api.applications.updateStatus).mockResolvedValue({
      ...application,
      current_status: "INTERVIEW",
    });
    vi.mocked(api.applications.addNote).mockResolvedValue({
      id: "note-2",
      body: "Send portfolio",
      created_at: "2026-07-28T00:00:00Z",
      updated_at: "2026-07-28T00:00:00Z",
    });
    vi.mocked(api.applications.deleteNote).mockResolvedValue(undefined);
    vi.mocked(api.applications.updateTracker).mockResolvedValue({
      ...application.tracker!,
      priority: "HIGH",
      source_channel: "Referral",
    });
  });

  it("enables calendar export only for saved dates", async () => {
    renderApplicationDetail();
    const button = await screen.findByRole("button", { name: "Export saved dates (.ics)" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("makes saved interview dates available for calendar export", async () => {
    vi.mocked(api.applications.detail).mockResolvedValue({
      ...application,
      tracker: { ...application.tracker!, interview_at: "2026-12-13T17:00:00Z" },
    });
    renderApplicationDetail();
    const button = await screen.findByRole("button", { name: "Export saved dates (.ics)" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders timeline and persisted notes", async () => {
    renderApplicationDetail();

    expect(await screen.findByRole("heading", { name: "Senior Data Engineer" })).toBeDefined();
    expect(screen.getByText("Preparing → Applied")).toBeDefined();
    expect(screen.getByText("Recruiter follow-up on Friday")).toBeDefined();
  });

  it("persists a status change", async () => {
    renderApplicationDetail();

    const status = await screen.findByLabelText("Application stage");
    fireEvent.change(status, { target: { value: "INTERVIEW" } });

    await waitFor(() => expect(api.applications.updateStatus).toHaveBeenCalledWith("application-1", "INTERVIEW"));
    expect(successMock).toHaveBeenCalledWith("Application status updated");
  });

  it("round-trips stored UTC tracker times through the browser local wall clock", async () => {
    const previousTz = process.env.TZ;
    process.env.TZ = "America/New_York";
    vi.mocked(api.applications.detail).mockResolvedValue({
      ...application,
      tracker: {
        ...application.tracker!,
        deadline_at: "2026-08-01T17:00:00Z",
      },
    });

    try {
      renderApplicationDetail();

      const deadline = await screen.findByLabelText("Application deadline") as HTMLInputElement;
      expect(deadline.value).toBe("2026-08-01T13:00");
      fireEvent.click(screen.getByRole("button", { name: "Save opportunity details" }));

      await waitFor(() =>
        expect(api.applications.updateTracker).toHaveBeenCalledWith(
          "application-1",
          expect.objectContaining({ deadline_at: "2026-08-01T17:00:00.000Z" }),
        ),
      );
    } finally {
      process.env.TZ = previousTz;
    }
  });

  it("persists structured opportunity tracking details", async () => {
    renderApplicationDetail();

    fireEvent.change(await screen.findByLabelText("Priority"), { target: { value: "HIGH" } });
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "Referral" } });
    fireEvent.click(screen.getByRole("button", { name: "Save opportunity details" }));

    await waitFor(() =>
      expect(api.applications.updateTracker).toHaveBeenCalledWith(
        "application-1",
        expect.objectContaining({ priority: "HIGH", source_channel: "Referral" }),
      ),
    );
    expect(successMock).toHaveBeenCalledWith("Opportunity details updated");
  });

  it("adds and deletes private notes through application mutations", async () => {
    renderApplicationDetail();

    const note = await screen.findByLabelText("Add a private note");
    fireEvent.change(note, { target: { value: "  Send portfolio  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));

    await waitFor(() => expect(api.applications.addNote).toHaveBeenCalledWith("application-1", "Send portfolio"));
    expect(successMock).toHaveBeenCalledWith("Note added");

    fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
    await waitFor(() => expect(api.applications.deleteNote).toHaveBeenCalledWith("application-1", "note-1"));
  });
});

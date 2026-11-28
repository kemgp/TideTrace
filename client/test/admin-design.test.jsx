import React from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "./router.jsx";
import App from "../src/App.jsx";
import { SESSION_KEY } from "../src/api/session.js";

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
function setup(path, history = [], role = "admin") {
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      access_token: "test-access",
      refresh_token: "test-refresh",
      expires_at: Date.now() / 1000 + 3600,
    }),
  );
  const fetcher = vi.fn(async (url) => {
    if (url === "/api/auth/me")
      return ok({ id: "admin-test", display_name: "Test Admin", role, email: "admin@example.test", status: "active" });
    if (url.startsWith("/api/moderation/history")) {
      const params = new URL(url, "http://localhost").searchParams;
      const states = {
        approved: ["approved"],
        revision: ["revision_requested"],
        rejected: ["rejected"],
        kept: ["visible", "kept"],
        removed: ["hidden", "removed", "resolved"],
        dismissed: ["dismissed"],
      };
      const filtered = params.has("outcome")
        ? history.filter((row) => states[params.get("outcome")].includes(row.to_state))
        : history;
      const offset = Number(params.get("offset"));
      return ok(filtered.slice(offset, offset + Number(params.get("limit"))));
    }
    return ok([]);
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return fetcher;
}
// jsdom does not implement the browser's native dialog methods.
const originalShow = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterAll(() => {
  if (originalShow) HTMLDialogElement.prototype.showModal = originalShow;
  else delete HTMLDialogElement.prototype.showModal;
  if (originalClose) HTMLDialogElement.prototype.close = originalClose;
  else delete HTMLDialogElement.prototype.close;
});

it("navigates between the admin content, settings, and analytics screens", async () => {
  setup("/admin/dashboard");
  await screen.findByText(/Welcome, Test Admin/);
  fireEvent.click(screen.getByRole("link", { name: "Content" }));
  await screen.findByRole("heading", { name: "Topics & lessons" });
  fireEvent.click(screen.getByRole("link", { name: "Trace Categories" }));
  await screen.findByLabelText("New category name");
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  fireEvent.click(screen.getByRole("button", { name: "Platform settings" }));
  await screen.findByRole("heading", { name: "Platform configuration" });
  fireEvent.click(screen.getByRole("link", { name: "Insights" }));
  await screen.findByRole("heading", { name: "Platform analytics" });
  expect(screen.queryByText(/Demo analytics/)).toBeNull();
});

it("loads the real moderator list without offering demo permission edits", async () => {
  const fetcher = setup("/admin/moderators");
  await screen.findByText("No accounts match these filters.");
  expect(screen.queryByText("Rica Lopez")).toBeNull();
  expect(screen.queryByText("Assign permissions")).toBeNull();
  expect(
    fetcher.mock.calls.some(([url]) => url.startsWith("/api/admin/users?") && url.includes("role=moderator")),
  ).toBe(true);
});

it("filters saved history by decision and keeps trace links", async () => {
  setup("/admin/review/history", [
    {
      id: "decision-1",
      action: "review_trace",
      trace_id: "trace-1",
      trace: { title: "Approved reef", author: { display_name: "Trace Author" } },
      to_state: "approved",
      actor: { display_name: "Reviewer" },
      created_at: "2026-09-27T00:00:00Z",
    },
    {
      id: "decision-2",
      action: "review_report",
      report: { trace: { title: "Dismissed report" } },
      to_state: "dismissed",
      created_at: "2026-09-27T00:00:00Z",
    },
  ]);
  await screen.findByText("Approved reef");
  expect(screen.getByText(/Reviewed by Reviewer/)).toBeTruthy();
  expect(screen.getByText("Trace by Trace Author")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Approved" }));
  expect(screen.queryByText("Dismissed report")).toBeNull();
  expect((await screen.findByRole("link", { name: "View trace" })).getAttribute("href")).toBe("/admin/review/trace-1");
  fireEvent.click(screen.getByRole("button", { name: "Dismissed" }));
  expect(await screen.findByText("Dismissed report")).toBeTruthy();
  expect(screen.queryByText("Approved reef")).toBeNull();
});

it("replaces nonfunctional moderation controls with enforced rules", async () => {
  setup("/admin/settings");
  await screen.findByRole("heading", { name: "Moderation rules" });
  expect(screen.queryByRole("button", { name: "Apply preview" })).toBeNull();
  expect(screen.getByRole("link", { name: "Review submissions" }).getAttribute("href")).toBe("/admin/review");
});

it.each(["/admin/settings", "/admin/analytics"])("keeps %s restricted to admins", async (path) => {
  setup(path, [], "user");
  await screen.findByText(/Kumusta/);
  expect(screen.queryByRole("heading", { name: "Platform configuration" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Platform analytics" })).toBeNull();
});

it("links system logs to moderator decision history", async () => {
  setup("/admin/settings?tab=logs");
  const link = await screen.findByRole("link", { name: "View moderation decisions" });
  expect(link.getAttribute("href")).toBe("/admin/review/history");
});

it("paginates matching history and disables Next on full final and empty pages", async () => {
  const approved = Array.from({ length: 12 }, (_, i) => ({
    id: `approved-${i}`,
    action: "review_trace",
    trace_id: `trace-${i}`,
    trace: { title: `Approved ${i}` },
    to_state: "approved",
    created_at: "2026-09-27T00:00:00Z",
  }));
  const fetcher = setup("/admin/review/history", [
    {
      id: "reject",
      action: "review_trace",
      trace: { title: "Rejected reef" },
      to_state: "rejected",
      created_at: "2026-09-27T00:00:00Z",
    },
    ...approved,
  ]);
  await screen.findByText("Rejected reef");
  fireEvent.click(screen.getByRole("button", { name: "Approved" }));
  await screen.findByText("Approved 0");
  expect(screen.getAllByRole("link", { name: "View trace" })).toHaveLength(6);
  expect(screen.queryByText("Approved 6")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("Approved 6");
  expect(screen.getByText("Approved 11")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "View trace" })).toHaveLength(6);
  expect(screen.queryByText("Approved 0")).toBeNull();
  expect(screen.getByRole("button", { name: "Next page" }).disabled).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => url.includes("limit=7&offset=6&outcome=approved"))).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  await screen.findByText("Approved 0");
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await screen.findByText("Approved 6");
  fireEvent.click(screen.getByRole("button", { name: "Rejected" }));
  await screen.findByText("Rejected reef");
  expect(screen.getByText("Page 1")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Next page" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Kept" }));
  await screen.findByText("No kept decisions on this page.");
  expect(screen.getByRole("button", { name: "Next page" }).disabled).toBe(true);
});

it("names the dark mode switch for screen readers", async () => {
  setup("/admin/profile");
  fireEvent.click(await screen.findByRole("button", { name: /App settings/ }));
  expect(screen.getByRole("checkbox", { name: "Dark mode" })).toBeTruthy();
});

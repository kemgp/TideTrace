import React from "react";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "./router.jsx";
import App from "../src/App.jsx";
import { SESSION_KEY } from "../src/api/session.js";

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
function setup(path, role = "moderator") {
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
      return ok({ id: "staff-id", display_name: "Test Reviewer", email: "staff@example.test", role, status: "active" });
    if (url.startsWith("/api/moderation/traces?"))
      return ok([
        {
          id: "reef",
          title: "Reef survey",
          status: "pending",
          category: { name: "Coral condition" },
          author: { display_name: "Ana" },
          location_name: "Coast",
          created_at: "2026-09-27T00:00:00Z",
        },
        {
          id: "grass",
          title: "Seagrass survey",
          status: "pending",
          category: { name: "Seagrass" },
          author: { display_name: "Ben" },
          location_name: "Pier",
          created_at: "2026-09-27T00:00:00Z",
        },
      ]);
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

it("filters the saved queue by category while preserving review links", async () => {
  setup("/moderator/review");
  await screen.findByText("Reef survey");
  fireEvent.click(screen.getByRole("button", { name: "Coral" }));
  expect(screen.getByRole("link", { name: "Reef survey" }).getAttribute("href")).toBe("/moderator/review/reef");
  expect(screen.queryByText("Seagrass survey")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Flagged/ }));
  expect(screen.getByText("No pending submissions on this page.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^All/ }));
  expect(screen.getByRole("link", { name: "Seagrass survey" })).toBeTruthy();
});

it("navigates to moderator analytics and requests saved data", async () => {
  setup("/moderator/dashboard");
  await screen.findByText(/Magandang umaga, Test Reviewer/);
  fireEvent.click(screen.getByRole("link", { name: "Analytics" }));
  await screen.findByRole("heading", { name: "Moderation analytics" });
  expect(screen.queryByText(/Demo analytics/)).toBeNull();
  expect(screen.getByRole("link", { name: "Analytics" }).getAttribute("aria-current")).toBe("page");
});

it("loads real comment reports without demo records", async () => {
  const fetcher = setup("/moderator/comments");
  await screen.findByText("No open comment reports on this page.");
  expect(screen.queryByText("Guest_204")).toBeNull();
  expect(screen.queryByLabelText("Report filters")).toBeNull();
  expect(screen.getByLabelText("Report status")).toBeTruthy();
  expect(fetcher.mock.calls.some(([url]) => url.includes("type=comment"))).toBe(true);
});

it("loads the saved report status selected from the dropdown", async () => {
  const fetcher = setup("/moderator/reports");
  await screen.findByText("No open reports on this page.");
  expect(screen.queryByLabelText("Report filters")).toBeNull();
  fireEvent.click(within(screen.getByLabelText("Report status")).getByRole("button", { name: /^Dismissed/ }));
  await screen.findByText("No dismissed reports on this page.");
  expect(fetcher.mock.calls.some(([url]) => url.includes("reports?status=dismissed"))).toBe(true);
  fireEvent.click(within(screen.getByLabelText("Report status")).getByRole("button", { name: /^Removed/ }));
  await screen.findByText("No resolved reports on this page.");
  expect(fetcher.mock.calls.some(([url]) => url.includes("reports?status=resolved"))).toBe(true);
});

it("prevents a member from opening moderator analytics", async () => {
  setup("/moderator/analytics", "user");
  await screen.findByText(/Kumusta/);
  expect(screen.queryByRole("heading", { name: "Moderation analytics" })).toBeNull();
});

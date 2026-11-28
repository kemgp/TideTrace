import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { matchesFileType } from "../src/routes/media.js";

const userId = "10000000-0000-4000-8000-000000000001";
const traceId = "20000000-0000-4000-8000-000000000001";
const categoryId = "30000000-0000-4000-8000-000000000001";
const mediaId = "40000000-0000-4000-8000-000000000001";
const draft = {
  title: "Coral survey",
  description: "Reef observations",
  category_id: categoryId,
  location_name: "Lawis",
};
const config = readConfig({
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
});
const energyConfig = readConfig({
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  ENERGY_ENABLED: "true",
});
const json = (data, status = 200) =>
  new Response(data === null ? null : JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function fixture({ role = "user", status = "active", handler = () => undefined, appConfig = config } = {}) {
  const calls = [];
  const state = { role, status };
  const app = createApp({
    config: appConfig,
    fetchImpl: async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const headers = new Headers(init.headers);
      let body = init.body;
      if (typeof body === "string") {
        try {
          body = JSON.parse(body);
        } catch {
          /* Non-JSON payload. */
        }
      }
      const call = { url, headers, method: init.method || "GET", body };
      calls.push(call);
      const custom = await handler(call);
      if (custom) return custom;
      if (url.pathname === "/auth/v1/user") {
        if (headers.get("authorization") === "Bearer expired") return json({ message: "Invalid JWT" }, 401);
        return json({ id: userId, email: "member@example.test" });
      }
      if (url.pathname === "/rest/v1/rpc/get_my_profile")
        return json([{ id: userId, display_name: "Member", role: state.role, status: state.status }]);
      return json({ message: "Unhandled test endpoint", code: "NOT_MOCKED" }, 500);
    },
  });
  return { app, calls, state };
}
const bearer = (req, token = "member-token") => req.set("Authorization", `Bearer ${token}`);
const businessCalls = (calls) =>
  calls.filter((call) => !["/auth/v1/user", "/rest/v1/rpc/get_my_profile"].includes(call.url.pathname));

for (const status of ["draft", "pending", "revision_requested", "rejected", "approved"]) {
  test(`author can delete a ${status} Trace and its stored photos`, async () => {
    let deleted = false;
    const paths = [`${userId}/${traceId}/attached.jpg`, `${userId}/${traceId}/detached.jpg`];
    const { app, calls } = fixture({
      handler: ({ url, body, method, headers }) => {
        if (url.pathname === "/rest/v1/rpc/delete_own_trace") {
          assert.deepEqual(body, { p_trace_id: traceId });
          assert.equal(headers.get("authorization"), "Bearer member-token");
          deleted = true;
          return json(paths.map((object_path) => ({ object_path })));
        }
        if (url.pathname === "/storage/v1/object/trace-media" && method === "DELETE") {
          assert.equal(deleted, true);
          assert.deepEqual(body.prefixes, paths);
          return json(paths.map((name) => ({ name })));
        }
        if (url.pathname === "/rest/v1/rpc/deleted_trace_media") return json([]);
      },
    });
    await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(204);
    assert.equal(businessCalls(calls).length, 3);
  });
}

test("deleting a Trace requires an active member and a valid UUID", async () => {
  const { app, calls, state } = fixture();
  await request(app).delete(`/api/traces/${traceId}`).expect(401);
  await bearer(request(app).delete("/api/traces/not-a-uuid")).expect(400);
  state.status = "suspended";
  await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(403);
  assert.equal(businessCalls(calls).length, 0);
});

for (const reason of ["non-author", "missing", "already-deleted"]) {
  test(`${reason} Trace deletion returns the same 404 without touching storage`, async () => {
    const { app, calls } = fixture({
      handler: ({ url }) =>
        url.pathname === "/rest/v1/rpc/delete_own_trace"
          ? json({ code: "PT404", message: "Record not found." }, 404)
          : undefined,
    });
    const response = await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(404);
    assert.equal(response.body.error.code, "NOT_FOUND");
    assert.equal(response.body.error.message, "Record not found.");
    assert.equal(businessCalls(calls).length, 1);
  });
}

test("a Trace without photos deletes without a storage request", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/delete_own_trace" ? json([]) : undefined),
  });
  await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(204);
  assert.equal(businessCalls(calls).length, 1);
});

test("storage failure stays retryable without repeating the soft delete", async () => {
  let fail = true;
  let removed = false;
  const paths = [{ object_path: `${userId}/${traceId}/photo.jpg` }];
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/rpc/delete_own_trace") return json(paths);
      if (url.pathname === "/rest/v1/rpc/deleted_trace_media") return json(removed ? [] : paths);
      if (url.pathname === "/storage/v1/object/trace-media") {
        if (fail) return json({ message: "Storage unavailable" }, 503);
        removed = true;
        return json([{ name: paths[0].object_path }]);
      }
    },
  });
  const failure = await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(502);
  assert.equal(failure.body.error.code, "TRACE_PHOTO_CLEANUP_FAILED");
  fail = false;
  await bearer(request(app).post(`/api/traces/${traceId}/photo-cleanup`)).expect(204);
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/delete_own_trace").length, 1);
});

test("sweeping pending photos removes leftovers for the caller's deleted Traces", async () => {
  let removed = false;
  const paths = [{ object_path: `${userId}/${traceId}/photo.jpg` }];
  const { app, calls } = fixture({
    handler: ({ url, body }) => {
      if (url.pathname === "/rest/v1/rpc/deleted_trace_media_pending") return json(removed ? [] : paths);
      if (url.pathname === "/storage/v1/object/trace-media") {
        removed = true;
        assert.deepEqual(body.prefixes, [paths[0].object_path]);
        return json([{ name: paths[0].object_path }]);
      }
    },
  });
  await request(app).post("/api/contributions/photo-cleanup").expect(401);
  await bearer(request(app).post("/api/contributions/photo-cleanup")).expect(204);
  assert.equal(calls.filter(({ url }) => url.pathname === "/storage/v1/object/trace-media").length, 1);
});

test("sweeping with nothing pending makes no storage call, and a failed removal is reported", async () => {
  const none = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/deleted_trace_media_pending" ? json([]) : undefined),
  });
  await bearer(request(none.app).post("/api/contributions/photo-cleanup")).expect(204);
  assert.equal(
    none.calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
  const paths = [{ object_path: `${userId}/${traceId}/photo.jpg` }];
  const stuck = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/rpc/deleted_trace_media_pending") return json(paths);
      if (url.pathname === "/storage/v1/object/trace-media") return json({ message: "Storage unavailable" }, 503);
    },
  });
  const response = await bearer(request(stuck.app).post("/api/contributions/photo-cleanup")).expect(502);
  assert.equal(response.body.error.code, "TRACE_PHOTO_CLEANUP_FAILED");
});

test("a silently skipped storage removal is not reported as success", async () => {
  const paths = [{ object_path: `${userId}/${traceId}/photo.jpg` }];
  const { app } = fixture({
    handler: ({ url }) => {
      if (["/rest/v1/rpc/delete_own_trace", "/rest/v1/rpc/deleted_trace_media"].includes(url.pathname))
        return json(paths);
      if (url.pathname === "/storage/v1/object/trace-media") return json([]);
    },
  });
  const response = await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(502);
  assert.equal(response.body.error.code, "TRACE_PHOTO_CLEANUP_FAILED");
});

test("photo cleanup is owner checked and UUID validated", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/deleted_trace_media"
        ? json({ code: "PT404", message: "Record not found." }, 404)
        : undefined,
  });
  await request(app).post(`/api/traces/${traceId}/photo-cleanup`).expect(401);
  await bearer(request(app).post("/api/traces/invalid/photo-cleanup")).expect(400);
  await bearer(request(app).post(`/api/traces/${traceId}/photo-cleanup`)).expect(404);
  assert.equal(businessCalls(calls).length, 1);
});

test("member contribution list, detail and reviews explicitly exclude deleted Traces", async () => {
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  await bearer(request(app).get("/api/contributions")).expect(200);
  await bearer(request(app).get(`/api/contributions/${traceId}`)).expect(404);
  await bearer(request(app).get(`/api/contributions/${traceId}/reviews`)).expect(404);
  for (const call of businessCalls(calls)) assert.equal(call.url.searchParams.get("deleted_at"), "is.null");
});

test("health works without credentials; data routes return actionable 503", async () => {
  const app = createApp({ config: readConfig({}) });
  const health = await request(app).get("/api/health").expect(200);
  assert.equal(health.body.data.configured, false);
  assert.equal((await request(app).get("/api/traces").expect(503)).body.error.code, "NOT_CONFIGURED");
});

test("config refuses privileged keys and insecure remote URLs", () => {
  assert.throws(
    () => readConfig({ SUPABASE_URL: config.url, SUPABASE_PUBLISHABLE_KEY: "sb_secret_secret" }),
    /publishable/,
  );
  const privileged = `e30.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.signature`;
  assert.throws(() => readConfig({ SUPABASE_URL: config.url, SUPABASE_PUBLISHABLE_KEY: privileged }), /publishable/);
  assert.throws(
    () => readConfig({ SUPABASE_URL: "http://remote.example", SUPABASE_PUBLISHABLE_KEY: config.key }),
    /HTTPS/,
  );
  assert.throws(() => readConfig({ PORT: "bad" }), /PORT/);
});

test("proxy configuration trusts only the immediate hop and defaults to direct connections", () => {
  for (const invalid of ["true", "-1", "1.5", "Infinity"]) {
    assert.throws(() => readConfig({ TRUST_PROXY_HOPS: invalid }), /TRUST_PROXY_HOPS/);
  }
  const direct = createApp({ config: readConfig({}) });
  assert.equal(direct.get("trust proxy"), false);
  const app = createApp({ config: readConfig({ TRUST_PROXY_HOPS: "1" }) });
  const trust = app.get("trust proxy fn");
  assert.equal(trust("127.0.0.1", 0), true);
  assert.equal(trust("203.0.113.1", 1), false);
});

test("signup forwards only supported account fields and never a role", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/auth/v1/signup" ? json({ id: userId, email: "member@example.test" }) : undefined,
  });
  const body = { display_name: "Member", email: "member@example.test", password: "long-password" };
  await request(app)
    .post("/api/auth/register")
    .send({ ...body, role: "admin" })
    .expect(400);
  assert.equal(calls.length, 0);
  const response = await request(app).post("/api/auth/register").send(body).expect(201);
  assert.equal(response.body.data.session, null);
  assert.deepEqual(calls[0].body.data, { display_name: "Member" });
});

test("login and refresh return real upstream session tokens", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/auth/v1/token"
        ? json({
            access_token: "access",
            refresh_token: "refresh",
            expires_in: 3600,
            user: { id: userId, email: "member@example.test", user_metadata: { private: true } },
          })
        : undefined,
  });
  const login = await request(app)
    .post("/api/auth/login")
    .send({ email: "member@example.test", password: "password" })
    .expect(200);
  assert.equal(login.body.data.session.access_token, "access");
  assert.equal(login.body.data.user.user_metadata, undefined);
  await request(app).post("/api/auth/refresh").send({ refresh_token: "refresh" }).expect(200);
  assert.deepEqual(
    calls.map(({ url }) => url.searchParams.get("grant_type")),
    ["password", "refresh_token"],
  );
});

test("unauthenticated, malformed and expired credentials cannot write", async () => {
  const { app, calls } = fixture();
  await request(app).post("/api/traces").send(draft).expect(401);
  await request(app).post("/api/traces").set("Authorization", "admin").send(draft).expect(401);
  await bearer(request(app).post("/api/traces"), "expired").send(draft).expect(401);
  assert.equal(businessCalls(calls).length, 0);
});

test("suspended users can inspect their profile but cannot write", async () => {
  const { app, calls } = fixture({ status: "suspended" });
  await bearer(request(app).get("/api/auth/me")).expect(200);
  const response = await bearer(request(app).post("/api/traces")).send(draft).expect(403);
  assert.equal(response.body.error.code, "ACCOUNT_SUSPENDED");
  assert.equal(businessCalls(calls).length, 0);
});

test("a verified Auth account without a profile gets an actionable error and cannot write", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_my_profile" ? json([]) : undefined),
  });
  const response = await bearer(request(app).get("/api/auth/me")).expect(403);
  assert.equal(response.body.error.code, "PROFILE_MISSING");
  assert.match(response.body.error.message, /login was verified/);
  await bearer(request(app).post("/api/traces")).send(draft).expect(403);
  assert.equal(
    calls.some(({ url }) => url.pathname === "/rest/v1/rpc/save_trace_draft"),
    false,
  );
  assert.equal(
    calls
      .filter(({ url }) => url.pathname === "/rest/v1/rpc/get_my_profile")
      .every(({ headers }) => headers.get("authorization") === "Bearer member-token"),
    true,
  );
});

test("member and moderator tokens cannot perform admin operations", async () => {
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ role });
    await bearer(request(app).patch(`/api/admin/users/${userId}`))
      .send({ role: "admin", status: "active", reason: "Escalate" })
      .expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
});

test("role changes take effect on the next request", async () => {
  const { app, calls, state } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_list_profiles" ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/admin/users")).expect(200);
  state.role = "user";
  await bearer(request(app).get("/api/admin/users")).expect(403);
  assert.equal(businessCalls(calls).length, 1);
});

test("public feeds filter approved, visible content even for staff callers", async () => {
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  await bearer(request(app).get("/api/traces?limit=5&offset=10&category_id=" + categoryId)).expect(200);
  const query = calls[0].url.searchParams;
  assert.equal(query.get("status"), "eq.approved");
  assert.equal(query.get("is_hidden"), "eq.false");
  assert.equal(query.get("deleted_at"), "is.null");
  assert.equal(query.get("category_id"), `eq.${categoryId}`);
  assert.equal(query.get("limit"), "5");
  assert.equal(query.get("offset"), "10");
});

test("pagination and unknown filters are validated", async () => {
  const { app, calls } = fixture();
  await request(app).get("/api/traces?limit=1000").expect(400);
  await request(app).get("/api/traces?status=pending").expect(400);
  assert.equal(calls.length, 0);
});

test("contributions and notifications explicitly filter the authenticated owner", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (["/rest/v1/traces", "/rest/v1/notifications"].includes(url.pathname) ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/contributions")).expect(200);
  await bearer(request(app).get("/api/notifications")).expect(200);
  const dataCalls = businessCalls(calls);
  assert.equal(dataCalls[0].url.searchParams.get("author_id"), `eq.${userId}`);
  assert.equal(dataCalls[1].url.searchParams.get("recipient_id"), `eq.${userId}`);
});

test("contributions leave removed Traces out except in the removed view", async () => {
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  await bearer(request(app).get("/api/contributions")).expect(200);
  await bearer(request(app).get("/api/contributions?status=approved")).expect(200);
  await bearer(request(app).get("/api/contributions?status=removed")).expect(200);
  const [all, approved, removed] = businessCalls(calls);
  assert.equal(all.url.searchParams.get("is_hidden"), "eq.false");
  assert.equal(approved.url.searchParams.get("is_hidden"), "eq.false");
  assert.equal(approved.url.searchParams.get("status"), "eq.approved");
  assert.equal(removed.url.searchParams.get("is_hidden"), "eq.true");
  assert.equal(removed.url.searchParams.get("status"), null);
});

test("category reads request only active categories in name order", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/categories" ? json([{ id: categoryId, name: "Coral", is_active: true }]) : undefined,
  });
  const response = await request(app).get("/api/categories").expect(200);
  assert.equal(response.body.data[0].name, "Coral");
  assert.equal(calls[0].url.searchParams.get("is_active"), "eq.true");
  assert.equal(calls[0].url.searchParams.get("order"), "name.asc");
});

test("public details apply visibility filters even with a staff token", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined),
  });
  await bearer(request(app).get(`/api/traces/${traceId}`), "admin-token").expect(404);
  const query = calls[0].url.searchParams;
  assert.equal(query.get("id"), `eq.${traceId}`);
  assert.equal(query.get("status"), "eq.approved");
  assert.equal(query.get("is_hidden"), "eq.false");
  assert.equal(query.get("deleted_at"), "is.null");
});

test("private detail checks both record ID and authenticated owner and rejects owner overrides", async () => {
  const otherId = "10000000-0000-4000-8000-000000000002";
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname !== "/rest/v1/traces") return undefined;
      // The requested record belongs to another user, so the owner filter excludes it.
      return json(url.searchParams.get("author_id") === `eq.${otherId}` ? [{ id: traceId, author_id: otherId }] : []);
    },
  });
  await request(app).get(`/api/contributions/${traceId}`).expect(401);
  await bearer(request(app).get(`/api/contributions/${traceId}`)).expect(404);
  const query = businessCalls(calls)[0].url.searchParams;
  assert.equal(query.get("id"), `eq.${traceId}`);
  assert.equal(query.get("author_id"), `eq.${userId}`);
  await bearer(request(app).get(`/api/contributions?author_id=${otherId}`)).expect(400);
  assert.equal(businessCalls(calls).length, 1);
});

test("draft writes use guarded RPC and never accept supplied author/status", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/save_trace_draft" ? json({ id: traceId, version: 1, status: "draft" }) : undefined,
  });
  await bearer(request(app).post("/api/traces"))
    .send({ ...draft, author_id: userId, status: "approved" })
    .expect(400);
  await bearer(request(app).post("/api/traces"))
    .send({ ...draft, latitude: 10 })
    .expect(400);
  const response = await bearer(request(app).post("/api/traces")).send(draft).expect(201);
  assert.equal(response.body.data.status, "draft");
  const [call] = businessCalls(calls);
  assert.equal(call.body.p_id, null);
  assert.equal(call.body.p_version, null);
  assert.equal(call.body.p_latitude, null);
  assert.equal(call.headers.get("authorization"), "Bearer member-token");
});

test("edit, submit and moderation reject stale versions with 409", async () => {
  const { app } = fixture({
    role: "moderator",
    handler: ({ url }) =>
      /\/(save_trace_draft|submit_trace|moderate_trace)$/.test(url.pathname)
        ? json({ code: "40001", message: "Stale submission version" }, 400)
        : undefined,
  });
  await bearer(request(app).put(`/api/traces/${traceId}`))
    .send({ ...draft, version: 1 })
    .expect(409);
  await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({ version: 1 })
    .expect(409);
  const response = await bearer(request(app).post(`/api/moderation/traces/${traceId}/decision`))
    .send({ version: 1, decision: "approved" })
    .expect(409);
  assert.equal(response.body.error.code, "STALE_VERSION");
});

test("moderation requires staff and feedback for rejection", async () => {
  const member = fixture();
  await bearer(request(member.app).post(`/api/moderation/traces/${traceId}/decision`))
    .send({ version: 1, decision: "approved" })
    .expect(403);
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/moderate_trace" ? json({ id: traceId, status: "revision_requested" }) : undefined,
  });
  await bearer(request(app).post(`/api/moderation/traces/${traceId}/decision`))
    .send({ version: 1, decision: "rejected" })
    .expect(400);
  await bearer(request(app).post(`/api/moderation/traces/${traceId}/decision`))
    .send({ version: 2, decision: "revision_requested", reason: "Please add location details" })
    .expect(200);
  assert.equal(businessCalls(calls)[0].body.p_version, 2);
});

test("database ownership and last-admin rejections propagate safely", async () => {
  const { app } = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname.endsWith("/admin_update_account"))
        return json({ code: "P0001", message: "Cannot remove the last active admin" }, 400);
      if (url.pathname.endsWith("/submit_trace"))
        return json({ code: "42501", message: "Submission is not eligible" }, 403);
    },
  });
  await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({ version: 1 })
    .expect(403);
  const response = await bearer(request(app).patch(`/api/admin/users/${userId}`))
    .send({ role: "user", status: "active", reason: "Demote", updated_at: "2026-10-01T00:00:00Z" })
    .expect(400);
  assert.match(response.body.error.message, /last active admin/);
});

test("reports require exactly one target; authors are database assigned", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/reports" ? json([{ id: mediaId }], 201) : undefined),
  });
  await bearer(request(app).post("/api/reports"))
    .send({ trace_id: traceId, comment_id: mediaId, reason: "Spam" })
    .expect(400);
  await bearer(request(app).post("/api/reports")).send({ reason: "Spam" }).expect(400);
  await bearer(request(app).post("/api/reports")).send({ trace_id: traceId, reason: "Spam" }).expect(201);
  assert.deepEqual(businessCalls(calls)[0].body, { trace_id: traceId, reason: "Spam" });
});

test("notification unread count is authenticated, owner scoped, and counts only unread rows", async () => {
  const { app, calls } = fixture({
    handler: ({ url, method }) => {
      if (url.pathname === "/rest/v1/notifications" && method === "HEAD") {
        return new Response(null, { status: 200, headers: { "content-range": "0-0/37" } });
      }
    },
  });
  await request(app).get("/api/notifications/unread-count").expect(401);
  const response = await bearer(request(app).get("/api/notifications/unread-count")).expect(200);
  assert.deepEqual(response.body.data, { count: 37 });
  const call = calls.find(({ url }) => url.pathname === "/rest/v1/notifications");
  assert.equal(call.url.searchParams.get("recipient_id"), `eq.${userId}`);
  assert.equal(call.url.searchParams.get("read_at"), "is.null");
  assert.equal(call.headers.get("prefer"), "count=exact");
});

test("notification updates call owner-scoped RPC, including explicit mark-all", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname.endsWith("/mark_notifications_read") ? json(null, 204) : undefined),
  });
  await bearer(request(app).post("/api/notifications/read")).send({}).expect(400);
  await bearer(request(app).post("/api/notifications/read")).send({ ids: null }).expect(204);
  assert.deepEqual(businessCalls(calls)[0].body, { p_ids: null });
});

test("uploads enforce file signatures, draft ownership and generated paths", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces")
        return json([{ id: traceId, author_id: userId, status: "draft", is_hidden: false, deleted_at: null }]);
      if (url.pathname.startsWith("/storage/v1/object/trace-media/")) return json({ Key: "uploaded" });
      if (url.pathname.endsWith("/attach_trace_media")) return json({ id: mediaId });
    },
  });
  await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "text/html")
    .send("<script>bad</script>")
    .expect(415);
  await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "image/png")
    .send(Buffer.from("not really an image"))
    .expect(400);
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "image/png")
    .send(image)
    .expect(201);
  const upload = calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/"));
  assert.match(upload.url.pathname, new RegExp(`/trace-media/${userId}/${traceId}/[0-9a-f-]+\\.png$`));
  assert.equal(upload.headers.get("x-upsert"), "false");
  assert.equal(upload.headers.get("authorization"), "Bearer member-token");
  // Paths are never reused, so browsers may keep the file for a year.
  assert.equal(upload.headers.get("cache-control"), "max-age=31536000");
  // Videos are not compressed, so Trace uploads stop at 8 MB.
  const video = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from("ftyp"), Buffer.alloc(8 * 1024 * 1024)]);
  await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "video/mp4")
    .send(video)
    .expect(413);
});

test("submitted evidence cannot be overwritten and attachment retry cannot use another owner", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/traces" ? json([{ id: traceId, author_id: userId, status: "pending" }]) : undefined,
  });
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "image/png")
    .send(image)
    .expect(403);
  await bearer(request(app).post(`/api/traces/${traceId}/media/attach`))
    .send({ object_path: `${mediaId}/${traceId}/${mediaId}.png` })
    .expect(400);
  assert.equal(
    calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
});

const mediaRow = (trace) => ({
  object_path: `${userId}/${traceId}/file.png`,
  mime_type: "image/png",
  trace: { status: "approved", is_hidden: false, deleted_at: null, ...trace },
});

test("public Trace photos get one signed link that is reused for an hour", async () => {
  let signed = 0;
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/trace_media") return json([mediaRow()]);
      if (url.pathname.startsWith("/storage/v1/object/sign/")) {
        signed += 1;
        return json({ signedURL: `/object/sign/trace-media/file.png?token=signed-${signed}` });
      }
    },
  });
  const first = await bearer(request(app).get(`/api/media/${mediaId}/url`)).expect(200);
  const second = await request(app).get(`/api/media/${mediaId}/url`).expect(200);
  assert.equal(first.body.data.url, second.body.data.url);
  assert.match(first.body.data.url, /token=signed-1$/);
  assert.equal(signed, 1);
  assert.equal(calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/sign/")).body.expiresIn, 3600);
  assert.ok(second.body.data.expires_in > 15 * 60 && second.body.data.expires_in <= 3600);
  // The access check still runs on every request; only the link is reused.
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/trace_media").length, 2);
});

test("cards ask for the thumbnail and the Trace page for the display copy, falling back to the original", async () => {
  const base = `${userId}/${traceId}/file`;
  for (const [row, size, expected] of [
    [{ thumb_path: `${base}.thumb.webp`, display_path: `${base}.display.webp` }, "thumb", `${base}.thumb.webp`],
    [{ thumb_path: null, display_path: `${base}.display.webp` }, "thumb", `${base}.display.webp`],
    [{ thumb_path: null, display_path: null }, "thumb", `${base}.png`],
    [{ thumb_path: `${base}.thumb.webp`, display_path: `${base}.display.webp` }, "display", `${base}.display.webp`],
    [{ thumb_path: `${base}.thumb.webp`, display_path: null }, "display", `${base}.png`],
    [{ thumb_path: `${base}.thumb.webp`, display_path: `${base}.display.webp` }, undefined, `${base}.display.webp`],
    [{ thumb_path: `${base}.thumb.webp`, display_path: null }, undefined, `${base}.png`],
  ]) {
    const { app, calls } = fixture({
      handler: ({ url }) => {
        if (url.pathname === "/rest/v1/trace_media") return json([{ ...mediaRow(), ...row }]);
        if (url.pathname.startsWith("/storage/v1/object/sign/"))
          return json({ signedURL: `/object/sign${url.pathname.slice("/storage/v1/object/sign".length)}?token=t` });
      },
    });
    await request(app)
      .get(`/api/media/${mediaId}/url${size ? `?size=${size}` : ""}`)
      .expect(200);
    assert.equal(
      calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/sign/")).url.pathname,
      `/storage/v1/object/sign/trace-media/${expected}`,
    );
  }
  const { app } = fixture();
  await request(app).get(`/api/media/${mediaId}/url?size=huge`).expect(400);
});

test("restricted copies are sent through the API as WebP", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/trace_media")
        return json([{ ...mediaRow({ status: "draft" }), thumb_path: `${userId}/${traceId}/file.thumb.webp` }]);
      if (url.pathname.startsWith("/storage/v1/object/trace-media/"))
        return new Response(Buffer.from("RIFF0000WEBP"), { status: 200 });
    },
  });
  const response = await bearer(request(app).get(`/api/media/${mediaId}/file?size=thumb`)).expect(200);
  assert.equal(response.headers["content-type"], "image/webp");
  assert.equal(
    calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/trace-media/")).url.pathname,
    `/storage/v1/object/trace-media/${userId}/${traceId}/file.thumb.webp`,
  );
});

test("a thumbnail is stored beside its photo and attached by the database, which checks the author", async () => {
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(8)]);
  let duplicate = false;
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/trace_media") return json([{ object_path: `${userId}/${traceId}/photo.jpg` }]);
      if (url.pathname.startsWith("/storage/v1/object/trace-media/"))
        return duplicate
          ? json({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }, 400)
          : json({ Key: "uploaded" });
      if (url.pathname === "/rest/v1/rpc/set_trace_media_thumb")
        return json({ id: mediaId, thumb_path: `${userId}/${traceId}/photo.thumb.webp` });
    },
  });
  await bearer(request(app).post(`/api/media/${mediaId}/thumb`))
    .set("Content-Type", "image/png")
    .send(webp)
    .expect(415);
  await bearer(request(app).post(`/api/media/${mediaId}/thumb`))
    .set("Content-Type", "image/webp")
    .send(Buffer.from("not a webp image"))
    .expect(400);
  await bearer(request(app).post(`/api/media/${mediaId}/thumb`))
    .set("Content-Type", "image/webp")
    .send(Buffer.concat([webp, Buffer.alloc(512 * 1024)]))
    .expect(413);
  await request(app).post(`/api/media/${mediaId}/thumb`).set("Content-Type", "image/webp").send(webp).expect(401);
  const saved = await bearer(request(app).post(`/api/media/${mediaId}/thumb`))
    .set("Content-Type", "image/webp")
    .send(webp)
    .expect(201);
  assert.equal(saved.body.data.thumb_path, `${userId}/${traceId}/photo.thumb.webp`);
  const upload = calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/trace-media/"));
  assert.equal(upload.url.pathname, `/storage/v1/object/trace-media/${userId}/${traceId}/photo.thumb.webp`);
  assert.equal(upload.headers.get("x-upsert"), "false");
  assert.deepEqual(calls.find(({ url }) => url.pathname === "/rest/v1/rpc/set_trace_media_thumb").body, {
    p_media_id: mediaId,
    p_thumb_path: `${userId}/${traceId}/photo.thumb.webp`,
  });
  duplicate = true;
  await bearer(request(app).post(`/api/media/${mediaId}/thumb`))
    .set("Content-Type", "image/webp")
    .send(webp)
    .expect(201);
});

for (const [label, trace] of [
  ["pending", { status: "pending" }],
  ["draft", { status: "draft" }],
  ["hidden", { is_hidden: true }],
  ["revision", { status: "revision_requested" }],
]) {
  test(`${label} Trace photos never get a shareable link`, async () => {
    const { app, calls } = fixture({
      handler: ({ url }) => (url.pathname === "/rest/v1/trace_media" ? json([mediaRow(trace)]) : undefined),
    });
    const response = await bearer(request(app).get(`/api/media/${mediaId}/url`)).expect(200);
    assert.deepEqual(response.body.data, { url: null, private: true });
    assert.equal(
      calls.some(({ url }) => url.pathname.startsWith("/storage/")),
      false,
    );
  });
}

test("restricted photos are sent through the API under the caller's permissions, never cached", async () => {
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/trace_media") return json([mediaRow({ status: "pending" })]);
      if (url.pathname === `/storage/v1/object/trace-media/${userId}/${traceId}/file.png`)
        return new Response(bytes, { status: 200, headers: { "Content-Type": "image/png" } });
    },
  });
  const response = await bearer(request(app).get(`/api/media/${mediaId}/file`))
    .buffer(true)
    .parse((res, done) => {
      const parts = [];
      res.on("data", (part) => parts.push(part));
      res.on("end", () => done(null, Buffer.concat(parts)));
    })
    .expect(200);
  assert.equal(response.headers["content-type"], "image/png");
  assert.equal(response.headers["cache-control"], "private, no-store");
  assert.deepEqual(response.body, bytes);
  const download = calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/trace-media/"));
  assert.equal(download.headers.get("authorization"), "Bearer member-token");
  const hidden = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/trace_media" ? json([]) : undefined) });
  await bearer(request(hidden.app).get(`/api/media/${mediaId}/file`)).expect(404);
  assert.equal(
    hidden.calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
});

test("auth tokens are isolated between requests", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/categories" ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/categories"), "alice").expect(200);
  await bearer(request(app).get("/api/categories"), "bob").expect(200);
  await request(app).get("/api/categories").expect(200);
  assert.deepEqual(
    calls.map(({ headers }) => headers.get("authorization")),
    ["Bearer alice", "Bearer bob", `Bearer ${config.key}`],
  );
});

test("CORS, malformed JSON, large bodies and unknown routes return JSON errors", async () => {
  const { app } = fixture();
  await request(app).get("/api/health").set("Origin", "https://untrusted.example").expect(403);
  const options = await request(app).options("/api/traces").set("Origin", "http://localhost:5173").expect(204);
  assert.equal(options.headers["access-control-allow-origin"], "http://localhost:5173");
  await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{").expect(400);
  await request(app)
    .post("/api/auth/login")
    .send({ password: "a".repeat(300000) })
    .expect(413);
  const missing = await request(app).get("/api/missing").expect(404);
  assert.equal(missing.body.error.code, "NOT_FOUND");
  assert.equal(missing.headers["cache-control"], "no-store");
});

test("upstream failures do not leak internal error details", async () => {
  const { app } = fixture({ handler: () => json({ message: "private database details", details: "secret" }, 500) });
  const response = await request(app).get("/api/categories").expect(502);
  assert.doesNotMatch(JSON.stringify(response.body), /private database|secret/);
  assert.ok(response.body.error.request_id);
});

test("authentication endpoints are rate limited", async () => {
  const { app } = fixture();
  for (let i = 0; i < 30; i++) await request(app).post("/api/auth/login").send({}).expect(400);
  const response = await request(app).post("/api/auth/login").send({}).expect(429);
  assert.equal(response.body.error.code, "RATE_LIMITED");
});

test("routine session checks do not consume the login budget and remain rate limited", async () => {
  const { app } = fixture();
  for (let i = 0; i < 120; i++) await bearer(request(app).get("/api/auth/me")).expect(200);
  await bearer(request(app).get("/api/auth/me")).expect(429);
  await request(app).post("/api/auth/login").send({}).expect(400);
});

test("revoked refresh tokens return a session-expired error without exposing tokens", async () => {
  for (const error_code of [
    "refresh_token_not_found",
    "refresh_token_already_used",
    "session_not_found",
    "session_expired",
  ]) {
    const { app } = fixture({ handler: () => json({ code: 400, error_code, msg: "private-refresh-token" }, 400) });
    const response = await request(app)
      .post("/api/auth/refresh")
      .send({ refresh_token: "private-refresh-token" })
      .expect(401);
    assert.equal(response.body.error.code, "SESSION_EXPIRED");
    assert.doesNotMatch(JSON.stringify(response.body), /private-refresh-token/);
  }
});

test("file type checks reject empty and mismatched data", () => {
  assert.equal(matchesFileType(Buffer.alloc(0), "image/png"), false);
  assert.equal(matchesFileType(Buffer.from("abcdefghijklmnop"), "image/jpeg"), false);
});

test("auth errors preserve actionable codes even when GoTrue supplies a numeric code", async () => {
  for (const [source, expected, status] of [
    ["invalid_credentials", "INVALID_CREDENTIALS", 401],
    ["email_not_confirmed", "EMAIL_NOT_CONFIRMED", 403],
    ["otp_expired", "INVALID_VERIFICATION_CODE", 400],
  ]) {
    const { app } = fixture({
      handler: () => json({ code: 400, error_code: source, msg: "Internal provider details" }, 400),
    });
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "member@example.test", password: "password" })
      .expect(status);
    assert.equal(response.body.error.code, expected);
    assert.doesNotMatch(JSON.stringify(response.body), /Internal provider details/);
  }
});

test("signup and resend use a configured frontend callback, never an arbitrary redirect", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      ["/auth/v1/signup", "/auth/v1/resend"].includes(url.pathname) ? json({ id: userId }) : undefined,
  });
  await request(app)
    .post("/api/auth/register")
    .set("Origin", "http://127.0.0.1:5173")
    .send({ email: "member@example.test", password: "long-password", display_name: "Member" })
    .expect(201);
  assert.equal(calls[0].url.searchParams.get("redirect_to"), "http://127.0.0.1:5173/auth/callback");
  await request(app).post("/api/auth/resend").send({ email: "member@example.test" }).expect(200);
  assert.equal(calls[1].url.searchParams.get("redirect_to"), "http://localhost:5173/auth/callback");
  await request(app)
    .post("/api/auth/resend")
    .send({ email: "member@example.test", redirect_to: "https://attacker.example" })
    .expect(400);
  await request(app)
    .post("/api/auth/resend")
    .set("Origin", "https://attacker.example")
    .send({ email: "member@example.test" })
    .expect(403);
  assert.equal(calls.length, 2);
});

test("password recovery sends a trusted callback and a generic account-existence response", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/auth/v1/recover" ? json({}) : undefined),
  });
  const response = await request(app)
    .post("/api/auth/forgot-password")
    .set("Origin", "http://127.0.0.1:5173")
    .send({ email: "member@example.test" })
    .expect(200);
  assert.equal(calls[0].url.searchParams.get("redirect_to"), "http://127.0.0.1:5173/auth/callback");
  assert.deepEqual(calls[0].body, { email: "member@example.test" });
  assert.match(response.body.data.message, /If the account exists/);
  await request(app)
    .post("/api/auth/forgot-password")
    .send({ email: "member@example.test", redirect_to: "https://attacker.example" })
    .expect(400);
  await request(app)
    .post("/api/auth/forgot-password")
    .set("Origin", "https://attacker.example")
    .send({ email: "member@example.test" })
    .expect(403);
  assert.equal(calls.length, 1);
});

test("recovery distinguishes Supabase email quotas from request limits", async () => {
  for (const [source, expected, message] of [
    ["over_email_send_rate_limit", "EMAIL_RATE_LIMITED", /email sending limit/],
    ["over_request_rate_limit", "AUTH_RATE_LIMITED", /Wait a few minutes/],
  ]) {
    const { app } = fixture({
      handler: () => json({ code: 429, error_code: source, msg: "Internal provider details" }, 429),
    });
    const response = await request(app)
      .post("/api/auth/forgot-password")
      .send({ email: "member@example.test" })
      .expect(429);
    assert.equal(response.body.error.code, expected);
    assert.match(response.body.error.message, message);
    assert.doesNotMatch(JSON.stringify(response.body), /Internal provider details/);
  }
});

test("password changes require a verified session and never mutate the account profile or role", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url, method }) =>
      url.pathname === "/auth/v1/user" && method === "PUT" ? json({ id: userId }) : undefined,
  });
  const body = { password: "a-new-strong-password-42" };
  await request(app).put("/api/auth/password").send(body).expect(401);
  await bearer(request(app).put("/api/auth/password"), "expired").send(body).expect(401);
  await bearer(request(app).put("/api/auth/password"))
    .send({ ...body, role: "admin" })
    .expect(400);
  await bearer(request(app).put("/api/auth/password")).send(body).expect(204);
  const writes = calls.filter(({ method }) => method === "PUT");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body, body);
  assert.equal(writes[0].headers.get("authorization"), "Bearer member-token");
  assert.equal(
    calls.some(({ url }) => /admin_set_account|profiles$/.test(url.pathname)),
    false,
  );
});

test("password policy and reauthentication errors remain actionable", async () => {
  for (const [source, expected, status] of [
    ["weak_password", "WEAK_PASSWORD", 400],
    ["same_password", "SAME_PASSWORD", 400],
    ["reauthentication_needed", "RECOVERY_EXPIRED", 401],
  ]) {
    const { app } = fixture({
      handler: ({ url, method }) =>
        url.pathname === "/auth/v1/user" && method === "PUT" ? json({ code: 422, error_code: source }, 422) : undefined,
    });
    const response = await bearer(request(app).put("/api/auth/password"))
      .send({ password: "a-new-strong-password-42" })
      .expect(status);
    assert.equal(response.body.error.code, expected);
  }
});

test("draft creation permits unfinished text but requires a valid category", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname.endsWith("/save_trace_draft") ? json({ id: traceId, version: 1, status: "draft" }) : undefined,
  });
  const unfinished = { title: "", description: "", location_name: "", category_id: categoryId };
  await bearer(request(app).post("/api/traces"))
    .send({ ...unfinished, category_id: "" })
    .expect(400);
  await bearer(request(app).post("/api/traces")).send(unfinished).expect(201);
  assert.equal(businessCalls(calls).length, 1);
  assert.deepEqual(businessCalls(calls)[0].body, {
    p_id: null,
    p_version: null,
    p_title: "",
    p_description: "",
    p_location_name: "",
    p_category_id: categoryId,
    p_latitude: null,
    p_longitude: null,
  });
});

test("draft updates require the loaded version and preserve supplied coordinates", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname.endsWith("/save_trace_draft") ? json({ id: traceId, version: 5, status: "draft" }) : undefined,
  });
  await bearer(request(app).put(`/api/traces/${traceId}`))
    .send(draft)
    .expect(400);
  await bearer(request(app).put(`/api/traces/${traceId}`))
    .send({ ...draft, version: 4, latitude: 10, longitude: 124 })
    .expect(200);
  assert.equal(businessCalls(calls).length, 1);
  assert.deepEqual(businessCalls(calls)[0].body, {
    p_id: traceId,
    p_version: 4,
    p_title: draft.title,
    p_description: draft.description,
    p_location_name: draft.location_name,
    p_category_id: categoryId,
    p_latitude: 10,
    p_longitude: 124,
  });
});

test("partial uploads return the owned object path for attachment recovery", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces")
        return json([{ id: traceId, author_id: userId, status: "draft", is_hidden: false, deleted_at: null }]);
      if (url.pathname.startsWith("/storage/v1/object/trace-media/")) return json({ Key: "uploaded" });
      if (url.pathname.endsWith("/attach_trace_media")) return json({ message: "Temporary failure" }, 500);
    },
  });
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const response = await bearer(request(app).post(`/api/traces/${traceId}/media`))
    .set("Content-Type", "image/png")
    .send(image)
    .expect(502);
  assert.equal(response.body.error.code, "MEDIA_ATTACH_FAILED");
  const attachedPath = calls.find(({ url }) => url.pathname.endsWith("/attach_trace_media")).body.p_object_path;
  assert.equal(response.body.error.details.object_path, attachedPath);
  assert.match(attachedPath, new RegExp(`^${userId}/${traceId}/[0-9a-f-]+\\.png$`));
});

test("attachment retry uses the existing object and removal calls the guarded detach RPC", async () => {
  const objectPath = `${userId}/${traceId}/${mediaId}.png`;
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname.endsWith("/attach_trace_media"))
        return json({ id: mediaId, trace_id: traceId, object_path: objectPath, mime_type: "image/png" });
      if (url.pathname.endsWith("/detach_trace_media")) return json(null, 204);
    },
  });
  await bearer(request(app).post(`/api/traces/${traceId}/media/attach`))
    .send({ object_path: objectPath })
    .expect(201);
  await bearer(request(app).delete(`/api/media/${mediaId}`)).expect(204);
  const rpcs = businessCalls(calls).filter(({ url }) => url.pathname.startsWith("/rest/v1/rpc/"));
  assert.deepEqual(
    rpcs.slice(0, 2).map(({ body }) => body),
    [{ p_trace_id: traceId, p_object_path: objectPath, p_sort_order: 0 }, { p_media_id: mediaId }],
  );
  // Nothing is due in this fixture, so nothing is deleted from Storage.
  assert.equal(
    calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
});

test("removing a photo deletes its due files with the author's token, and a Storage failure does not undo the removal", async () => {
  const due = [`${userId}/${traceId}/photo.webp`, `${userId}/${traceId}/photo.thumb.webp`];
  for (const failing of [false, true]) {
    const { app, calls } = fixture({
      handler: ({ url, method }) => {
        if (url.pathname.endsWith("/detach_trace_media")) return json(null, 204);
        if (url.pathname.endsWith("/removed_trace_media_due")) return json(due.map((object_path) => ({ object_path })));
        if (url.pathname === "/storage/v1/object/trace-media" && method === "DELETE")
          return failing ? json({ message: "Storage unavailable" }, 503) : json(due.map((name) => ({ name })));
      },
    });
    await bearer(request(app).delete(`/api/media/${mediaId}`)).expect(204);
    const removal = calls.find(
      ({ url, method }) => url.pathname === "/storage/v1/object/trace-media" && method === "DELETE",
    );
    assert.deepEqual(removal.body.prefixes, due);
    assert.equal(removal.headers.get("authorization"), "Bearer member-token");
  }
});

test("opening My Contributions also deletes removed photos that have become due", async () => {
  const due = [`${userId}/${traceId}/kept.webp`];
  const { app, calls } = fixture({
    handler: ({ url, method }) => {
      if (url.pathname.endsWith("/removed_trace_media_due")) return json(due.map((object_path) => ({ object_path })));
      if (url.pathname.endsWith("/deleted_trace_media_pending")) return json([]);
      if (url.pathname === "/storage/v1/object/trace-media" && method === "DELETE")
        return json(due.map((name) => ({ name })));
    },
  });
  await bearer(request(app).post("/api/contributions/photo-cleanup")).expect(204);
  assert.deepEqual(
    calls.find(({ url, method }) => url.pathname === "/storage/v1/object/trace-media" && method === "DELETE").body
      .prefixes,
    due,
  );
});

test("staff list and view photos removed during a revision; members cannot", async () => {
  const removedId = "40000000-0000-4000-8000-000000000009";
  const row = {
    media_id: removedId,
    object_path: `${userId}/${traceId}/old.jpg`,
    thumb_path: `${userId}/${traceId}/old.thumb.webp`,
    mime_type: "image/jpeg",
    retired_at: "2026-11-20T10:00:00Z",
    delete_after: null,
  };
  const { app, calls, state } = fixture({
    role: "moderator",
    handler: ({ url }) => {
      if (url.pathname.endsWith("/staff_removed_trace_media")) return json([row]);
      if (url.pathname.startsWith("/storage/v1/object/trace-media/"))
        return new Response(Buffer.from("RIFF0000WEBP"), { status: 200 });
    },
  });
  const list = await bearer(request(app).get(`/api/moderation/traces/${traceId}/removed-photos`)).expect(200);
  assert.deepEqual(list.body.data, [
    { id: removedId, mime_type: "image/jpeg", removed_at: "2026-11-20T10:00:00Z", keep_until: null },
  ]);
  assert.equal(list.body.data[0].object_path, undefined);
  const thumb = await bearer(
    request(app).get(`/api/moderation/traces/${traceId}/removed-photos/${removedId}/file?size=thumb`),
  ).expect(200);
  assert.equal(thumb.headers["content-type"], "image/webp");
  assert.equal(thumb.headers["cache-control"], "private, no-store");
  assert.equal(
    calls.filter(({ url }) => url.pathname.startsWith("/storage/v1/object/trace-media/")).at(-1).url.pathname,
    `/storage/v1/object/trace-media/${row.thumb_path}`,
  );
  await bearer(request(app).get(`/api/moderation/traces/${traceId}/removed-photos/${mediaId}/file`)).expect(404);
  state.role = "user";
  await bearer(request(app).get(`/api/moderation/traces/${traceId}/removed-photos`)).expect(403);
});

test("removal rejects unauthenticated callers and preserves database permission errors", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname.endsWith("/detach_trace_media")
        ? json({ code: "42501", message: "Submission is not editable" }, 403)
        : undefined,
  });
  await request(app).delete(`/api/media/${mediaId}`).expect(401);
  assert.equal(businessCalls(calls).length, 0);
  await bearer(request(app).delete(`/api/media/${mediaId}`)).expect(403);
});

test("submission accepts only a version and uses the authenticated guarded workflow", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname.endsWith("/submit_trace") ? json({ id: traceId, version: 8, status: "pending" }) : undefined,
  });
  await request(app).post(`/api/traces/${traceId}/submit`).send({ version: 7 }).expect(401);
  await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({})
    .expect(400);
  await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({ version: 0 })
    .expect(400);
  await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({ version: 7, status: "approved" })
    .expect(400);
  const response = await bearer(request(app).post(`/api/traces/${traceId}/submit`))
    .send({ version: 7 })
    .expect(200);
  assert.equal(response.body.data.status, "pending");
  assert.equal(businessCalls(calls).length, 1);
  assert.deepEqual(businessCalls(calls)[0].body, { p_id: traceId, p_version: 7 });
  assert.equal(businessCalls(calls)[0].headers.get("authorization"), "Bearer member-token");
});

test("submission preserves database eligibility and missing-evidence errors", async () => {
  for (const [code, status, message] of [
    ["42501", 403, "Submission is not eligible"],
    ["P0001", 400, "Active category and at least one image required"],
  ]) {
    const { app } = fixture({
      handler: ({ url }) => (url.pathname.endsWith("/submit_trace") ? json({ code, message }, 400) : undefined),
    });
    const response = await bearer(request(app).post(`/api/traces/${traceId}/submit`))
      .send({ version: 1 })
      .expect(status);
    assert.equal(response.body.error.code, code === "42501" ? "FORBIDDEN" : "WORKFLOW_ERROR");
  }
});

test("staff Trace detail requires staff access and retains deleted records", async () => {
  const member = fixture();
  await request(member.app).get(`/api/moderation/traces/${traceId}`).expect(401);
  await bearer(request(member.app).get(`/api/moderation/traces/${traceId}`)).expect(403);
  assert.equal(businessCalls(member.calls).length, 0);
  for (const role of ["moderator", "admin"]) {
    const { app, calls } = fixture({
      role,
      handler: ({ url }) =>
        url.pathname === "/rest/v1/trace_holds"
          ? json([])
          : url.pathname === "/rest/v1/traces"
            ? json([{ id: traceId, status: "pending", version: 3, deleted_at: "2026-11-02T00:00:00Z" }])
            : undefined,
    });
    const response = await bearer(request(app).get(`/api/moderation/traces/${traceId}`)).expect(200);
    assert.equal(response.body.data.hold, null);
    assert.ok(response.body.data.deleted_at);
    const query = businessCalls(calls).find(({ url }) => url.pathname === "/rest/v1/traces").url.searchParams;
    assert.equal(query.get("id"), `eq.${traceId}`);
    // Deleted traces stay readable for staff; moderation-hidden ones remain excluded.
    assert.equal(query.get("is_hidden"), "eq.false");
    assert.equal(query.get("deleted_at"), null);
    assert.equal(query.get("limit"), "1");
    assert.match(query.get("select"), /trace_media/);
  }
});

test("moderation history includes saved Trace titles and reviewer names", async () => {
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) => (url.pathname === "/rest/v1/moderation_actions" ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/moderation/history?limit=25&offset=25")).expect(200);
  const query = businessCalls(calls)[0].url.searchParams;
  assert.match(query.get("select"), /trace:traces\(id,title,deleted_at,author:profiles!traces_author_id_fkey/);
  assert.match(query.get("select"), /actor:profiles!moderation_actions_actor_id_fkey/);
  assert.match(query.get("select"), /author:profiles!comments_author_id_fkey/);
  assert.match(query.get("select"), /reporter:profiles!reports_reporter_id_fkey/);
  assert.equal(query.get("offset"), "25");
  assert.equal(query.get("order"), "created_at.desc,id.asc");
});

test("moderator decisions pass the reviewed version and allowed status to the guarded RPC", async () => {
  for (const decision of ["approved", "revision_requested", "rejected"]) {
    const { app, calls } = fixture({
      role: "moderator",
      handler: ({ url }) =>
        url.pathname.endsWith("/moderate_trace") ? json({ id: traceId, status: decision, version: 4 }) : undefined,
    });
    const response = await bearer(request(app).post(`/api/moderation/traces/${traceId}/decision`))
      .send({ version: 3, decision, reason: "Evidence reviewed" })
      .expect(200);
    assert.equal(response.body.data.status, decision);
    assert.deepEqual(businessCalls(calls)[0].body, {
      p_id: traceId,
      p_version: 3,
      p_decision: decision,
      p_reason: "Evidence reviewed",
    });
  }
});

test("member review feedback verifies ownership before querying per-Trace history", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([{ id: traceId }]);
      if (url.pathname === "/rest/v1/moderation_actions")
        return json([{ id: mediaId, to_state: "revision_requested", reason: "Clarify location" }]);
    },
  });
  await request(app).get(`/api/contributions/${traceId}/reviews`).expect(401);
  await bearer(request(app).get(`/api/contributions/${traceId}/reviews?limit=5&offset=5`)).expect(200);
  const queries = businessCalls(calls).map(({ url }) => url.searchParams);
  assert.equal(queries[0].get("id"), `eq.${traceId}`);
  assert.equal(queries[0].get("author_id"), `eq.${userId}`);
  assert.equal(queries[1].get("trace_id"), `eq.${traceId}`);
  assert.doesNotMatch(queries[1].get("select"), /actor/);
  assert.equal(queries[1].get("action"), "eq.review_trace");
  assert.equal(queries[1].get("select"), "id,from_state,to_state,reason,created_at");
  assert.equal(queries[1].get("offset"), "5");
  assert.equal(queries[1].get("order"), "created_at.desc,id.desc");
});

test("another member cannot read feedback for an inaccessible contribution", async () => {
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  await bearer(request(app).get(`/api/contributions/${traceId}/reviews`)).expect(404);
  assert.equal(
    calls.some(({ url }) => url.pathname === "/rest/v1/moderation_actions"),
    false,
  );
});

test("staff can read prior review decisions while members cannot use staff feedback routes", async () => {
  const member = fixture();
  await bearer(request(member.app).get(`/api/moderation/traces/${traceId}/reviews`)).expect(403);
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([{ id: traceId }]);
      if (url.pathname === "/rest/v1/moderation_actions") return json([]);
    },
  });
  await bearer(request(app).get(`/api/moderation/traces/${traceId}/reviews`)).expect(200);
  const queries = businessCalls(calls).map(({ url }) => url.searchParams);
  assert.equal(queries[0].get("is_hidden"), "eq.false");
  assert.equal(queries[0].get("deleted_at"), null);
  assert.equal(queries[1].get("trace_id"), `eq.${traceId}`);
  assert.match(queries[1].get("select"), /actor:profiles!moderation_actions_actor_id_fkey\(id,display_name\)/);
});

const tideId = "50000000-0000-4000-8000-000000000001";
const lesson = {
  title: "How to Submit a Useful Trace",
  slug: "how-to-submit-a-useful-trace",
  body: "Describe what you observed.",
  status: "draft",
};

test("Tides admin create, publish, unpublish and archive use saved records and publication filters", async () => {
  let saved;
  let revision = 0;
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url, method, body }) => {
      if (url.pathname !== "/rest/v1/tides") return;
      if (method === "POST") {
        saved = { ...body, id: tideId, updated_at: `2026-09-25T00:00:0${++revision}.000Z` };
        return json([saved], 201);
      }
      if (method === "PATCH") {
        if (url.searchParams.get("updated_at") !== `eq.${saved.updated_at}`) return json([]);
        saved = { ...saved, ...body, updated_at: `2026-09-25T00:00:0${++revision}.000Z` };
        return json([saved]);
      }
      return json(
        saved && (!url.searchParams.has("status") || url.searchParams.get("status") === `eq.${saved.status}`)
          ? [saved]
          : [],
      );
    },
  });
  await bearer(request(app).post("/api/admin/tides")).send(lesson).expect(201);
  await bearer(request(app).get(`/api/admin/tides/${tideId}`)).expect(200);
  await request(app).get(`/api/tides/${tideId}`).expect(404);
  assert.deepEqual((await request(app).get("/api/tides").expect(200)).body.data, []);
  for (const status of ["published", "draft", "published", "archived"]) {
    const expected = saved.updated_at;
    const response = await bearer(request(app).put(`/api/admin/tides/${tideId}`))
      .send({ ...lesson, status, updated_at: expected })
      .expect(200);
    assert.equal(response.body.data.status, status);
    await request(app)
      .get(`/api/tides/${tideId}`)
      .expect(status === "published" ? 200 : 404);
    const list = await request(app).get("/api/tides?limit=25&offset=0").expect(200);
    assert.equal(list.body.data.length, status === "published" ? 1 : 0);
  }
  for (const call of calls.filter((call) => call.method === "PATCH")) {
    assert.equal(call.headers.get("authorization"), "Bearer member-token");
    assert.equal(call.url.searchParams.get("id"), `eq.${tideId}`);
    assert.equal(Object.hasOwn(call.body, "updated_at"), false);
  }
});

test("Tides admin reads and writes deny anonymous, member and moderator access", async () => {
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ role });
    await request(app).get(`/api/admin/tides/${tideId}`).expect(401);
    await request(app).post("/api/admin/tides").send(lesson).expect(401);
    await bearer(request(app).get("/api/admin/tides")).expect(403);
    await bearer(request(app).get(`/api/admin/tides/${tideId}`)).expect(403);
    await bearer(request(app).post("/api/admin/tides")).send(lesson).expect(403);
    await bearer(request(app).put(`/api/admin/tides/${tideId}`))
      .send({ ...lesson, updated_at: "2026-09-25T00:00:00Z" })
      .expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
});

test("Tides validate publication, slugs, timestamps and extra fields before writing", async () => {
  const { app, calls } = fixture({ role: "admin" });
  for (const fields of [
    { body: " ", status: "published" },
    { slug: "Bad Slug" },
    { title: " " },
    { status: "unknown" },
    { author_id: userId },
  ]) {
    await bearer(request(app).post("/api/admin/tides"))
      .send({ ...lesson, ...fields })
      .expect(400);
  }
  await bearer(request(app).put(`/api/admin/tides/${tideId}`))
    .send(lesson)
    .expect(400);
  await bearer(request(app).put(`/api/admin/tides/${tideId}`))
    .send({ ...lesson, updated_at: "bad" })
    .expect(400);
  assert.equal(businessCalls(calls).length, 0);
});

test("Tides rejects stale updates instead of overwriting another editor", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/tides" ? json([]) : undefined),
  });
  const response = await bearer(request(app).put(`/api/admin/tides/${tideId}`))
    .send({ ...lesson, updated_at: "2026-09-25T00:00:00Z" })
    .expect(409);
  assert.equal(response.body.error.code, "STALE_VERSION");
  assert.equal(businessCalls(calls)[0].url.searchParams.get("updated_at"), "eq.2026-09-25T00:00:00Z");
});

test("Tides duplicate slugs return a conflict without exposing database details", async () => {
  const { app } = fixture({
    role: "admin",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/tides" ? json({ code: "23505", message: "duplicate key" }, 409) : undefined,
  });
  const response = await bearer(request(app).post("/api/admin/tides")).send(lesson).expect(409);
  assert.equal(response.body.error.code, "ALREADY_EXISTS");
});

test("Tides public detail always filters published status, including for admins", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/tides" ? json([]) : undefined),
  });
  await bearer(request(app).get(`/api/tides/${tideId}`)).expect(404);
  const query = calls.find((call) => call.url.pathname === "/rest/v1/tides").url.searchParams;
  assert.equal(query.get("status"), "eq.published");
  assert.equal(query.get("id"), `eq.${tideId}`);
  await request(app).get("/api/tides?status=draft").expect(400);
});
test("Tide completion calls one database function and reports the energy awarded", async () => {
  const record = {
    user_id: userId,
    tide_id: tideId,
    completed_at: "2026-09-25T10:00:00.000Z",
    awarded: true,
    amount: 5,
  };
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/complete_tide" ? json(record) : undefined),
  });
  const response = await bearer(request(app).put(`/api/tides/${tideId}/completion`)).expect(200);
  assert.deepEqual(response.body.data, record);
  const business = businessCalls(calls);
  assert.equal(business.length, 1);
  assert.equal(business[0].method, "POST");
  assert.deepEqual(business[0].body, { p_tide_id: tideId });
  assert.equal(business[0].headers.get("authorization"), "Bearer member-token");
  assert.equal(
    calls.some(({ url }) => url.pathname === "/rest/v1/tide_completions"),
    false,
    "no direct table write",
  );
});

test("finishing a Tide again returns the original completion and awards nothing", async () => {
  const record = {
    user_id: userId,
    tide_id: tideId,
    completed_at: "2026-09-25T10:00:00.000Z",
    awarded: false,
    amount: 0,
  };
  const { app } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/complete_tide" ? json(record) : undefined),
  });
  const first = await bearer(request(app).put(`/api/tides/${tideId}/completion`)).expect(200);
  const second = await bearer(request(app).put(`/api/tides/${tideId}/completion`)).expect(200);
  assert.deepEqual(first.body.data, record);
  assert.deepEqual(second.body.data, record);
});

test("Tide completion maps database refusals and checks the request before calling it", async () => {
  // The database answers 400 either way; the API must pick the status from the error code.
  const refusals = [
    ["P0002", 404, "NOT_FOUND"],
    ["42501", 403, "FORBIDDEN"],
  ];
  for (const [code, status, apiCode] of refusals) {
    const { app } = fixture({
      handler: ({ url }) =>
        url.pathname === "/rest/v1/rpc/complete_tide" ? json({ code, message: "refused" }, 400) : undefined,
    });
    const response = await bearer(request(app).put(`/api/tides/${tideId}/completion`)).expect(status);
    assert.equal(response.body.error.code, apiCode);
  }
  const { app, calls, state } = fixture();
  await request(app).put(`/api/tides/${tideId}/completion`).expect(401);
  await bearer(request(app).put("/api/tides/not-a-uuid/completion")).expect(400);
  state.status = "suspended";
  await bearer(request(app).put(`/api/tides/${tideId}/completion`)).expect(403);
  assert.equal(businessCalls(calls).length, 0);
});

test("profile name saves for each role only update the authenticated user's display name", async () => {
  for (const role of ["user", "moderator", "admin"]) {
    const { app, calls } = fixture({
      role,
      handler: ({ url }) =>
        url.pathname === "/rest/v1/profiles" ? json([{ id: userId, display_name: "Updated Name" }]) : undefined,
    });
    const response = await bearer(request(app).patch("/api/profile"))
      .send({ display_name: " Updated Name " })
      .expect(200);
    assert.equal(response.body.data.display_name, "Updated Name");
    const call = businessCalls(calls)[0];
    assert.equal(call.method, "PATCH");
    assert.equal(call.url.searchParams.get("id"), `eq.${userId}`);
    assert.deepEqual(call.body, { display_name: "Updated Name" });
    assert.equal(call.headers.get("authorization"), "Bearer member-token");
  }
});

test("profile name updates reject unsupported fields and anonymous writes", async () => {
  const { app, calls } = fixture();
  await request(app).patch("/api/profile").send({ display_name: "New Name" }).expect(401);
  for (const body of [
    { display_name: " " },
    { display_name: "New Name", role: "admin" },
    { display_name: "New Name", email: "other@example.test" },
    { display_name: "New Name", id: traceId },
  ]) {
    await bearer(request(app).patch("/api/profile")).send(body).expect(400);
  }
  assert.equal(businessCalls(calls).length, 0);
});

test("completion reads filter the current owner and requested lessons", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/tide_completions" ? json([]) : undefined),
  });
  await bearer(request(app).get(`/api/tide-completions?tide_ids=${tideId}`)).expect(200);
  const query = calls.find(({ url }) => url.pathname === "/rest/v1/tide_completions").url.searchParams;
  assert.equal(query.get("user_id"), `eq.${userId}`);
  assert.equal(query.get("tide_id"), `in.(${tideId})`);
  assert.equal(query.get("limit"), "25");
  await bearer(request(app).get("/api/tide-completions?tide_ids=invalid")).expect(400);
  await request(app).get("/api/tide-completions").expect(401);
});

test("member report status checks stay owner-scoped and filter the exact target", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/reports" ? json([]) : undefined),
  });
  await bearer(request(app).get(`/api/reports?trace_id=${traceId}&status=open&limit=1`)).expect(200);
  const query = businessCalls(calls)[0].url.searchParams;
  assert.equal(query.get("reporter_id"), `eq.${userId}`);
  assert.equal(query.get("trace_id"), `eq.${traceId}`);
  assert.equal(query.get("status"), "eq.open");
  await bearer(request(app).get("/api/reports?reporter_id=other")).expect(400);
});

test("staff report queue and detail include content, reporter and saved decision", async () => {
  for (const role of ["moderator", "admin"]) {
    const record = { id: mediaId, trace_id: traceId, status: "open" };
    const { app, calls } = fixture({
      role,
      handler: ({ url }) => (url.pathname === "/rest/v1/reports" ? json([record]) : undefined),
    });
    await bearer(request(app).get("/api/moderation/reports?status=dismissed&limit=25&offset=25")).expect(200);
    const query = businessCalls(calls)[0].url.searchParams;
    assert.equal(query.get("status"), "eq.dismissed");
    assert.equal(query.get("offset"), "25");
    assert.match(query.get("select"), /description/);
    assert.match(query.get("select"), /reports_reporter_id_fkey/);
    assert.match(query.get("select"), /reports_resolved_by_fkey/);
    const response = await bearer(request(app).get(`/api/moderation/reports/${mediaId}`)).expect(200);
    assert.deepEqual(response.body.data, record);
    assert.equal(businessCalls(calls)[1].url.searchParams.get("id"), `eq.${mediaId}`);
  }
});

test("report decisions require staff, a reason and a boolean decision", async () => {
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/resolve_report" ? json(null) : undefined),
  });
  for (const remove_content of [false, true]) {
    await bearer(
      request(app)
        .post(`/api/moderation/reports/${mediaId}/resolve`)
        .send({ remove_content, reason: " Review evidence " }),
    ).expect(204);
    assert.deepEqual(businessCalls(calls).at(-1).body, {
      p_id: mediaId,
      p_remove_content: remove_content,
      p_reason: "Review evidence",
    });
  }
  for (const body of [
    { remove_content: true, reason: " " },
    { reason: "Review" },
    { remove_content: true, reason: "Review", resolved_by: userId },
  ]) {
    await bearer(request(app).post(`/api/moderation/reports/${mediaId}/resolve`).send(body)).expect(400);
  }
  const member = fixture();
  await bearer(request(member.app).get("/api/moderation/reports")).expect(403);
  await bearer(request(member.app).get(`/api/moderation/reports/${mediaId}`)).expect(403);
  await bearer(
    request(member.app)
      .post(`/api/moderation/reports/${mediaId}/resolve`)
      .send({ remove_content: true, reason: "Review" }),
  ).expect(403);
  await request(app).get(`/api/moderation/reports/${mediaId}`).expect(401);
  assert.equal(businessCalls(member.calls).length, 0);
});

test("already closed reports and duplicate open reports return errors", async () => {
  const { app } = fixture({
    role: "moderator",
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/rpc/resolve_report")
        return json({ code: "P0001", message: "Report is not open" }, 400);
      if (url.pathname === "/rest/v1/reports") return json({ code: "23505", message: "Duplicate open report" }, 409);
    },
  });
  await bearer(
    request(app).post(`/api/moderation/reports/${mediaId}/resolve`).send({ remove_content: false, reason: "Review" }),
  ).expect(400);
  const response = await bearer(
    request(app).post("/api/reports").send({ comment_id: mediaId, reason: "Review" }),
  ).expect(409);
  assert.equal(response.body.error.code, "ALREADY_EXISTS");
});

test("dashboard uses caller-authorized aggregates and rejects owner or role overrides", async () => {
  for (const role of ["user", "moderator", "admin"]) {
    const summary = { id: userId, role, traces: 52 };
    const { app, calls } = fixture({
      role,
      handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_dashboard_summary" ? json(summary) : undefined),
    });
    const response = await bearer(request(app).get("/api/dashboard")).expect(200);
    assert.deepEqual(response.body.data, summary);
    const rpc = businessCalls(calls)[0];
    assert.equal(rpc.headers.get("authorization"), "Bearer member-token");
    assert.deepEqual(rpc.body, {});
    await bearer(request(app).get(`/api/dashboard?user_id=${userId}`)).expect(400);
    await bearer(request(app).get("/api/dashboard?role=admin")).expect(400);
    await request(app).get("/api/dashboard").expect(401);
  }
  const suspended = fixture({ status: "suspended" });
  await bearer(request(suspended.app).get("/api/dashboard")).expect(403);
});

test("admin account search applies server-side filters before pagination", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname.endsWith("/admin_list_profiles") ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/admin/users?role=moderator&status=active&q=Reef&offset=25")).expect(200);
  const query = businessCalls(calls)[0].url.searchParams;
  assert.equal(query.get("role"), "eq.moderator");
  assert.equal(query.get("status"), "eq.active");
  assert.equal(query.get("display_name"), "ilike.%Reef%");
  assert.equal(query.get("offset"), "25");
  await bearer(request(app).get("/api/admin/users?role=owner")).expect(400);
});

test("account updates require the reviewed timestamp and use the guarded RPC", async () => {
  const stamp = "2026-10-01T00:00:00Z";
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname.endsWith("/admin_update_account")) return json(null);
      if (url.pathname.endsWith("/admin_list_profiles")) return json([{ id: userId }]);
      if (url.pathname.endsWith("/admin_audit_logs")) return json([]);
    },
  });
  const body = { role: "moderator", status: "active", reason: "Assigned reviewer", updated_at: stamp };
  await bearer(request(app).patch(`/api/admin/users/${userId}`))
    .send(body)
    .expect(204);
  assert.deepEqual(businessCalls(calls)[0].body, {
    p_expected_updated_at: stamp,
    p_user_id: userId,
    p_role: "moderator",
    p_status: "active",
    p_reason: "Assigned reviewer",
  });
  await bearer(request(app).patch(`/api/admin/users/${userId}`))
    .send({ ...body, updated_at: undefined })
    .expect(400);
  await bearer(request(app).patch(`/api/admin/users/${userId}`))
    .send({ ...body, reason: " " })
    .expect(400);
  await bearer(request(app).get(`/api/admin/users/${userId}`)).expect(200);
  assert.equal(businessCalls(calls).at(-1).url.searchParams.get("id"), `eq.${userId}`);
  await bearer(request(app).get(`/api/admin/audit-logs?target_user_id=${userId}`)).expect(200);
  assert.equal(businessCalls(calls).at(-1).url.searchParams.get("target_user_id"), `eq.${userId}`);
});

test("account details, audit records and mutations deny ordinary members and moderators", async () => {
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ role });
    await bearer(request(app).get(`/api/admin/users/${userId}`)).expect(403);
    await bearer(request(app).get(`/api/admin/audit-logs?target_user_id=${userId}`)).expect(403);
    await bearer(request(app).patch(`/api/admin/users/${userId}`))
      .send({ role: "admin", status: "active", reason: "Escalate", updated_at: "2026-10-01T00:00:00Z" })
      .expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
});

test("admins cannot promote members or moderators to admin", async () => {
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({
      role: "admin",
      handler: ({ url }) => (url.pathname.endsWith("/admin_list_profiles") ? json([{ id: userId, role }]) : undefined),
    });
    await bearer(request(app).patch(`/api/admin/users/${userId}`))
      .send({ role: "admin", status: "active", reason: "Promote", updated_at: "2026-10-01T00:00:00Z" })
      .expect(403);
    assert.equal(
      calls.some(({ url }) => url.pathname.endsWith("/admin_update_account")),
      false,
    );
  }
});

test("staff report type filters are applied in the database before pagination", async () => {
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) => (url.pathname.endsWith("/reports") ? json([]) : undefined),
  });
  for (const type of ["comment", "trace"]) {
    await bearer(request(app).get(`/api/moderation/reports?type=${type}&status=dismissed&offset=25`)).expect(200);
    const query = businessCalls(calls).at(-1).url.searchParams;
    assert.equal(query.get(`${type}_id`), "not.is.null");
    assert.equal(query.get("status"), "eq.dismissed");
    assert.equal(query.get("offset"), "25");
  }
  await bearer(request(app).get("/api/moderation/reports?type=invalid")).expect(400);
});

test("category updates require a timestamp and reject stale writes", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname.endsWith("/categories") ? json([]) : undefined),
  });
  const body = { name: "Renamed", is_active: false, updated_at: "2026-10-01T00:00:00Z" };
  await bearer(request(app).put(`/api/admin/categories/${categoryId}`))
    .send(body)
    .expect(409);
  assert.equal(businessCalls(calls).at(-1).url.searchParams.get("updated_at"), `eq.${body.updated_at}`);
  await bearer(request(app).put(`/api/admin/categories/${categoryId}`))
    .send({ name: "Renamed" })
    .expect(400);
  for (const role of ["user", "moderator"]) {
    const denied = fixture({ role });
    await bearer(request(denied.app).post("/api/admin/categories")).send({ name: "New" }).expect(403);
    await bearer(request(denied.app).put(`/api/admin/categories/${categoryId}`))
      .send(body)
      .expect(403);
  }
});

test("analytics is staff-only and aggregates using the caller identity", async () => {
  for (const role of ["admin", "moderator"]) {
    const { app, calls } = fixture({
      role,
      handler: ({ url }) =>
        url.pathname.endsWith("/get_staff_analytics") ? json({ id: userId, role, traces: 0 }) : undefined,
    });
    const response = await bearer(request(app).get("/api/moderation/analytics")).expect(200);
    assert.equal(response.body.data.traces, 0);
    assert.deepEqual(businessCalls(calls)[0].body, {});
    await bearer(request(app).get("/api/moderation/analytics?user_id=other")).expect(400);
  }
  const { app } = fixture();
  await bearer(request(app).get("/api/moderation/analytics")).expect(403);
  await request(app).get("/api/moderation/analytics").expect(401);
});

test("workflow settings validate values and require admin access", async () => {
  const saved = {
    id: "workflow",
    value: { submissions_paused: true, max_media_per_trace: 3 },
    updated_at: "2026-10-05T00:00:00Z",
  };
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (/workflow_settings$/.test(url.pathname) ? json(saved) : undefined),
  });
  await bearer(request(app).get("/api/admin/workflow-settings")).expect(200);
  await bearer(request(app).put("/api/admin/workflow-settings"))
    .send({ value: saved.value, updated_at: null })
    .expect(200);
  assert.deepEqual(businessCalls(calls).at(-1).body, { p_value: saved.value, p_expected_updated_at: null });
  await bearer(request(app).put("/api/admin/workflow-settings"))
    .send({ value: { ...saved.value, max_media_per_trace: 0 }, updated_at: null })
    .expect(400);
  for (const role of ["user", "moderator"]) {
    const denied = fixture({ role });
    await bearer(request(denied.app).get("/api/admin/workflow-settings")).expect(403);
    await bearer(request(denied.app).put("/api/admin/workflow-settings"))
      .send({ value: saved.value, updated_at: null })
      .expect(403);
  }
});

test("community summary is public and accepts no member filters", async () => {
  const summary = { id: "community", published_traces: 0, contributors: 0, published_tides: 0, tides_completed: 0 };
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname.endsWith("/get_community_summary") ? json(summary) : undefined),
  });
  const response = await request(app).get("/api/community-summary").expect(200);
  assert.deepEqual(response.body.data, summary);
  assert.deepEqual(businessCalls(calls)[0].body, {});
  await request(app).get("/api/community-summary?user_id=other").expect(400);
});

test("history filters outcomes in the database before pagination", async () => {
  const states = {
    approved: "approved",
    revision: "revision_requested",
    rejected: "rejected",
    kept: "visible,kept",
    removed: "hidden,removed,resolved",
    dismissed: "dismissed",
  };
  for (const [outcome, values] of Object.entries(states)) {
    const { app, calls } = fixture({
      role: "admin",
      handler: ({ url }) => (url.pathname === "/rest/v1/moderation_actions" ? json([]) : undefined),
    });
    await bearer(request(app).get(`/api/moderation/history?outcome=${outcome}&limit=7&offset=6`)).expect(200);
    const query = businessCalls(calls)[0].url.searchParams;
    assert.equal(query.get("to_state"), `in.(${values})`);
    assert.equal(query.get("offset"), "6");
    assert.equal(query.get("limit"), "7");
    assert.equal(
      query.get("action"),
      ["approved", "revision", "rejected"].includes(outcome) ? "eq.review_trace" : null,
    );
  }
  const { app, calls } = fixture({ role: "admin" });
  await bearer(request(app).get("/api/moderation/history?outcome=invalid")).expect(400);
  assert.equal(businessCalls(calls).length, 0);
});

test("profile photo upload uses the caller's private storage path and persists it", async () => {
  for (const role of ["user", "moderator", "admin"]) {
    const { app, calls } = fixture({
      role,
      handler: ({ url, body }) => {
        if (url.pathname.startsWith("/storage/v1/object/profile-photos/")) return json({ Key: "uploaded" });
        if (url.pathname === "/rest/v1/rpc/set_profile_photo")
          return json({ id: userId, avatar_path: body.p_object_path });
      },
    });
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const response = await bearer(request(app).post("/api/profile/photo"))
      .set("Content-Type", "image/png")
      .send(png)
      .expect(201);
    assert.equal(response.body.data.id, userId);
    assert.match(response.body.data.avatar_path, new RegExp(`^${userId}/[0-9a-f-]+\\.png$`));
    assert.equal(businessCalls(calls).length, 2);
    assert.ok(businessCalls(calls).every(({ headers }) => headers.get("authorization") === "Bearer member-token"));
  }
});

test("invalid or unauthorized profile uploads never write to storage", async () => {
  const { app, calls } = fixture();
  await request(app).post("/api/profile/photo").set("Content-Type", "image/png").send(Buffer.alloc(12)).expect(401);
  await bearer(request(app).post("/api/profile/photo")).set("Content-Type", "image/svg+xml").send("<svg/>").expect(415);
  await bearer(request(app).post("/api/profile/photo"))
    .set("Content-Type", "image/png")
    .send(Buffer.alloc(12))
    .expect(400);
  await bearer(request(app).post("/api/profile/photo"))
    .set("Content-Type", "image/png")
    .send(Buffer.alloc(5 * 1024 * 1024 + 1))
    .expect(413);
  assert.equal(businessCalls(calls).length, 0);
  const suspended = fixture({ status: "suspended" });
  await bearer(request(suspended.app).post("/api/profile/photo"))
    .set("Content-Type", "image/png")
    .send(Buffer.alloc(12))
    .expect(403);
  assert.equal(businessCalls(suspended.calls).length, 0);
});

test("session profiles return the saved photo URL without blocking sign-in on storage failure", async () => {
  for (const unavailable of [false, true]) {
    const path = `${userId}/photo.png`;
    const { app } = fixture({
      handler: ({ url }) => {
        if (url.pathname === "/rest/v1/rpc/get_my_profile")
          return json([{ id: userId, display_name: "Member", role: "user", status: "active", avatar_path: path }]);
        if (url.pathname.startsWith("/storage/v1/object/sign/profile-photos/"))
          return unavailable
            ? json({ message: "Unavailable" }, 503)
            : json({ signedURL: `/object/sign/profile-photos/${path}?token=signed` });
      },
    });
    const { body } = await bearer(request(app).get("/api/auth/me")).expect(200);
    assert.equal(body.data.avatar_path, path);
    if (unavailable) assert.equal(body.data.avatar_url, null);
    else assert.match(body.data.avatar_url, /photo\.png\?token=signed$/);
  }
});

test("posted Trace lists and details sign the author's current photo for viewers", async () => {
  const path = `${userId}/current.png`;
  const author = { id: userId, display_name: "Author", avatar_path: path };
  const { app, calls } = fixture({
    handler: ({ url, body }) => {
      if (url.pathname === "/rest/v1/traces")
        return json([
          { id: traceId, author },
          { id: "another-trace", author },
        ]);
      if (url.pathname === "/storage/v1/object/sign/profile-photos") {
        assert.deepEqual(body, { paths: [path], expiresIn: 3600 });
        return json([{ path, signedURL: `/object/sign/profile-photos/${path}?token=signed`, error: null }]);
      }
    },
  });
  const feed = await request(app).get("/api/traces").expect(200);
  assert.equal(feed.body.data.length, 2);
  for (const row of feed.body.data) {
    assert.match(row.author.avatar_url, /current.png\?token=signed$/);
    assert.equal(row.author.avatar_path, undefined);
  }
  assert.equal(calls.filter(({ url }) => url.pathname.startsWith("/storage/")).length, 1);
  const detail = await request(app).get(`/api/traces/${traceId}`).expect(200);
  assert.match(detail.body.data.author.avatar_url, /current.png\?token=signed$/);
  assert.match(calls[0].url.searchParams.get("select"), /display_name,avatar_path/);
});

test("missing author photos and signing failures do not hide posted Traces", async () => {
  for (const mode of ["missing", "denied", "outage"]) {
    const { app, calls } = fixture({
      handler: ({ url }) => {
        if (url.pathname === "/rest/v1/traces")
          return json([
            {
              id: traceId,
              title: "Readable trace",
              author: {
                id: userId,
                display_name: "Author",
                avatar_path: mode === "missing" ? null : `${userId}/photo.png`,
              },
            },
          ]);
        if (url.pathname === "/storage/v1/object/sign/profile-photos")
          return mode === "outage"
            ? json({ message: "Unavailable" }, 503)
            : json([{ path: `${userId}/photo.png`, signedURL: null, error: "Not found" }]);
      },
    });
    const response = await request(app).get(`/api/traces/${traceId}`).expect(200);
    assert.equal(response.body.data.title, "Readable trace");
    assert.equal(response.body.data.author.avatar_url, null);
    if (mode === "missing")
      assert.equal(
        calls.some(({ url }) => url.pathname.startsWith("/storage/")),
        false,
      );
  }
});

test("photo removal is authenticated, owner scoped and returns the cleared saved profile", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/remove_profile_photo" ? json({ id: userId, avatar_path: null }) : undefined,
  });
  await request(app).delete("/api/profile/photo").expect(401);
  await bearer(request(app).delete("/api/profile/photo")).send({ user_id: "another-owner" }).expect(400);
  const response = await bearer(request(app).delete("/api/profile/photo")).expect(200);
  assert.deepEqual(response.body.data, { id: userId, avatar_path: null });
  const writes = businessCalls(calls);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].headers.get("authorization"), "Bearer member-token");
  assert.deepEqual(writes[0].body, {});
  const suspended = fixture({ status: "suspended" });
  await bearer(request(suspended.app).delete("/api/profile/photo")).expect(403);
  assert.equal(businessCalls(suspended.calls).length, 0);
});

test("photo cleanup deletes only database-claimed paths through the caller's Storage API", async () => {
  const paths = [`${userId}/old.png`, `${userId}/unattached.png`];
  const { app, calls } = fixture({
    handler: ({ url, method, body, headers }) => {
      if (url.pathname === "/rest/v1/rpc/claim_profile_photo_cleanup")
        return json(paths.map((object_path) => ({ object_path })));
      if (url.pathname === "/storage/v1/object/profile-photos" && method === "DELETE") {
        assert.deepEqual(body.prefixes, paths);
        assert.equal(headers.get("authorization"), "Bearer member-token");
        return json(paths.map((name) => ({ name })));
      }
    },
  });
  await request(app).post("/api/profile/photo/cleanup").expect(401);
  await bearer(request(app).post("/api/profile/photo/cleanup"))
    .send({ paths: ["other/file.png"] })
    .expect(400);
  const response = await bearer(request(app).post("/api/profile/photo/cleanup")).expect(200);
  assert.equal(response.body.data.removed, 2);
  assert.equal(businessCalls(calls).length, 2);
});

test("cleanup skips Storage with no candidates and exposes failures for a later retry", async () => {
  for (const failing of [false, true]) {
    const { app, calls } = fixture({
      handler: ({ url }) => {
        if (url.pathname === "/rest/v1/rpc/claim_profile_photo_cleanup")
          return json(failing ? [{ object_path: `${userId}/old.png` }] : []);
        if (url.pathname === "/storage/v1/object/profile-photos") return json({ message: "Storage unavailable" }, 503);
      },
    });
    await bearer(request(app).post("/api/profile/photo/cleanup")).expect(failing ? 502 : 200);
    assert.equal(calls.filter(({ url }) => url.pathname.startsWith("/storage/")).length, failing ? 1 : 0);
  }
});

test("visible comments include their authors' signed photos without leaking object paths", async () => {
  const path = `${userId}/comment-avatar.png`;
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([{ id: traceId }]);
      if (url.pathname === "/rest/v1/comments")
        return json([
          { id: "comment", author_id: userId, author: { id: userId, display_name: "Commenter", avatar_path: path } },
        ]);
      if (url.pathname === "/storage/v1/object/sign/profile-photos")
        return json([{ path, signedURL: `/object/sign/profile-photos/${path}?token=signed`, error: null }]);
    },
  });
  const response = await request(app).get(`/api/traces/${traceId}/comments`).expect(200);
  assert.match(response.body.data[0].author.avatar_url, /comment-avatar.png\?token=signed$/);
  assert.equal(response.body.data[0].author.avatar_path, undefined);
  const query = calls.find(({ url }) => url.pathname === "/rest/v1/comments").url.searchParams;
  assert.equal(query.get("status"), "eq.visible");
  assert.match(query.get("select"), /display_name,avatar_path/);
});

test("archive search passes literal text to the RPC and paginates filtered matches", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/search_public_traces" ? json([]) : undefined),
  });
  const q = "  reef%,()_  ";
  await request(app).get("/api/traces").query({ q, category_id: categoryId, limit: 10, offset: 20 }).expect(200);
  const call = calls.find((c) => c.url.pathname === "/rest/v1/rpc/search_public_traces");
  assert.deepEqual(call.body, { p_query: q.trim() });
  assert.equal(call.url.searchParams.get("category_id"), `eq.${categoryId}`);
  assert.equal(call.url.searchParams.get("offset"), "20");
  assert.equal(call.url.searchParams.get("limit"), "10");
  assert.equal(call.url.searchParams.get("order"), "published_at.desc,id.asc");
  await request(app)
    .get("/api/traces")
    .query({ q: "a".repeat(201) })
    .expect(400);
});

test("contribution status filters are validated and applied with owner scope before pagination", async () => {
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  for (const status of ["draft", "pending", "approved", "revision_requested", "rejected"]) {
    await bearer(request(app).get("/api/contributions").query({ status, limit: 6, offset: 12 })).expect(200);
    const query = businessCalls(calls).at(-1).url.searchParams;
    assert.equal(query.get("author_id"), `eq.${userId}`);
    assert.equal(query.get("status"), `eq.${status}`);
    assert.equal(query.get("limit"), "6");
    assert.equal(query.get("offset"), "12");
    assert.equal(query.get("order"), "created_at.desc,id.asc");
  }
  const before = businessCalls(calls).length;
  await bearer(request(app).get("/api/contributions?status=unknown")).expect(400);
  await bearer(request(app).get(`/api/contributions?author_id=${traceId}`)).expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("a revision request in the contributions list carries the reviewer's latest note", async () => {
  const revision = {
    id: traceId,
    author_id: userId,
    status: "revision_requested",
    title: "Coral survey",
    category: { id: categoryId, name: "Coral" },
    trace_media: [],
  };
  const approved = { ...revision, id: "20000000-0000-4000-8000-000000000002", status: "approved" };
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([revision, approved]);
      if (url.pathname === "/rest/v1/moderation_actions")
        return json([
          { trace_id: traceId, reason: "Add a clearer photo", created_at: "2026-10-01T00:00:00Z" },
          { trace_id: traceId, reason: "Older note", created_at: "2026-09-01T00:00:00Z" },
        ]);
    },
  });
  const response = await bearer(request(app).get("/api/contributions")).expect(200);
  const [first, second] = response.body.data;
  assert.equal(first.reviewer_note, "Add a clearer photo");
  assert.equal(first.revision_requested_at, "2026-10-01T00:00:00Z");
  assert.equal(second.reviewer_note, undefined);
  const lookups = businessCalls(calls).filter((call) => call.url.pathname === "/rest/v1/moderation_actions");
  assert.equal(lookups.length, 1);
  assert.equal(lookups[0].url.searchParams.get("trace_id"), `in.(${traceId})`);
  assert.equal(lookups[0].url.searchParams.get("action"), "eq.review_trace");
  assert.equal(lookups[0].url.searchParams.get("to_state"), "eq.revision_requested");
});

test("the contributions list still loads when the reviewer note lookup fails, and skips it without revision requests", async () => {
  const revision = {
    id: traceId,
    author_id: userId,
    status: "revision_requested",
    title: "Coral survey",
    category: { id: categoryId, name: "Coral" },
    trace_media: [],
  };
  const failing = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([revision]);
      if (url.pathname === "/rest/v1/moderation_actions") return json({ message: "Unavailable" }, 503);
    },
  });
  const response = await bearer(request(failing.app).get("/api/contributions")).expect(200);
  assert.equal(response.body.data[0].id, traceId);
  assert.equal(response.body.data[0].reviewer_note, undefined);
  const plain = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([{ ...revision, status: "draft" }]) : undefined),
  });
  await bearer(request(plain.app).get("/api/contributions")).expect(200);
  assert.equal(
    businessCalls(plain.calls).some((call) => call.url.pathname === "/rest/v1/moderation_actions"),
    false,
  );
});

test("notification preferences require an active account and accept only one supported boolean setting", async () => {
  const prefs = { submission_updates: true, trace_comments: true, new_tides: true };
  const { app, calls, state } = fixture({
    handler: ({ url, body }) => {
      if (url.pathname === "/rest/v1/rpc/get_notification_preferences") return json(prefs);
      if (url.pathname === "/rest/v1/rpc/set_notification_preference")
        return json({ ...prefs, [body.p_key]: body.p_enabled });
    },
  });
  await request(app).get("/api/notification-preferences").expect(401);
  const read = await bearer(request(app).get("/api/notification-preferences")).expect(200);
  assert.deepEqual(read.body.data, prefs);
  for (const key of Object.keys(prefs)) {
    const saved = await bearer(request(app).patch("/api/notification-preferences"))
      .send({ key, enabled: false })
      .expect(200);
    assert.equal(saved.body.data[key], false);
    assert.deepEqual(businessCalls(calls).at(-1).body, { p_key: key, p_enabled: false });
  }
  for (const body of [
    { key: "unknown", enabled: true },
    { key: "new_tides", enabled: "false" },
    { key: "new_tides", enabled: true, user_id: traceId },
  ]) {
    await bearer(request(app).patch("/api/notification-preferences")).send(body).expect(400);
  }
  state.status = "suspended";
  await bearer(request(app).patch("/api/notification-preferences"))
    .send({ key: "new_tides", enabled: false })
    .expect(403);
});

test("data saver is an active-account preference with a strict boolean payload", async () => {
  const { app, calls, state } = fixture({
    handler: ({ url, body }) =>
      url.pathname === "/rest/v1/rpc/set_data_saver" ? json({ id: userId, data_saver: body.p_enabled }) : undefined,
  });
  await request(app).patch("/api/profile/data-saver").send({ data_saver: true }).expect(401);
  const saved = await bearer(request(app).patch("/api/profile/data-saver")).send({ data_saver: true }).expect(200);
  assert.equal(saved.body.data.data_saver, true);
  assert.deepEqual(businessCalls(calls).at(-1).body, { p_enabled: true });
  await bearer(request(app).patch("/api/profile/data-saver")).send({ data_saver: "true" }).expect(400);
  await bearer(request(app).patch("/api/profile/data-saver")).send({ data_saver: true, id: traceId }).expect(400);
  state.status = "suspended";
  await bearer(request(app).patch("/api/profile/data-saver")).send({ data_saver: false }).expect(403);
});

test("map bounds are validated and public filtering precedes the 500 pin cap", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/traces" ? json(Array.from({ length: 501 }, (_, id) => ({ id }))) : undefined,
  });
  for (const bounds of [
    "south=&north=20&west=120&east=130",
    "south=30&north=20&west=120&east=130",
    "south=0&north=91&west=120&east=130",
    "south=0&north=20&west=120&east=181",
  ]) {
    await request(app).get(`/api/traces/map?${bounds}`).expect(400);
  }
  assert.equal(calls.length, 0);
  const response = await request(app)
    .get(`/api/traces/map?south=0&north=20&west=170&east=-170&category_id=${categoryId}`)
    .expect(200);
  assert.equal(response.body.data.pins.length, 500);
  assert.equal(response.body.data.truncated, true);
  const params = calls[0].url.searchParams;
  assert.equal(params.get("is_sensitive"), "eq.false");
  assert.equal(params.get("status"), "eq.approved");
  assert.equal(params.get("is_hidden"), "eq.false");
  assert.equal(params.get("deleted_at"), "is.null");
  assert.equal(params.get("or"), "(longitude.gte.170,longitude.lte.-170)");
  assert.equal(params.get("category_id"), `eq.${categoryId}`);
  assert.equal(params.get("limit"), "501");
});

test("map search keeps the same visibility and ordinary viewport filters", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/search_public_traces" ? json([]) : undefined),
  });
  const response = await request(app).get("/api/traces/map?south=0&north=20&west=120&east=130&q=reef").expect(200);
  assert.deepEqual(response.body.data, { pins: [], truncated: false });
  assert.equal(calls[0].body.p_query, "reef");
  assert.equal(calls[0].url.searchParams.get("is_sensitive"), "eq.false");
  assert.deepEqual(calls[0].url.searchParams.getAll("longitude"), ["not.is.null", "gte.120", "lte.130"]);
});

test("private coordinates are merged into authorized details and never public reads", async () => {
  const record = { id: traceId, author_id: userId, is_sensitive: true, latitude: null, longitude: null };
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([record]);
      if (url.pathname === "/rest/v1/rpc/get_trace_private_location") return json([{ latitude: 10, longitude: 124 }]);
    },
  });
  const publicResponse = await request(app).get(`/api/traces/${traceId}`).expect(200);
  assert.equal(publicResponse.body.data.latitude, null);
  assert.equal(
    calls.some(({ url }) => url.pathname.includes("get_trace_private_location")),
    false,
  );
  const owned = await bearer(request(app).get(`/api/contributions/${traceId}`)).expect(200);
  assert.equal(owned.body.data.latitude, 10);
  assert.equal(owned.body.data.longitude, 124);
});

test("hide-location accepts only a version and returns verified private coordinates", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname.endsWith("hide_trace_location")) return json({ id: traceId, is_sensitive: true, version: 3 });
      if (url.pathname.endsWith("get_trace_private_location")) return json([{ latitude: 10, longitude: 124 }]);
    },
  });
  await bearer(request(app).post(`/api/traces/${traceId}/hide-location`))
    .send({ version: 2, is_sensitive: false })
    .expect(400);
  const response = await bearer(request(app).post(`/api/traces/${traceId}/hide-location`))
    .send({ version: 2 })
    .expect(200);
  assert.equal(response.body.data.latitude, 10);
  assert.deepEqual(businessCalls(calls)[0].body, { p_id: traceId, p_version: 2 });
});

test("comment deletion validates membership and UUID and calls the owner RPC", async () => {
  const { app, calls, state } = fixture({
    handler: ({ url, body }) => {
      if (url.pathname === "/rest/v1/rpc/delete_own_comment") {
        assert.deepEqual(body, { p_comment_id: traceId });
        return json(null, 204);
      }
    },
  });
  await request(app).delete(`/api/comments/${traceId}`).expect(401);
  await bearer(request(app).delete(`/api/comments/${traceId}`), "expired").expect(401);
  state.status = "suspended";
  await bearer(request(app).delete(`/api/comments/${traceId}`)).expect(403);
  state.status = "active";
  await bearer(request(app).delete("/api/comments/not-a-uuid")).expect(400);
  await bearer(request(app).delete(`/api/comments/${traceId}`)).expect(204);
  assert.equal(businessCalls(calls).length, 1);
});

test("comment deletion maps PT404 to the standard not-found body", async () => {
  const { app } = fixture({
    handler: ({ url }) => (url.pathname.endsWith("/delete_own_comment") ? json({ code: "PT404" }, 404) : undefined),
  });
  const response = await bearer(request(app).delete(`/api/comments/${traceId}`)).expect(404);
  assert.equal(response.body.error.code, "NOT_FOUND");
  assert.equal(response.body.error.message, "Record not found.");
  assert.equal(typeof response.body.error.request_id, "string");
});

for (const rows of [
  [],
  [{ direction: "older", id: mediaId, title: "Older" }],
  [
    { direction: "newer", id: categoryId, title: "Newer" },
    { direction: "older", id: mediaId, title: "Older" },
  ],
]) {
  test(`neighbors maps ${rows.length} directions with null defaults`, async () => {
    const { app } = fixture({
      handler: ({ url, body }) => {
        if (url.pathname === "/rest/v1/traces") return json([{ id: traceId }]);
        if (url.pathname.endsWith("/trace_neighbors")) {
          assert.deepEqual(body, { p_trace_id: traceId });
          return json(rows);
        }
      },
    });
    const response = await request(app).get(`/api/traces/${traceId}/neighbors`).expect(200);
    assert.deepEqual(response.body.data, {
      newer: rows.find((r) => r.direction === "newer") ? { id: categoryId, title: "Newer" } : null,
      older: rows.find((r) => r.direction === "older") ? { id: mediaId, title: "Older" } : null,
    });
  });
}
for (const route of ["neighbors", "related"]) {
  test(`${route} rejects invalid IDs and non-public traces before additional reads`, async () => {
    const { app, calls } = fixture({
      handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined),
    });
    await request(app).get(`/api/traces/invalid/${route}`).expect(400);
    await request(app).get(`/api/traces/${traceId}/${route}`).expect(404);
    assert.equal(calls.length, 1);
    const params = calls[0].url.searchParams;
    assert.equal(params.get("status"), "eq.approved");
    assert.equal(params.get("is_hidden"), "eq.false");
    assert.equal(params.get("deleted_at"), "is.null");
  });
}
for (const rows of [[], [{ id: mediaId, title: "Related", is_sensitive: true, latitude: null, longitude: null }]]) {
  test(`related returns ${rows.length} rows with public category, exclusion, order and limit filters`, async () => {
    const { app } = fixture({
      handler: ({ url }) => {
        if (url.pathname === "/rest/v1/traces") {
          if (url.searchParams.get("id") === `eq.${traceId}`) return json([{ id: traceId, category_id: categoryId }]);
          const p = url.searchParams;
          assert.equal(p.get("id"), `neq.${traceId}`);
          assert.equal(p.get("category_id"), `eq.${categoryId}`);
          assert.equal(p.get("limit"), "3");
          assert.equal(p.get("order"), "published_at.desc,id.asc");
          assert.equal(p.get("status"), "eq.approved");
          assert.equal(p.get("is_hidden"), "eq.false");
          assert.equal(p.get("deleted_at"), "is.null");
          return json(rows);
        }
      },
    });
    const response = await request(app).get(`/api/traces/${traceId}/related`).expect(200);
    assert.deepEqual(response.body.data, rows);
  });
}

const olderTideId = "50000000-0000-4000-8000-000000000002";
const newerTideId = "50000000-0000-4000-8000-000000000003";
const publishedAt = "2026-10-01T00:00:00+00:00";

test("a lesson's neighbours follow library order and only look at published lessons", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname !== "/rest/v1/tides") return;
      const or = url.searchParams.get("or");
      if (!or) return json([{ id: tideId, published_at: publishedAt }]);
      return or.includes("published_at.lt.")
        ? json([{ id: olderTideId, title: "Older lesson" }])
        : json([{ id: newerTideId, title: "Newer lesson" }]);
    },
  });
  const response = await request(app).get(`/api/tides/${tideId}/neighbors`).expect(200);
  assert.deepEqual(response.body.data, {
    id: tideId,
    previous: { id: newerTideId, title: "Newer lesson" },
    next: { id: olderTideId, title: "Older lesson" },
  });
  const lookups = businessCalls(calls).filter((call) => call.url.searchParams.has("or"));
  assert.equal(lookups.length, 2);
  for (const call of businessCalls(calls)) assert.equal(call.url.searchParams.get("status"), "eq.published");
  const next = lookups.find((call) => call.url.searchParams.get("or").includes("published_at.lt."));
  assert.match(
    next.url.searchParams.get("or"),
    new RegExp(`and\\(published_at\\.eq\\.${publishedAt.replace(/[+]/g, "\\+")},id\\.gt\\.${tideId}\\)`),
  );
  assert.equal(next.url.searchParams.get("order"), "published_at.desc,id.asc");
});

test("a lone lesson has no neighbours, and an unpublished lesson has no neighbours route", async () => {
  const lone = fixture({
    handler: ({ url }) => {
      if (url.pathname !== "/rest/v1/tides") return;
      return url.searchParams.has("or") ? json([]) : json([{ id: tideId, published_at: publishedAt }]);
    },
  });
  assert.deepEqual((await request(lone.app).get(`/api/tides/${tideId}/neighbors`).expect(200)).body.data, {
    id: tideId,
    previous: null,
    next: null,
  });
  const hidden = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/tides" ? json([]) : undefined) });
  await request(hidden.app).get(`/api/tides/${tideId}/neighbors`).expect(404);
  await request(hidden.app).get("/api/tides/not-a-uuid/neighbors").expect(400);
});

const pdfFile = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(32)]);
const pngFile = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

test("admins upload PDF slides, the page count is saved, and the replaced file is removed", async () => {
  const previous = `${tideId}/slides-old.pdf`;
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url, body }) => {
      if (url.pathname.startsWith("/storage/v1/object/tide-assets/")) return json({ Key: "uploaded" });
      if (url.pathname === "/storage/v1/object/tide-assets") return json([{ name: previous }]);
      if (url.pathname === "/rest/v1/tides") return json([{ id: tideId }]);
      if (url.pathname === "/rest/v1/rpc/set_tide_asset")
        return json({
          tide: { id: tideId, slides_path: body.p_object_path, slides_pages: body.p_pages },
          previous_path: previous,
        });
    },
  });
  const response = await bearer(request(app).post(`/api/tides/${tideId}/slides?pages=12`))
    .set("Content-Type", "application/pdf")
    .send(pdfFile)
    .expect(201);
  assert.equal(response.body.data.slides_pages, 12);
  const upload = calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/tide-assets/"));
  assert.match(upload.url.pathname, new RegExp(`/tide-assets/${tideId}/slides-[0-9a-f-]{36}\\.pdf$`));
  const rpc = calls.find(({ url }) => url.pathname === "/rest/v1/rpc/set_tide_asset");
  assert.equal(rpc.body.p_kind, "slides");
  assert.equal(rpc.body.p_pages, 12);
  const removal = calls.find(
    ({ url, method }) => url.pathname === "/storage/v1/object/tide-assets" && method === "DELETE",
  );
  assert.deepEqual(removal.body.prefixes, [previous]);
});

test("a cover image upload stores the image under the lesson folder", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url, body }) => {
      if (url.pathname.startsWith("/storage/v1/object/tide-assets/")) return json({ Key: "uploaded" });
      if (url.pathname === "/rest/v1/tides") return json([{ id: tideId }]);
      if (url.pathname === "/rest/v1/rpc/set_tide_asset")
        return json({ tide: { id: tideId, cover_path: body.p_object_path }, previous_path: null });
    },
  });
  const response = await bearer(request(app).post(`/api/tides/${tideId}/cover`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(201);
  assert.match(response.body.data.cover_path, new RegExp(`^${tideId}/cover-[0-9a-f-]{36}\\.png$`));
  assert.equal(
    calls.some(({ method, url }) => method === "DELETE" && url.pathname === "/storage/v1/object/tide-assets"),
    false,
  );
});

test("lesson uploads are admin only and reject the wrong file before touching storage", async () => {
  const { app, calls } = fixture({ role: "admin" });
  await request(app).post(`/api/tides/${tideId}/cover`).set("Content-Type", "image/png").send(pngFile).expect(401);
  const member = fixture({ role: "user" });
  await bearer(request(member.app).post(`/api/tides/${tideId}/cover`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(403);
  await bearer(request(member.app).delete(`/api/tides/${tideId}/slides`)).expect(403);
  await bearer(request(app).post(`/api/tides/${tideId}/slides?pages=3`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(415);
  await bearer(request(app).post(`/api/tides/${tideId}/cover`))
    .set("Content-Type", "application/pdf")
    .send(pdfFile)
    .expect(415);
  await bearer(request(app).post(`/api/tides/${tideId}/slides?pages=3`))
    .set("Content-Type", "application/pdf")
    .send(Buffer.alloc(32))
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/slides`))
    .set("Content-Type", "application/pdf")
    .send(pdfFile)
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/slides?pages=501`))
    .set("Content-Type", "application/pdf")
    .send(pdfFile)
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/slides?pages=3`))
    .set("Content-Type", "application/pdf")
    .send(Buffer.concat([pdfFile, Buffer.alloc(25 * 1024 * 1024)]))
    .expect(413);
  assert.equal(
    calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
  assert.equal(
    member.calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
});

test("a failed attach removes the new upload and reports the error", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname.startsWith("/storage/v1/object/tide-assets/")) return json({ Key: "uploaded" });
      if (url.pathname === "/storage/v1/object/tide-assets") return json([]);
      if (url.pathname === "/rest/v1/tides") return json([{ id: tideId }]);
      if (url.pathname === "/rest/v1/rpc/set_tide_asset")
        return json({ code: "P0001", message: "The uploaded file was not found" }, 400);
    },
  });
  await bearer(request(app).post(`/api/tides/${tideId}/cover`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect((res) => assert.ok(res.status >= 400));
  assert.ok(calls.some(({ method, url }) => method === "DELETE" && url.pathname === "/storage/v1/object/tide-assets"));
});

test("admins can remove a lesson's slides and the file is deleted", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname === "/storage/v1/object/tide-assets") return json([]);
      if (url.pathname === "/rest/v1/rpc/clear_tide_asset")
        return json({
          tide: { id: tideId, slides_path: null, slides_pages: null },
          previous_path: `${tideId}/slides-old.pdf`,
        });
    },
  });
  const response = await bearer(request(app).delete(`/api/tides/${tideId}/slides`)).expect(200);
  assert.equal(response.body.data.slides_path, null);
  assert.equal(calls.find(({ url }) => url.pathname === "/rest/v1/rpc/clear_tide_asset").body.p_kind, "slides");
  assert.deepEqual(
    calls.find(({ method, url }) => method === "DELETE" && url.pathname === "/storage/v1/object/tide-assets").body
      .prefixes,
    [`${tideId}/slides-old.pdf`],
  );
});

test("lesson file links are reused hour-long signed URLs, with the page count for slides", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/tides")
        return json([{ slides_path: `${tideId}/slides-a.pdf`, slides_pages: 9, cover_path: `${tideId}/cover-a.png` }]);
      if (url.pathname.startsWith("/storage/v1/object/sign/"))
        return json({ signedURL: "/object/sign/tide-assets/file?token=signed" });
    },
  });
  const slides = await request(app).get(`/api/tides/${tideId}/slides`).expect(200);
  assert.equal(slides.body.data.pages, 9);
  assert.ok(slides.body.data.expires_in > 15 * 60 && slides.body.data.expires_in <= 3600);
  const cover = await request(app).get(`/api/tides/${tideId}/cover`).expect(200);
  assert.equal("pages" in cover.body.data, false);
  assert.equal(
    calls
      .filter(({ url }) => url.pathname.startsWith("/storage/v1/object/sign/"))
      .every(({ body }) => body.expiresIn === 3600),
    true,
  );
  const again = await request(app).get(`/api/tides/${tideId}/slides`).expect(200);
  assert.equal(again.body.data.url, slides.body.data.url);
  assert.equal(calls.filter(({ url }) => url.pathname.startsWith("/storage/v1/object/sign/")).length, 2);
  const none = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/tides" ? json([{ slides_path: null, slides_pages: null }]) : undefined,
  });
  await request(none.app).get(`/api/tides/${tideId}/slides`).expect(404);
});

test("the library filters by topic and search, with search characters made safe", async () => {
  const topic = "60000000-0000-4000-8000-000000000001";
  const { app, calls } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/tides" ? json([]) : undefined) });
  await request(app)
    .get(`/api/tides?category_id=${topic}&q=${encodeURIComponent('tide,%_(pool)*"')}`)
    .expect(200);
  const query = businessCalls(calls)[0].url.searchParams;
  assert.equal(query.get("category_id"), `eq.${topic}`);
  assert.equal(query.get("status"), "eq.published");
  assert.equal(query.get("or"), "(title.ilike.*tide pool*,summary.ilike.*tide pool*)");
  assert.match(query.get("select"), /category:categories\(id,name\)/);
  await request(app).get("/api/tides?category_id=nope").expect(400);
  await request(app).get("/api/tides?progress=started").expect(400);
});

test("progress filters need a signed-in member and use their own completions", async () => {
  const other = "50000000-0000-4000-8000-000000000009";
  await request(fixture().app).get("/api/tides?progress=completed").expect(401);
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/tide_completions") return json([{ tide_id: tideId }, { tide_id: other }]);
      if (url.pathname === "/rest/v1/tides") return json([]);
    },
  });
  await bearer(request(app).get("/api/tides?progress=completed")).expect(200);
  await bearer(request(app).get("/api/tides?progress=incomplete")).expect(200);
  const lists = businessCalls(calls).filter(({ url }) => url.pathname === "/rest/v1/tides");
  assert.equal(lists[0].url.searchParams.get("id"), `in.(${tideId},${other})`);
  assert.equal(lists[1].url.searchParams.get("id"), `not.in.(${tideId},${other})`);
  assert.equal(
    businessCalls(calls)
      .find(({ url }) => url.pathname === "/rest/v1/tide_completions")
      .url.searchParams.get("user_id"),
    `eq.${userId}`,
  );
});

test("library cards get signed cover image links in one storage call", async () => {
  const withCover = { id: tideId, cover_path: `${tideId}/cover-a.png` };
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/tides") return json([withCover, { id: olderTideId, cover_path: null }]);
      if (url.pathname === "/storage/v1/object/sign/tide-assets")
        return json([{ path: withCover.cover_path, signedURL: "/object/sign/tide-assets/a?token=t", error: null }]);
    },
  });
  const response = await request(app).get("/api/tides").expect(200);
  assert.match(response.body.data[0].image_url, /^https?:\/\/.*token=t/);
  assert.equal(response.body.data[1].image_url, null);
  assert.equal(calls.filter(({ url }) => url.pathname === "/storage/v1/object/sign/tide-assets").length, 1);
});

const imageId = "70000000-0000-4000-8000-000000000001";

test("admins upload lesson images with a description and the file is stored in the lesson folder", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url, body }) => {
      if (url.pathname.startsWith("/storage/v1/object/tide-assets/")) return json({ Key: "uploaded" });
      if (url.pathname === "/rest/v1/tides") return json([{ id: tideId }]);
      if (url.pathname === "/rest/v1/rpc/add_tide_image")
        return json({ id: imageId, tide_id: tideId, alt: body.p_alt, object_path: body.p_object_path });
    },
  });
  const response = await bearer(
    request(app).post(`/api/tides/${tideId}/images?alt=${encodeURIComponent("  A shore at low tide ")}`),
  )
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(201);
  assert.deepEqual(response.body.data, { id: imageId, tide_id: tideId, alt: "A shore at low tide" });
  const upload = calls.find(({ url }) => url.pathname.startsWith("/storage/v1/object/tide-assets/"));
  assert.match(upload.url.pathname, new RegExp(`/tide-assets/${tideId}/image-[0-9a-f-]{36}\\.png$`));
  assert.equal(calls.find(({ url }) => url.pathname === "/rest/v1/rpc/add_tide_image").body.p_tide_id, tideId);
});

test("lesson image uploads need a description, an image, and an admin, and clean up when attaching fails", async () => {
  const { app, calls } = fixture({ role: "admin" });
  await request(app)
    .post(`/api/tides/${tideId}/images?alt=x`)
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(401);
  const member = fixture({ role: "user" });
  await bearer(request(member.app).post(`/api/tides/${tideId}/images?alt=x`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(403);
  await bearer(request(member.app).delete(`/api/tides/${tideId}/images/${imageId}`)).expect(403);
  await bearer(request(app).post(`/api/tides/${tideId}/images`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/images?alt=%20%20`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/images?alt=${"a".repeat(201)}`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/images?alt=x`))
    .set("Content-Type", "application/pdf")
    .send(pdfFile)
    .expect(415);
  await bearer(request(app).post(`/api/tides/${tideId}/images?alt=x`))
    .set("Content-Type", "image/png")
    .send(Buffer.alloc(32))
    .expect(400);
  await bearer(request(app).post(`/api/tides/${tideId}/images?alt=x`))
    .set("Content-Type", "image/png")
    .send(Buffer.alloc(5 * 1024 * 1024 + 1))
    .expect(413);
  assert.equal(
    calls.some(({ url }) => url.pathname.startsWith("/storage/")),
    false,
  );
  const failing = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname.startsWith("/storage/v1/object/tide-assets/")) return json({ Key: "uploaded" });
      if (url.pathname === "/storage/v1/object/tide-assets") return json([]);
      if (url.pathname === "/rest/v1/tides") return json([{ id: tideId }]);
      if (url.pathname === "/rest/v1/rpc/add_tide_image")
        return json({ code: "P0001", message: "A lesson can have up to 40 images" }, 400);
    },
  });
  await bearer(request(failing.app).post(`/api/tides/${tideId}/images?alt=x`))
    .set("Content-Type", "image/png")
    .send(pngFile)
    .expect((res) => assert.ok(res.status >= 400));
  assert.ok(
    failing.calls.some(({ method, url }) => method === "DELETE" && url.pathname === "/storage/v1/object/tide-assets"),
  );
});

test("deleting a lesson image removes the row and its file, and only for the lesson in the URL", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/rpc/remove_tide_image")
        return json({ id: imageId, tide_id: tideId, object_path: `${tideId}/image-a.png` });
      if (url.pathname === "/storage/v1/object/tide-assets") return json([]);
    },
  });
  await bearer(request(app).delete(`/api/tides/${tideId}/images/${imageId}`)).expect(204);
  assert.deepEqual(
    calls.find(({ method, url }) => method === "DELETE" && url.pathname === "/storage/v1/object/tide-assets").body
      .prefixes,
    [`${tideId}/image-a.png`],
  );
  await bearer(request(app).delete(`/api/tides/${olderTideId}/images/${imageId}`)).expect(404);
  await bearer(request(app).delete(`/api/tides/${tideId}/images/not-a-uuid`)).expect(400);
});

test("a lesson's images come back with signed links, and a signing failure keeps the descriptions", async () => {
  const rows = [{ id: imageId, alt: "A shore", object_path: `${tideId}/image-a.png` }];
  const { app, calls } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/tide_images") return json(rows);
      if (url.pathname === "/storage/v1/object/sign/tide-assets")
        return json([{ path: rows[0].object_path, signedURL: "/object/sign/tide-assets/a?token=t", error: null }]);
    },
  });
  const response = await request(app).get(`/api/tides/${tideId}/images`).expect(200);
  assert.equal(response.body.data[0].alt, "A shore");
  assert.match(response.body.data[0].url, /token=t/);
  assert.equal(
    businessCalls(calls)
      .find(({ url }) => url.pathname === "/rest/v1/tide_images")
      .url.searchParams.get("tide_id"),
    `eq.${tideId}`,
  );
  const outage = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/tide_images") return json(rows);
      if (url.pathname === "/storage/v1/object/sign/tide-assets") return json({ message: "Unavailable" }, 503);
    },
  });
  assert.equal((await request(outage.app).get(`/api/tides/${tideId}/images`).expect(200)).body.data[0].url, null);
  await request(app).get("/api/tides/not-a-uuid/images").expect(400);
});

test("the lesson schema accepts the chapters switch and rejects other values", async () => {
  const { app } = fixture({
    role: "admin",
    handler: ({ url, body, method }) =>
      url.pathname === "/rest/v1/tides" && method === "POST"
        ? json([{ ...body, id: tideId, updated_at: "2026-11-05T00:00:00.000Z" }], 201)
        : undefined,
  });
  const created = await bearer(request(app).post("/api/admin/tides"))
    .send({ ...lesson, paged: true })
    .expect(201);
  assert.equal(created.body.data.paged, true);
  await bearer(request(app).post("/api/admin/tides"))
    .send({ ...lesson, paged: "yes" })
    .expect(400);
});

test("saving lesson progress needs a signed-in member and a valid chapter, and goes through the save function", async () => {
  const saved = { tide_id: tideId, part: 3, total: 5, updated_at: "2026-11-06T00:00:00Z" };
  await request(fixture().app).put(`/api/tides/${tideId}/progress`).send({ part: 2, total: 5 }).expect(401);
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/save_tide_progress" ? json(saved) : undefined),
  });
  const response = await bearer(request(app).put(`/api/tides/${tideId}/progress`))
    .send({ part: 3, total: 5 })
    .expect(200);
  assert.deepEqual(response.body.data, saved);
  assert.deepEqual(calls.find(({ url }) => url.pathname === "/rest/v1/rpc/save_tide_progress").body, {
    p_tide_id: tideId,
    p_part: 3,
    p_total: 5,
  });
  for (const body of [
    { part: 6, total: 5 },
    { part: 0, total: 5 },
    { part: 1, total: 1 },
    { part: 1.5, total: 5 },
    { part: 2 },
    { part: 2, total: 5, user_id: userId },
    { part: "2", total: 5 },
  ]) {
    await bearer(request(app).put(`/api/tides/${tideId}/progress`))
      .send(body)
      .expect(400);
  }
  await bearer(request(app).put("/api/tides/not-a-uuid/progress")).send({ part: 2, total: 5 }).expect(400);
});

test("a member reads only their own lesson progress", async () => {
  const rows = [{ tide_id: tideId, part: 2, total: 4, updated_at: "2026-11-06T00:00:00Z" }];
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/tide_progress" ? json(rows) : undefined),
  });
  await request(app).get("/api/tide-progress").expect(401);
  const response = await bearer(request(app).get(`/api/tide-progress?tide_ids=${tideId}`)).expect(200);
  assert.deepEqual(response.body.data, rows);
  const query = businessCalls(calls).find(({ url }) => url.pathname === "/rest/v1/tide_progress").url.searchParams;
  assert.equal(query.get("user_id"), `eq.${userId}`);
  assert.equal(query.get("tide_id"), `in.(${tideId})`);
  await bearer(request(app).get("/api/tide-progress?tide_ids=nope")).expect(400);
});

const heldId = "20000000-0000-4000-8000-000000000009";
const reportA = "50000000-0000-4000-8000-000000000001";
const reportB = "50000000-0000-4000-8000-000000000002";

test("moderators cannot see held Traces in the queue but admins can filter to them", async () => {
  const handler = ({ url }) =>
    url.pathname === "/rest/v1/trace_holds"
      ? json([{ trace_id: heldId }])
      : url.pathname === "/rest/v1/traces"
        ? json([])
        : url.pathname === "/rest/v1/reports"
          ? json([])
          : undefined;
  const moderator = fixture({ role: "moderator", handler });
  await bearer(request(moderator.app).get("/api/moderation/traces?hold=only")).expect(200);
  assert.equal(
    businessCalls(moderator.calls)
      .find(({ url }) => url.pathname === "/rest/v1/traces")
      .url.searchParams.get("id"),
    `not.in.(${heldId})`,
  );
  const admin = fixture({ role: "admin", handler });
  await bearer(request(admin.app).get("/api/moderation/traces?hold=only")).expect(200);
  assert.equal(
    businessCalls(admin.calls)
      .find(({ url }) => url.pathname === "/rest/v1/traces")
      .url.searchParams.get("id"),
    `in.(${heldId})`,
  );
  const all = fixture({ role: "admin", handler });
  await bearer(request(all.app).get("/api/moderation/traces")).expect(200);
  assert.equal(
    businessCalls(all.calls).some(({ url }) => url.pathname === "/rest/v1/trace_holds"),
    false,
  );
});

test("staff can hold a Trace and only admins can release it", async () => {
  const handler = ({ url }) =>
    /\/rpc\/(hold_trace|release_trace_hold)$/.test(url.pathname)
      ? json({ id: traceId, status: "pending", version: 4 })
      : undefined;
  const member = fixture();
  await bearer(request(member.app).post(`/api/moderation/traces/${traceId}/hold`))
    .send({ version: 3, reason: "Unsure" })
    .expect(403);
  const moderator = fixture({ role: "moderator", handler });
  await bearer(request(moderator.app).post(`/api/moderation/traces/${traceId}/hold`))
    .send({ version: 3, reason: "  " })
    .expect(400);
  await bearer(request(moderator.app).post(`/api/moderation/traces/${traceId}/hold`))
    .send({ version: 3, reason: "Unsure about the pin" })
    .expect(200);
  assert.deepEqual(businessCalls(moderator.calls).find(({ url }) => url.pathname.endsWith("/hold_trace")).body, {
    p_id: traceId,
    p_version: 3,
    p_reason: "Unsure about the pin",
  });
  await bearer(request(moderator.app).post(`/api/moderation/traces/${traceId}/release-hold`)).expect(403);
  const admin = fixture({ role: "admin", handler });
  await bearer(request(admin.app).post(`/api/moderation/traces/${traceId}/release-hold`)).expect(200);
});

test("grouped report decisions validate ids and pass one reason to the database", async () => {
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/resolve_reports" ? json(2) : undefined),
  });
  await bearer(request(app).post("/api/moderation/reports/resolve"))
    .send({ ids: [], remove_content: true, reason: "x" })
    .expect(400);
  await bearer(request(app).post("/api/moderation/reports/resolve"))
    .send({ ids: ["nope"], remove_content: true, reason: "x" })
    .expect(400);
  await bearer(request(app).post("/api/moderation/reports/resolve"))
    .send({ ids: [reportA], remove_content: true, reason: " " })
    .expect(400);
  const response = await bearer(request(app).post("/api/moderation/reports/resolve"))
    .send({ ids: [reportA, reportB, reportA], remove_content: false, reason: "Fine" })
    .expect(200);
  assert.equal(response.body.data.resolved, 2);
  assert.deepEqual(businessCalls(calls).find(({ url }) => url.pathname.endsWith("/resolve_reports")).body, {
    p_ids: [reportA, reportB],
    p_remove_content: false,
    p_reason: "Fine",
  });
});

test("saved reasons belong to the signed-in moderator and are capped", async () => {
  const member = fixture();
  await bearer(request(member.app).get("/api/moderation/reason-templates")).expect(403);
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url, method }) =>
      url.pathname === "/rest/v1/moderator_reason_templates"
        ? json(method === "POST" ? [{ id: reportA, kind: "review", body: "Blur the pin" }] : [])
        : undefined,
  });
  await bearer(request(app).get("/api/moderation/reason-templates?kind=report")).expect(200);
  const list = businessCalls(calls)[0].url.searchParams;
  assert.equal(list.get("owner_id"), `eq.${userId}`);
  assert.equal(list.get("kind"), "eq.report");
  await bearer(request(app).post("/api/moderation/reason-templates")).send({ kind: "other", body: "x" }).expect(400);
  await bearer(request(app).post("/api/moderation/reason-templates"))
    .send({ kind: "review", body: "Blur the pin" })
    .expect(201);
  await bearer(request(app).delete(`/api/moderation/reason-templates/${reportA}`)).expect(204);
  const full = fixture({
    role: "moderator",
    handler: ({ url, method }) =>
      url.pathname === "/rest/v1/moderator_reason_templates" && method === "GET"
        ? json(
            Array.from({ length: 30 }, (_, index) => ({
              id: `60000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
            })),
          )
        : undefined,
  });
  const response = await bearer(request(full.app).post("/api/moderation/reason-templates"))
    .send({ kind: "review", body: "One more" })
    .expect(409);
  assert.equal(response.body.error.code, "LIMIT_REACHED");
});

test("author summary is staff-only and history can be limited to the current moderator", async () => {
  const member = fixture();
  await bearer(request(member.app).get(`/api/moderation/authors/${userId}/summary`)).expect(403);
  const { app, calls } = fixture({
    role: "moderator",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/staff_author_summary"
        ? json({ traces: 3 })
        : url.pathname === "/rest/v1/moderation_actions"
          ? json([])
          : undefined,
  });
  const summary = await bearer(request(app).get(`/api/moderation/authors/${userId}/summary`)).expect(200);
  assert.equal(summary.body.data.traces, 3);
  await bearer(request(app).get("/api/moderation/history?mine=true")).expect(200);
  assert.equal(
    businessCalls(calls)
      .find(({ url }) => url.pathname === "/rest/v1/moderation_actions")
      .url.searchParams.get("actor_id"),
    `eq.${userId}`,
  );
});

test("the pending queue lists Traces with open reports first and can show only those", async () => {
  const older = { id: "20000000-0000-4000-8000-0000000000a1", submitted_at: "2026-10-01T00:00:00Z" };
  const flagged = { id: "20000000-0000-4000-8000-0000000000a2", submitted_at: "2026-10-20T00:00:00Z" };
  const handler = ({ url }) =>
    url.pathname === "/rest/v1/trace_holds"
      ? json([])
      : url.pathname === "/rest/v1/traces"
        ? json([older, flagged])
        : url.pathname === "/rest/v1/reports"
          ? json([{ trace_id: flagged.id }, { trace_id: flagged.id }])
          : undefined;
  const { app } = fixture({ role: "moderator", handler });
  const all = await bearer(request(app).get("/api/moderation/traces")).expect(200);
  assert.deepEqual(
    all.body.data.map((row) => [row.id, row.report_count]),
    [
      [flagged.id, 2],
      [older.id, 0],
    ],
  );
  const only = await bearer(request(app).get("/api/moderation/traces?flag=only")).expect(200);
  assert.deepEqual(
    only.body.data.map((row) => row.id),
    [flagged.id],
  );
  const second = await bearer(request(app).get("/api/moderation/traces?limit=1&offset=1")).expect(200);
  assert.deepEqual(
    second.body.data.map((row) => row.id),
    [older.id],
  );
});

test("Tide Energy is off unless ENERGY_ENABLED is exactly true or false", () => {
  const base = { SUPABASE_URL: config.url, SUPABASE_PUBLISHABLE_KEY: config.key };
  assert.equal(readConfig({}).energyEnabled, false);
  assert.equal(readConfig(base).energyEnabled, false);
  assert.equal(readConfig({ ...base, ENERGY_ENABLED: "false" }).energyEnabled, false);
  assert.equal(readConfig({ ...base, ENERGY_ENABLED: "true" }).energyEnabled, true);
  assert.equal(readConfig({ ...base, ENERGY_ENABLED: " TRUE " }).energyEnabled, true);
  for (const bad of ["1", "yes", "on", "enabled"])
    assert.throws(() => readConfig({ ...base, ENERGY_ENABLED: bad }), /ENERGY_ENABLED/);
});

test("every Tide Energy route answers 404 while the flag is off, before sign-in and without calling Supabase", async () => {
  const { app, calls } = fixture({ role: "admin" });
  const routes = [
    ["get", "/api/energy"],
    ["get", "/api/energy?kind=trace"],
    ["get", "/api/energy/quiz-ready"],
    ["get", "/api/admin/energy-settings"],
    ["put", "/api/admin/energy-settings"],
    ["get", `/api/moderation/energy/awards?trace_ids=${traceId}`],
    ["post", `/api/moderation/energy/awards/${traceId}/flags`],
    ["get", "/api/moderation/energy/flags"],
    ["get", "/api/admin/energy/activity"],
    ["get", `/api/admin/energy/awards/${traceId}`],
    ["post", `/api/admin/energy/flags/${traceId}/dismiss`],
    ["post", `/api/admin/energy/awards/${traceId}/reverse`],
  ];
  for (const [method, path] of routes) {
    const anonymous = await request(app)[method](path).send({ active: true }).expect(404);
    assert.equal(anonymous.body.error.code, "NOT_FOUND");
    await bearer(request(app)[method](path)).send({ active: true }).expect(404);
  }
  assert.equal(calls.length, 0);
});

test("members read their own energy through the database function with a validated page", async () => {
  const energy = { balance: 25, active: true, items: [] };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_my_energy" ? json(energy) : undefined),
  });
  await request(app).get("/api/energy").expect(401);
  const response = await bearer(request(app).get("/api/energy")).expect(200);
  assert.deepEqual(response.body.data, energy);
  assert.deepEqual(businessCalls(calls)[0].body, { p_limit: 20, p_offset: 0, p_kind: null });
  await bearer(request(app).get("/api/energy?limit=5&offset=10&kind=quiz")).expect(200);
  assert.deepEqual(businessCalls(calls)[1].body, { p_limit: 5, p_offset: 10, p_kind: "quiz" });
  const before = businessCalls(calls).length;
  for (const query of ["kind=everything", "limit=0", "limit=51", "offset=-1", "user_id=" + userId])
    await bearer(request(app).get(`/api/energy?${query}`)).expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("members read the quiz-ready card through the database function", async () => {
  const card = {
    state: "ready",
    tide_id: "11111111-1111-4111-8111-111111111111",
    title: "Mangroves",
    active: true,
    earned: null,
  };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_quiz_ready" ? json(card) : undefined),
  });
  await request(app).get("/api/energy/quiz-ready").expect(401);
  const response = await bearer(request(app).get("/api/energy/quiz-ready")).expect(200);
  assert.deepEqual(response.body.data, card);
  assert.equal(businessCalls(calls).length, 1);
  await bearer(request(app).get("/api/energy/quiz-ready?user_id=" + userId)).expect(400);
  assert.equal(businessCalls(calls).length, 1);
});

test("suspended members cannot read energy", async () => {
  const { app, calls } = fixture({ appConfig: energyConfig, status: "suspended" });
  await bearer(request(app).get("/api/energy")).expect(403);
  assert.equal(businessCalls(calls).length, 0);
});

test("only staff read award status, and the Trace list is validated", async () => {
  const status = {
    active: true,
    awards: [
      {
        trace_id: traceId,
        ledger_id: "22222222-2222-4222-8222-222222222222",
        amount: 20,
        reversed: false,
        open_flag: false,
        my_flags: [],
      },
    ],
  };
  const handler = ({ url }) => (url.pathname === "/rest/v1/rpc/staff_energy_awards" ? json(status) : undefined);
  const member = fixture({ appConfig: energyConfig, role: "user", handler });
  await bearer(request(member.app).get(`/api/moderation/energy/awards?trace_ids=${traceId}`)).expect(403);
  assert.equal(businessCalls(member.calls).length, 0);
  for (const role of ["moderator", "admin"]) {
    const { app, calls } = fixture({ appConfig: energyConfig, role, handler });
    await request(app).get(`/api/moderation/energy/awards?trace_ids=${traceId}`).expect(401);
    const response = await bearer(
      request(app).get(`/api/moderation/energy/awards?trace_ids=${traceId},${traceId}`),
    ).expect(200);
    assert.deepEqual(response.body.data, status);
    assert.deepEqual(businessCalls(calls)[0].body, { p_trace_ids: [traceId, traceId] });
    const before = businessCalls(calls).length;
    const tooMany = Array.from({ length: 101 }, () => traceId).join(",");
    for (const query of [
      "",
      "trace_ids=",
      "trace_ids=not-a-uuid",
      `trace_ids=${tooMany}`,
      `trace_ids=${traceId}&user_id=${userId}`,
    ])
      await bearer(request(app).get(`/api/moderation/energy/awards?${query}`)).expect(400);
    assert.equal(businessCalls(calls).length, before);
  }
});

test("staff flag an award with a trimmed reason, and the database decides everything else", async () => {
  const ledgerId = "22222222-2222-4222-8222-222222222222";
  const flag = {
    id: "33333333-3333-4333-8333-333333333333",
    ledger_id: ledgerId,
    status: "open",
    reason: "Looks copied",
  };
  const member = fixture({ appConfig: energyConfig, role: "user" });
  await bearer(request(member.app).post(`/api/moderation/energy/awards/${ledgerId}/flags`))
    .send({ reason: "No" })
    .expect(403);
  assert.equal(businessCalls(member.calls).length, 0);
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "moderator",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/flag_energy_award" ? json(flag) : undefined),
  });
  await request(app)
    .post(`/api/moderation/energy/awards/${ledgerId}/flags`)
    .send({ reason: "Looks copied" })
    .expect(401);
  const response = await bearer(request(app).post(`/api/moderation/energy/awards/${ledgerId}/flags`))
    .send({ reason: "  Looks copied  " })
    .expect(201);
  assert.deepEqual(response.body.data, flag);
  assert.deepEqual(businessCalls(calls)[0].body, { p_ledger_id: ledgerId, p_reason: "Looks copied" });
  const before = businessCalls(calls).length;
  const bodies = [
    {},
    { reason: "" },
    { reason: "   " },
    { reason: "x".repeat(2001) },
    { reason: "Fine", amount: 0 },
    { reason: "Fine", flagged_by: userId },
  ];
  for (const body of bodies)
    await bearer(request(app).post(`/api/moderation/energy/awards/${ledgerId}/flags`))
      .send(body)
      .expect(400);
  await bearer(request(app).post("/api/moderation/energy/awards/not-a-uuid/flags"))
    .send({ reason: "Fine" })
    .expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("a second open flag and a flag on your own award come back as clear errors", async () => {
  const ledgerId = "22222222-2222-4222-8222-222222222222";
  const duplicate = fixture({
    appConfig: energyConfig,
    role: "moderator",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/flag_energy_award"
        ? json({ code: "23505", message: "This award already has an open flag" }, 409)
        : undefined,
  });
  const second = await bearer(request(duplicate.app).post(`/api/moderation/energy/awards/${ledgerId}/flags`))
    .send({ reason: "Again" })
    .expect(409);
  assert.equal(second.body.error.code, "ALREADY_EXISTS");
  const own = fixture({
    appConfig: energyConfig,
    role: "moderator",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/flag_energy_award"
        ? json({ code: "42501", message: "Cannot flag your own award" }, 403)
        : undefined,
  });
  const forbidden = await bearer(request(own.app).post(`/api/moderation/energy/awards/${ledgerId}/flags`))
    .send({ reason: "Mine" })
    .expect(403);
  assert.equal(forbidden.body.error.code, "FORBIDDEN");
});

test("staff read their own flags with a validated page", async () => {
  const flags = [{ id: "33333333-3333-4333-8333-333333333333", status: "open", title: "Reef survey" }];
  const handler = ({ url }) => (url.pathname === "/rest/v1/rpc/staff_my_energy_flags" ? json(flags) : undefined);
  const member = fixture({ appConfig: energyConfig, role: "user", handler });
  await bearer(request(member.app).get("/api/moderation/energy/flags")).expect(403);
  const { app, calls } = fixture({ appConfig: energyConfig, role: "moderator", handler });
  await request(app).get("/api/moderation/energy/flags").expect(401);
  const response = await bearer(request(app).get("/api/moderation/energy/flags")).expect(200);
  assert.deepEqual(response.body.data, flags);
  assert.deepEqual(businessCalls(calls)[0].body, { p_limit: 20, p_offset: 0 });
  await bearer(request(app).get("/api/moderation/energy/flags?limit=5&offset=10")).expect(200);
  assert.deepEqual(businessCalls(calls)[1].body, { p_limit: 5, p_offset: 10 });
  const before = businessCalls(calls).length;
  for (const query of ["limit=0", "limit=51", "offset=-1", "status=open"])
    await bearer(request(app).get(`/api/moderation/energy/flags?${query}`)).expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("only admins read energy activity and award cases, with a validated page", async () => {
  const activity = {
    active: true,
    totals: { open_flags: 1, awards: 3, energy_issued: 45, reversals: 0 },
    open_flags: [],
    awards: [],
  };
  const handler = ({ url }) =>
    url.pathname === "/rest/v1/rpc/admin_energy_activity"
      ? json(activity)
      : url.pathname === "/rest/v1/rpc/admin_energy_award"
        ? json({ id: ledgerId, flags: [] })
        : undefined;
  const ledgerId = "22222222-2222-4222-8222-222222222222";
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ appConfig: energyConfig, role, handler });
    await bearer(request(app).get("/api/admin/energy/activity")).expect(403);
    await bearer(request(app).get(`/api/admin/energy/awards/${ledgerId}`)).expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
  const { app, calls } = fixture({ appConfig: energyConfig, role: "admin", handler });
  await request(app).get("/api/admin/energy/activity").expect(401);
  const response = await bearer(request(app).get("/api/admin/energy/activity")).expect(200);
  assert.deepEqual(response.body.data, activity);
  assert.deepEqual(businessCalls(calls)[0].body, { p_limit: 20, p_offset: 0, p_kind: null });
  await bearer(request(app).get("/api/admin/energy/activity?limit=5&offset=10&kind=quiz")).expect(200);
  assert.deepEqual(businessCalls(calls)[1].body, { p_limit: 5, p_offset: 10, p_kind: "quiz" });
  await bearer(request(app).get(`/api/admin/energy/awards/${ledgerId}`)).expect(200);
  assert.deepEqual(businessCalls(calls)[2].body, { p_ledger_id: ledgerId });
  const before = businessCalls(calls).length;
  for (const query of ["kind=everything", "limit=0", "limit=51", "offset=-1", "owner_id=" + userId])
    await bearer(request(app).get(`/api/admin/energy/activity?${query}`)).expect(400);
  await bearer(request(app).get("/api/admin/energy/awards/not-a-uuid")).expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("only admins dismiss a flag or reverse an award, each with a trimmed reason and nothing else", async () => {
  const id = "22222222-2222-4222-8222-222222222222";
  const handler = ({ url }) =>
    /\/(dismiss_energy_flag|reverse_energy_award)$/.test(url.pathname) ? json({ id, status: "done" }) : undefined;
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ appConfig: energyConfig, role, handler });
    await bearer(request(app).post(`/api/admin/energy/flags/${id}/dismiss`))
      .send({ reason: "Fine" })
      .expect(403);
    await bearer(request(app).post(`/api/admin/energy/awards/${id}/reverse`))
      .send({ reason: "Fine" })
      .expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
  const { app, calls } = fixture({ appConfig: energyConfig, role: "admin", handler });
  await request(app).post(`/api/admin/energy/awards/${id}/reverse`).send({ reason: "Fine" }).expect(401);
  await bearer(request(app).post(`/api/admin/energy/flags/${id}/dismiss`))
    .send({ reason: "  Original photo  " })
    .expect(200);
  assert.deepEqual(businessCalls(calls)[0].body, { p_flag_id: id, p_reason: "Original photo" });
  await bearer(request(app).post(`/api/admin/energy/awards/${id}/reverse`))
    .send({ reason: "  Copied from a website  " })
    .expect(200);
  assert.deepEqual(businessCalls(calls)[1].body, { p_ledger_id: id, p_reason: "Copied from a website" });
  const before = businessCalls(calls).length;
  const bodies = [
    {},
    { reason: "" },
    { reason: "   " },
    { reason: "x".repeat(2001) },
    { reason: "Fine", amount: 0 },
    { reason: "Fine", owner_id: userId },
  ];
  for (const body of bodies) {
    await bearer(request(app).post(`/api/admin/energy/flags/${id}/dismiss`))
      .send(body)
      .expect(400);
    await bearer(request(app).post(`/api/admin/energy/awards/${id}/reverse`))
      .send(body)
      .expect(400);
  }
  await bearer(request(app).post("/api/admin/energy/awards/not-a-uuid/reverse")).send({ reason: "Fine" }).expect(400);
  await bearer(request(app).post("/api/admin/energy/flags/not-a-uuid/dismiss")).send({ reason: "Fine" }).expect(400);
  assert.equal(businessCalls(calls).length, before);
});

test("reversing twice, your own award, and an unknown award come back as clear errors", async () => {
  const id = "22222222-2222-4222-8222-222222222222";
  const failing = (code, message, status) =>
    fixture({
      appConfig: energyConfig,
      role: "admin",
      handler: ({ url }) =>
        url.pathname.endsWith("/reverse_energy_award") ? json({ code, message }, status) : undefined,
    });
  const twice = await bearer(
    request(failing("22023", "This award was already reversed", 400).app).post(
      `/api/admin/energy/awards/${id}/reverse`,
    ),
  )
    .send({ reason: "Again" })
    .expect(400);
  assert.equal(twice.body.error.code, "INVALID_DATA");
  const own = await bearer(
    request(failing("42501", "Cannot reverse your own award", 403).app).post(`/api/admin/energy/awards/${id}/reverse`),
  )
    .send({ reason: "Mine" })
    .expect(403);
  assert.equal(own.body.error.code, "FORBIDDEN");
  const missing = await bearer(
    request(failing("P0002", "Award not found", 404).app).post(`/api/admin/energy/awards/${id}/reverse`),
  )
    .send({ reason: "Gone" })
    .expect(404);
  assert.equal(missing.body.error.code, "NOT_FOUND");
});

test("only admins read and change the Tide Energy switch", async () => {
  const settings = { active: false, activated_at: null, updated_at: null, updated_by_name: null };
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ appConfig: energyConfig, role });
    await bearer(request(app).get("/api/admin/energy-settings")).expect(403);
    await bearer(request(app).put("/api/admin/energy-settings")).send({ active: true }).expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url, body }) => {
      if (url.pathname === "/rest/v1/rpc/get_energy_settings") return json(settings);
      if (url.pathname === "/rest/v1/rpc/set_energy_active") return json({ ...settings, active: body.p_active });
    },
  });
  await request(app).get("/api/admin/energy-settings").expect(401);
  assert.deepEqual((await bearer(request(app).get("/api/admin/energy-settings")).expect(200)).body.data, settings);
  assert.equal(
    (await bearer(request(app).put("/api/admin/energy-settings")).send({ active: true }).expect(200)).body.data.active,
    true,
  );
  assert.deepEqual(businessCalls(calls).at(-1).body, { p_active: true });
  assert.equal(
    (await bearer(request(app).put("/api/admin/energy-settings")).send({ active: false }).expect(200)).body.data.active,
    false,
  );
  assert.deepEqual(businessCalls(calls).at(-1).body, { p_active: false });
});

test("the Tide Energy switch rejects anything but a boolean active field", async () => {
  const { app, calls } = fixture({ appConfig: energyConfig, role: "admin" });
  for (const body of [
    {},
    { active: "true" },
    { active: 1 },
    { active: null },
    { active: true, activated_at: "2020-01-01T00:00:00Z" },
    { activated_at: "2020-01-01T00:00:00Z" },
  ]) {
    await bearer(request(app).put("/api/admin/energy-settings")).send(body).expect(400);
  }
  assert.equal(businessCalls(calls).length, 0);
});

test("the database refuses a stray energy setting save and the API reports it", async () => {
  const { app } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/set_energy_active"
        ? json({ code: "22023", message: "Invalid energy settings" }, 400)
        : undefined,
  });
  const response = await bearer(request(app).put("/api/admin/energy-settings")).send({ active: true }).expect(400);
  assert.equal(response.body.error.code, "INVALID_DATA");
});

const quizQuestion = (n) => ({
  prompt: `Question ${n}`,
  options: ["A", "B", "C", "D"],
  correct: n % 4,
  explanation: `Because ${n}`,
});
const fullQuiz = [1, 2, 3, 4, 5].map(quizQuestion);
const quizPath = `/api/admin/tides/${tideId}/quiz`;

test("quiz authoring routes answer 404 while the flag is off and leave other admin routes alone", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/tides" ? json([{ id: tideId }]) : undefined),
  });
  for (const [method, path] of [
    ["get", quizPath],
    ["put", quizPath],
    ["post", `${quizPath}/unpublish`],
  ]) {
    await request(app)[method](path).send({}).expect(404);
    const signedIn = await bearer(request(app)[method](path)).send({}).expect(404);
    assert.equal(signedIn.body.error.code, "NOT_FOUND");
  }
  assert.equal(calls.length, 0);
  await bearer(request(app).get(`/api/admin/tides/${tideId}`)).expect(200);
});

test("only admins reach the quiz authoring routes", async () => {
  for (const role of ["user", "moderator"]) {
    const { app, calls } = fixture({ appConfig: energyConfig, role });
    await bearer(request(app).get(quizPath)).expect(403);
    await bearer(request(app).put(quizPath)).send({ version: null, publish: false, questions: [] }).expect(403);
    await bearer(request(app).post(`${quizPath}/unpublish`))
      .send({ version: 1 })
      .expect(403);
    assert.equal(businessCalls(calls).length, 0);
  }
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_get_tide_quiz" ? json({ exists: false }) : undefined),
  });
  await request(app).get(quizPath).expect(401);
  assert.equal(businessCalls(calls).length, 0);
});

test("the editor loads a quiz with its key through the admin function", async () => {
  const quiz = {
    tide_id: tideId,
    exists: true,
    status: "draft",
    version: 2,
    questions: fullQuiz.map((q, i) => ({ id: `q${i}`, position: i + 1, ...q })),
  };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_get_tide_quiz" ? json(quiz) : undefined),
  });
  const response = await bearer(request(app).get(quizPath)).expect(200);
  assert.deepEqual(response.body.data, quiz);
  assert.deepEqual(businessCalls(calls)[0].body, { p_tide_id: tideId });
  await bearer(request(app).get("/api/admin/tides/not-a-uuid/quiz")).expect(400);
  assert.equal(businessCalls(calls).length, 1);
});

test("saving a quiz passes the version, publish choice and questions to the database", async () => {
  const saved = { tide_id: tideId, exists: true, status: "published", version: 3, questions: [] };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_save_tide_quiz" ? json(saved) : undefined),
  });
  const response = await bearer(request(app).put(quizPath))
    .send({ version: 2, publish: true, questions: fullQuiz })
    .expect(200);
  assert.deepEqual(response.body.data, saved);
  assert.deepEqual(businessCalls(calls)[0].body, {
    p_tide_id: tideId,
    p_expected_version: 2,
    p_questions: fullQuiz,
    p_publish: true,
  });
  // A first draft has no version yet, and may be partial or empty.
  const partial = [{ prompt: "Only a prompt", options: ["", "", "", ""], correct: null, explanation: "" }];
  await bearer(request(app).put(quizPath)).send({ version: null, publish: false, questions: partial }).expect(200);
  assert.deepEqual(businessCalls(calls)[1].body, {
    p_tide_id: tideId,
    p_expected_version: null,
    p_questions: partial,
    p_publish: false,
  });
  await bearer(request(app).put(quizPath)).send({ version: null, publish: false, questions: [] }).expect(200);
  assert.deepEqual(businessCalls(calls)[2].body.p_questions, []);
});

test("quiz saves reject malformed bodies before calling the database", async () => {
  const { app, calls } = fixture({ appConfig: energyConfig, role: "admin" });
  const q = quizQuestion(1);
  const bodies = [
    {},
    { version: null, publish: false },
    { version: null, questions: [] },
    { version: 0, publish: false, questions: [] },
    { version: "2", publish: false, questions: [] },
    { version: 1.5, publish: false, questions: [] },
    { version: null, publish: "yes", questions: [] },
    { version: null, publish: false, questions: [1, 2, 3, 4, 5, 6].map(quizQuestion) },
    { version: null, publish: false, questions: [{ ...q, options: ["A", "B", "C"] }] },
    { version: null, publish: false, questions: [{ ...q, options: ["A", "B", "C", "D", "E"] }] },
    { version: null, publish: false, questions: [{ ...q, correct: 4 }] },
    { version: null, publish: false, questions: [{ ...q, correct: -1 }] },
    { version: null, publish: false, questions: [{ ...q, correct: 1.5 }] },
    { version: null, publish: false, questions: [{ ...q, correct: "1" }] },
    { version: null, publish: false, questions: [{ ...q, prompt: "x".repeat(501) }] },
    { version: null, publish: false, questions: [{ ...q, explanation: "x".repeat(1001) }] },
    { version: null, publish: false, questions: [{ ...q, options: ["A", "B", "C", 4] }] },
    { version: null, publish: false, questions: [{ ...q, id: "q1" }] },
    { version: null, publish: false, questions: [{ prompt: "No options" }] },
    { version: null, publish: false, questions: [], status: "published" },
  ];
  for (const body of bodies) await bearer(request(app).put(quizPath)).send(body).expect(400);
  await bearer(request(app).put("/api/admin/tides/not-a-uuid/quiz"))
    .send({ version: null, publish: false, questions: [] })
    .expect(400);
  assert.equal(businessCalls(calls).length, 0);
});

test("quiz saves report a stale version, a missing lesson and rejected content", async () => {
  const cases = [
    ["40001", 409, "STALE_VERSION"],
    ["P0002", 404, "NOT_FOUND"],
    ["22023", 400, "INVALID_DATA"],
    ["42501", 403, "FORBIDDEN"],
  ];
  for (const [code, status, apiCode] of cases) {
    const { app } = fixture({
      appConfig: energyConfig,
      role: "admin",
      handler: ({ url }) =>
        url.pathname === "/rest/v1/rpc/admin_save_tide_quiz" ? json({ code, message: "refused" }, 400) : undefined,
    });
    const response = await bearer(request(app).put(quizPath))
      .send({ version: 1, publish: true, questions: fullQuiz })
      .expect(status);
    assert.equal(response.body.error.code, apiCode);
  }
});

test("unpublishing a quiz sends only the version it was loaded at", async () => {
  const saved = { tide_id: tideId, exists: true, status: "draft", version: 4, questions: [] };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_unpublish_tide_quiz" ? json(saved) : undefined),
  });
  const response = await bearer(request(app).post(`${quizPath}/unpublish`))
    .send({ version: 3 })
    .expect(200);
  assert.deepEqual(response.body.data, saved);
  assert.deepEqual(businessCalls(calls)[0].body, { p_tide_id: tideId, p_expected_version: 3 });
  const before = businessCalls(calls).length;
  for (const body of [
    {},
    { version: 0 },
    { version: "3" },
    { version: 3, questions: [] },
    { version: 3, status: "draft" },
  ]) {
    await bearer(request(app).post(`${quizPath}/unpublish`))
      .send(body)
      .expect(400);
  }
  assert.equal(businessCalls(calls).length, before);
  const stale = fixture({
    appConfig: energyConfig,
    role: "admin",
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/admin_unpublish_tide_quiz"
        ? json({ code: "40001", message: "stale" }, 400)
        : undefined,
  });
  await bearer(request(stale.app).post(`${quizPath}/unpublish`))
    .send({ version: 3 })
    .expect(409);
});

const memberQuizPath = `/api/tides/${tideId}/quiz`;
const attemptsPath = `${memberQuizPath}/attempts`;

test("member quiz routes answer 404 while the flag is off and leave lesson routes alone", async () => {
  const { app, calls } = fixture({ role: "user" });
  for (const [method, path] of [
    ["get", memberQuizPath],
    ["post", attemptsPath],
  ]) {
    await request(app)[method](path).send({}).expect(404);
    const signedIn = await bearer(request(app)[method](path)).send({}).expect(404);
    assert.equal(signedIn.body.error.code, "NOT_FOUND");
  }
  assert.equal(calls.length, 0);
});

test("a signed-in member loads the quiz without its key through the database function", async () => {
  const quiz = {
    tide_id: tideId,
    version: 2,
    passed: false,
    retry_after: 0,
    questions: [{ id: "q1", position: 1, prompt: "Which?", options: ["A", "B", "C", "D"] }],
  };
  for (const role of ["user", "moderator", "admin"]) {
    const { app, calls } = fixture({
      appConfig: energyConfig,
      role,
      handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_tide_quiz" ? json(quiz) : undefined),
    });
    const response = await bearer(request(app).get(memberQuizPath)).expect(200);
    assert.deepEqual(response.body.data, quiz);
    assert.deepEqual(businessCalls(calls)[0].body, { p_tide_id: tideId });
  }
  const { app, calls } = fixture({ appConfig: energyConfig, role: "user" });
  await request(app).get(memberQuizPath).expect(401);
  await bearer(request(app).get("/api/tides/not-a-uuid/quiz")).expect(400);
  assert.equal(businessCalls(calls).length, 0);
});

test("quiz attempts pass the version and five answers and return only the outcome", async () => {
  const outcome = { passed: true, first_pass: true, awarded: true, amount: 15, retry_after: 0 };
  const { app, calls } = fixture({
    appConfig: energyConfig,
    role: "user",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/submit_tide_quiz" ? json(outcome) : undefined),
  });
  const response = await bearer(request(app).post(attemptsPath))
    .send({ version: 3, answers: [0, 1, 2, 3, 0] })
    .expect(200);
  assert.deepEqual(response.body.data, outcome);
  assert.deepEqual(businessCalls(calls)[0].body, { p_tide_id: tideId, p_version: 3, p_answers: [0, 1, 2, 3, 0] });
});

test("quiz attempts reject malformed bodies and never accept a score or an owner", async () => {
  const { app, calls } = fixture({ appConfig: energyConfig, role: "user" });
  const bodies = [
    {},
    { version: 1 },
    { answers: [0, 0, 0, 0, 0] },
    { version: 0, answers: [0, 0, 0, 0, 0] },
    { version: "1", answers: [0, 0, 0, 0, 0] },
    { version: 1.5, answers: [0, 0, 0, 0, 0] },
    { version: 1, answers: [0, 0, 0, 0] },
    { version: 1, answers: [0, 0, 0, 0, 0, 0] },
    { version: 1, answers: [0, 0, 0, 0, 4] },
    { version: 1, answers: [0, 0, 0, 0, -1] },
    { version: 1, answers: [0, 0, 0, 0, 1.5] },
    { version: 1, answers: [0, 0, 0, 0, "1"] },
    { version: 1, answers: [0, 0, 0, 0, null] },
    { version: 1, answers: [0, 0, 0, 0, 0], score: 5 },
    { version: 1, answers: [0, 0, 0, 0, 0], user_id: tideId },
  ];
  for (const body of bodies) await bearer(request(app).post(attemptsPath)).send(body).expect(400);
  await bearer(request(app).post("/api/tides/not-a-uuid/quiz/attempts"))
    .send({ version: 1, answers: [0, 0, 0, 0, 0] })
    .expect(400);
  assert.equal(businessCalls(calls).length, 0);
});

test("quiz attempts report a changed quiz, a cooldown with seconds left, and missing access", async () => {
  const attempt = (error) => {
    const { app } = fixture({
      appConfig: energyConfig,
      role: "user",
      handler: ({ url }) => (url.pathname === "/rest/v1/rpc/submit_tide_quiz" ? json(error, 400) : undefined),
    });
    return bearer(request(app).post(attemptsPath)).send({ version: 1, answers: [0, 0, 0, 0, 0] });
  };
  const stale = await attempt({ code: "40001", message: "Quiz changed." }).expect(409);
  assert.equal(stale.body.error.code, "STALE_VERSION");
  const cooling = await attempt({ code: "TT429", message: "Try again in 17 seconds", details: "17" }).expect(429);
  assert.equal(cooling.body.error.code, "QUIZ_COOLDOWN");
  assert.deepEqual(cooling.body.error.details, { retry_after: 17 });
  const noDetail = await attempt({ code: "TT429", message: "Try again" }).expect(429);
  assert.deepEqual(noDetail.body.error.details, { retry_after: 30 });
  await attempt({ code: "42501", message: "Complete the lesson before the quiz" }).expect(403);
  await attempt({ code: "P0002", message: "Quiz is not available" }).expect(404);
  await attempt({ code: "22023", message: "Answer all five questions" }).expect(400);
});

// Speed S1: lists and Trace pages send photo links with their rows, so cards need no /media/:id/url call each.
const otherTraceId = "20000000-0000-4000-8000-000000000002";
const mediaFile = (id, sort_order, extra = {}) => {
  const base = `${userId}/${id.slice(-4)}/photo-${sort_order}`;
  return {
    id,
    trace_id: traceId,
    object_path: `${base}.jpg`,
    mime_type: "image/jpeg",
    sort_order,
    thumb_path: `${base}.thumb.webp`,
    display_path: `${base}.display.webp`,
    ...extra,
  };
};
const traceRow = (id, status, trace_media, extra = {}) => ({
  id,
  status,
  is_hidden: false,
  deleted_at: null,
  author_id: userId,
  author: { id: userId, display_name: "Member", avatar_path: null },
  trace_media,
  ...extra,
});
const signBatch = (url, body) =>
  url.pathname === "/storage/v1/object/sign/trace-media"
    ? json(body.paths.map((path) => ({ path, signedURL: `/object/sign/trace-media/${path}?token=t`, error: null })))
    : undefined;
const signedPaths = (calls) =>
  calls.filter(({ url }) => url.pathname === "/storage/v1/object/sign/trace-media").map(({ body }) => body.paths);

test("the archive sends each Trace's first photo as a thumbnail link, signed in one storage call and reused", async () => {
  const later = mediaFile("40000000-0000-4000-8000-00000000000a", 1);
  const firstPhoto = mediaFile("40000000-0000-4000-8000-00000000000b", 0);
  const video = {
    ...mediaFile("40000000-0000-4000-8000-00000000000c", -1),
    mime_type: "video/mp4",
    object_path: `${userId}/v.mp4`,
    thumb_path: null,
    display_path: null,
  };
  const noThumb = mediaFile("40000000-0000-4000-8000-00000000000d", 0, { thumb_path: null });
  const rows = [
    traceRow(traceId, "approved", [later, video, firstPhoto]),
    traceRow(otherTraceId, "approved", [noThumb]),
    traceRow("20000000-0000-4000-8000-000000000003", "approved", []),
  ];
  const { app, calls } = fixture({
    handler: ({ url, body }) => (url.pathname === "/rest/v1/traces" ? json(rows) : signBatch(url, body)),
  });
  const response = await request(app).get("/api/traces").expect(200);
  assert.deepEqual(signedPaths(calls), [[firstPhoto.thumb_path, noThumb.display_path]]);
  const [first, second, empty] = response.body.data;
  const linked = first.trace_media.find((item) => item.id === firstPhoto.id);
  assert.match(linked.thumb_url, new RegExp(`${firstPhoto.thumb_path}\\?token=t$`));
  assert.ok(linked.link_expires_in > 15 * 60 && linked.link_expires_in <= 3600);
  assert.equal(linked.display_url, undefined);
  for (const item of first.trace_media.filter((item) => item.id !== firstPhoto.id))
    assert.equal(item.thumb_url, undefined);
  assert.match(second.trace_media[0].thumb_url, /photo-0\.display\.webp\?token=t$/);
  assert.deepEqual(empty.trace_media, []);
  assert.equal(
    calls.some(({ url }) => url.pathname === "/rest/v1/trace_media"),
    false,
  );
  await request(app).get("/api/traces").expect(200);
  assert.equal(signedPaths(calls).length, 1);
});

test("related Traces get thumbnail links too", async () => {
  const photo = mediaFile("40000000-0000-4000-8000-00000000000e", 0);
  const { app, calls } = fixture({
    handler: ({ url, body }) =>
      url.pathname === "/rest/v1/traces"
        ? json(
            url.searchParams.get("id")?.startsWith("eq.")
              ? [traceRow(traceId, "approved", [], { category_id: categoryId })]
              : [traceRow(otherTraceId, "approved", [photo])],
          )
        : signBatch(url, body),
  });
  const response = await request(app).get(`/api/traces/${traceId}/related`).expect(200);
  assert.deepEqual(signedPaths(calls), [[photo.thumb_path]]);
  assert.match(response.body.data[0].trace_media[0].thumb_url, /token=t$/);
});

test("My Contributions links photos of approved Traces only; drafts and pending ones still go through the API", async () => {
  const approved = mediaFile("40000000-0000-4000-8000-000000000011", 0);
  const pending = mediaFile("40000000-0000-4000-8000-000000000012", 0);
  const draftPhoto = mediaFile("40000000-0000-4000-8000-000000000013", 0);
  const rows = [
    traceRow(traceId, "approved", [approved]),
    traceRow(otherTraceId, "pending", [pending]),
    traceRow("20000000-0000-4000-8000-000000000003", "draft", [draftPhoto]),
  ];
  const { app, calls } = fixture({
    handler: ({ url, body }) => (url.pathname === "/rest/v1/traces" ? json(rows) : signBatch(url, body)),
  });
  const response = await bearer(request(app).get("/api/contributions")).expect(200);
  assert.deepEqual(signedPaths(calls), [[approved.thumb_path]]);
  assert.match(response.body.data[0].trace_media[0].thumb_url, /token=t$/);
  assert.deepEqual(response.body.data[1].trace_media, [pending]);
  assert.deepEqual(response.body.data[2].trace_media, [draftPhoto]);
});

test("the Trace page gets a display link for every file, and a signing failure still returns the Trace", async () => {
  const photo = mediaFile("40000000-0000-4000-8000-000000000021", 0);
  const original = mediaFile("40000000-0000-4000-8000-000000000022", 1, { thumb_path: null, display_path: null });
  const row = traceRow(traceId, "approved", [photo, original]);
  const { app, calls } = fixture({
    handler: ({ url, body }) => (url.pathname === "/rest/v1/traces" ? json([row]) : signBatch(url, body)),
  });
  const response = await request(app).get(`/api/traces/${traceId}`).expect(200);
  assert.deepEqual(signedPaths(calls), [[photo.display_path, original.object_path]]);
  const [first, second] = response.body.data.trace_media;
  assert.match(first.display_url, /photo-0\.display\.webp\?token=t$/);
  assert.match(second.display_url, /photo-1\.jpg\?token=t$/);
  assert.equal(first.thumb_url, undefined);
  const failing = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/traces") return json([row]);
      if (url.pathname === "/storage/v1/object/sign/trace-media") return json({ message: "Storage down" }, 503);
    },
  });
  const fallback = await request(failing.app).get(`/api/traces/${traceId}`).expect(200);
  assert.deepEqual(fallback.body.data.trace_media, [photo, original]);
});

test("an author's own approved Trace page gets display links; a Trace in revision gets none", async () => {
  const photo = mediaFile("40000000-0000-4000-8000-000000000031", 0);
  for (const [status, linked] of [
    ["approved", true],
    ["revision_requested", false],
  ]) {
    const { app, calls } = fixture({
      handler: ({ url, body }) => {
        if (url.pathname === "/rest/v1/traces") return json([traceRow(traceId, status, [photo])]);
        return signBatch(url, body);
      },
    });
    const response = await bearer(request(app).get(`/api/contributions/${traceId}`)).expect(200);
    assert.equal(Boolean(response.body.data.trace_media[0].display_url), linked);
    assert.equal(signedPaths(calls).length, linked ? 1 : 0);
  }
});

// Speed S2: member reads reuse the sign-in check for up to 30 seconds; staff routes and writes never do.
const signInChecks = (calls) => ({
  user: calls.filter(({ url }) => url.pathname === "/auth/v1/user").length,
  profile: calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/get_my_profile").length,
});

test("member reads reuse the sign-in check; another token or a failed check asks Supabase again", async () => {
  const { app, calls } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_dashboard_summary" ? json({}) : undefined),
  });
  await bearer(request(app).get("/api/dashboard")).expect(200);
  await bearer(request(app).get("/api/dashboard")).expect(200);
  await bearer(request(app).get("/api/auth/me")).expect(200);
  assert.deepEqual(signInChecks(calls), { user: 1, profile: 1 });
  await bearer(request(app).get("/api/dashboard"), "other-token").expect(200);
  assert.deepEqual(signInChecks(calls), { user: 2, profile: 2 });
  await bearer(request(app).get("/api/dashboard"), "expired").expect(401);
  await bearer(request(app).get("/api/dashboard"), "expired").expect(401);
  assert.equal(signInChecks(calls).user, 4);
});

test("staff and admin routes check the role on every request", async () => {
  const { app, calls } = fixture({
    role: "admin",
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/admin_list_profiles" ? json([]) : undefined),
  });
  await bearer(request(app).get("/api/admin/users")).expect(200);
  await bearer(request(app).get("/api/admin/users")).expect(200);
  assert.deepEqual(signInChecks(calls), { user: 2, profile: 2 });
});

test("a suspended account cannot write even right after a cached read, and the next read checks again", async () => {
  const { app, calls, state } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_dashboard_summary" ? json({}) : undefined),
  });
  await bearer(request(app).get("/api/dashboard")).expect(200);
  state.status = "suspended";
  const write = await bearer(request(app).delete(`/api/traces/${traceId}`)).expect(403);
  assert.equal(write.body.error.code, "ACCOUNT_SUSPENDED");
  const read = await bearer(request(app).get("/api/dashboard")).expect(403);
  assert.equal(read.body.error.code, "ACCOUNT_SUSPENDED");
  assert.deepEqual(signInChecks(calls), { user: 3, profile: 3 });
  assert.equal(businessCalls(calls).filter(({ url }) => url.pathname === "/rest/v1/rpc/delete_own_trace").length, 0);
});

test("a saved name shows on the next /me, not after the cache runs out", async () => {
  let name = "Member";
  const { app } = fixture({
    handler: ({ url }) => {
      if (url.pathname === "/rest/v1/rpc/get_my_profile")
        return json([{ id: userId, display_name: name, role: "user", status: "active" }]);
      if (url.pathname === "/rest/v1/profiles") {
        name = "Updated Name";
        return json([{ id: userId, display_name: name }]);
      }
    },
  });
  assert.equal((await bearer(request(app).get("/api/auth/me")).expect(200)).body.data.display_name, "Member");
  await bearer(request(app).patch("/api/profile")).send({ display_name: "Updated Name" }).expect(200);
  assert.equal((await bearer(request(app).get("/api/auth/me")).expect(200)).body.data.display_name, "Updated Name");
});

test("the browser may keep the CORS preflight answer for 10 minutes", async () => {
  const { app } = fixture();
  const response = await request(app)
    .options("/api/dashboard")
    .set("Origin", "http://localhost:5173")
    .set("Access-Control-Request-Method", "GET")
    .expect(204);
  assert.equal(response.headers["access-control-max-age"], "600");
  assert.equal(response.headers["access-control-allow-origin"], "http://localhost:5173");
});

// Speed S4: public answers that change slowly may be kept by the browser for 60 seconds; everything else stays no-store.
const summaryRow = {
  id: "community",
  as_of: "2026-11-28T00:00:00Z",
  published_traces: 3,
  contributors: 2,
  published_tides: 1,
  tides_completed: 0,
};

test("community totals may be kept privately for a minute, signed in or out; a failure is never kept", async () => {
  const { app } = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/rpc/get_community_summary" ? json(summaryRow) : undefined),
  });
  for (const call of [request(app).get("/api/community-summary"), bearer(request(app).get("/api/community-summary"))]) {
    const response = await call.expect(200);
    assert.equal(response.headers["cache-control"], "private, max-age=60");
    assert.match(response.headers.vary, /Authorization/);
  }
  const failing = fixture({
    handler: ({ url }) =>
      url.pathname === "/rest/v1/rpc/get_community_summary" ? json({ message: "down" }, 503) : undefined,
  });
  const failed = await request(failing.app).get("/api/community-summary");
  assert.ok(failed.status >= 500);
  assert.equal(failed.headers["cache-control"], "no-store");
});

test("the signed-out Trace list may be kept publicly for a minute; signed in it is never kept", async () => {
  const { app } = fixture({ handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json([]) : undefined) });
  const visitor = await request(app).get("/api/traces?limit=24").expect(200);
  assert.equal(visitor.headers["cache-control"], "public, max-age=60");
  assert.match(visitor.headers.vary, /Authorization/);
  const member = await bearer(request(app).get("/api/traces?limit=24")).expect(200);
  assert.equal(member.headers["cache-control"], "no-store");
  assert.match(member.headers.vary, /Authorization/);
  const failing = fixture({
    handler: ({ url }) => (url.pathname === "/rest/v1/traces" ? json({ message: "down" }, 503) : undefined),
  });
  const failed = await request(failing.app).get("/api/traces?limit=24");
  assert.ok(failed.status >= 500);
  assert.equal(failed.headers["cache-control"], "no-store");
});

test("other reads, including categories, stay no-store", async () => {
  const { app } = fixture({
    handler: ({ url }) =>
      ["/rest/v1/categories", "/rest/v1/rpc/get_dashboard_summary"].includes(url.pathname)
        ? json(url.pathname.endsWith("categories") ? [] : {})
        : undefined,
  });
  assert.equal((await request(app).get("/api/categories").expect(200)).headers["cache-control"], "no-store");
  assert.equal((await bearer(request(app).get("/api/dashboard")).expect(200)).headers["cache-control"], "no-store");
});

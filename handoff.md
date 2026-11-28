# TideTrace — Handoff (updated 2026-11-29, end of session: speed S1 to S4, C2 and accessibility fixes on staging; next: production release, then C3)

Current state of the project, what was changed in the latest session, and what is left.








### 2026-11-29: End of session, where things stand

- On `staging`, not yet on production: speed S1 to S4 (PRs #70, #72 to #75), the preflight fix (#73), C2 formatter and linter (#77), accessibility lint fixes (#78) and the Dark mode switch fix. None need a database migration.
- Supabase usage on 29 Nov (organization, current cycle): egress 0.08 of 5 GB (2%, last cycle 7.70 GB), cached egress 0.004 GB, database 0.03 of 0.5 GB, storage 0.028 of 1 GB, log query 6.9 of 100 GB, 10 monthly active users. Well under quota, so the 7 Dec restriction should not apply; look again before 7 Dec.
- Next, in order: release `staging` to `main` (take the production "before" numbers from the speed plan first, then smoke test); C3 (remove the mock-data layer in `AppContext.jsx`); C4 with S5 (split `App.jsx` by role, lazy loading, drop `gsap` and `framer-motion`, self-host fonts); the pre-demo checks (manual keyboard pass, real-device Safari, 200% zoom, dark mode on the energy screens, legal pages).
- Later: Singapore region trial on staging after 7 Dec; `npm audit` (9 findings); 15 `exhaustive-deps` warnings; the React Router "blocker" log in a navigation-guard test; ESLint 10 once `eslint-plugin-jsx-a11y` supports it.
- Checking staging from the cloud session: Vercel protects previews, and Vercel sign-in needs a passkey, which the built-in browser cannot use. A Vercel share link (`?_vercel_share=…`) made in Chrome works, then sign in to TideTrace in the pane.

### 2026-11-29: Dark mode switch reachable by keyboard, merged into `staging`, checked on staging

- Checked on staging after deploy (`index-ChucMFQK.css`): the checkbox is in the page (`display: block`, `opacity: 0`), found as "Dark mode", one Tab from the Data saver switch lands on it, and the drawn switch shows a 3 px navy focus ring. Also checked on staging for PR #78: the archive card photo's alt is the Trace title; the My Contributions ⋯ menu opens with Enter (focus on its first item, menu `tabindex="-1"`), closes with Escape, and focus returns to the ⋯ button.

- Found while checking PR #78 on staging: the admin Dark mode switch (`pages/admin/Profile.jsx`, the only `.toggle` in the app) had `.toggle input { display: none }` in `index.css`, so the checkbox was out of the tab order and the accessibility tree; it worked by mouse only. PR #78's `aria-label` was right but had no effect. The unit test passed because jsdom applies no CSS.
- Fix (`client/src/index.css`): the checkbox stays in the page, invisible, covering the drawn switch (`opacity: 0`, absolutely positioned over it), so Tab reaches it, screen readers announce "Dark mode, checkbox", and a click still lands on it; `.toggle input:focus-visible + span` draws the usual focus ring. Checked on staging by adding the same CSS to the tab: found by role and name, focusable, hit area 44 by 44, look unchanged.
- The notification switches on the same page are `<button role="switch">` and were already fine.

### 2026-11-29: Accessibility lint follow-up, `fix/a11y-lint`, merged into `staging` (PR #78)

- All jsx-a11y rules are errors again (the `a11yToFix` list is gone from `eslint.config.mjs`). Lint: 0 errors, 15 warnings (all `react-hooks/exhaustive-deps`).
- Config fix: C2 had set the eleven rules to a plain `"warn"`, which dropped the plugin's own options (for example its exception for `<img onLoad onError>`). That alone caused 10 of the 35 warnings.
- Real fixes: the admin Dark mode switch had no name (`aria-label="Dark mode"` on the checkbox; `.toggle span` styles every span, so no hidden text inside the label). `RowMenu` and `TraceMenu` menu boxes get `tabIndex={-1}`. Alt text no longer repeats "photo": Trace cards and the landing strip use the Trace title, the upload preview "Selected for upload", the profile crop "Crop preview", removed photos "Removed attachment N". The redundant `role="region"` on Needs attention is gone (a named section is a region). `LocationPicker.jsx` deleted (unused prototype: a mouse-only box that picked a random barangay).
- Kept on purpose, each marked in place with `eslint-disable-next-line <rule> -- <reason>`: event handling on containers whose controls are real buttons or links (nav panel, public nav, toasts, profile photo menu, moderator dialog, photo viewer arrow keys); the profile crop area (arrow keys) and slides region (focusable for page keys); `autoFocus` into the report dialog and the photo viewer; `role="list"` on the draft checklist (Safari); captions on member-uploaded video; the hidden loading placeholder in the navbar.
- Tests: alt-text queries updated in `dataSaver`, `removedPhotos`, `profile` ("Crop preview"), `uploads`, `navigationGuard`, `deleteTrace`, `selectedPhoto` and `traceFormActions` ("Selected for upload"); new checks for the Dark mode switch name (`admin-design.test.jsx`) and the menu's `tabindex` (`contributionsList.test.jsx`). All pass on the Mac: 772 client tests in 81 files (22.8 s), 206 server tests.
- Noticed: a client test run logs "Invalid blocker state transition: unblocked -> proceeding" from React Router's error boundary (navigation guard). Tests pass; not looked into yet.
- Still to do from the pre-demo list: a manual keyboard pass and real-device Safari.

### 2026-11-29: C2 formatter and linter, `chore/format-and-lint`, merged into `staging` (PR #77)

- Prettier 3.10 (`.prettierrc.json`: 120 characters, double quotes, semicolons, trailing commas) formats JS, JSX, CSS and JSON. Markdown, SQL, HTML, lock files and `client/public` are left alone (`.prettierignore`). `npm run format`, `npm run format:check`.
- ESLint 9 (`eslint.config.mjs`): recommended rules; React hooks `rules-of-hooks` (error) and `exhaustive-deps` (warn); jsx-a11y with `aria-role` checking HTML elements only (our `<RequireRole role="user">` is a prop). ESLint 9, not 10: `eslint-plugin-jsx-a11y` 6.10 does not support 10 yet; npm marks ESLint 9 as no longer supported, so upgrade when the plugin catches up. `npm run lint`.
- CI (`.github/workflows/ci.yml`) runs the format check and lint before the tests. Errors fail; warnings are allowed.
- Commit `b102d8b`: tools, config and lint fixes (94 errors to 0, same behaviour): unused imports, variables and test arguments; a literal byte order mark in `importText.js` written as `\uFEFF`; an unneeded escape in `EditTide.jsx`; `.parked-dashboard-polish/` (not in git) ignored. Also steadier client test settings: `maxWorkers: "50%"` and `testTimeout: 15000` in `client/vitest.config.mjs`, `asyncUtilTimeout: 3000` in `client/test/setup.js`. On the Mac the full client run failed 9 to 120 tests depending on load (different tests each time; each passed alone); with these settings it passed.
- Commit `39f5efd`: reformat only, 302 files (lines over 200 characters: 431 to 26). Checked: 281 files identical after minifying (JS, JSX, CSS) or parsing (JSON); the other 21 differ only where browsers and React treat them the same (a trailing space in JSX text moved into `{" "}`; in CSS custom properties a space after the colon and lowercase hex). Listed in `.git-blame-ignore-revs`; for local blame run `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
- Lint warnings left (50): 15 `react-hooks/exhaustive-deps`; 35 from eleven jsx-a11y rules the code does not meet yet (`a11yToFix` in `eslint.config.mjs`: clickable non-buttons without keyboard support, `autoFocus`, a video without captions, alt text saying "image", a label without text, and others). Next: an accessibility pull request that fixes them and turns those rules back into errors.
- Not turned on: the React Compiler rules in `eslint-plugin-react-hooks` 7. They would report 53 `refs`, 24 `set-state-in-effect` and 3 `immutability` in `client/src`.
- `npm install` reported 9 audit findings (4 moderate, 5 high); not looked into yet. Run `npm audit` and decide separately.
- Merge this before starting any other branch: it touches almost every file.

### 2026-11-28: Speed S4 (short caching of public data), merged into `staging` (PR #75)

- Checked on staging (bundle `index-DmnW5Cw1.js`). Signed out: `community-summary` and `traces?limit=24` came from the browser cache on a repeat visit within a minute ("(disk cache)", 1 ms); that repeat visit transferred 264 bytes with no API calls. `traces?limit=24` sends `public, max-age=60` and `Cf-Cache-Status: DYNAMIC` (Cloudflare in front of Render keeps no copy). Signed in: moving between pages with the app's own links for about 45 seconds made one `categories` request out of 109. A full page load starts the in-memory copy empty, so it asks again (expected).
- The landing strip needs at least 4 approved, non-sensitive Traces with a photo (`MIN_TILES` in `useRecentTraces.js`); rebuilt staging has one, so the strip stays hidden there, though `traces?limit=24` is still requested.
- Known: after the minute is up, `traces?limit=24` comes back as a full 200, not a 304, because each photo's `link_expires_in` counts down, so the ETag changes. Harmless; a fixed expiry time instead would allow 304s if it ever matters.
- Next in the plan: C2 (formatter and linter) while no other branch is open. Check Supabase usage before 7 Dec.
- Server (`server/src/routes/content.js`, `cacheBriefly`): `GET /community-summary` sends `Cache-Control: private, max-age=60`; the signed-out `GET /traces` list sends `public, max-age=60`. Both add `Vary: Authorization`. The header is set only right before a successful answer, so errors stay `no-store`. The signed-in Trace list stays `no-store` (with `Vary: Authorization`). Documented in `DEPLOYMENT.md`.
- Categories: not cached by the server. `useRemoteData` accepts `maxAge`, and the category lists in the archive, Tides, the Trace forms and the lesson editor pass `SLOW_CHANGING_MS` (60 seconds, `client/src/api/readCache.js`). Any save in the tab drops the copy, so an admin's category edit shows at once there. The checks made right before submitting a Trace (`SubmitTrace`, `TraceDraftForm`) still read categories fresh.
- Tests: 206 server tests pass (3 new at the end of `api.test.js`: community totals, the signed-out and signed-in Trace list, categories and dashboard stay `no-store`). Client files parse, but vitest was not run (macOS `node_modules`).
- Region (decided 28 Nov): Render is in Singapore, production Supabase in Seoul, staging in Tokyo, so every API call crosses to another region. Not moving now (egress quota until 7 Dec; production would be a full migration). After 7 Dec: rebuild staging in Singapore as a trial and compare with the 28 Nov staging timings (`dashboard` 219 to 259 ms, `notifications` 217 to 272 ms, `unread-count` 227 to 350 ms). Neither Supabase nor Render can change a project's region in place.

### 2026-11-28: Speed S3 (shared read cache in the browser), merged into `staging` (PR #74)

- Checked on staging after the frontend redeployed (bundle `index-CwlQ3jXS.js`): no preflights for addresses already used, one `dashboard` request per page change, no cancelled requests. Right after the merge, staging still served the old bundle (`index-DWovJ3Eo.js`) for a while; if the bundle name does not change after a merge, check Vercel's Deployments for the `staging` branch.

- New `client/src/api/readCache.js`, used by `readData` in `AppContext.jsx` for every read except files (`as: "blob"`). Identical reads for the same account and path at the same time share one request; one caller leaving (its signal aborts) does not cancel it for the others. The last answer per account and path is kept for five minutes (`peekRead`), capped at 200 entries. `maxAge` lets a caller reuse a recent answer.
- Every `writeData` call (success or failure) drops the account's copies (`invalidateReads`), and a read that was running at that moment is not kept. Copies are cleared on sign-out, when no account is signed in, and when the app starts.
- `useRemoteData`: coming back to a path read in the last five minutes shows that answer at once (`refreshing: true`, not `loading`) while it is read again. It is only used when it passes the same shape check as a fresh answer.
- `useDashboard`: the shape check is now `validDashboard`. Mounting and the 30 second timer pass `maxAge: 10000`, so the dashboard, staff switches, Tides progress and usage share one request. Focus and visibility still always ask again. A component that mounts later shows the totals at once from the copy.
- Changed from the plan: poll timings are unchanged. The dashboard keeps its 30 second refresh (a test requires it, and moderators rely on fresh counts), but instances now share it. The 20 second unread-count check stays because Tide Energy notices need it (the plan's own exception; energy is on in production).
- Tests: new `client/test/readCache.test.js`, and a new case in `dashboard.test.jsx` (the dashboard page asks for its totals once under StrictMode). Everything parses, and the cache logic was checked in Node; vitest was not run (macOS `node_modules`). Watch CI for tests that navigate away and back and expect a loading state or old data to be gone at once: a cached answer now shows first.
- Check after deploy: move Dashboard, Traces, Tides, My Contributions and back within a few minutes. Pages should show their content at once, and `dashboard` should be requested once per page change, not once per widget.

### 2026-11-28: Preflight cache fix, merged into `staging` (PR #73)

- After S2 was deployed, staging sent `Access-Control-Max-Age: 600`, but Chrome still sent a preflight before every API call. Cause: `requestData` (`client/src/api/data.js`) and `authRequest` (`client/src/api/auth.js`) passed `cache: "no-store"` to `fetch`, and with that mode Chrome and Firefox skip the CORS preflight cache.
- Fix: the `cache` option is removed from both. The API already sends `Cache-Control: no-store` on every answer, so the browser still keeps no API data. This is also needed for S4 (short caching of public data).
- Test: `client/test/preflightCache.test.js` (API calls carry no cache mode). It parses, but vitest was not run (macOS `node_modules`); CI runs it.
- Check after deploy, with "Disable cache" unticked in the Network tab: the second load of a page within 10 minutes shows no preflight rows.

### 2026-11-28: Speed S2 (reuse the sign-in check) and preflight caching, merged into `staging` (PR #72)

- Checked on staging after deploy: `me` 356 ms to 90 ms, `notifications` 554 ms to 209 ms. Preflights were still sent because of the client's fetch cache mode; see the entry above.

- S1 checked on the rebuilt staging: the archive loads with one `traces` call and no `media/:id/url` requests; the card photo is the WebP copy, served from the browser cache.
- The same check showed a CORS preflight before every API call (76 to 109 ms each), because the API is on another origin and requests carry `Authorization`. Fixed here: `security()` in `server/src/middleware.js` sends `Access-Control-Max-Age: 600`.
- New `server/src/sessionCache.js` (`gateway.sessions`, one per app): the sign-in result (`{ id, email }` and the profile) keyed by a SHA-256 hash of the token, 30 seconds at most and never past the token's `exp`, capped at 2,000 entries. `authenticate` reuses it only for GET and HEAD on routes without `roles`. Staff and admin routes and all writes check fresh. A write drops the caller's entry when it finishes, so `/me` shows a saved name, photo or Data Saver setting at once. Failures are never stored.
- Changed from the plan: the plan cached every route. Two existing tests ("role changes take effect on the next request" and the removed-photos staff test) require a lost role to apply at once, so role-limited routes stay uncached. Remaining lag: a suspended member's reads can still get API answers for up to 30 seconds; they cannot write, and RLS still applies. Written in `DEPLOYMENT.md`.
- Tests: 203 server tests pass (new `server/test/sessionCache.test.js`, plus 5 cases at the end of `api.test.js`). No client changes.
- The plan's option to verify tokens locally with Supabase signing keys is not started (read the current Supabase docs first).

### 2026-11-28: Staging Supabase project deleted and rebuilt

- On 25 Nov a teammate deleted the whole staging Supabase project. There were no backups (Free plan), so all staging data, test accounts and uploaded photos are gone. Production was not affected.
- New project: `TidetTrace-staging`, ref `uiqjlyfdiswltfhtzehi`, region `ap-northeast-1` (Tokyo), same organization. Production is `TideTrace Database` in `ap-northeast-2` (Seoul).
- Schema: `supabase/staging-setup.sql` (all 29 migrations, up to `20261121000100_removed_trace_media.sql`) was run on the empty project. Checked 28 Nov: 21 public tables and the 6 categories are present.
- Render staging: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` now point at the new project. Checked 28 Nov: `/api/health` and `/api/ready` are OK, and the `/api/ready` query shows in the new project's API logs. Vercel needed no change.
- Auth email: custom SMTP is set up with Brevo (`smtp-relay.brevo.com`, port 587, its own SMTP key, not production's). Sender is `tidetraceapp@gmail.com`. The first sign-up failed because Brevo was not configured yet; after that, confirmation emails arrive. The confirmation subject on staging is "Be a Ripple of Change".
- The user finished the rest of the rebuild (first admin, seed accounts, Auth URL configuration, email templates). This session did not check those steps.
- Deleting a user: `profiles.id` references `auth.users` with `on delete restrict`, so deleting a user in Authentication › Users fails with `profiles_id_fkey`. Delete the `public.profiles` row first in the SQL Editor (only works while the account owns nothing), then the user.
- Follow-ups:
  - Set the teammate's Supabase organization role to Developer so they can't delete a project again.
  - The organization went over its quota last billing cycle, and projects will be restricted from 7 Dec if it stays over. Staging now shares that quota, so check usage before then.
  - Production also sends from the Gmail address. Brevo cannot authenticate free addresses (it may replace the sender with `@brevosend.com`, and mail can land in spam). Move to an own domain authenticated in Brevo.
  - Run the staging smoke test: sign in, refresh, password recovery, photo upload, submit, and review with a second staff account.

### 2026-11-25: Speed S1 (photo links sent with lists), `feature/speed-s1-photo-links` (`f73f53b`), merged into `staging`

- Server: new `server/src/traceMedia.js` holds the size choice (`pickMediaFile`) and the public rule (`isPublicTrace`), now shared with `media/:id/url`, plus `withPhotoLinks`. `GET /traces`, `/traces/:id/related` and `/contributions` add `thumb_url` and `link_expires_in` to the first photo of each approved, visible Trace. `GET /traces/:id` and `/contributions/:id` add `display_url` to every file. Links come from the existing cache (`gateway.links`, new `expiresIn()`) in one batch Storage call, signed in parallel with author photos (`withTraceLinks` in `content.js`). Restricted Traces get no link (egress rule unchanged). If signing fails, the rows are returned without links.
- Not changed: the moderation list, reports and staff case view. Those Traces are pending or held, so their photos still come through `/media/:id/file`.
- Client: `mediaLinks.js` gets `suppliedLink()` and `loadMedia({ supplied })`. `TraceCard`, `TraceThumb`, `TracePhotos` and the landing strip use the supplied link. `TracePhotos` uses it on the first try only, so "Reload photo" asks the API for a new link. Rows without links fall back to `media/:id/url` as before.
- Tests: 195 server tests pass (6 new: archive, related, contributions, Trace page with signing failure, author's own page, `expiresIn`). New client cases in `mediaLinks.test.jsx`, `uploads.test.jsx` and `landingPolish.test.jsx` parse and the cache logic was checked in Node, but vitest was not run (macOS `node_modules`).
- Not measured yet: the "before" numbers from the speed plan ("How to measure") can still be taken on production until this is released.
- Pushed from the Mac's own terminal and merged into `staging` by the user. The session VM cannot reach GitHub (its proxy refuses it), so pushes go through the Mac's terminal.
- Next: on staging, check that opening the archive makes one API call with no `media/:id/url` requests (needs an approved Trace with a photo on the rebuilt staging). Then S2.

### 2026-11-22: Egress Phase 2 released to production

- Fix PR #65 merged into `staging` with CI green. Phase 2 migration applied to production, `staging` merged into `main`, smoke test passed.
- The "Supabase Preview" check on pull requests is always skipped (Supabase GitHub app, preview branches need the Pro plan). Not a required check; ignore it.
- Next session: speed S1 (thumbnail links sent with each list), see `docs/plans/speed-and-code-health-plan.md`. Feed mockup stays shelved.

### 2026-11-22: Flaky photo reload test fixed (PR #65)

- CI failed once on `staging` after the Phase 2 merge: `uploads.test.jsx` "refreshes a failed preview with a new signed URL" could not find "Reload photo 1". The photo link can be fetched again while the page settles (StrictMode, profile load), which replaced the failed link and hid the error.
- `TracePhotos.jsx` (SavedPhoto): a load error now belongs to the link that failed (`failedUrl`); a new link clears it, and "Reload photo" clears it explicitly. The test now keeps failing whichever image is shown until the reload button appears.
- Next: merge into `staging`, check CI is green, then release Phase 2 to production (migration first).

### 2026-11-21: Egress Phase 2 (removed photos are deleted), not yet run on the Mac

- Production orphan check (21 Nov): no unreferenced files in `trace-media`, so the one-off cleanup script (C2) was not written. Rerun the orphan query from `docs/plans/egress-reduction-plan.md` every month or two.
- Migration `supabase/migrations/20261121000100_removed_trace_media.sql`: removing a photo records its original, thumbnail and display copy in `private.retired_trace_media` with `delete_after`: now for a never-submitted draft; for a Trace in revision, unset until the final decision (approved or rejected, set by a trigger on `traces.status`), then 30 days (`private.removed_photo_keep()`). Staff list and view kept photos (`staff_removed_trace_media`, Storage read policy). Only the author deletes due files (`removed_trace_media_due`, delete policy). Removed paths cannot be attached again (`attach_trace_media` replaced with that check). Tests: `supabase/tests/removed-photos.sql` (wired into `local-check.mjs`); `access-control.sql` adjusted for the new behaviour. All SQL checks pass. `staging-setup.sql` regenerated.
- Server: `server/src/removedPhotos.js`; `DELETE /api/media/:id` deletes due files after the removal (best effort); `POST /api/contributions/photo-cleanup` also deletes due files; staff routes `GET /api/moderation/traces/:id/removed-photos` and `…/removed-photos/:mediaId/file?size=thumb` (sent as files, `private, no-store`). 189 server tests pass.
- Client: `client/src/components/RemovedPhotos.jsx` shows "Removed during revision" in the staff case view (`ReviewTraces`). Test: `client/test/removedPhotos.test.jsx`.
- Privacy policy section 7 now says what happens to removed photos.
- Release: apply the migration to staging before merging, and to production before the next release.

### 2026-11-21: Release done; CI added

- Phase A released to production (step 8) with both egress PRs; Tide Energy then switched on in production (flags on, legal pages updated in `docs/legal/`). Production backfill: 20 photos, 0 failed.
- `.github/workflows/ci.yml`: on every pull request into `staging` or `main` (and pushes to them), GitHub runs `npm ci`, server tests, client tests and the client build ("App tests and build"), plus all migrations and SQL checks on PGlite ("SQL checks"). Branch protection in GitHub should require both checks before merging.
- Next: egress Phase 2 (storage cleanup), then speed item S1 (photo links sent with each list).

### 2026-11-20: Release checklist for Phase A step 8

- Egress PR 1b merged into `staging` and checked there (small card images, sharp Trace page, new uploads get thumbnails; staging backfill 4 photos, 0 failed).
- `docs/plans/phase-a-release.md`: the step 8 checklist. Production gets Phase A with Tide Energy off plus both egress PRs: check production's migrations, apply the missing ones (`tide_energy` if absent, `quiz_ready`, `revoke_completion_insert`, `trace_media_copies`), run the photo backfill, merge `staging` into `main`, smoke test, rollback notes. Turning energy on is a separate later step and needs the legal pages updated first.

### 2026-11-18: Egress PR 1b (thumbnails, display copies, compress every photo), not yet run on the Mac

PR 1a is merged into `staging` and passed its three staging checks (photos from memory cache on the second view, draft photos shown from `blob:` addresses, a 7 MB lesson cover stored as a 256 kB WebP).

- Found while building: Trace photos were only compressed when Data Saver was on; everyone else uploaded the original. With PR 1a's 8 MB cap, a large phone photo would have been refused. PR 1b now resizes every Trace photo to 1600 px WebP before upload (`client/src/api/photoUpload.js`, used by `TracePhotos` and `TraceDraftForm`), and refuses a photo still over 8 MB with a clear message.
- Migration `supabase/migrations/20261118000100_trace_media_copies.sql`: `trace_media.thumb_path` and `display_path` (named `<name>.thumb.webp` / `<name>.display.webp` beside the original, enforced by a check), `set_trace_media_thumb()` (author, editable draft, WebP up to 512 KB, no version bump), Storage read policy covers the copies, `trace-media` bucket limit 8 MB, `size_bytes` check 8 MB unless an older row is bigger. Tests: `supabase/tests/media-copies.sql` (wired into `local-check.mjs`; all SQL checks pass). `staging-setup.sql` regenerated.
- Server: `POST /api/media/:id/thumb` (WebP up to 512 KB, stored beside the photo, then attached). `GET /api/media/:id/url|file?size=thumb` sends the thumbnail; without `size` the display copy; each falls back to the original. 186 server tests pass.
- Client: after a photo is saved the browser sends a 480 px thumbnail (best effort). Cards, list icons and the landing strip ask for `?size=thumb`; the Trace page gets the display copy. Test mocks that matched `endsWith("/url")` now ignore the query.
- `scripts/backfill-media-variants.mjs`: makes the copies for older photos. Dry run by default (reads the database only), `--apply` to write; service role key from the environment, never printed; originals untouched.
- Release (step 8) additions: apply this migration to production before deploying, then run the backfill on production (dry run, then `--apply`).

### 2026-11-17: Egress PR 1a (reuse photo links, restricted photos through the API), not yet run on the Mac

Why: production went over the Supabase Free plan egress (7.70 GB of 5 GB, cycle 18 Oct to 18 Nov). About 98% was Storage: old uncompressed Trace photos loaded with a new signed link on every view, so nothing was ever cached. Restrictions start 07 Dec if the organization stays over, and there is no second grace period. Plan: `docs/plans/egress-reduction-plan.md`.

- Server: new `server/src/signedLinks.js` (one cache per app on `gateway.links`): a signed link is reused until less than 15 minutes of its hour remain, capped at 5,000 entries. Each request still runs its own RLS query first; only the link is reused.
- `GET /api/media/:id/url`: approved, visible Traces get a reused 1-hour link; draft, pending, revision, held and hidden photos return `{ url: null, private: true }`. New `GET /api/media/:id/file` sends restricted files through the API under the caller's token (`Cache-Control: private, no-store`).
- Tide covers, slides (was 600 s) and lesson images, author photos and `/auth/me` photos use the cache. New uploads set `cacheControl` to one year (paths are never reused). Trace uploads are capped at 8 MB (was 20 MB).
- Client: `api/mediaLinks.js` + `hooks/useMediaSource.js` remember public links for the session per account and fetch restricted files as `blob:` addresses (revoked on unmount). Used by `TraceCard`, `TraceThumb`, `TracePhotos` and the landing strip. `requestData` accepts `as: "blob"`.
- Lesson covers and lesson images are resized to 1600 px WebP before upload when the browser can (`compressIfPossible`); the 5 MB check applies to the resized file.
- Tests: `server/test/signedLinks.test.js`, new cases in `server/test/api.test.js` (183 server tests pass), `client/test/mediaLinks.test.jsx`.
- To do by hand: set the `trace-media` bucket file size limit to 8 MB in the dashboard (staging and production). The `trace_media.size_bytes` check still allows 20 MB; tighten it in PR 1b's migration.
- Next: PR 1b (thumbnails, display copies, backfill), then Phase A step 8.

### 2026-11-16: Phase A step 7c (admin dashboard flags item), not yet run on the Mac

- `NeedsYou.jsx` gets a fourth item, "Open energy flags", linking to `/admin/energy`, shown only when `VITE_ENERGY_ENABLED` is true. It reads `open_energy_flags` from the dashboard totals. The strip grid is now `auto-fit` so three or four items both fit. Tests added in `client/test/needsYou.test.jsx`.
- Notification wording checked against `20261110000100_tide_energy.sql` (flag outcome dismissed or reversed, member reversal): no em-dashes, past tense, no change needed, so no new migration.
- Step 7 is complete once this merges. Next: step 8 (release: staging checks, then `staging` to `main` with migrations first).

### 2026-11-16: Phase A step 7b (admin Energy activity and case page), not yet run on the Mac

- New `client/src/pages/admin/EnergyActivity.jsx` (`/admin/energy`: four totals, open flags, recent awards with All/Traces/Tides/Quizzes chips and pagination) and `EnergyCase.jsx` (`/admin/energy/awards/:id`: award, moderator flag, audit history, Decision card with dismiss or reverse, danger confirm dialog before reversing, inline outcome, locked note once reversed, note when the source was deleted).
- Routes only exist when `VITE_ENERGY_ENABLED` is true. "Energy activity" added to `InsightsSwitch` (same condition); Navbar "Insights" stays highlighted on `/admin/energy*`. CSS appended to `components/energy.css`. Tests: `client/test/energyAdmin.test.jsx`.
- Next: run `cd client && npm test && npm run build`, then 7c (admin "Needs you" open energy flags item using `open_energy_flags`, check notification wording), then step 8 release.

### Remaining work, in order (reviewed 2026-11-14 against git and the code)

Git check: every branch except the energy ones is merged into `main` and `staging`, so the "uncommitted" and "NOT run" labels on entries dated 2026-11-09 and earlier are historical. `main` has Phase A steps 1 and 2 only; steps 3 to 5 are on `staging`; step 6 is uncommitted on local-only `feature/energy-flags`.

1. **Finish Phase A.** Step 6: run client tests and build on the Mac, commit, push, PR into `staging`, staging check. Step 7: admin routes (`/api/admin/energy/activity`, `/awards/:id`, `/flags/:id/dismiss`, `/awards/:id/reverse`; the database functions already exist), Energy activity view in `InsightsSwitch`, case page `/admin/energy/awards/:id`, "Open energy flags" in Needs you, the migration revoking the direct `tide_completions` insert grant, regenerate `staging-setup.sql`. Step 8: hosted checks (plan section 8.3), migrations on production first, then `staging` to `main`.
2. **Checks that can bite.** Confirm production has `20261110000100_tide_energy.sql` (the completion route on `main` already calls `complete_tide`). Explain `tide-lessons.sql:56` and `tide-chapters.sql:53` on a real Supabase project (draft lesson files may be readable anonymously). Diagnose the map on staging. Protect `main` in GitHub. Add an SQL check for `20261108000100_admin_needs_you.sql`.
3. **Design rules the code does not follow yet.** "New Trace" is still the white `banner-action` on Traces and My Contributions; most `PageHeader` pages still render `h2`; about 15 places print locale timestamps instead of "24 Oct 2026"; loading regions still say "Loading content".
4. **Speed and code health: see `docs/plans/speed-and-code-health-plan.md` (written 2026-11-14, not started).** It supersedes old Phase D. Main causes found: three Supabase round trips per signed-in request (`authenticate`), one API call per card photo with 60 second links, no client cache, one 784 KB bundle, no CI or formatter.
5. **Phase B and C (Adopt-a-Barangay, simulated donations).** Only the briefs exist. Each needs its planning session (`phase-b-plan.md`, `phase-c-plan.md`) before any build.
6. **Micro-interactions (old Phase C).** Toast exit animation, menu transitions, form step checks, badge pop, empty-state illustrations, map pin drop. Not started.
7. **Cleanup.** Dead `forgot-password.css`, unused skeleton variants, `TraceMarker` component, `.mod-review-media` rule, unreachable `role === "mod"` actions branch, `.parked-dashboard-polish/`, the stale mock-data line in `README.md`, brand icons not wired into `index.html`, about 50 merged local branches, and this file (trim sections 4 to 7).
8. **Needs a decision before building.** Archive sort (server `sort` param), multi-photo upload, notification deep links to a Trace, cover image on the lesson page, staff flag to hide test content, a moderator "my flags" screen, award status on queue cards.
9. **Before the demo.** 200% zoom, dark mode on the new energy screens, real-device Safari, keyboard pass, staging sample lessons with quizzes, and `docs/legal/` updated for the ledger, quiz attempts and flags.

### Phase A step 7a: admin energy routes and completion-grant migration — `feature/energy-admin-server` (2026-11-15, uncommitted, SQL tests NOT run)
- Step 7 is split into three PRs: 7a (this one: server and migration), 7b (Energy activity view and case page), 7c (admin dashboard "Open energy flags" item, notice wording check, handoff).
- Server: `energyAdminRoutes` in `routes/energy.js`, mounted on `/api/admin` with per-route guards (admin only, 404 while `ENERGY_ENABLED` is off). `GET /api/admin/energy/activity?limit&offset&kind`, `GET /api/admin/energy/awards/:id`, `POST /api/admin/energy/flags/:id/dismiss` and `POST /api/admin/energy/awards/:id/reverse` (both `{reason}`, trimmed, 1 to 2000). The database enforces the rest (reason, once only, never your own award, open flags only). 175 server tests pass.
- Migration `20261116000100_revoke_completion_insert.sql`: drops the `completions_insert` policy and revokes insert on `tide_completions`, so only `complete_tide` writes completions. Apply it to staging only after the step 2 API is live there (it is). Rollback is in `supabase/README.md`.
- `access-control.sql` updated: completions now go through `complete_tide`; direct inserts are rejected with 42501; archived and draft lessons raise P0002, a suspended member 42501.
- `staging-setup.sql` regenerated with the two migrations it was missing (`quiz_ready` from step 5 and this one).
- Run on the Mac: `node supabase/tests/local-check.mjs <path to pglite dist/index.js>`. Then apply the migration on staging and check that a member can still complete a lesson.

### Phase A step 6: moderator flags — `feature/energy-flags` (2026-11-14, uncommitted, client tests and build NOT run)
- Branched from `staging` after PR #52. The database side already shipped in step 1 (`staff_energy_awards`, `flag_energy_award`, `staff_my_energy_flags`); this step adds routes and screens.
- Server: `energyStaffRoutes` in `routes/energy.js`, mounted at `/api/moderation/energy` before the generic staff router (so its guard only covers those paths). Moderator or admin only, 404 while `ENERGY_ENABLED` is off. `GET /awards?trace_ids=` (1 to 100 ids, comma separated), `POST /awards/:id/flags` (`{reason}` trimmed, 1 to 2000 characters, 201), `GET /flags?limit&offset`. Every rule (own award, already reversed, one open flag) is the database's; a second open flag is 409 `ALREADY_EXISTS`, your own award 403. 172 server tests pass (4 new, plus the flag-off 404 list).
- Client: `components/EnergyAward.jsx` (`useAwards(traceIds)` reads one page of awards; the component shows status, flag state and the "Flag award" dialog). Used on `ModerationHistory` (My decisions, moderators) and on the admin history page (`pages/admin/History.jsx`, a separate component at `/admin/review/history`) for approved Trace decisions, and on the staff Trace detail for approved Traces, including ones the author deleted. No flag button on a Trace you wrote.
- Status text: "Award issued: N Tide Energy", "Award reversed: N Tide Energy", "No award yet" (energy not active) and "No award: before activation" (energy active but no ledger row, which also covers an owner whose account was inactive at approval). The flag line reads "Flag open", "Flag dismissed." or "Flag resolved: the award was reversed." with the admin's reason. After a dismissal the moderator can flag again.
- Dialog "Flag this award?": "Why should an admin look?" (required), blue "Send flag". Errors stay in the dialog (`role="alert"`). The outcome is inline ("Flag sent. An admin will review it."), no toast, because the moderator stays on the page. Everything is hidden, and no request is made, while `VITE_ENERGY_ENABLED` is off.
- Not built: a screen for `GET /api/moderation/energy/flags` (the route exists; outcomes reach moderators as notifications). Review queue cards do not show award status (the plan keeps it to My decisions and Trace detail).
- Tests: `client/test/energyFlags.test.jsx` (14). JSX syntax was checked in the cloud session only; run `cd client && npm test && npm run build` on the Mac.
- Staging check: member submits a Trace, moderator approves it, then "Flag award" on My decisions shows "Flag open" and the admin gets an `energy_flag` notification. Dismiss and reverse come in step 7.
- Next: step 7 (admin investigations, then the migration that revokes the direct `tide_completions` insert grant).

### Phase A status: steps 1 to 5 live on staging (2026-11-14)
- Merged into `staging`: steps 1 to 5 and the mockup alignment (PR #51 was the last), plus the redemption note in the plan (PR #52, section 9: reversing energy that was already spent leaves a negative balance; decide the rewards-phase rule before building redemption).
- Staging setup that must be in place: `20261111000100_quiz_ready.sql` applied to the staging Supabase project; `ENERGY_ENABLED=true` on the Render staging service; `VITE_ENERGY_ENABLED=true` for Vercel Preview scoped to the `staging` branch (baked in at build time, so redeploy without the build cache); and Tide Energy activated in admin Settings › Energy. Awards only issue after activation, so Traces approved earlier never earn.
- Live updates (flag on): `useNotifications` checks the unread count every 20 seconds while the tab is visible (`FAST_CHECK_MS`) and reloads the list when it grew. `useEnergyNotices` turns the first new "You earned N Tide Energy" notification into a success toast and an admin reversal into an info toast, and calls `notifyEnergyChanged()` so the navbar pill rereads the balance. The first loaded list is a baseline and never toasts. Completing a lesson or passing a quiz also calls `notifyEnergyChanged()`. Supabase Realtime is a possible later replacement for the polling (free tier limits and costs were looked at; webhooks cannot reach browsers).
- Trace upload: the selected photo now previews inside the dashed drop box (`TracePhotoSelector.jsx`, `SelectedPhoto.jsx`, `TracePhotoUpload.css`).
- Staging accounts: the seed accounts (`member1-3@example.com`, `moderator1-2@example.com`) are placeholders and cannot receive email; their passwords were set by hand in the staging Auth dashboard. To reset one without email: SQL editor on staging only, `update auth.users set encrypted_password = extensions.crypt('<throwaway>', extensions.gen_salt('bf')) where email = '<address>'`. Password-reset emails also need the staging Auth Site URL set to `https://staging-tide-trace.vercel.app` and `/auth/callback` in the redirect list, otherwise the link lands on `localhost:3000`.
- Open: map not loading on staging was never diagnosed (check the Google Maps key referrers, billing and the Vercel env var). Multiple photo upload per Trace is not built (single photo today).

### Phase A mockup alignment for steps 3 and 4 — `feature/energy-member` (2026-11-11, merged into `staging`)
- Quiz editor (`QuizEditor.jsx`): badge "Published"/"Draft"/"No quiz yet" (no version number), one-line hint, amber notice about the next version, question chips "Question N ✓/!" (`aria-pressed`, named "Question N, ready/needs attention"), "Correct" radio before each option, "Options. Mark the correct one.", inline "Choose the correct answer." (only once a question has text), four publishing checks, "Admin previews earn no energy.", (the lesson form already owns "Save published changes", "Return to draft" and "Archive", so the quiz keeps "Save changes" and "Unpublish quiz"), success notice "Quiz version N published.".
- Not built: a separate quiz "Archive" (the mockup buttons belong to the lesson form). Prompt is a single-line prompt limit change (prompt is now a one-line input, max 500).
- Member quiz (`TideQuiz.jsx`, `TideCompletion.jsx`): intro card with "Start quiz", heading "Quiz: {lesson title}", styled option rows, answers cleared after a miss, red "Not passed yet..." alert, button "Try again in Ns" during the cooldown plus a live hint, pass state "Quiz passed. You earned N Tide Energy." with "Why these answers" boxes and a link to /user/energy. Completion shows "Finishing a lesson earns 5 Tide Energy." and a success notice. Shared `.notice`, `.quiz-q`, `.quiz-opt` styles are in `components/energy.css`.
- Copy that says "15 more" and "5" is fixed text; the quiz GET does not say whether awards are paused.
- Tests updated: `tideQuiz.test.jsx`, `quizEditor.test.jsx` (plus new cases).

### Phase A step 5: member energy — `feature/energy-member` (2026-11-10, merged into `staging`)
- Built from the Phase A mockup (Claude Design artifact "TideTrace Phase A: Tide Energy mockups"). Everything is behind `VITE_ENERGY_ENABLED` / `ENERGY_ENABLED`; with the flags off nothing renders and nothing is requested.
- Database: `20261111000100_quiz_ready.sql` adds `get_quiz_ready()` (security definer, stable, own rows only). It returns `{state: none|ready|done, tide_id, title, active, earned}`. `done` only covers quiz passes from the last 3 days, so the card does not displace "Continue learning" for good (the mockup shows it with no end). Apply it to staging, then run `supabase/tests/quiz-ready.sql` through `node supabase/tests/local-check.mjs <pglite path>` on the Mac.
- Server: `GET /api/energy/quiz-ready` in `energyRoutes` (404 when the flag is off, 401 without sign-in, no query parameters). 168 server tests pass.
- Client: `EnergyPill` in the navbar (members only, reads `energy?limit=1`, rereads on every page change, hides on error), an "Energy" nav link, dashboard `EnergyCard` and `QuizReadyCard` (replaces "Continue learning" while a quiz is waiting or was just passed), and `/user/energy` (balance, how you earn, disabled reward previews, history with All/Traces/Tides/Quizzes filter, paging, loading/empty/error states, reversals shown as negative rows). Styles are in `components/energy.css` with dark-mode variants. Tests: `client/test/energyMember.test.jsx`.
- Known gaps: reward names and the "+20 / +5 / +15" earn list are fixed copy from the mockup, not read from settings. Steps 3 and 4 were aligned with the mockup afterwards (see the alignment entry).
- Next: step 6 (moderator flags).

### Phase A step 4: taking the quiz — `feature/energy-quiz-taking` (2026-11-10, merged into `staging`)
- Branched from `feature/energy-quiz-authoring` (step 3), not `staging`, because both change `energy.js`, `app.js`, `api.test.js` and `handoff.md`. Merge step 3 first, then open this PR into `staging`. If step 3 is already merged, rebase onto `staging` first.
- Server: `GET /api/tides/:id/quiz` and `POST /api/tides/:id/quiz/attempts` (`energyQuizRoutes`, any signed-in role, 404 while `ENERGY_ENABLED` is off, per-route guards). `errors.js` maps `TT429` to 429 `QUIZ_COOLDOWN` with `details.retry_after`. 167 server tests pass.
- Client: `components/TideQuiz.jsx` + `.css`, shown under the completed lesson on `ViewTide` behind `energyEnabled()`. `ApiError` now keeps `details`. `TideCompletion` says "Completed. You earned N Tide Energy." when the server reports an award.
- Behaviour: nothing shows when the lesson has no published quiz. Submit stays disabled until all 5 are answered and during the cooldown (30 seconds, counted down on screen). A miss says only "Not passed yet", never a score. A pass reloads the quiz and shows the correct answers and explanations. A 409 asks for "Reload quiz". Errors stay inline; no toasts.
- Known limit: a chaptered lesson shows the quiz only once the member reaches the last chapter and completes it, because that is where the completion button is.
- Run on the Mac: `cd client && npm test && npm run build` (new `client/test/tideQuiz.test.jsx`).
- Next: step 5, member energy pill, dashboard cards and `/user/energy`.

### Phase A step 3: quiz authoring — `feature/energy-quiz-authoring` (2026-11-10, merged into `staging`)
- Server: `GET/PUT /api/admin/tides/:id/quiz` and `POST .../quiz/unpublish` in `routes/energy.js` (admin only, 404 while `ENERGY_ENABLED` is off, guards per route so other admin routes are unaffected). 162 server tests pass.
- Client: `api/quiz.js` (pure helpers), `components/QuizEditor.jsx` + `.css`, wired into `EditTide.jsx` behind `energyEnabled()`. The lesson editor's unsaved-changes guard includes unsaved quiz edits.
- Behaviour: 5 question chips, 4 options with "Correct" radios, explanation, "Before publishing" checklist. Publish is locked until all 5 are ready. Draft saves may be partial. Published edits show the next-version warning. A 409 stale save blocks saving until "Reload quiz". Unpublish asks first and keeps unsaved edits. "Preview quiz" grades locally (pass 4 of 5) and makes no request.
- No toasts: outcomes show inline next to the card.
- Run on the Mac: `cd client && npm test && npm run build` (new `client/test/quizEditor.test.jsx`). Then eyeball it with `VITE_ENERGY_ENABLED=true`.
- Next: step 4, member quiz-taking on ViewTide (map `TT429` to 429 in `errors.js` there).

### Phase A step 2: server foundation and Settings › Energy — `feature/energy-server` (2026-11-10, merged into `staging`)

- Branched from `staging` after the step 1 merge. Plan: `docs/plans/phase-a-plan.md`, step 2.
- Flags, both default off: `ENERGY_ENABLED` (server, `config.js`; must be `true` or `false`, anything else fails at start) and `VITE_ENERGY_ENABLED` (client, read by `energyEnabled()` in `client/src/api/energy.js`). Documented in `DEPLOYMENT.md` and both `.env.example` files. Set both together, only after the migration is applied there.
- New `server/src/routes/energy.js`: `GET /api/energy` (member: balance, history; `limit` 1-50, `offset`, `kind` trace|tide|quiz; calls `get_my_energy`) and `GET`/`PUT /api/admin/energy-settings` (admin; `{active: boolean}`; calls `get_energy_settings` / `set_energy_active`). While the flag is off all three answer 404 before sign-in checks and make no Supabase call.
- `PUT /api/tides/:id/completion` now always calls `complete_tide` (one database call, no direct table write). Response is `{user_id, tide_id, completed_at, awarded, amount}`; it is `200` on every call (it was `201` on the first). The client ignores the extra fields until step 4, so flag-off behaviour is unchanged. This is what makes the step 7 grant revoke safe.
- `errors.js` maps `P0002` (not available) to 404. `TT429` (quiz cooldown) is not mapped yet; step 4 adds it.
- Client: new `ConfirmDialog` (reusable; `variant="danger"` for destructive), Settings › Tide Energy tab (only with the flag on) in `EnergySettings.jsx`: status, Activate (confirm), Pause awards (confirm), inline outcome, no toast. Failed save closes the dialog, shows the error next to the buttons and blocks changes until "Reload status". New `bolt` icon.
- Tests: server `api.test.js` (4 old completion tests replaced by 3 on the RPC; 7 new for config, the 404 guard, member and admin routes). Client `test/energySettings.test.jsx` (7).
- Server tests (`node --test`, 155) passed in the cloud session. Client tests could NOT run there (macOS binaries): run `cd client && npm test && npm run build` on the Mac before merging.
- Staging checks after deploy, flags still off: lessons still complete, Settings has no Tide Energy tab, `/api/energy` returns 404. Then set both flags on staging and use Settings › Tide Energy.

### Phase A step 1: Tide Energy schema — `feature/energy-schema` (2026-11-10, merged into `staging`)

- Branched from `staging` (`33ca4a1`). Plan: `docs/plans/phase-a-plan.md` section 6. No API or client code yet.
- New migration `supabase/migrations/20261110000100_tide_energy.sql` (additive, rerunnable, inert until an admin activates energy). Adds the append-only `energy_ledger`, quizzes (questions public, answer key and attempts in `private`), quiz passes, energy flags, the `energy` settings key with validation and audit, and the functions in the plan: `complete_tide`, `get_tide_quiz`, `submit_tide_quiz`, admin quiz authoring, `get_my_energy`, `get_energy_status`, staff award status and flagging, admin dismiss/reverse, activity and award detail, `set_energy_active` / `get_energy_settings`.
- Replaced two existing functions, same signatures: `moderate_trace` (awards 20 on approval; message gains "You earned 20 Tide Energy." only when an award was issued) and `get_dashboard_summary` (admin branch adds `open_energy_flags`; member and moderator results unchanged).
- `tide_completions` still has its direct insert grant. Revoke it in step 7, once the API calls `complete_tide`.
- Tests: `tide-energy.sql`, `tide-quiz.sql`, `energy-flags.sql` added to `local-check.mjs`, plus a rerun check for the migration. `energy-concurrency.sh` (needs psql and a disposable database; see `supabase/README.md`) runs 8 parallel sessions per race: quiz submit, lesson completion, approval, flag, reversal. Exactly one wins in each.
- Fixed two stale assertions that were already failing on `staging` and stopped `local-check.mjs` early: `access-control.sql` and `delete-own-trace.sql` still expected hidden Traces in the member `traces` total (changed by 20261109). They now expect `removed` instead.
- `supabase/staging-setup.sql` regenerated (25 migrations) and checked on a fresh database.
- Verified in the cloud session on PostgreSQL 16 with Supabase stand-ins (not PGlite, which the Mac VM could not install): all tests in `local-check.mjs` pass, the concurrency script passes, and it fails as expected when the quiz lock is removed.
- Still unexplained, not part of this change: `tide-lessons.sql:56` and `tide-chapters.sql:53` fail on that harness (anonymous callers appear to see a draft lesson's files). They are not in `local-check.mjs`. Check on a real Supabase dev project before relying on draft lesson assets being private.
- `node supabase/tests/local-check.mjs` passed on the Mac with PGlite 0.5.8 (2026-11-10). Next: apply the migration on the staging Supabase project before step 2.

### Accessibility fixes from the design-system audit — `a11y-design-fixes` (2026-11-09, uncommitted, tests and builds NOT run)

- Branched from local `staging` (`46ac568`). The Mac shell could not reach GitHub, so pull `staging` first if it moved.
- New tokens in `index.css` `:root`: `--field-line:#7590b0` (3.3:1 on white, 3.0:1 on `--bg`) and `--d-field-line:#5c7593` (3.4:1 on `--d-surface`). Used for `.input`, `.code-input`, `.search`, the community search box, `.settings-field input`, auth inputs, and the forced-light login page in dark mode. `--line` is unchanged and still used for chips, dividers and outline buttons.
- Tide editor errors (`EditTide.jsx` field, import and asset errors; `.lesson-images__error`) now use `--danger` instead of decorative `--clay` (was 3.6:1).
- Settings text: labels and the settings menu `#607ca8` (4.25:1) and section/preference notes `#6d84a7` (3.8:1) now use `--soft`; role badge and permission ticks use `--teal-strong`; success note `#16805c` (4.49:1) is `#1f6b4f`. `.account-security-content p` and the forced-light login page's labels, paragraphs and placeholders no longer use `#6b7f9e` (4.1:1). The login page's dark-mode clay button uses `--clay-strong`, not `#ce6d38` (3.6:1 with white).
- Password show/hide button in settings is 44x44 (was 32x32); the field's right padding grows to 52px.
- Segmented switches (Tides progress filter, Traces list/map) no longer break words on phones: `white-space:nowrap`, 8px padding. Checked at 390px and 320px with the new rule injected into the live page: fits, no overflow.
- `client/src/pages/auth/forgot-password.css` is not imported anywhere (dead file, has its own failing colours). Left alone; delete in the cleanup pass.
- Decisions recorded in `CLAUDE.md`: landing page exempt from one-clay; "New Trace" always clay; one `h1` per page; dates as "24 Oct 2026". The code does not follow the last three yet (Traces and My Contributions use a white "New Trace"; most pages render the PageHeader title as `h2`; Notifications and staff pages print full locale timestamps).
- Design system: Claude artifact "TideTrace Design System" (https://claude.ai/artifact/KsxeXYSUEuZ8e6YeDvGNPH), built from this code on 2026-11-09. Phase A mockups: https://claude.ai/artifact/XEkyRXiy48EFiV1EZvqC59.
- Run on the Mac: `cd client && npm test && npm run build`. Then check Account settings, the Tide editor errors, login in dark mode, and the Tides filter at 390px and 1440px.

### Staging environment — `staging` branch (2026-11-07)

- Branch `staging` created from `main`. Vercel (Preview, branch `staging`) serves `https://staging-tide-trace.vercel.app`; a separate Render service builds the `staging` branch; a separate staging Supabase project holds its data. Health, ready, login and the full pass were checked by hand on staging.
- Variables and the day-to-day workflow (feature branch, PR into `staging`, test, PR into `main`) are in `DEPLOYMENT.md` under "Staging environment". Staging `VITE_API_URL` is scoped to Preview and branch `staging` only.
- New file `supabase/staging-setup.sql`: all 24 migrations concatenated in order, for building a fresh Supabase project only. It lives outside `supabase/migrations/` on purpose so migration tooling never runs it on production. Regenerate it when a migration is added. Tests, bootstrap and sample SQL are not included.
- Database changes: run a new migration on staging first, then on production before releasing to `main`.
- Left: protect `main` in GitHub (require PRs). `DEPLOYMENT.md` and this handoff were committed straight to `main` once; from now on go through `staging`. `supabase/staging-setup.sql` is still untracked: commit it on `staging` so the docs' reference to it resolves. Staging has no sample data yet (see `sample-lesson.sql` and `sample-chapter-lesson.sql`).

### UX audit fixes — `ux-audit-fixes` (2026-11-04, uncommitted, tests and builds NOT run)

- **Dashboard**: shorter hero, "Fix N revisions →" link scrolls/focuses `#needs-attention`, single clay "Upload trace" beside the greeting, attention first on mobile. One stat card per status (Total Traces, Drafts, Needs revision, In review, Approved; Rejected only when `/dashboard` returns `rejected`), each linking to `/user/contributions?status=…`. `NeedsAttention` rows: revisions first, reviewer-note snippet, "Revise"/"Finish draft" link, "Waiting on you for N days". `NextLesson` uses `continueLesson` (most recently opened in-progress lesson, else "Start learning") with "Chapter X of Y" and a progress bar. `client/.parked-dashboard-polish/` is a stale snapshot; nothing reused.
- **Upload form**: "Required to submit/save" markers (sibling elements, labels unchanged), live checklist, bordered "Save for later", stacked full-width buttons on mobile, "Browse files" in primary blue.
- **My Contributions**: Delete in a "⋯" `RowMenu` with the existing confirm dialog, one primary action per state, counts on filter chips, compact mobile cards.
- **Browse**: `TraceCard` has one link (the title, stretched), author + "24 Oct 2026" date, location replaces a title that equals the category, 16:10 placeholder, first 3 cards load eagerly. `TideCard`/`TideThumb` get `priority`. Missing Trace shows "This Trace was removed or never existed." + "Back to Traces" (no Try again) via `useRemoteData().notFound`. "New Trace" is a link.
- **Accessibility**: metadata text 13px (`--fs-meta`), nav labels 14px, avatar toggle is a 44x44 target and the chevron badge is gone, landing shows "Go to dashboard" / "Add a Trace" when signed in, rotating pill replaced by a plain label.
- **API change made (pre-approved)**: `GET /contributions` adds `reviewer_note` from `moderation_actions` (`withReviewerNotes` in `server/src/routes/content.js`), with server tests.
- **Left / needs approval**: sort control ("Newest"/"Most viewed") needs a server `sort` param on `GET /traces`; Rejected/hidden counts need `/dashboard` to return `rejected` for totals to reconcile; test-content hiding needs a staff-only flag (see the data audit in the session summary; nothing deleted).
- **Run on the Mac**: `cd client && npm test && npm run build`, then `cd ../server && npm test`. Then check 390px and 1440px per fix.

### Focus ring consistency — `focus-ring-consistency` (2026-11-03, uncommitted)

- Tokens in `index.css`: `--focus-ring`, `--focus-halo`, `--focus-width` (2px). Dark mode swaps to `#a9b8ff` (was the 2.2:1 dark-blue ring on dark surfaces).
- Buttons, links, chips and other controls: `outline: var(--focus-width) solid var(--focus-ring)` with offset. Text fields (`.input`, search wrapper, code input, settings, auth, comment box, moderator select): border in ring colour + 1px inset + 3px halo (about 2.5px solid), no outline. Shared rule for `.app-shell` fields lives in `responsive.css`.
- A wrapper that draws the ring (`.search`) keeps its inner input outline-free. Invalid auth fields keep their red focus. Forced-colours mode draws a real outline.
- New focus styles should use the tokens, not hard-coded colours. Home page (teal on dark) left unchanged on purpose.

### Copy cleanup — `copy-cleanup` (2026-11-03, uncommitted)

- Removed em-dashes from interface strings (shortcuts now label + hint, dashboard banners are just the greeting, review-submission buttons are "Submit trace" / "Keep editing", empty states and placeholders use full stops). Empty-value "—" stays visible but is `aria-hidden` with hidden "Not available" text. Rule added to CLAUDE.md.
- Tests updated: comments empty state, and two placeholder checks now use `toContain("—")`.

### My Contributions polish — `my-contributions-polish` (2026-11-03, uncommitted)

- Rows: 56px thumbnail (`TraceThumb`: first photo, category colour fallback, reveal when decoded, skipped in Data Saver), status hint line, "Updated … ago", and a separate "Continue editing" / "Edit and resubmit" link for drafts and revision requests.
- Delete is a quiet grey text button (`DeleteTrace quiet`, `.contrib-delete`); the trace detail header keeps the normal danger button.
- Status filter and page live in the URL (`api/contributionParams.js`); the detail page's Back link returns to the same view and scroll position (`state.listSearch`, `state.restoreScroll`).
- Empty states use `EmptyState` ("You haven't submitted any traces yet." with an upload action, or a per-status line with "Show all traces").
- Tests: new `contributionsList.test.jsx`, `contributionParams.test.js`; two empty-state strings updated in `traces.test.jsx` and `deleteTrace.test.jsx`.

### Trace detail polish 2 — `trace-detail-polish-2` (2026-11-02, uncommitted)

- `ScrollManager` (App.jsx): new pages start at the top, browser Back/Forward restores position, in-place URL replaces never move the page. "Back to Traces" restores the list position via `state.restoreScroll` + `archive-scroll:<search>` in sessionStorage.
- Neighbours are fetched once in `LiveTraceDetail` and shared: `TraceStepper` (Newer/Older buttons beside Back, placeholders while loading, icon-only under 480px) and `TraceNeighbors` cards (arrows, two-line titles) after the comments.
- `RelatedTraces` renders nothing until it has data; heading is "More in {category}".
- Comment Delete is a quiet text button (danger on hover/focus); its dialog quotes the comment (140 chars).
- Archive shows "Showing results for … in …" with "Clear all filters" when filtering.

### Logo variants — `client/public/brand/` (2026-11-02, uncommitted, on `main`)

- New folder with 17 SVGs plus `png/` exports and `preview.html`/`preview.png` (open the HTML to see every variant on light and dark). Nothing in the app imports them yet; `tidetrace-logo.svg` is unchanged.
- Variants: `mark-{dark,black,white,teal,clay}`, `mark-dark-tile`, `badge-round[-dark]`, `app-icon[-dark|-maskable]`, `badge-trace` (teal-strong pill, two-wave mark), `badge-tide` (navy pill, single-wave mark), `lockup-horizontal[-dark]`, `lockup-stacked[-dark]`. Colors come from the existing tokens (`--navy`, `--teal-strong`, `--d-text`, `--d-bg`).
- Wordmark text is outlined from Poppins Bold (700). The app uses weight 600, which was not available when generating, so the wordmark is slightly heavier than the navbar.
- The Trace badge is teal-strong, not clay, so it never competes with the one-clay-per-screen rule.
- Not done: wiring into `index.html` (favicon/manifest), the navbar, or `social-preview.svg`. Below 24 px use `mark-*`; the wave inside badges and icons is too fine at 16 px. Create a branch before committing.
- Delete the leftover `_to_delete/` folder in the project root (temporary zip, safe to remove).

### Own-Trace deletion — `delete-own-traces` (2026-11-02, uncommitted)

- Branched from updated `main`; no commit or push. Apply `supabase/migrations/20261102000100_delete_own_trace.sql` before deploying the API/client changes.
- Owners can soft-delete every status. Comments become hidden; open Trace/comment reports resolve with `trace deleted`; existing history and notifications remain, with no new notifications. Member/public reads exclude deleted Traces; staff detail/history retain them and mark them deleted. The existing `moderate_trace` RPC still rejects a deleted pending Trace.
- The API deletes all Storage objects under the owner's Trace folder, including detached uploads, and verifies removal before returning 204. A Storage failure leaves the Trace deleted and shows an inline retry in the dialog, using owner-only `POST /api/traces/:id/photo-cleanup`. Repeated `DELETE /api/traces/:id` still returns 404. If the dialog/browser is closed before cleanup succeeds, the sweep described below finishes it the next time My Contributions opens.
- Interrupted photo removal is finished automatically: `POST /api/contributions/photo-cleanup` (RPC `deleted_trace_media_pending`) removes leftover photos for all of the caller's deleted Traces; My Contributions calls it quietly on load. Auto-resolved reports store `resolved_by = null`. Staff trace routes still exclude moderation-hidden Traces (only deleted ones are readable). A 404 on delete means already gone (notice + back to contributions); a 404 on photo retry means finished.
- Danger Delete buttons appear on contribution rows and owner details. Native modal uses the existing dialog styles, Cancel/Escape and focus return, disabled busy buttons/spinner, inline errors, and one `Trace deleted.` toast after navigation. Confirmed deletion clears the selected-photo guard to avoid a second confirmation.
- Added client, server and SQL regression coverage. JS/JSX/CSS syntax checks and `git diff --check` passed; tests, migration execution and browser checks were not run here.
- Run on the Mac: `cd client && npm test`, then `cd ../server && npm test`. Apply the migration above. Against a disposable local/test database with all migrations applied, run from the repo root: `psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/delete-own-trace.sql` (fixtures roll back). The SQL check is also wired into `supabase/tests/local-check.mjs` for environments already set up with PGlite.

## 1. What TideTrace is

Community ecological awareness app for Iloilo. **Traces** are member photo observations (category, location, description). **Tides** are short lessons published by admins. Flow: contribute → review → discover → learn.

Roles: **member** (submit and browse Traces, read Tides), **moderator** (review Traces, reports, comments, analytics), **admin** (users, moderators, categories, Tides, settings, history, analytics).

## 2. Repository layout

Project folder: `TideTrace_app/` (the app itself is in `TideTrace_app/TideTrace/`).

| Path | Contents |
|---|---|
| `TideTrace/client/` | React 19, React Router, Vite 8, Tailwind config, plain CSS. ~53 shared components, ~40 test files. |
| `TideTrace/server/` | Node ES modules, Express 5, Zod, Supabase JS client. Routes: `auth`, `content`, `media`, `staff`. |
| `TideTrace/supabase/` | 16 migrations (2026-09-21 → 2026-10-29), SQL security tests, email templates, first-admin bootstrap. |
| `TideTrace/docs/legal/` | Privacy policy, terms and conditions, publication notes. |
| `TideTrace/DEPLOYMENT.md` | Vercel (frontend) + Render (API) guide. |
| `TideTrace-Phase-2-Raw-Files/` | Phase 2 planning: PRD, ERD, architecture, user/moderator/admin flows, sitemap, 16 user stories, board backlog. The set is duplicated under `output/`. |
| Loose files | `tidetrace-mind-map-shareable.html`, `TideTrace copy.zip` (backup). |

Env files `server/.env` and `client/.env.local` exist locally and are git-ignored. They were not opened.

Commands (from `TideTrace/`): `npm run dev` (frontend, port 5173), `npm run dev:server` (API, port 3001), `npm test`, `npm run build`, `npm run verify:reads`. Node 22.12+.

## 3. Product status (from README)

Connected to the backend/Supabase: login, registration, email confirmation, recovery, profile name and photo, categories, Trace browsing, drafts, photo upload, submission, revision and resubmission, moderation with history, reports, comments, notifications, Tides (admin authoring, member completion), community map with sensitive-location pins, data saver, notification preferences, staff analytics.

The README still says dashboard data and actions use in-memory mock data in `client/src/context/AppContext.jsx`. Other sections describe connected dashboards, so that line may be out of date. Not checked.

Latest commits on `main`: "Updated map center", "Added community map and sensitive pins", "Update wording".

## 4. This session: UI/UX improvement pass (in progress)

Source: a Codex review (`better-*` UI/UX skills) of the live archive and submission form at desktop and 320px. The review found contrast failures, inconsistent button hierarchy, tiny type, and heavy mobile controls.

**Branch:** `ui-contrast-and-buttons` (created from `main`). Committed, pushed to `origin`, and merged via pull request (confirmed by the project owner). The commit message was amended afterwards to remove the Claude co-author trailer, so the commit ID differs from the original `89f8f5a`.

### Done on this branch (step 1: contrast, focus, buttons)

All 14 modified files are in `client/src/`.

1. **Color tokens** (`index.css` `:root`, and the separate `.tt-home` token set in `pages/Home/home.css`):
   - `--soft` `#6b7f9e` → `#526581` (muted text; 4.07:1 → 5.94:1 on white).
   - New `--clay-strong #a85025` (text and button backgrounds, 5.47:1 with white), `--clay-strong-dark #8f4320` (hover).
   - New `--teal-strong #2f6a70` replaces `#3f7d83` text colors and the teal button (6.15:1).
   - New `--danger #b3261e`, `--danger-dark #8f1d17`, `--danger-bg #fde8e6`.
   - `--clay` and `--teal` are unchanged and still used for decoration (strokes, avatars, borders).
2. **Fixed failing pairs:** approved/active badges, "on" chips, suspended badge, nav badge, eyebrow labels, `.mini.clay/.teal`, `.flag b`, `.edlink`, traychip, password rules, forgot-password teal text, homepage clay button and section taglines.
3. **Error messages** (`.err`, `.password-feedback`, `.auth-code-error`) now use `--danger` instead of orange clay text.
4. **Keyboard focus:** global `:focus-visible` outline, plus a stronger one on `.btn` and `.chip`. Previously `.btn` had none.
5. **Removed the duplicate Google Fonts `@import`** from `index.css`; `index.html` already loads the same fonts.
6. **New `.btn.danger`** variant; `Button.jsx` doc comment updated.
7. **Button roles** (blue = primary, clay = "contribute" accent, danger = destructive):
   - Login: clay → blue (matches Register, Forgot password, Verification).
   - NavigationGuard "Discard changes": clay → danger.
   - ManageReports "Remove content": clay → danger.
   - ReviewTraces: Approve teal → blue; Request revision clay → outline; Reject outline → danger.
   - Moderator dashboard "Review pending traces": teal → blue.
   - EditTide: Publish clay → blue; the save button is outline unless the Tide is already published (then blue).
   - Kept clay: New Trace, Submit Trace / Submit for review, Yes — submit trace, Upload Trace (dashboard), Join TideTrace (navbar), homepage "Make Your First Trace" and "Your dashboard".

### Verification

- `npm test` (client): 407 of 408 passed on the first full run. The one failure, `moderation.test.jsx` "does not replay a conflicting or uncertain decision (502)", timed out finding a button under 40 parallel workers. Re-run alone: 13/13 passed. Treated as a load flake; it was not caused by these edits (only class names changed; the tests find buttons by role and name).
- `npm run build`: passed (569 modules). Existing warnings, unrelated to this work: `vite.config.js` uses ESM syntax in a CommonJS file (rename to `.mjs` or set `"type": "module"`), and the JS bundle is ~817 kB (over the 500 kB warning; needs code splitting).
- Visual check of the key pages (login, homepage, archive, submission form, moderator review) done by the project owner.
- Not run: server tests (`npm test` at the root), 200% zoom, dark mode, real-device Safari, end-to-end submission. Contrast of the final rendered colors was calculated from the CSS values, not measured in a browser.
- Tests cannot be run in the cloud session used for this work because the installed `node_modules` are macOS builds. Run tests and builds on the Mac.

### Done on branch `type-scale-and-helper-notes` (step 2: type scale + helper notes) — UNCOMMITTED, UNTESTED

Branched from the CLAUDE.md commit. Edits are in the working tree; tests and build have not been run (cloud/Linux shell cannot run the macOS `node_modules`). Run `npm test` and `npm run build` on the Mac first.

- **Type scale:** 9 role variables in `index.css` `:root`: `--fs-badge .75rem`, `--fs-meta .8125rem`, `--fs-label .875rem`, `--fs-body 1rem`, `--fs-card 1.125rem`, `--fs-section 1.25rem`, `--fs-section-lg 1.5rem`, `--fs-title 1.75rem`, `--fs-title-lg 2rem`. Every `font-size` of 32px or less in 18 CSS files now uses a variable (mechanical mapping by value: ≤12→badge, ≤13.5→meta, ≤15→label, 16→body, ≤18→card, ≤21→section, ≤24→section-lg, ≤28→title, ≤32→title-lg). Left alone on purpose: hero `h1` 38px, the 100px size in `home.css`, the decorative `.fake-stats` mock, and the `font:` shorthands (`.code-input`, `.tt-nav`).
- Because it is mechanical, some small text grew (9–11px → 12px, 15px → 16px by value). **Check for wrapping or overflow** in badges, chips, tables, the navbar and mobile (320px).
- **Explicit overrides:** `.hint`, `.err`, `.auth-note` → 13px; `.input` 44px tall at 16px (stops iOS focus zoom); `.search input` and `.settings-field input` 16px; `.btn` and `.btn.sm` 14px; `.btn.sm` `min-height:44px`.
- **Helper notes:** all approved removals and shortenings applied (see list in git diff). `ManageReports` keeps its `id`/`aria-describedby`. Changed deviations from the list: `StaffAnalytics` hint was shortened, not split next to each metric; `ReviewTraces` hint is one shortened line, not one line per button.
- **Coordinates:** `TraceMap` now takes `showCoordinates`; raw coordinates show only when editing, in the moderator review, and in the owner's contribution view. Test in `test/maps.test.jsx` updated for this.
- `Dashboard "Updates every 30 seconds"` sentence removed; the timestamp has no seconds and the line is hidden until data loads.

### Done on branch `button-states` (step 3: button states) — UNCOMMITTED, UNTESTED

Branched from `main` after PRs #3 (type scale + helper notes) and #4 (CLAUDE.md) merged; the owner confirmed `npm test` and `npm run build` passed on those.

- **Hover/pressed:** `.btn.blue` hover uses new `--blue-dark #263e82`; outline and ghost hover use `--bg`; `.btn:active` shifts 1px down and darkens slightly; short transition, disabled under `prefers-reduced-motion`.
- **Loading:** `Button.jsx` has a `loading` prop (spinner using the existing `.button-spinner`, `aria-busy`, disabled). A plain `<button className="btn …">` gets the same look with `aria-busy="true"` + `disabled`. Only 15 places use `<Button>`; the other ~70 raw `.btn` buttons were NOT converted (they already swap their label, e.g. "Hiding location…").
- **Disabled:** unchanged look (50% opacity, not-allowed); busy buttons show 75% with a progress cursor.
- **Teal variant retired:** `.btn.teal` rule and the doc mention removed (it had no uses). `--teal-strong` is still used for text.

### Done on branch `mobile-filters-and-form-nav` (steps 4, 5 and 6) — UNCOMMITTED, UNTESTED

Branched from `main` after PR #5 (button states) merged.

- **Archive filters (`ViewTraces.jsx`):** labelled "Category" `<select>` (All categories + each category) shown at 640px and below; the chip row is hidden there (CSS only, so both are in the DOM). Desktop is unchanged.
- **Empty state:** when a search or category is active and nothing matches: "No traces match these filters. Try another search or clear filters." plus a **Clear filters** button (resets search, category, page). With no filters it still says "No approved traces found." Pagination is hidden when page 1 is empty (still shown on a later empty page so the user can go back).
- **Submission form nav (`TraceDraftLayout`):** below 768px the step list is behind a "Jump to section" toggle (`aria-expanded`/`aria-controls`) that closes after choosing a step. At 768px and up the sticky sidebar is unchanged and the toggle is hidden. The list is always in the DOM and hidden by CSS only.
- **Tests:** `traces.test.jsx` updated for the new empty text and a new test for the select + Clear filters; new `user-design.test.jsx` test for the toggle.
- **Check on a real phone:** the select's look, the toggle's open/close, and that nothing overlaps at 320px.

### Done on branch `account-menu` (steps 7, 8 and 9) — UNCOMMITTED, UNTESTED

Branched from `main` after PR #6 (mobile filters + form nav) merged. The branch name no longer matches its contents (it also holds the photo placeholder and form copy changes); a rename attempt failed on lock files, so keep the name.

- **Account menu (`Navbar.jsx`):** at 1280px and up, "Change profile" and "Log out" sit in an "Account" dropdown (disclosure pattern: `aria-expanded`/`aria-controls`, Escape closes and returns focus to the toggle, outside click or focus leaving closes it). Below 1280px the toggle is hidden and the two buttons appear inline in the mobile panel as before (CSS `display:contents`). All roles (user, moderator, admin) now get both items; moderator/admin previously had only Log out. The avatar button still goes straight to the profile. Items are always in the DOM and hidden by CSS only, so existing tests that click "Log out" still work. CSS is at the end of `responsive.css`.
- **Photo placeholders (`TraceCard.jsx`):** loading = neutral pulsing block (no category colour, hidden from screen readers); "No photo" and "Photo unavailable" (fetch failed or the image failed to load) are separate states with readable text on a neutral background; data saver shows "Data saver is on" above the "Load photo" button. Dark mode colours added.
- **Form copy:** shorter intros on the draft form (new and revision), shorter photo helper ("Required to submit; optional for a draft."). The submission hint, location privacy hint and 13px `.hint` size were already done earlier. Field labels were deliberately not changed (tests find fields by label).
- **Tests added:** Account menu behaviour for each role and signed-out (`responsive-navigation.test.jsx`); "No photo" vs "Photo unavailable" (`dataSaver.test.jsx`).
- **Check on screen:** the dropdown at desktop width (alignment, dark mode), the inline buttons in the mobile panel, and the three card photo states.

## 5. What's left (planned, in order)

2. **Type scale.** (DONE on `type-scale-and-helper-notes`, untested.) Define role-based sizes in `rem` as variables (page title 28–32, section 20–24, card title 16–18, body and inputs 16, labels and buttons 14–16, metadata 13–14, badges 12) and replace the ~15 scattered pixel sizes (9.5px–17px; most-used: 12px, 11px, 14px, 13px, 12.5px). Badges are 9.5px, hints 11px, chips 11.5px. Inputs are 38px tall at 13px text; 16px prevents iOS focus zoom. Files: `index.css`, `responsive.css`, `user.css`, `admin.css`, `moderator.css`, `TraceDraftLayout.css`, `home.css`.
3. **Button sizing and states.** (DONE on `button-states`, untested.) `.btn.sm` computes to about 37px tall and is used ~64 times; target 44px or document the exception. Raise labels to 14–16px. Add loading, pressed and disabled states. Retire the `teal` button variant (now unused except in `Button.jsx` docs).
4. **Mobile filters.** (DONE on `mobile-filters-and-form-nav`, untested.) Replace the three rows of category chips in `ViewTraces.jsx` with a labelled select under about 640px.
5. **Mobile form navigation.** (DONE on same branch, untested.) Turn the five-step panel in `TraceDraftLayout` into a "Jump to section" disclosure on mobile; keep the desktop sidebar.
6. **Empty state** (DONE on same branch, untested.) (`ViewTraces.jsx` line ~63): "No traces match these filters. Try another search or clear filters." with a Clear filters button; hide pagination when empty.
7. **Account menu** (DONE on `account-menu`, untested.) in `Navbar.jsx`: move "Change profile" and "Log out" into an accessible dropdown.
8. **Form copy** (DONE on `account-menu`, untested.) (`SubmitTrace.jsx`, `TraceDraftForm.jsx`, `TraceLocationPrivacy.jsx`): shorten the intro, put requirement hints beside fields, make the sensitive-location text at least 13px.
9. **Photo placeholder** (DONE on `account-menu`, untested.) (`TraceCard.jsx` ~line 84): neutral loading state; separate states for unavailable and data-saver photos.

Out of scope of the review, still unchecked: admin/moderator flows beyond the buttons above, dark mode, 200% zoom, real-device Safari, end-to-end submission, whether the search box shows focus (`.search input` sets `outline:none`; parent focus style not checked).

### Helper-note audit (approved; applied on `type-scale-and-helper-notes`)

About 60 small helper notes (`hint`, `auth-note`, `sub`, `*-help`). Rule: keep a note only if it prevents a mistake, protects privacy or helps recovery. Apply together with step 2 (the type scale), since the same lines use the tiny sizes. The project owner was to say which to keep before changes are made.

- **Remove:** `Login.jsx:56` ("Sign in with your TideTrace account…"); the first sentence of `DashboardStats.jsx:7` (keep "Updated 10:10 PM", no seconds); user `Profile.jsx:92` ("Your community account"); `History.jsx:22` ("Filters apply to all saved decisions"); the "appears everywhere" sentence in `ProfilePhoto.jsx:186`; "…account and role are unchanged" in `ResetPassword.jsx:68`; the static "Changes are saved only when…" branch in `TraceDraftForm.jsx:253` and `EditTide.jsx:106` (show only when there are unsaved changes); raw coordinates in `TraceMap.jsx:82` (show to owner/staff only); `ForgotPassword.jsx:57` (duplicate of `VerificationCode.jsx:69`); `ProfileNameForm.jsx:54` (or shorten to "Email can't be changed here.").
- **Shorten:** `SubmitTrace.jsx:108`; `ReviewTraces.jsx:231` (one line per action beside its button); `TraceLocationPrivacy.jsx:23`; `TraceDraftForm.jsx:228`; `NotificationPreferences.jsx:58,65`; `AccountManagement.jsx:35,102`; `StaffAnalytics.jsx:34` (definitions next to each metric); `ProfilePhoto.jsx:148`; `VerificationCode.jsx:52`; `EditTide.jsx:95-96`; `ManageReports.jsx:90`.
- **Keep:** privacy and sensitive-location notices (`TraceLocationPrivacy.jsx:10`, `TraceDraftForm.jsx:224`, "Location withheld", community map note); required-step prompts ("Resolve any photo upload errors…", "Address the moderator's feedback…", "Use another admin account…", "This Trace is not awaiting a decision."); notes linked by `aria-describedby`/`id` (ProfilePhoto drag/arrow-keys, photo selector helper, report explanation); recovery help (code, spam folder, newest email link, request another confirmation); empty and error states ("No comments yet…", "No pending submissions…", "Queue clear…", "Map preview is unavailable", "Unsupported attachment").
- **Meta text, not helper text:** author/date lines, review timestamps, "Member since", "Account ID", Tide slugs, draft review values. Keep the wording; give them a shared "meta" class at 13px instead of the 11px `hint` class.
- Not covered by the audit: text passed in as props (`helper`, `AuthLayout` subtitle), placeholders, error messages, CSS-only text.

## 5b. Status after 2026-11-02 and the next phase: UI/UX polish (PLANNED, NOT STARTED)

All planned steps 2–9 above are merged into `main`: PR #3 (type scale + helper notes), #4 (CLAUDE.md), #5 (button states), #6 (mobile filters, empty state, form section jump), #7 (account menu, photo placeholders, form copy). The "UNCOMMITTED, UNTESTED" labels in section 4 are historical.

The next phase is UI/UX polish, in this order. No code has been written for it yet.

### Motion rules (apply to everything below)

- Animate only `transform` and `opacity`. No layout properties.
- Durations: 120ms (press/hover), 200ms (small UI: menus, toasts, chips), 320ms (content fade/slide), 600–800ms (landing reveals only). One easing for entrances: `cubic-bezier(.22,.61,.36,1)` (already used by the headline).
- Every animation has a `prefers-reduced-motion` fallback (static or a plain opacity fade). The landing page already has `useReducedMotion`; the app shell already disables animations globally under reduced motion.
- At most one attention-grabbing motion per screen. Infinite loops only for loaders and the hero waves, and they must pause when off-screen or the tab is hidden.
- Define the durations/easing as CSS variables (`--dur-fast`, `--dur-ui`, `--dur-content`, `--ease-out`) next to the type scale in `index.css`.

### Phase A — Skeleton loaders (do first; most visible problem)

Findings (from the code, not yet seen in a browser):

1. **Every navigation shows a full-screen overlay for a fixed 650ms.** `App.jsx` (`loadedPath` timer) renders `SkeletonLoader`, which is `position:fixed; inset:0; z-index:9999` and draws a fake navbar over the real one. This happens even when the page is ready instantly, so every click feels slow and the navbar flickers.
2. **The same full-screen overlay appears whenever page data loads.** `RemoteState` (non-compact) renders `SkeletonLoader`, and `useRemoteData` drops its data whenever the request URL changes. So typing in the archive search, changing category, paging, or pressing Retry covers the whole screen, including the search box being typed in.
3. **Overlays can stack** (route overlay + page overlay).
4. **Five different loading styles:** `.psk` shimmer (1.4s ease), `.remote-skeleton-line` shimmer (1.5s linear, different colours), `.stat-placeholder` pulse, the landing `.tt-total-skeleton` (static), the map skeleton, and the new card-photo pulse.
5. **Shapes are hand-drawn per route** (16 variants in `SkeletonLoader.jsx`, ~430 lines with inline `<style>`), so they can drift from the real layouts and cause a jump when content appears. Not yet checked at 320px.
6. Many identical "Loading content" status regions; not specific to what is loading.

Plan:

- **A1. One skeleton system:** a small `Skeleton` component plus one stylesheet (`.sk`, `.sk-line`, `.sk-block`, `.sk-circle`), one shimmer keyframe, light/dark colours as tokens, static under reduced motion. Replace `.psk`, `.remote-skeleton*`, `.stat-placeholder`, `.tt-total-skeleton` and the card-photo pulse.
- **A2. Remove the fixed 650ms route overlay.** Skeletons render in place inside the page's content area, below the real navbar. No fake navbar.
- **A3. No flash:** show a skeleton only if loading takes longer than ~200ms; once shown, keep it at least ~300ms so it doesn't flicker.
- **A4. Keep old results while refetching** (stale-while-revalidate in `useRemoteData`, e.g. a `previousData`/`refreshing` flag). Search, filters, paging and retry keep the current list visible, dimmed slightly with `aria-busy`, plus a small "Updating…" status. Skeletons only on the first load of a page.
- **A5. Shape-matched skeletons** built from the real layout classes (`TraceCard` skeleton = same card, 220px photo block, title line, meta line; dashboard = real stat grid). Check 320 / 768 / 1280px for zero layout shift.
- **A6. Content arrives with a 150–200ms opacity fade** (none under reduced motion).
- **A7. Accessibility:** one status region per loading area with a specific label ("Loading traces…"), `aria-busy` on the region.
- Tests: 6 assertions use `status` "Loading content" (e.g. `traces.test.jsx`); they will need updating, and new tests for "keeps results while searching" and "no skeleton under 200ms".

#### Phase A status — done on branch `skeleton-loaders` (checked by eye on the Mac)

Branched from `main` (handoff plan commit `a77205c`). Run `npm test` and `npm run build` on the Mac first, then look at it in a browser; none of this has been seen on screen.

- **A1 (done):** one shimmer for every placeholder: tokens `--sk-base` / `--sk-shine` (light and dark) and one `@keyframes sk-shimmer` in `index.css`, shared by `.psk`, `.remote-skeleton-line`, `.stat-placeholder`, `.tt-total-skeleton` (landing totals, previously static) and the trace-card photo loading block (its own pulse removed). The map skeleton (`TraceMap.css`) is intentionally separate (pin icon + sweep).
- **A2 (done):** the fixed 650ms route overlay in `App.jsx` is gone (no `loadedPath` timer). `SkeletonLoader` no longer draws a fake navbar or covers the screen (`position:fixed; z-index:9999` removed); it renders in the page, under the real navbar. Because every page already shows its own heading, search and filters, the skeleton hides those parts with CSS (`.ps-head`, `.ps-headrow`, `.ps-search`, top-level `.ps-chips`/`.ps-button`, etc.) and shows only the content area. DOM is unchanged, so tests that look for the "Loading content" status still find it.
- **A3 (changed approach):** instead of a JavaScript delay, skeletons are in the DOM immediately (tests and screen readers rely on that) but fade in after 150ms with CSS (`sk-in`). A response faster than ~150ms shows no skeleton. A 300ms minimum display time was NOT implemented (it would need timers and would break the existing "removed after rerender" tests).
- **A4 (done, archive only):** `useRemoteData(path, { keepPrevious: true })` keeps returning the last successful list for the same account while a new request runs (`refreshing: true`, `loading: false`). Used by the archive (`ViewTraces`): searching, changing category and paging keep the cards visible, dimmed (`.is-refreshing`), with an "Updating traces…" status for screen readers and disabled pagination. Never use it for records identified by their path. Other lists (contributions, history, reports, etc.) can opt in later.
- **A5 (partly):** the nested "Account change history" placeholder is now compact (3 lines) instead of page-sized. The 16 hand-drawn route variants in `SkeletonLoader.jsx` are otherwise unchanged. Variants only used by the removed overlay (dashboard, profile pages) are now dead code; delete them after confirming in the browser. Not checked for layout shift at 320 / 768 / 1280px.
- **Reload flash (fixed on the same branch):** while a saved session is being restored (`sessionReady === false`, role unknown) `Navbar` used to show the signed-out links and Log in / Join buttons, which looked like the landing-page navbar. It now draws a placeholder with the same structure and classes as the real bar (`nav-restoring`: the logo link in its normal place, shimmer blocks for the links, action and avatar/menu, `aria-busy`), so nothing shifts when the real navigation arrives. `SessionGate` in `App.jsx` now shows the shared skeleton lines (with the "Restoring your session…" text kept for screen readers via `role="status"` and an `aria-label`) instead of plain text. Tests: `responsive-navigation.test.jsx`, `session.test.jsx` (assertion changed from the visible text to the labelled status). CSS: end of `index.css` and `responsive.css`. Check in the browser at 320px and desktop that the logo does not move on reload.
- **Dashboard totals row (fixed on the same branch):** the helper-note cleanup made the "Updated …" line render only after data arrived, so the "Refresh totals" button sat on the left and jumped right on load. `DashboardStats.jsx` now always renders the line (a small shimmer block while loading) and pins the button right with `margin-left:auto`.
- **Restore layout match (fixed on the same branch):** the placeholder navbar draws the real link labels and classes for the remembered role (`client/src/api/roleHint.js`, `sessionStorage` key `tidetrace-nav-role`, per tab on purpose: the auth tests require localStorage to stay empty and `session.js` removes the legacy role key, written by `Navbar` once a role is known), and `AppShell` applies the same role's shell class while `sessionReady === false`. The logged-in container is 1240px (`.app-shell.user-shell .wrap` etc.) against 1180px signed out, so without the class everything moved 60px when the account arrived. The hint only affects layout, never access. A new tab or a fresh browser session falls back to the member layout once. Also fixed: five bare `font-family:'Poppins'` declarations got a sans fallback (they flashed serif), and `index.html` preconnects to Google Fonts. Self-hosting fonts is still open (Phase D).
- **Not done:** A6 (fade-in of arriving content) and A7 (specific labels such as "Loading traces…"; the six tests asserting "Loading content" would need updating).
- **Tests:** new `useRemoteData.test.jsx` (keepPrevious, default behaviour, other account), archive test "keeps the archive results visible while a new search is loading", and a loadingSkeletons test for the in-place render.

### Phase B — Landing page

What is there now: WebGL gradient waves in the hero, a rotating "Explore/Contribute/Learn" pill (framer-motion), a stroke-drawn SVG headline, animated wave divider, scroll reveals, spotlight feature cards, community totals, a metaballs canvas in the final CTA. It is already motion-heavy; the work is mostly focus, meaning and performance, not more effects.

- **B1. Calmer hero, faster first paint.** Three motions compete (waves, rotating pill, headline drawing). Keep the waves as the background motion; show the headline as real text immediately, then play the stroke effect once on top (today the SVG is hidden until fonts load, up to 2.5s, which delays the main content). Let the pill rotate a few times, then rest on "Contribute".
- **B2. Pause the hero waves off-screen and in hidden tabs.** `GradientWaves` keeps its `requestAnimationFrame` loop running after you scroll past the hero (no IntersectionObserver or `visibilitychange`). `MetaBalls` already pauses; copy that pattern.
- **B3. Show the product: a "Recent traces" strip** between Features and Impact, using approved, non-sensitive public Traces (photo, title, place, category). Slow horizontal drift that pauses on hover/focus; a static scrollable row under reduced motion. Needs a public read endpoint or the existing public archive query. Decision needed: OK to show real member photos on the public landing page?
- **B4. Count-up community numbers** when the Impact section scrolls into view (0 → value over ~900ms, tabular numerals, final value in the markup for screen readers). Use the shared skeleton while loading.
- **B5. "How it works" connector:** a line that draws from step 1 → 2 → 3 as the section scrolls in, and each step number pops in turn. Optional: a small looping phone mock-up of the submission flow (category → photo → submitted) instead of plain text.
- **B6. Navbar on scroll:** after the hero, the bar gets a shadow and slightly reduced height; the current section's link is highlighted with a sliding underline (scroll-spy).
- **B7. Micro-interactions:** feature card icons nudge on hover/focus (pin bounce, arrow lift, heart beat, ~300ms, once per hover); CTA buttons get a short "wave fill" or lift on hover; the anchor-scroll already respects the sticky nav.
- **B8. Section rhythm:** reuse a static wave edge between alternating background sections so the ocean motif carries down the page; give the quote a large type treatment with a drawn wave underline.
- **B9. Mobile:** check the hero at 320px (headline size, wave canvas cost on low-end phones; consider a static gradient image below ~480px or on `saveData`/data-saver).

#### Phase B status — done on branch `landing-page-polish` (syntax-checked only; run `npm test`, `npm run build`, then look at it)

- **B1 (done):** the headline is real text from the first paint (`StrokeText` keeps the outline SVG's space reserved, draws once on top, then fades the plain copy out; font wait cut from 2.5s to 1.2s). The pill runs through the words twice and rests on "Contribute" (`loop={false}`). Under 480px or data saver the plain headline is used and the outline effect is skipped.
- **B2 (already true, no change):** `GradientWaves` already stops its loop when off-screen or the tab is hidden (`tick` returns on `!state.visible || document.hidden`). The earlier note was wrong.
- **B3 (done):** `RecentTraces` between Features and Impact. Uses the existing public `GET /api/traces?limit=24` and the public signed photo URLs; no server change. `pickTiles` keeps approved, non-sensitive traces with a photo and passes on only title, category and place (no author, no coordinates). Loads when within 400px of view; drifts slowly and pauses on hover or keyboard focus (no pause button, by decision); reduced motion, screens up to 768px and devices that cannot hover (`useCompactPointer`) get a still, swipeable row with no duplicates; hidden if fewer than 4 photos, on error, with data saver, or without IntersectionObserver. Real member photos approved by the owner. Links to the archive for members, `/register` otherwise.
- **B4 (done):** count-up (900ms, tabular numerals) when each number scrolls in; the final value stays in a screen-reader-only span; reduced motion shows plain numbers.
- **B5 (done, mock-up skipped):** connector line draws step 1 → 2 → 3 and the numbers pop in turn (vertical on phones). The optional looping phone mock-up was not built.
- **B6 (done, one deviation):** shadow after scrolling, scroll-spy highlight and a sliding underline (desktop). The bar does NOT shrink: it is in normal flow, so changing its height would shift the page under the reader's finger.
- **B7 (done):** per-icon nudges (pin bounce, arrow lift, globe turn, heart beat) on hover or focus; buttons lift on hover.
- **B8 (done):** static wave edges between sections (`.tt-edge` with an SVG data URI per colour) and a larger quote with a drawn wave underline.
- **B9 (done):** under 480px or data saver the WebGL waves are not mounted; the CSS gradient behind them shows instead.
- **Tests:** new `test/landingPolish.test.jsx` (tile filtering and privacy, strip drift/pause/static/hidden cases, count-up, connector, navbar shadow and scroll-spy) and one more case in `Home.test.jsx`.

#### Toast status — done on branch `toasts` (syntax-checked only; run `npm test`, `npm run build`, then look at it)

- **System (done):** `useToastQueue` (in `AppContext`) owns the list and timers; `Toasts.jsx` renders two always-mounted live regions (polite for success/info, `role="alert"` for errors). Variants with icons, close button, Escape to dismiss, optional action button, max 3 stacked (oldest dropped), the same message refreshes instead of stacking, hover/focus pauses the countdown. Success 4s, info 6s, error stays until dismissed. `showToast("text")` is unchanged for callers (success); `showToast({ message, type, action, duration })` and `useToast()` (`success/error/info/dismiss`) are new. The context now exposes `toasts`, `showToast`, `dismissToast`, `pauseToast`, `resumeToast` (the old `toast` string is gone). The sign-out warning is an `info` toast for 8s.
- **New toasts only where nothing visible confirmed the action:** notification preferences and data saver ("Preference saved." was screen-reader-only), hide exact location, submit/resubmit a Trace. Everything that already confirms on the page (profile name, comments, categories, settings, photos, reports, account changes) keeps its inline message by the one-action-one-confirmation rule.
- **Moderator review:** the saved decision is now an outcome banner on the page ("Decision saved: Approved. It now appears in the community archive.") with a "Review the queue" link; it is not a toast because the moderator stays on the same Trace.
- **Not done / by decision:** no Undo (needs server support per action). Error toasts exist but nothing uses them yet; add them only for background failures.
- **Tests:** new `test/toasts.test.jsx` (regions, expiry, errors persist, queue limit, dedupe, pause, close/Escape/action), rewritten `appContext.test.jsx`, `profile.test.jsx` preference assertion, `moderation.test.jsx` banner assertion.

### Phase C — App-wide micro-interactions

- **C1. Route content transition:** a 200ms fade/slide-up of the page content (View Transitions API where supported, CSS fallback). Replaces the overlay removed in A2.
- **C2. Trace cards:** hover/focus lift (`translateY(-2px)` + soft shadow) and the photo fades in when loaded instead of popping.
- **C3. Toasts:** slide/fade in from the bottom and out (today they appear without an exit).
- **C4. Menus and disclosures** (account menu, Jump to section, mobile nav): 150–200ms fade + small slide; chevrons rotate.
- **C5. Submission form progress:** mark completed steps in the step list with a check (category chosen, photo added, etc.), and show a short success animation (check draw) after "Submit for review".
- **C6. Notifications:** badge pops when the unread count goes up.
- **C7. Empty states:** a small wave/shell illustration and one action, consistent across archive, contributions, notifications, moderation queue.
- **C8. Map:** pin drops in with a short bounce when placed.

### Phase D — Performance (ties directly to the motion work)

- `gsap` is installed but never imported: remove it.
- `framer-motion` is used only by `RotatingText` (the hero pill): replace with a CSS version or lazy-load it.
- No route-level code splitting: lazy-load the landing page effects (`GradientWaves`, `MetaBalls`, `RotatingText`) and the staff/admin routes. This is the fix for the ~817 kB bundle warning.
- Rename `vite.config.js` → `vite.config.mjs` (build warning).

### Phase E — Checks still open

200% zoom, dark mode across the app (add dark colours for anything new), real-device Safari, the archive search box focus ring (`.search input` has `outline:none`), server tests.

### Suggested PR split

1. Phase A (skeletons + `useRemoteData` refresh behaviour) — one PR, biggest UX win.
2. Phase D performance + B1/B2 (hero) — one PR, measurable.
3. Rest of Phase B (landing additions) — one PR, after the B3 photo decision.
4. Phase C micro-interactions — one PR.
5. Phase E checks and fixes.

## 6. Decisions and caveats

- **Primary button = blue**, not clay (blue is already the most-used variant and passes at 7.76:1). Clay is reserved for contribution actions. One clay button per screen.
- **Danger is its own red.** Clay must not be used for destructive actions or errors.
- `home.css` defines its own `--clay`/`--soft` under `.tt-home`; token changes must be made in both places (done for this step).
- Tests do not reference button classes or these colors, but they do check wording and layout; update them when changing copy in later steps.
- This session's cloud environment cannot run the project's tests: the installed `node_modules` are macOS builds. Run tests and the build on your own machine.
- Deployed app: https://tide-trace.vercel.app (the exact deployed commit was not verified).

## 7. Suggested next actions (older; superseded by section 5b)

1. Start step 2 (type scale) together with the helper-note removals and shortenings from the audit above, and the 44px minimum for `.btn.sm`. Agree the keep/remove list first.
2. Then the mobile layouts (steps 4–5) and the account menu, which change behavior and need more testing.
3. Optional housekeeping: rename `vite.config.js` to `vite.config.mjs`; split the large JS bundle.
4. Commit conventions: no Claude co-author trailer in commit messages on this project (owner's preference).

## UI/UX polish status (branch `ux-polish`)
- Contrast: teal text -> `--teal-strong`; placeholders use `--placeholder`; Rejected/Removed badges use the danger palette; every badge has a decorative status mark (CSS `::before`).
- Focus: archive search shows a ring on `:focus-within`; settings, auth and moderator select rings strengthened.
- Tokens: `--d-*` dark surface/border/text tokens replace duplicated hex in dark rules; `--r-sm` (8px) / `--r-md` (12px) radii and `--shadow-sm|md|lg` (landing `home.css` keeps its own values).
- Dark mode added for status badges, trace detail, trace map and the draft editor.
- `components/EmptyState.jsx` replaces plain "No ... yet" lines (wording unchanged). Main content fades in on route change (opacity only).
- Not done: specific loading labels (tests rely on the "Loading content" accessible name), real-device Safari checks.

## Trace detail polish (branch `trace-detail-polish`, built on `delete-own-traces`)
- Header row holds status plus owner actions (Edit, outline Delete); Delete no longer sits under the comment box.
- Public view order: photo (blurred backdrop for portrait/small), title, chips, author and date, description, map with quiet address caption, report link, comments. Contribution view keeps its order.
- Authors no longer see Report Trace / Report comment on their own content. Report links are quiet, left-aligned text links.
- Comments: heading, larger avatars, EmptyState when empty, clearer disabled Send, focus ring on the box.
- Card is 820px wide on desktop; title uses the title scale; description at body size.
- **Public trace detail redesign (same branch):** two columns on desktop (story left: photo hero, title block, description, comments; sticky details panel right: location map, "About this trace", Delete or Report). One column on phones with the map right after the description. Photo hero uses a fixed 16:10 shape with a blurred backdrop, extra photos become a thumbnail row, and an expand button opens a native `<dialog>` viewer (`.photo-viewer`). Dates read "3 days ago" with the full date on hover (`api/relativeTime.js`, `components/RelativeTime.jsx`). Comments are a thread with the signed-in avatar beside the box; per-comment Report appears on hover/focus (always visible on touch). Withheld locations and no-photo states have their own panels. The contribution (owner) view keeps its single-column order with Edit/Delete in the header.
- Not built: thumbnail switching between photos, "show earlier comments" (pagination stays), a sticky comment box on phones.

## Trace detail phase 1 (branch `trace-detail-phase-1`)
- Photos: thumbnails switch the main photo (`is-active`); the viewer has previous/next buttons, arrow keys and an "N of M" counter; hero photos get a loading shimmer and the alt text "<title>, photo N" (non-hero alt text unchanged because tests and uploads rely on "Trace photo N").
- Loading: `TraceDetailSkeleton` mirrors the two-column page for `/user/traces/:id` (still `data-skeleton-type="detail"`).
- Details panel: "Open in Maps" (only with a public pin), "Copy link" (button text is the confirmation, no toast), photo count in the facts.
- Report is a modal dialog (`ReportDialog`); falls back to the `open` attribute where `showModal` is missing (jsdom).
- Comments accumulate into one thread with "Show more comments" (heading shows `(N+)` while more remain), a characters-left counter in the last 500, and a comment box that sticks to the bottom on phones.
- Tests: `traceDetailActions.test.jsx`, plus a skeleton case in `loadingSkeletons.test.jsx`.

## Trace detail phase 2

- Branch: `trace-detail-phase-2`. Migration: `supabase/migrations/20261103000100_trace_phase_two.sql`, required **before deploying or merging to main**. The owner confirmed it has been applied to shared Supabase on 2026-11-02; main triggers automatic deployments.
- New routes: `DELETE /api/comments/:id` (active owner, soft deletion and open-report resolution), `GET /api/traces/:id/neighbors` (public feed order, independent of archive filters), `GET /api/traces/:id/related` (same category, public, newest first, maximum three). Related reads use the same public selection and author-photo shaping as the archive; private coordinates remain in the existing private location table.
- Components: `DeleteComment` (native confirmation dialog, inline errors, success/info toast and heading focus), `TraceNeighbors`, `RelatedTraces`. Both TraceCard links carry archive state. Comment removal filters every loaded page and preserves the next-page control.
- URL contract: `q` is trimmed and capped at 200 characters; `category` is a UUID (unknown loaded category falls back to All); `page` is 1–10000; `view` is list/map. Defaults are omitted. Search replaces history; category, view and pagination push entries. Browser Back/Forward sync the input. Detail/neighbor/related links carry a validated canonical archive search through router state; direct detail links return to the plain archive.
- Necessary addition to the plan's file list: `useRemoteData.js` accepts an explicit `object` option for the neighbor response, which has no record `id`; existing record validation remains the default.
- Verification: 122 server tests and 494 client tests passed; the production build passed (existing bundle-size warning). The 14 deletion/archive tests passed again after the native-dialog focus fix. All migrations and `supabase/tests/trace-phase-two.sql` passed using temporary PGlite PostgreSQL with minimal Supabase auth/storage bootstrap; no project dependencies were added. Native `psql`/Supabase CLI were unavailable, so a full disposable Supabase run remains outstanding.
- Chrome fixture checks passed: dialog Cancel/Escape and focus return, submitted failure stays inline, deletion removes the only comment with one toast and focuses Comments, archive page/filter return, neighbor navigation, related counts 0/1/5; light/dark at 320px and 1280px with no horizontal scroll. Screenshots caught and corrected mobile neighbor ordering. Hosted API/database integration and real-device Safari were not checked.
- Manual release checklist: apply the migration; run `psql -v ON_ERROR_STOP=1 -f supabase/tests/trace-phase-two.sql` against a disposable Supabase database; verify deletion/network-off recovery with a real account; check newest/middle/oldest neighbor links; check related categories with 0/1/4+ others; check filtered page 2 → detail → Back, browser Back/Forward and reload; keyboard-only, light/dark, 320px/desktop on the hosted app.

## Route error page (branch `error-page`)
- `components/RouteError.jsx` is the router's `errorElement` (set in `main.jsx`). A page that crashes while rendering now shows "Something went wrong" with Reload page and Go to home, instead of React Router's developer screen. A 404 route response shows "Page not found".
- It uses a plain `<a href="/">` and `window.location.reload()` and no app providers, because the crash may be inside `AppProvider`. The error text is shown only in development builds.
- Errors thrown outside the router (in `main.jsx`) and in event handlers or async code are not caught by this.
## Dashboard polish (branch `dashboard-polish`)
- Banner second line is built from the dashboard counts (`api/dashboardText.js`): revision requests and drafts first, "You're all caught up." or "Share your first trace." otherwise.
- "Needs your attention" (`components/NeedsAttention.jsx`): up to three traces, revision requests first, then drafts. Revision rows open the trace page, draft rows open the editor. Hidden when there is nothing to do; a "See all" link appears when more than three.
- Stat tiles are links to My Contributions (all, approved, pending) through an optional third item in `DashboardStats`.
- "Continue learning" (`components/NextLesson.jsx`): first unfinished lesson on the first page of Tides, with fallbacks for all finished, none, or a load error.
- No server changes. New tests: `client/test/dashboardPolish.test.jsx`.
- Layout pass: greeting is the page `h1`; "Upload trace" lives in the banner; the "Refresh totals" button, the Explore button and the "Go to" shortcuts block are gone from the user dashboard (totals still refresh on focus and every 30s). Desktop uses two columns (attention left, totals and learning right); with nothing to act on, totals and learning share one row. The attention list holds its space with placeholder rows while loading. "Recent from the community" has a "See all traces" link.
- Fixed: the revision list asked the server for `status=revision`; the API only accepts `revision_requested`.
- "What's new" (`components/WhatsNew.jsx`): up to three unread notifications under "Needs your attention", each linking to the Notifications page. Notifications have no trace id (only `action_id` into `moderation_actions`), so rows cannot deep-link to a trace yet; that needs the join to be exposed (check RLS on `moderation_actions` first).
- `useNotifications` now keeps the last known unread count for the same account while a refresh runs (tab focus, 60s poll), so the nav badge and "What's new" no longer vanish and return. The list itself still shows its loading state on refresh.

## Tides polish (branch `tides-polish`)
- Lesson cards (`components/TideCard.jsx`, `TideCard.css`): a colour block with a book icon (colour slot is a stable hash of the lesson id, `api/tideText.js`), a 16px two-line title, a three-line preview cut from the body, and "N min read" (about 200 words a minute) beside the completion status.
- `components/TideThumb.jsx` already accepts `tide.image_url`: when lessons get an image column it shows the image (revealed after it has fully loaded) and falls back to the colour block if it fails. The Tides API returns `select *`, so a new column reaches the card without server changes; the admin editor and an upload path still need building.
- "N of M completed" with a progress bar (`components/TidesProgress.jsx`): finished count from the dashboard totals, total from `community-summary` (`published_tides`). Clamped so unpublished-after-completion lessons cannot exceed the total. Hidden if either request fails.
- Removed the second heading ("Learn a new topic"); the progress line sits in its place.

## Tides lessons (branch `tides-lessons`)
- **Readable lessons:** lesson text is formatted by `api/lessonFormat.js` and rendered through React by `components/LessonBody.jsx` (never raw HTML). `## ` is a heading, `### ` a smaller heading, `- ` or `* ` a bullet, consecutive `1.` lines a numbered list, `**text**` bold. Single line breaks are kept. Old plain-text lessons still read fine. Reading time shows under the title and a thin progress bar follows the scroll (`ReadingProgress.jsx`).
- **Previous/Next:** `GET /api/tides/:id/neighbors` (library order, published only). After "Mark as complete" the next lesson card is highlighted as "Up next" (`LessonNav.jsx`).
- **New columns on `tides`** (migration `20261104000100_tide_lessons.sql`): `summary` (max 300), `category_id`, `cover_path`, `slides_path`, `slides_pages`. Admins set summary and topic through the normal save; the file paths can only be set by the `set_tide_asset` / `clear_tide_asset` functions.
- **Files:** private bucket `tide-assets` (covers: JPEG/PNG/WebP up to 5 MB; slides: PDF up to 25 MB). Admin routes `POST/DELETE /api/tides/:id/cover` and `/slides?pages=N`; `GET` of the same paths returns a signed link (10 minutes) for published lessons. The old file is removed after a replacement, and a failed attach removes the new upload. The `/api/tides` list adds `image_url` (signed, 1 hour) for cards.
- **Slides:** admin exports PowerPoint as PDF (File, Export, PDF) and uploads it on the lesson editor (the lesson must be saved once first). The browser counts pages with pdf.js (`api/pdfDocument.js`, the only file that imports it, loaded lazily). Members flip pages in `SlidesViewer.jsx` (buttons, arrow keys, Home/End, progress bar). The lesson content is kept as the text version below the slides and is required to publish.
- **Library:** topic chips, search (title and summary), and a progress filter (all / not started / completed) on `/api/tides?category_id=&q=&progress=`. `progress` needs a signed-in member.
- **Needs from you:** `npm install pdfjs-dist` in `client`, apply the migration, run the server and client tests, and run `supabase/tests/tide-lessons.sql` on a test database.
- Not done: slide-by-slide completion tracking, reordering lessons, a cover preview in the editor (it only says whether one is set).

## Navbar simplification (branch `navbar-simplify`)
- Member bar links are now Dashboard, Traces, Tides and Contributions. Notifications is a bell icon beside the profile photo (`.nav-bell`, small unread badge capped at 99+, label "Notifications (N unread)"); Settings is in the Account menu (admins and moderators keep "Change profile"; the admin Settings link is unchanged, it is a different page).
- No server changes. Tests: `responsive-navigation.test.jsx` updated and extended; `notifications.test.jsx` unchanged (the bell keeps the same link names).
- The profile photo is now the Account menu button at every width (`aria-label="Account menu"`): a dropdown with the member's name (and role for staff), Settings or Change profile, and Log out. The text "Account" button and the copies of these actions inside the mobile menu panel are gone; the hamburger holds only the page links. Styles are in `responsive.css` under "Account menu".
- The bell is now a dropdown (`components/NotificationMenu.jsx`): header with "Mark all as read", All/Unread tabs, the latest 10 notifications (unread ones bold with a dot, relative time), and a "See all notifications" link to the full page. The list is fetched when the menu is first opened and refreshed each time it opens or the unread count changes. Choosing a row opens the Notifications page and marks that notification read (notifications have no target to link to yet). On phones the panel spans the screen width under the header. Tests: `notificationMenu.test.jsx`.

## Tides chapters and images (branch `tides-chapters`)
- **Chapters:** a lesson with "Show in chapters" ticked (`tides.paged`) is split at each `## ` heading; text before the first heading becomes an "Introduction" chapter. Needs at least two chapters and no slides, otherwise the lesson shows in one piece. Reader (`ChapterReader.jsx`) has a contents list, Previous/Next, and keeps the chapter in `?part=N` (clamped). Reading progress follows the chapter; "Mark as complete" appears on the last chapter only. Splitting lives in `splitChapters` in `api/lessonFormat.js`.
- **Images in text:** line of its own `![description](image:UUID)`. Table `tide_images` (alt text required, max 40 per lesson), private bucket path `<lesson>/image-<uuid>.<ext>`, JPEG/PNG/WebP up to 5 MB with magic-byte check. Server: `POST/GET /tides/:id/images`, `DELETE /tides/:id/images/:imageId` (signed URLs, 1 hour). The lesson page only requests the image list when the text uses images. A missing image shows its description instead. Images need a saved lesson (the editor says so for new ones). Deleting an image removes its lines from the text.
- **Text import:** `.txt`/`.md` into the content box (`api/importText.js`). A file using `# ` titles is moved down one level so they become `##` chapters. Asks before replacing existing content. No `.docx`.
- Migration: `20261105000100_tide_chapters_images.sql`; SQL checks: `supabase/tests/tide-chapters.sql`.
- Not done: `.docx` import, per-chapter completion tracking, chapter reordering in the editor, images for slides lessons.

## Saved lesson progress (on `tides-chapters`)
- Chaptered lessons remember the chapter a member last reached: table `tide_progress` (one row per member and lesson, read-only to members) written only through `save_tide_progress` (migration `20261106000100_tide_progress.sql`, SQL checks in `supabase/tests/tide-progress.sql`).
- Server: `PUT /tides/:id/progress` `{part,total}`, `GET /tide-progress?tide_ids=`. `/tides?progress=` is now `completed` or `incomplete` (replaces `not_started`; incomplete = not completed, including in progress).
- Lesson page: opening a lesson without `?part=` jumps to the saved chapter and shows "Continuing from chapter N" with a start-over button. Moving between chapters saves after 400 ms. Nothing is saved on chapter 1 of a new lesson, after completion, or if the saved-state reads fail. Save errors are silent.
- Tides list: cards say "Completed", "In progress, chapter N of M" or "Not started". The progress filter reads All lessons / Incomplete / Completed.
- Not covered: single-page lessons and slides lessons (no position is saved), a resume link on the dashboard "next lesson" card.

## Ocean theme, part 1: shared base (branch `ocean-theme-base`)
- New `client/src/ocean.css` (imported after `responsive.css`): sea-wash background on member pages, soft card shadows, hover lift on `.tcard`, rounder buttons with a glow on blue/clay, pill nav links, and dark-mode equivalents. Tokens: `--r-lg`, `--ocean-*`, `--sea-wash`, `--wave-fill`, `--shadow-card`, `--shadow-lift`.
- New `PageHeader` component (`components/PageHeader.jsx`): deep-water band with eyebrow, title, subtitle, actions and a wave edge. Follow it with `<div className="page-body">` (pulls up 64px over the wave). Not used by any page yet; the Dashboard and Tides list adopt it next.
- Plan: 2 Dashboard and Tides list, 3 lesson reader, 4 Archive/trace details/drafts/form, 5 Contributions/Settings/profile. One PR each.

## Ocean theme, part 2: Dashboard and Tides list (branch `ocean-dashboard-tides`)
- Both pages use `PageHeader` (wave band) and `.page-body`. Dashboard: greeting is the `h1`, the three totals moved into a raised row across the wave (the "Your activity" heading was dropped), "Updated HH:MM" sits under it. "Continue learning" is a deep-water card; if the next lesson has saved chapter progress it shows "Chapter N of M", a bar and "Continue lesson".
- Tides list: the lessons progress bar lives inside the header; search and filters are in one raised card; lesson covers are taller (150px).
- Styles: `dashboard.css`, `TideFilters.css`, `TideCard.css`, shared tokens in `ocean.css`.

## Ocean theme, part 3: lesson reader (same branch)
- The lesson page uses `PageHeader` (title is the page's `h2`, optional summary, "N chapters" chip, back link via the new `back` prop) and a roomier reading card (`.page-body.user-lesson`, 900px). The title is no longer inside the "Lesson content" article, so tests look for the heading on the page, not in the article. Lesson text is 1.125rem.
- Not done: cover image banner on the lesson page (the single-lesson API route does not return a signed cover URL yet; would need `withCoverUrls` on `GET /tides/:id`), and a chapter sidebar for wide screens.

## Ocean theme, part 4 (remaining member screens)

- Every member page now opens with `PageHeader` (one size: `.page-hero__inner` has `min-height: 340px` on desktop, same padding and wave everywhere) and a `.page-body` of raised cards.
- Screens: Community archive (`ViewTraces`), Trace details (`LiveTraceDetail`, public layout: story card, comments card, neighbour links, related traces; right column: location and facts), Upload / Edit form (`TraceDraftForm`), My contributions, Settings.
- Trace cards (dashboard "Recent from the community", archive, related traces) share one look in `ocean.css`: photo fills the cover (`object-fit: cover`, anchored at 30%), category tag, title, "place, date". The author line is hidden on these cards.
- The new-trace form is three steps (Photo & story, Place & time, Review & submit) with Back / Next and a Save draft button on every step. Editing a saved draft still shows everything on one page (`paged = !trace`). Inactive steps are hidden with CSS (`.is-inactive`), not removed, so validation and tests still see all fields.
- Buttons: `.btn` is 12px radius, 46px minimum height; outline buttons have the light-blue border.
- Lesson reader: removed the "N min read" line; "Next chapter" is a filled blue button.
- Known gaps: lesson header has no cover image or category (not in the API), "Continue learning" shows only the chapter number, newer / older trace links use colour squares instead of photos.
- Mockups live in the "TideTrace ocean theme mockup" design artifact (boards A, B, C).

## Moderator redesign and workflow (branch `moderator-redesign`)
**Run before testing:** apply `supabase/migrations/20261107000100_moderator_workflow.sql`, then `cd client && npx vitest run 2>&1 | tee ../test-output.txt` (delete that file before committing), `cd server && node --test`, and the SQL check `node supabase/tests/local-check.mjs <path to pglite dist/index.js>` (it now also runs `supabase/tests/moderator-workflow.sql`).

- **Database:** `trace_holds` (a held Trace stays `pending`; holds live in their own staff-only table because `traces` is publicly selectable), `moderator_reason_templates` (private to the owner), `hold_trace`, `release_trace_hold` (admin only), `resolve_reports` (decide a group or bulk dismiss in one transaction; the author is told once per target, every reporter is told), `staff_author_summary`, an index for "my decisions", and trigger `notify_staff_report` (type `staff_report`, sent to active moderators/admins except the reporter). `moderate_trace` now refuses a moderator on a held Trace (42501) and clears the hold on any decision.
- **Server (`/api/moderation`):** `POST /traces/:id/hold`, `POST /traces/:id/release-hold` (admin), `GET /traces/:id` also returns `hold`, `GET /traces?hold=only|exclude|all` (moderators never see held Traces; admins default to all), `POST /reports/resolve` (1 to 50 ids), `GET|POST|DELETE /reason-templates` (cap 30 per person), `GET /authors/:id/summary`, `GET /history?mine=true`.
- **Client:** shared pieces are in `pages/moderator/modTools.jsx` (quick reasons and saved reasons, `ConfirmDialog`, `AuthorCard`, wait-time labels, shortcut guard). Review detail has: hold for admin / release hold, author history card, precise-pin warning, quick reasons, Reject confirmation, shortcuts (`A` approve, `R` focus feedback; ignored while typing or when a dialog is open), and after a decision it offers the next pending Trace after 6 seconds ("Stay here" cancels). Reports/comments have checkboxes with a "Dismiss selected" bar, "N reports on this Trace" badge, quick/saved reasons and a confirmation before removal. Queue shows how long each Trace has waited and admins can filter on hold. Moderators get "My decisions" (history filtered to themselves). Dashboard, queue, reports, comments and analytics use `PageHeader`; "Quick actions" became header buttons.
- **Follows the mockups:** moderators review in two panes (queue of the shared `TraceCard` on the left, selected Trace on the right; the first Trace opens on its own; `J`/`K` move, `A` approves, `R` requests revision). The queue is flagged-first (`report_count` from `GET /traces`, `?flag=only`), cards show "Flagged" and wait-time pills. Reports/comments show one card per Trace or comment ("N reports", decided together through `POST /reports/resolve`), a segmented Open / Removed / Dismissed control, and a bulk bar. Staff now have the notifications bell (`/moderator/notifications`, `/admin/notifications` reuse the member page). The moderator dashboard also uses `TraceCard` (`detailPath="moderation/traces"`, `badges` props added).
- **Not built:** an Undo for a saved decision (needs a server-side reverse action; the auto-advance is cancelable instead), an "On hold" chip for moderators (they never see held Traces; admins filter on the admin queue), the "My saved reasons" dropdown (saved reasons show as chips), and a restyle of the moderator Account settings page.
- Existing tests changed: Reject and Remove now need the confirmation click; `moderation.test.jsx` gained `setup(handler, role)`.

## Moderator Trace detail (branch `moderator-trace-detail`)
- The detail uses the member photo hero (`TracePhotos hero`): full photo on a blurred backdrop, uncropped, thumbnail row, enlarge button. Header row: author, submitted date, wait pill and status badge; then category / place chips; title; description; a Location section (map 240px, coordinates, "Hide exact location"); "Review history (n)" is a closed `<details>` (`TraceFeedback collapsible`, `onReviews` lets the page read the decisions).
- "Resubmitted after changes" chip and a "Last request" note appear when the Trace is pending and an earlier decision was "revision requested" (read from the reviews list, no server change).
- Decision card: optional quick checks (photo clear, location okay, no one identifiable). Ticking all three only highlights Approve and shows "All checks passed"; it never submits or pre-fills anything. On desktop the card is part of the page (a sticky card covered the Trace details); on phones the four buttons sit in a sticky 2x2 bar. After saving, the form is replaced by a single result banner (with the auto-advance countdown).
- The pending badge uses a filled dot instead of "..." in this view.

## Admin and moderator workflow (branch `admin-workflow`)
**Run before testing:** apply `supabase/migrations/20261108000100_admin_needs_you.sql`, then `cd client && npx vitest run 2>&1 | tee ../test-output.txt` (delete that file before committing) and `cd server && node --test`. No server code changed; the dashboard route already passes the RPC result through. The new SQL has no SQL check yet.

- **New navigation.** Admin bar: Dashboard, Review, People, Content, Insights. Moderator bar: Dashboard, Review, Analytics. The bell and Account menu are unchanged for both.
  - Review holds a Queue / Reports switch (links styled like `archive-view-switch`, component `components/StaffSwitches.jsx`). "Reports (n)" uses the open-reports total from the dashboard RPC. Reports is `/admin/reports` or `/moderator/reports`; "My decisions" (moderators) and "Moderation history" (admins) stay as header buttons on the queue.
  - People: Users and Moderators switch (`/admin/users`, `/admin/moderators`; `?add=1` is unchanged). Insights: Analytics and History switch (`/admin/analytics`, `/admin/review/history`). Content is unchanged (`ContentTabs`).
  - Platform settings is in the admin Account menu next to Change profile (`/admin/settings` is unchanged). It holds read-only rule summaries, the submissions pause switch and media limit, a second copy of the category editor, and the system log. It is not a tab because nothing on it is changed often.
- **Needs you strip** (`pages/admin/NeedsYou.jsx`) on the admin dashboard: held Traces (`/admin/review?hold=only`), open reports (`/admin/reports`), pending Traces with the longest wait (`/admin/review`). It replaced the four shortcut buttons, so "Add moderator" is now People, Moderators, Add moderator. Held count and oldest wait are two new admin totals (`held_traces`, `oldest_pending_at`) in `get_dashboard_summary`. Until the migration is applied the held count shows "Not available" and the pending card has no wait. The admin queue hold filter now lives in the URL (`?hold=only|exclude`).
- **One Reports view.** `ManageReports` has an All / Traces / Comments filter beside Open / Removed / Dismissed; the filter is `?type=trace|comment` in the URL and is sent to the server as `type`. Button wording follows each report (comment reports say "Keep comment" and "Remove comment"). `ManageComments.jsx` and its skeleton are gone.
- **Redirects.** `/moderator/comments` redirects to `/moderator/reports?type=comment` (inside the moderator role guard). `/admin/comments` never existed and was not added. Every other old admin and moderator address still opens in place; no other redirects were needed.
- **Cleanup.** `ReviewQueue` is admin only; removed the moderator card branch, `TraceQueuePhoto`, the category chips, `ScrollManager 2.jsx`, `.mod-review-media*`, `.mod-queue-filters*` and the duplicated `.mod-decision .btn kbd` selector.
- **Left out / for you to decide:**
  - Still in place: the repeated `.community-archive .g3 ...` card rules in `ocean.css` (lines around 128 to 148), the unused `TraceMarker` component and `.mod-trace-marker` styles (only `categoryLabel` from that file is used), `.app-shell .mod-review-media` in `responsive.css` (dead, not in the list), and the unreachable `role === "mod"` branch of `actions` in `ReviewTraces`.
  - Visual checks at laptop and phone width were not done (needs a browser on the Mac). The admin bar has fewer links than before, and below 1280px it uses the same menu.
  - Tests changed: `admin-design`, `loadingSkeletons`. New: `needsYou`, `reportsView`, `adminNavigation`, `moderatorNavigation`. None of them has been run.

## Moderator settings (follows ModProfileMock)
- `client/src/pages/moderator/Profile.jsx` now uses the member settings layout: `PageHeader`, rail with Account / App settings / Security.
- Account pane: profile card (photo, name, email, "Moderator · Active", joined date), Display name form, "What you can do" list. The fake "Last login" row, the redundant "Basic information" tab and the disabled "Preferences" tab were removed.
- App settings reuses `NotificationPreferences`, `DataSaverPreference` and the dark mode toggle; Security reuses `ProfileSecurity`.
- Member-only selectors in `Profile.css` and `ocean.css` now target `.app-shell:is(.user-shell,.moderator-shell)`.

## Member dashboard total excludes rejected Traces
- Migration `20261109000100_dashboard_active_traces.sql` adds `active_traces` (every Trace that is neither rejected nor hidden, so it equals the sum of the four status cards; `drafts` also skips hidden Traces). Hidden Traces appear only in the Removed filter of My Contributions (`status=removed`, backed by `GET /contributions?status=removed` and the `removed` total); All no longer lists them, and `traces` excludes them to `get_dashboard_summary()` for members. `traces` is unchanged because the All chip in My Contributions still lists rejected Traces.
- The "Total Traces" card reads `active_traces` (`statItems` in `client/src/api/dashboardText.js`). Apply the migration before deploying the client, otherwise the card shows 0.

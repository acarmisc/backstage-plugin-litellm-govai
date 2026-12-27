# @acarmisc/backstage-plugin-litellm-backend

This changelog is maintained by hand — this repo is an npm workspace, but it has
no automated Changesets release flow. Add an entry here in the same
commit/PR that bumps the version in `package.json`. Format follows the
[Changesets](https://github.com/changesets/changesets) convention used by
`backstage/community-plugins`.

Earlier history: `git log -- packages/plugin-litellm-backend` or the
[GitHub tags](https://github.com/acarmisc/backstage-plugin-litellm-govai/tags).

## 0.39.2

### Patch Changes

- fix(security): only errors written for the client have their status and body passed through; messages of Backstage-style errors are sanitized. Responses are built in one Express error handler.
- fix(security): the OpenCode confirmation page is static. It reflects no request data and no longer shows the team id.
- fix(security): `/opencode/connect` accepts only `http://localhost|127.0.0.1:<port>/callback`. A `redirect_uri` with a query string, fragment or credentials, and a repeated `redirect_uri` or `team`, return 400.
- fix: adding a team member answers with an error when provisioning fails unexpectedly, instead of leaving the request pending.

## 0.39.1

### Patch Changes

- fix: `litellm.keyGeneration.defaultBudget` gives CLI keys a separate default when unlimited budgets are disabled. Leaving it unset preserves the provisioning fallback.

## 0.39.0

### Minor Changes

- build: update Backstage 1.57 dependencies, including `backend-plugin-api ^1.12.0`, `catalog-client ^1.16.4`, `errors ^1.4.0`, and `common 0.11.0`.

## 0.38.0

### Minor Changes

- refactor: consolidate auditor, group-manager and ordinary-user monitoring scope resolution without changing route contracts. Self-only and auditor reads avoid unnecessary catalog Group lookups.
- fix(security): Backstage and Keycloak provisioning share instance-scoped, email-validated adoption and single-flight reconciliation. Conflicting identities cannot share cached records, adopted-user state is bounded, and conflict recovery applies to both entry paths.

## 0.37.3

### Patch Changes

- fix: `managersGroupTransformer` now takes `(entity, group, realm)` like the Keycloak provider's `GroupTransformer` (0.37.0–0.37.2 had group/realm swapped and never read the attribute).

## 0.37.2

### Patch Changes

- fix: `exports` now declares `types`, so TypeScript with `moduleResolution: bundler` resolves named imports.

## 0.37.1

### Patch Changes

- fix: `managersGroupTransformer` strips the email domain from attribute values (catalog user names are the local part).

## 0.37.0

### Minor Changes

- feat: `managersGroupTransformer()` for the Keycloak catalog provider: syncs a Keycloak group attribute (`managers`) into the `govai.litellm/managers` annotation.

## 0.36.0

### Minor Changes

- feat (#102): group managers (Group annotation `govai.litellm/managers`) get `/insights/users-monitoring` and member `spend-logs` scoped server-side to their groups' members; `/user/info` returns `managed_groups`. Auditors still see everyone.

## 0.35.0

### Minor Changes

- feat: `/insights/users-monitoring` reads LiteLLM's pre-aggregated `/user/daily/activity/aggregated/keys` instead of downloading raw spend logs: no more 10k-row cap, ~2s for a week. Returns one row per key with team aliases; keys with zero spend are omitted.
- Requires a gateway key bound to a user (e.g. `proxy_admin`): LiteLLM answers 403 to service-account keys on these endpoints.

## 0.34.0

### Patch Changes

- fix: `getAllSpendLogs` stops when LiteLLM ignores `page` and repeats the same rows (was re-fetching up to 50 times and inflating totals).

## 0.33.0

### Minor Changes

- feat: `GET /insights/users-monitoring` returns all users' spend rows (audit group only, paged internally, `truncated` flag); spend logs now carry `userAgent` and `tags` when LiteLLM logs them.

## 0.32.0

### Minor Changes

- feat: `litellm.provisioning.defaults.useGatewayBudgetDefaults` (default `false`) leaves first-visit user budgets to LiteLLM's internal-user defaults. Thanks @jozsefurak-seon (#95).
- feat: `litellm.keys.allowedDurations` may list `"never"` to offer keys that never expire; `GET /config` returns `keyGeneration.allowedDurations`. Requires common 0.7.0. Thanks @jozsefurak-seon (#96).

## 0.31.0

### Minor Changes

- fix(security): clear the Snyk audit (highs included). Bump `@backstage/backend-plugin-api` to `^1.11.0` (resolves the high-risk Azure identity / `fast-xml-parser@4.5.1` chain — replaced by patched `@backstage/plugin-auth-node` + `@azure/identity` 4.14.1). Medium fixes come from root-level overrides forcing patched transitive versions: `@octokit/auth-app` 6.1.4 → `@octokit/request` 8.4.1, `@octokit/request-error` 5.1.1, `uuid` 8.3.2. Low: `prismjs` 1.30.0.

## 0.30.1

### Patch Changes

- fix: minting a key with `mcp_servers` no longer fails with 403 when the team's grant is stored by server id and the caller names the server (or the reverse). The gateway's server list is consulted only when the plain comparison would refuse.

## 0.30.0

### Minor Changes

- feat: new optional `litellm.display.keySnippets` (string[]) config, served via `GET /config` (`display.keySnippets`), chooses and orders the starter-snippet tabs shown after a key is generated. Allowed: `office365`, `opencode`, `claude-code`, `pi`, `openai`, `curl`. Omitted: all six, Office365 first. Startup fails on an empty, unknown or duplicated list. Display-only.

## 0.29.0

### Minor Changes

- feat: new optional `litellm.display.serviceKeyPrefixes` (string[]) config, served to the frontend via `GET /config` (`display.serviceKeyPrefixes`) so the Keys table can hide service keys behind a toggle. Display-only; the keys API is unchanged.

## 0.28.0

### Minor Changes

- feat: `litellm.teamUsage.memberBreakdown.leadGroupSuffix` makes members of the catalog group `<team_alias><suffix>` (e.g. `abstrid-leads`) team managers, for teams synced without `owning_group`. One shared manager check now serves `/usage`, `/usage/members` and `/usage/keys`.

## 0.27.0

### Minor Changes

- feat: `GET /teams/:teamId/usage/keys` lists a team's keys (alias, masked key,
  owner, status, budget) with per-key spend, tokens and requests, so team leads
  can see their members' keys. Same opt-in and access rules as
  `/teams/:teamId/usage/members` (`litellm.teamUsage.memberBreakdown`), scoped to
  the one team, and never returns the key hash or metadata.

## 0.26.1

### Patch Changes

- fix: list MCP servers from `/v1/mcp/server` (`/mcp/server/list` hangs on the
  proxy, which stalled `GET /object-names` and left KBs/MCP shown as ids). The
  display name is the server `alias`, else `server_name`.

## 0.26.0

### Minor Changes

- feat: `GET /object-names` returns the names of every knowledge base and MCP
  server on the proxy to any signed-in user, so the UI can show names instead
  of ids. `GET /bridge/mcp` entries gain a `name` (alias); `server_name` is
  unchanged.

## 0.25.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.5.0`.

### Minor Changes

- **feat(bridge): bind MCP servers to a key.** `POST /bridge/keys` accepts
  `mcp_servers`; every name must be in the key's team list
  (`object_permission.mcp_servers`), else 403 with `disallowed_mcp_servers`
  (400 without `team_id`). Valid names go to LiteLLM as
  `object_permission.mcp_servers` (`[]` becomes `no-mcp-servers`). A team with no
  list grants nothing, because an empty team list means "unrestricted" to
  LiteLLM and must not let a member name servers the team was never given.
  Omitting the field keeps the previous behaviour. LiteLLM enforces MCP access
  per key, so a team-level grant alone is not enough for a CLI-minted key.
- **feat(bridge): `GET /bridge/mcp?team_id=`** returns the team's MCP server
  names (`[{ server_name }]`) for CLI pickers; the caller must belong to the
  team. Added to `BRIDGE_UNAUTHENTICATED_PATHS`.

## 0.24.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.4.0`.

### Minor Changes

- **feat(insights): generic Langfuse integration.** `GET /insights/quality`
  proxies the Langfuse Metrics API v2 behind `litellm.langfuse.*` config
  (off by default; secret stays server-side). Disabled, half-configured,
  unreachable or v3 servers degrade to `{configured:false}`.

## 0.23.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.3.0`.

### Minor Changes

- **feat(insights): spend-logs proxy.** `GET /insights/spend-logs` proxies
  LiteLLM `/spend/logs` (retried as `/spend/logs/v2` on 404) behind the
  existing login, forcing the caller's own `user_id` unless they belong to
  `litellm.audit.group`. Rows are normalized tolerantly since the exact
  upstream shape varies by proxy version.

## 0.22.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.2.0`.

### Minor Changes

- **feat(connect): keys inherit the team's MCP servers.** `POST /opencode/connect`
  copies the team's `object_permission.mcp_servers` / `mcp_access_groups` onto
  the new key, and onto a rotated key with `/key/update` (regeneration keeps the
  old permissions). With `require_key_mcp_access_defined` the gateway only lets a
  key reach MCP servers it lists, and a key may only list its team's, so local
  clients (abby-desktop) now get the team's tools through `$GW/mcp/`. Teams
  without MCP servers are unchanged, and a failed team lookup never fails the
  connection.

## 0.21.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.2.0`.

### Minor Changes

- **feat(connect): JSON mode for `POST /opencode/connect`.** A request with a
  JSON body (the new frontend connect page, through `fetchApi`) gets
  `{ key, team }` instead of the `302` to the loopback `redirect_uri`, so a
  signed-in browser session can mint keys: the HTML form flow only worked
  with an `Authorization: Bearer` header, which a browser navigation never
  sends (always `401`). The form flow is unchanged.
- **feat(connect): `litellm.opencode.budgetDuration`.** Reset period for
  `maxBudget` on connect keys (e.g. `30d`). Unset, `maxBudget` covers the
  whole life of the key, which runs out early on long-lived keys.

## 0.20.0

Requires `@acarmisc/backstage-plugin-litellm-common` `0.2.0`.

### Minor Changes

- **feat(keys): `budget_duration` on key generation (#88).** `POST
/keys/generate` and `POST /bridge/keys` accept an optional
  `budget_duration` (e.g. `"1mo"`) so a key's `max_budget` resets
  periodically. Allowed values come from the new
  `litellm.keys.allowedBudgetDurations` (default `1d`, `7d`, `30d`, `1mo`);
  anything else is a `400`. Requests without the field behave as before.
- **feat(teams): per-member usage breakdown (#86).** New
  `GET /teams/:teamId/usage/members` returns spend, share of team spend,
  tokens, requests, success rate and key count per member, attributing
  each key's activity to its owner (`/key/list?team_id=`) so the rows add
  up to the team total. Off by default
  (`litellm.teamUsage.memberBreakdown.enabled`, `404` when off) and
  fail-closed: allowed for team managers (`owning_group`), members holding
  one of `memberBreakdown.viewerRoles`, and members granted the new
  `litellm.team.usage.read` permission (only with `permission.enabled`).
  The `litellm.display` budget-hiding flags apply. Reads are logged as
  `team.usage.members.read`. `GET /config` reports
  `teamUsage.memberBreakdown`. New client method
  `LiteLLMClient.listTeamKeys`.

### Patch Changes

- **fix(provisioning): reuse an existing LiteLLM user found by email
  (#89).** When no user has the derived id (e.g. `nicola.bruno`) but one
  exists with the catalog email under another id (e.g.
  `nicola.bruno@example.com`), the backend now uses that user instead of
  calling `/user/new`, which LiteLLM rejected with "User with email …
  already exists" and left the user stuck. The lookup also runs after an
  "already exists" error, and the adopted id is used for key listing and
  actions, usage, OpenCode connect and team member add/remove.

## 0.19.0

### Minor Changes

- **fix(bridge): `POST /bridge/keys` resolves the user like `GET /bridge/keys`.**
  It used its own provisioning path, which created users without role,
  metadata or email (the user id was stored as the email) and skipped the
  lookup by email. Both routes now go through `getOrProvisionUserFromClaims`.
- **fix(bridge): bridge-minted keys carry `created_via: abby-cli` and
  `created_by: <user_id>`**, as documented, instead of
  `created_via: backstage` / `created_by_backstage_user: unknown`.
- **fix(security): upstream error messages are redacted everywhere.** The
  shared sanitizer now strips `Bearer …` tokens and `sk-…` keys before
  truncating, for every route (previously only the provisioning path did).
- **fix(teams): a `POST /teams` that joined an in-flight creation of the same
  team returned the budget unredacted** even with
  `litellm.display.hideTeamBudgetForManagers`.
- **fix: user credentials are read only from `Authorization: Bearer …`
  headers.** Other schemes were sliced blindly.
- **BREAKING (public API):** removed `bridgeGenerateKey` (unused by the
  routes; it forwarded an unvalidated request to LiteLLM), the legacy
  bare-string form of the bridge identity argument (pass
  `{ userIdDomain }`), and the unused `LiteLLMClient` methods `blockTeam`,
  `unblockTeam`, `getSpendLogs` together with `normalizeRequestTags` and the
  `SpendLogEntry` / `SpendLogsParams` types.
- refactor: key creation no longer provisions users (callers resolve the user
  first), error responses all go through `sendError`, team responses use one
  redaction helper, and duplicated user normalisation was merged. Removed the
  unused `@backstage/catalog-model`, `@backstage/types` and `zod`
  dependencies.
- docs: the package now has a README.

## 0.18.0

### Minor Changes

- **feat(teams): delegated member management, creation groups and read-only
  mode.** Three new fail-closed keys under `litellm.teamAdmin`:
  - `readOnly` (default `false`) — every team write (create, edit, block,
    delete, members, KB / MCP) returns `403`, admins included. Meant for
    instances whose teams are synced from an identity provider. Reads keep
    working.
  - `createGroups` (default `[]`) — when set, `POST /teams` additionally
    requires membership in one of these groups (narrows `group`, never widens).
  - `memberManagerRoles` (default `[]`, off) — LiteLLM team roles (e.g.
    `admin`) whose holders may add/remove members of **their own** team via
    `POST`/`DELETE /teams/:id/members` without being in `group`. On this path
    `maxBudgetInTeam` is refused, managers cannot remove themselves or a peer
    manager, and the `litellm.team.members.manage` permission decision still
    applies. Team settings, budget and models stay admin-only.
  - `GET /config` exposes `teamManagement.readOnly` and
    `teamManagement.memberManagerRoles`; member audit events carry
    `via: group | teamRole`.

## 0.17.4

### Patch Changes

- **fix(bridge): exempt `/bridge/user/info` from the Backstage auth policy.**
  The route added in 0.17.3 was not in the unauthenticated-paths list, so the
  framework answered 401 to the Keycloak Bearer before the bridge verifier ran.
  The list is now a single exported constant, with a test that fails when a
  route registered in `routes/bridge.ts` is missing from it.

## 0.17.3

### Patch Changes

- **feat(bridge): `GET /bridge/user/info` and team-scoped `GET /bridge/models`.**
  The Abby CLI calls `/bridge/user/info` to list the caller's teams (needed for
  the team picker and for minting under `teamRequired`), but the route did not
  exist and the 404 was read as "no teams". It now returns
  `{ user_id, teams }`. `GET /bridge/models?team_id=X` narrows the catalogue to
  the models the team may use (its `models` plus access groups); the caller must
  belong to the team (403 otherwise). Without `team_id` the catalogue is unchanged.

## 0.17.2

### Patch Changes

- **fix(bridge): default `max_budget` for CLI mints.** `POST /bridge/keys` now
  falls back to `litellm.provisioning.defaults.maxBudget` when the caller sends
  no `max_budget` and `allowUnlimitedBudget` is false, instead of answering 400
  `max_budget is required`. CLI clients such as Abby don't know the budget
  policy. An explicit `max_budget` (including `null`) is unchanged.

## 0.17.1

### Patch Changes

- **fix(bridge): resolve LiteLLM user from email-shaped preferred_username and
  reuse existing user by email.** When the CLI's `preferred_username` claim is
  an email address (e.g. `andrea.carmisciano@abstract.it`) and its domain is in
  the trusted list, the bridge now extracts the local part before resolving the
  user ID, so it maps to the same LiteLLM user the UI addresses. Additionally,
  if the computed user ID is not found, the bridge searches for an existing user
  by email (via `GET /user/list?user_email=...`) before provisioning, reusing a
  user created by the UI under a different ID (e.g. a bare entity name) but the
  same email. This avoids duplicate user creation and 409 conflicts when the
  bridge client's identity differs from the UI's identity computation.

## 0.17.0

### Breaking Changes

- **Unblocking always needs `litellm.key.unblock`.** 0.16.x let an owner unblock
  a key whose `metadata.blocked_by` was themselves, without the permission. That
  record is writable by the owner (keys created before 0.16, or a stale value
  left when an admin unblocks in the LiteLLM UI), so it could not tell "I blocked
  it" from "an admin blocked it". It is no longer consulted: `POST
/keys/:id/unblock` requires the permission for every caller (ownership is still
  checked), and `blocked_by` / `blocked_at` are kept for audit only. Grant
  `litellm.key.unblock` to the roles that may lift blocks; without a grant, users
  can still block their own keys but an administrator must unblock them. This
  also makes the 0.16.0 "audit keys for a forged `blocked_by`" upgrade note moot.

## 0.16.1

### Patch Changes

- **fix(bridge): map the CLI identity to the same LiteLLM user the UI uses.**
  0.16.0 derived the bridge user from the _email local part_ and required
  `litellm.userIdDomain`. That addressed (and auto-provisioned) a different
  LiteLLM user whenever a Keycloak username differs from the email, and made the
  bridge unusable for deployments whose LiteLLM ids are bare entity names.
  The bridge now separates the two questions: a _verified_ email in a trusted
  domain gets you in (`litellm.bridge.allowedEmailDomains`, defaulting to
  `litellm.userIdDomain`; neither set → `403`), and the LiteLLM id is the Keycloak
  `preferred_username` run through the same `litellm.userIdDomain` rule the UI
  applies (email local part only when the token has no username).
  **If you run the bridge without `litellm.userIdDomain`, set
  `litellm.bridge.allowedEmailDomains` when upgrading to 0.16.x**; do not set
  `userIdDomain` just to satisfy the bridge — that changes every UI user id.
  If you already ran 0.16.0 with the bridge, look for duplicate LiteLLM users
  named after the email local part and clean them up.

## 0.16.0

**Security release — contains breaking behaviour changes. Upgrade
`@acarmisc/backstage-plugin-litellm-common` (new, `0.1.0`) together with this
package.**

### Breaking Changes

- **User routes only accept Backstage user principals.** `/user/info`, `/keys*`,
  `/teams` (GET), `/teams/:teamId/usage` and `/usage` return `401` for service /
  external principals and anonymous callers. The `user_id` query/body fallback
  is gone; the LiteLLM identity comes only from the verified credential.
  `client.getUsage` throws on an empty user instead of querying org-wide.
- **Strict request schemas.** `POST /keys/generate` and `POST /keys/:id/update`
  reject unknown fields with `400`, and the upstream request is built from the
  parsed fields. `allowUnlimitedBudget`, `teamRequired`, team membership and the
  allowed-model check are now enforced server-side. New ceilings:
  `litellm.keys.maxBudget` (100), `maxTpm` (100000), `maxRpm` (1000),
  `allowedDurations` (`1d/7d/30d/90d`; a `1y` duration is no longer accepted).
- **Reset spend and unblock are gated.** Reset needs
  `litellm.keys.allowOwnerResetSpend: true` (default `false`) plus the new
  `litellm.key.resetSpend` permission; unblocking a key someone else blocked
  needs the new `litellm.key.unblock` permission. `unblock` no longer requires
  `litellm.key.manage` for keys the caller blocked themselves.
- **`GET /teams/:teamId/usage`** requires membership of the team, or (with team
  management enabled) membership of the team's `metadata.owning_group`; `404`
  otherwise. Membership of the global team-admin group alone no longer grants
  access to every team's usage.
- **`GET /config`** returns the configured `publicBaseUrl` only (`null` when
  unset) — it no longer falls back to the internal `baseUrl`.
- **CLI bridge** needs a trusted email domain (see 0.16.1: `litellm.bridge.allowedEmailDomains`,
  defaulting to `litellm.userIdDomain`) and verified emails in it; ID tokens (`typ: ID`) and unverified or foreign
  emails are rejected, and verifier error details are no longer returned. Key
  minting uses the same validation and enforcement as the UI (strict schema,
  ceilings, flags, team and model checks). First-time provisioning from a bridge
  token applies the base defaults only (no group role overrides), and the
  bridge does not evaluate Backstage permissions.
- **OpenCode connect** no longer mints or returns anything on `GET`: `GET` shows
  a confirmation page and `POST` creates or **rotates** the key (via LiteLLM key
  regeneration) — it used to redirect with a key _hash_ when a key existed.
  Clients that drive the flow with a bare browser `GET` redirect must be updated
  to follow the confirmation.
- **Server-owned metadata is reserved.** `POST /keys/generate` rejects client
  `metadata` containing `blocked_by`, `blocked_at`, `created_*` or `updated_*`;
  re-blocking an already-blocked key is a `409` and never rewrites `blocked_by`.
- **Keys always expire.** A generate request without `duration` now gets `30d`
  (or the first allowed duration) instead of a non-expiring key.
- **Model allow-lists** follow LiteLLM's rules on the server too: the
  `all-proxy-models` sentinel means unrestricted, and team lists may name model
  access groups.
- **Error responses are sanitised.** Upstream `401`/`403` → `502`, upstream
  `5xx` and network failures (refused/reset/timeout) → generic `502`, upstream `4xx` messages are stripped of HTML
  and capped at 500 characters; unexpected errors return `Internal error`.

### Minor Changes

- feat: `POST /keys/prune-expired` (server-side prune returning
  `{ pruned, failed, failures? }`).
- feat: per-user `getUserInfo` cache (`litellm.cache.userInfoTtlSeconds`,
  default 10 s, single-flight, cleared on any mutation).
- feat: `litellm.supportContact` (served via `GET /config`); `PATCH /teams/:id`
  honours the client's `expectedUpdatedAtIso` (unchanged) and the UI now sends it.
- feat: `budget_reset_at` is passed through on the user profile.
- refactor: `router.ts` split into `routes/*`, `http/*` and
  `services/keyService.ts`; permissions, key schemas and shared types moved to
  `@acarmisc/backstage-plugin-litellm-common` (still re-exported from here).
- refactor: `LoggerService` / `RootConfigService` typing, `@backstage/errors`,
  `any` usage cut from 95 to 39 sites; declared `litellm.opencode.*`,
  `userRole` and the new keys in `config.d.ts`.
- fix: OpenCode rotation falls back to replacing the key (delete + generate)
  on LiteLLM editions without key regeneration (including the open-source
  "Enterprise feature" error); the confirmation page's CSP
  allows the localhost callback redirect; the user-info cache is also cleared on
  team membership changes.
- chore: the provisioning log line no longer logs the user id at `info`.

## 0.15.0

### Minor Changes

- feat(`VirtualKey`): carries `team_id` from LiteLLM `/user/info` so the
  frontend can scope the key-form model picker to the key's team in edit
  mode.

## 0.13.0

### Minor Changes

- feat: independent `litellm.display.hideTeamBudgetForMembers` /
  `hideTeamBudgetForManagers` flags (default `false`, `@visibility frontend`,
  exposed via `GET /config`). When set, the backend redacts
  `max_budget`/`spend` from `GET /teams` (member flag) and
  `GET /teams/managed` plus team write responses (manager flag), emits
  `budget_pct` / `budget_status` / `budget_hidden` instead, and zeroes spend
  in `GET /teams/:id/usage` for affected callers so the cap cannot be
  derived as `spend / pct`. Unlimited teams are never redacted.

## 0.12.0

### Minor Changes

- feat: `GET /user/info` and the per-key list now surface `budget_duration`
  (the spend-reset window, e.g. `"30d"`) on the user record and on each
  virtual key, passing through the LiteLLM field. The frontend budget
  widget uses it to show whether a limit resets (and how often) or never
  resets.

## 0.11.1

### Patch Changes

- fix: retry `client.getTeamInfo()` (100ms / 300ms / 900ms backoff, ~1.3s
  total) on every route that fetches team info — `GET /teams`, the
  team-subresource authorization check, and the read-after-write fetch on
  member add/remove. Only 5xx and network/timeout failures are retried; a
  deterministic 4xx (e.g. team not found) fails immediately as before. This
  smooths over a proxy running multiple replicas where a request can land
  on one that hasn't caught up with a very recent write, which previously
  surfaced as a team silently missing from `GET /teams` or a spurious
  404/500 right after a membership change.

## 0.11.0

### Minor Changes

- feat: `litellm.teamAdmin.maxBudgetCeiling` now defaults to **1000** (USD) when
  unset, instead of leaving the ceiling unconfigured. `TeamAdminConfig.maxBudgetCeiling`
  is consequently always a number; the "ceiling is not configured" validation
  branch is removed. `GET /config` returns the numeric ceiling (never null),
  and `DEFAULT_TEAM_BUDGET_CEILING` is exported.
- feat: `TeamInfo` / `LiteLLMClient` now surface `budget_duration`.

## 0.10.0

### Minor Changes

- feat: **delegated team management** for a `litellm-team-admins` group.
  - New permissions: `litellm.team.create`, `litellm.team.manage`,
    `litellm.team.members.manage`, `litellm.team.knowledgebase.manage`,
    `litellm.team.mcp.manage`, `litellm.team.delete`.
  - New config block `litellm.teamAdmin.*` (group, model/budget/vector-store/
    MCP allowlists, `objectPermissions.enabled`, `allowTeamDelete`) — all
    fail-closed; the feature stays disabled unless `permission.enabled` and
    `litellm.teamAdmin.group` are both set.
  - New routes: `POST /teams`, `PATCH /teams/:id`, `DELETE /teams/:id`,
    `GET /teams/managed`, `POST` / `DELETE /teams/:id/members`,
    `GET /vector-stores`, `PUT /teams/:id/knowledge-bases`,
    `GET /mcp-servers`, `PUT /teams/:id/mcp-servers`. Each enforces group
    membership + the permission decision + an owning-group object guard, and
    validates models / budgets / stores / servers against the allowlists.
  - `GET /config` now returns a `teamManagement` block.
  - `LiteLLMClient` gains `createTeam` / `updateTeam` / `deleteTeam` /
    `blockTeam` / `unblockTeam` / `listTeams` / `teamMemberAdd` /
    `teamMemberDelete` / `listVectorStores` / `listMcpServers`.
  - Structured audit events: `team.create`, `team.update`, `team.delete`,
    `team.member.add/remove`, `team.knowledgebase.set`, `team.mcp.set`.
  - `RouterOptions` gains a `catalogClient` test override.

## 0.9.0

### Minor Changes

- feat: wire up the Backstage permission framework (`litellm.key.create`, `litellm.key.revoke`, `litellm.key.manage`, `litellm.audit.read`) — additive on top of the existing ownership guard and audit-group check; no-op until an operator installs a permission policy

## 0.8.2

### Patch Changes

- feat: opencode/pi config snippets and public endpoint in key modal
- docs: replace real internal domain examples with generic placeholders

## 0.8.1

### Patch Changes

- release: litellm v0.12.4, litellm-backend v0.8.1
- ci: commit package-lock.json for both packages
- fix: resolve all ESLint errors across both packages, add lint/test scripts

## 0.8.0

### Minor Changes

- feat: header Generate CTA + key/expiry counters, inline generate errors, upstream status passthrough

## 0.7.0

### Minor Changes

- feat: gated unlimited-budget/team-required toggles, team-scoped models, default alias

## 0.6.2

### Patch Changes

- fix: actionable error on team key-duration override, show member emails

## 0.6.1

### Patch Changes

- fix: remove Enterprise-only key rotation, fix duplicate Done CTA

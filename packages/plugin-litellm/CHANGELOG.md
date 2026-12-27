# @acarmisc/backstage-plugin-litellm

This changelog is maintained by hand — this repo is two independent npm
packages rather than a Changesets-compatible yarn workspace, so there's no
automated `yarn changeset` release flow. Add an entry here in the same
commit/PR that bumps the version in `package.json`. Format follows the
[Changesets](https://github.com/changesets/changesets) convention used by
`backstage/community-plugins`.

Earlier history: `git log -- packages/plugin-litellm` or the
[GitHub tags](https://github.com/acarmisc/backstage-plugin-litellm-govai/tags).

## 0.59.1

### Patch Changes

- fix(security): the connect page renders the form that hands keys to the local client with React and rebuilds its loopback address from constants and the port. A `redirect_uri` with credentials is rejected.

## 0.59.0

### Minor Changes

- build: align with Backstage 1.57 and `frontend-plugin-api 1.0` (`plugin-catalog-react ^4.0.0`, `core-plugin-api ^1.13.0`, `core-components ^0.18.16`, `common 0.11.0`).

## 0.58.0

### Minor Changes

- refactor: team expansion reads are keyed by team and date range, coalesced per team, and reset on range changes so late responses cannot contaminate the visible range.
- refactor: page and homepage profile records share cached snapshots with write-driven invalidation. Fully supplied records skip live reads, partial props retain live fallback, and each record loads independently.

## 0.57.1

### Patch Changes

- docs: README mentions the Users Monitoring tab and group-manager scoping.

## 0.57.0

### Minor Changes

- feat (#102): Users Monitoring tab is visible to group managers, with a banner "Showing users filtered for your managed group".

## 0.56.0

### Minor Changes

- feat: unify filter bars and table cards (#101): Users Monitoring and Available Models now use the Keys-style card with filters in the header toolbar and search icon inputs.

## 0.55.0

### Minor Changes

- feat: Users Monitoring lists one row per unique user · team · key with team and key aliases; the Team dropdown shows aliases instead of UUIDs. The drawer loads model / client / tag breakdowns on demand from the user's latest requests.

## 0.54.0

### Patch Changes

- fix: Users Monitoring shows a loading bar while fetching instead of an empty table.

## 0.53.0

### Minor Changes

- feat: "Users Monitoring" tab after Insights, visible to `litellm.audit.group` members: per-user spend/token/request table with filters, sorting, pagination and a detail drawer (models, user agents, tags).

## 0.52.0

### Minor Changes

- feat: the Duration select follows `keyGeneration.allowedDurations` and can offer "Never" (needs backend 0.32.0 and common 0.7.0). Thanks @jozsefurak-seon (#96).

## 0.51.0

### Minor Changes

- fix(security): clear Snyk audit. Bump `@backstage/plugin-catalog-react` to `^3.3.0` (resolves the `uuid@3` instance inside `@material-table/core`). Root-level overrides force patched transitive versions, resolving the remaining medium/low reports: `@octokit/auth-app` 6.1.4 → `@octokit/request` 8.4.1, `@octokit/request-error` 5.1.1, `uuid` 8.3.2, `prismjs` 1.30.0. Breaking change: none — verified by the existing test suite.

## 0.50.0

### Minor Changes

- feat: the starter-snippet tabs follow `litellm.display.keySnippets` (needs backend 0.30.0). The default order is Office365 first, then opencode, Claude Code, pi, OpenAI SDK, curl, and the first tab is selected on open. Without backend 0.30.0 the default set is used. The Office365 copy fields are labelled per field.

## 0.49.0

### Minor Changes

- feat: the starter snippets after key generation are ordered opencode, Claude Code, pi, OpenAI SDK, curl, and gain an Office365 tab with two click-to-copy values: the endpoint URL (gateway without `/v1`) and the API key. In the create form, Max Budget defaults to the selected team's limit when the team has one. Models moved into the Advanced section and stay disabled until a team is selected.

## 0.48.0

### Minor Changes

- feat: the Keys table has a "Hide service keys" toggle (on by default) that hides keys whose alias starts with a prefix from `litellm.display.serviceKeyPrefixes`; switching it off shows every key. The toggle only appears when prefixes are configured. Needs backend 0.29.0.

## 0.47.0

### Minor Changes

- feat: the Teams card's per-member breakdown is filterable — a shared search field in each team section filters "Usage by member" and "Keys by member" rows by name, email, user ID, alias or owner. Client-side only; the backend payload and access rules are unchanged.

## 0.46.0

### Minor Changes

- feat: the per-member usage on the Teams card is a grid of mini-cards (spend, share of team, tokens, requests, success, keys) with the team's average spend per member; the plain roster table shows only when the breakdown is unavailable.

## 0.45.0

### Minor Changes

- feat: the Teams card shows "Could not load per-member/per-key usage" on real failures; 403/404 still hide the sections.

## 0.44.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.27.0` or later for
`/teams/:teamId/usage/keys`; without it the section stays hidden.

### Minor Changes

- feat: "Keys by member" table on the Teams card for team leads, with each key's
  owner, status, budget and usage for the selected period.

## 0.43.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.26.0` or later for
`/object-names`; without it KBs and MCP servers fall back to their ids.

### Minor Changes

- feat(teams): knowledge bases and MCP servers show their names for every
  user, not only team admins.

## 0.42.0

### Minor Changes

- feat(keys): Team column and filter show the team name instead of the ID.
- feat(teams): expanded team cards list the team's knowledge bases and MCP
  servers by name.

## 0.41.0

### Minor Changes

- feat(keys): Team column and team filter on the Keys page.

## 0.40.0

### Minor Changes

- chore: depend on `@acarmisc/backstage-plugin-litellm-common` `0.5.0` (new
  optional `mcp_servers` key-creation field). No UI change.

## 0.39.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.24.0` or later for the
quality panel (`GET /insights/quality`).

### Minor Changes

- **feat(insights): card explainers + live quality scores.** Every Insights
  card carries a one-line description of its metrics, and the Quality scores
  card renders per-model cost/tokens with score meters when Langfuse is
  connected (stays a "not configured" empty state otherwise).

## 0.38.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.23.0` or later for the
spend-logs panel (`GET /insights/spend-logs`).

### Minor Changes

- **feat(insights): Insights tab replaces the Audit Log tab.** Every user gets
  a KPI strip (cost/1K tokens, cost/request, out:in ratio, retry-waste $,
  success rate), a 0–100 good-practices score, a ranked savings-opportunities
  table (downgrade candidates, failure outliers) and a spend-logs panel with
  cache-hit rate and failed-token waste. Audit-group members keep the same
  backend `/audit` route; only the UI tab changed.

## 0.37.0

### Minor Changes

- **feat(connect): connect only the missing teams.** The connect page reads an
  optional `have=<team ids>` parameter (teams the local client already holds
  keys for), marks those teams "already connected" and leaves them unticked, so
  adding a team mints one key instead of rotating every key (which also broke
  them on the user's other devices). Without `have` every team is ticked, as
  before.

## 0.36.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.21.0` or later with
`litellm.opencode.enabled: true`.

### Minor Changes

- **feat(connect): `/litellm/connect` page for local clients.** A local
  application (e.g. an installer) opens
  `/litellm/connect?redirect_uri=http://localhost:<port>/callback&state=<nonce>&client=<name>`;
  the signed-in user picks teams and presses **Connect**. The page mints one
  key per team and hands them to the loopback listener as a form `POST`
  (`state` + repeated `key`), so keys never appear in a URL or the browser
  history. Only `http://localhost|127.0.0.1:<port>/callback` is accepted.

## 0.35.0

Works with `@acarmisc/backstage-plugin-litellm-backend` `0.20.0` or later
(older backends: the member breakdown is never shown).

### Minor Changes

- **feat(teams): "Usage by member" table (#86).** When the backend enables
  `litellm.teamUsage.memberBreakdown`, an expanded team card shows each
  member's spend, share of team spend, tokens, requests, success rate and
  keys for the selected period. The table is hidden for callers the
  backend refuses, and shows shares only when team budgets are hidden.
- **BREAKING (custom API implementations):** `LiteLlmApiInterface` gains
  `getTeamMemberUsage(teamId, startDate, endDate)`; `LiteLlmConfig` gains
  `teamUsage.memberBreakdown`.

## 0.34.0

Works with `@acarmisc/backstage-plugin-litellm-backend` `0.18.0` or later.

### Minor Changes

- feat: the plugin is also the package's **default export**, so New Frontend
  System apps with `app.packages: all` discover it automatically.
- **BREAKING:** removed the deprecated `GenerateKeyDialog`; use
  `<KeyFormDialog mode="create" … />`.
- refactor: permissions are imported straight from
  `@acarmisc/backstage-plugin-litellm-common` (the exported names are
  unchanged); removed internal re-exports and the unused `zod`,
  `@backstage/theme` and `@backstage/types` dependencies; `KeysTable` no
  longer logs prune failures to the console (the page already shows a toast).
- fix(`KeysTable`): the key id no longer wraps over several lines in narrow
  columns.
- dev: `npm start` serves the plugin with realistic mock data (keys, teams,
  usage per model, audit log, team management) at `/litellm` and the
  homepage cards at `/home`, without a backend.
- docs: README rewritten around installation from npm and the New Frontend
  System, with new screenshots.

## 0.33.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.18.0`.

### Minor Changes

- feat(`ManageTeamDialog`): **Create Team** now has an _Initial members_
  section. Picked members are added right after the team is created; if some
  cannot be added, the team is kept and a warning lists the failures.
- feat(`ManageTeamDialog`): wider two-column layout — settings on the left,
  members on the right (stacked below the `md` breakpoint); budget and
  budget duration share a row, and the models hint is shorter. The
  members-only dialog stays narrow. The create button reads **Create team**.

## 0.32.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.18.0`.

### Minor Changes

- feat(Teams): **Manage members** action for team members holding a role in
  `litellm.teamAdmin.memberManagerRoles`. It opens a members-only dialog
  (`Manage members — <team>`) with an explanation banner, no alias / models /
  budget fields, no per-member budget, and remove buttons disabled — with a
  tooltip saying why — for yourself and for peer managers. Shown per team, only
  where the caller holds the role.
- feat(Teams): with `litellm.teamAdmin.readOnly`, the Teams header shows a
  _Synced from identity provider_ badge (tooltip explains why editing is off)
  instead of **Create Team**, and Edit / member / KB / MCP controls are hidden.
- Team member role badges are shown in the members table of the team dialog.

## 0.31.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.17.0`.

### Minor Changes

- feat(`LiteLLMBudgetGauges`): the condensed card is rows, not columns — two
  inline spend KPIs (**Today spent**, with a `vs $9.10 yesterday` hint, and
  **Month to date**, both from the month-to-date usage call the chart already
  makes) over one inline row per enforcement level: ring, level tag + limit
  name + one short note (`Over cap`, `+N more`, or the key id / email), and
  right-aligned `$spend / $cap` over the reset window in tabular figures, so
  the reset caption is no longer printed twice in the same row. A long key
  alias now ellipsizes inside a `minmax(0, 1fr)` track instead of stretching
  its grid column, and the captions under the rings no longer drift out of
  line. The MTD chart is a full-width strip with the total and the
  `Sep 1 – Sep 30` range on one caption line. Ring diameter default `72` → `56`
  (rings still shrink below the `sm` breakpoint).
- fix(`Gauge`): past 100% the centre keeps the real percentage — instead of
  swapping the number for a wide word that overflowed the ring — and the
  owning row spells `Over cap` out beside the limit name in the tone colour,
  since a second line inside a 56px ring collides with the stroke;
  `aria-valuetext` still announces `124% — over cap`.
- chore: `./package.json` is exported so tooling (including the Backstage CLI's
  config-schema collection in the dev harness) can resolve the package.

## 0.30.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.17.0`.

### Breaking Changes

- The row **Unblock** button is gated by the `litellm.key.unblock` permission
  (previously `litellm.key.manage`) and shows "No permission to unblock keys"
  when it isn't granted, matching the backend, which now requires that
  permission for every unblock.

## 0.29.0

Requires `@acarmisc/backstage-plugin-litellm-backend` `0.16.0` and
`@acarmisc/backstage-plugin-litellm-common` `0.1.0`.

### Breaking Changes

- **New Frontend System only.** There are no legacy `createPlugin` /
  `createCardExtension` exports. Homepage widgets are exported as components
  (`LiteLLMHomeWidget`, `LiteLLMBudgetGauges`, `LiteLLMBudgetWidget`, all with a
  `bare` prop); `HomePageWidgetBlueprint` registration is deferred until a
  Backstage dependency upgrade.
- **Behaviour follows the stricter backend:** the `1 Year` key duration is gone;
  Reset spend is hidden unless `litellm.keys.allowOwnerResetSpend` is on and the
  user holds `litellm.key.resetSpend`; key action buttons are gated with
  `usePermission`.
- The API base URL is resolved through `discoveryApi` (`LiteLlmApi` takes a
  `DiscoveryApi` or a fixed base string). `LiteLlmConfig.baseUrl` may be `null`
  ("Endpoint not configured").
- The Claude Code snippet's "Option 2" now reads the key from the OS keychain via
  `apiKeyHelper` instead of embedding it in a script.

### Minor Changes

- feat(keys): one-time secret protection (no Esc/backdrop dismissal, warning
  alert, confirm on closing uncopied), async copy-to-clipboard hook with
  feedback, confirmations for Block and Revoke (naming the key), in-flight
  dialogs can't be dismissed, duplicate "Generate" button removed.
- feat(form): validation on blur/submit with first-invalid focus, field order
  Team → Models → Budget → Duration → Alias → Advanced, `$` budget adornment,
  expiry preview, priciest-model token estimate, edit-mode models filtered by
  the key's team.
- feat(states): fetch failures render as errors with Retry (not as empty states),
  "–" counts when keys failed, skeleton loading and quiet "account not set up" /
  "Usage unavailable" states in the widgets, onboarding empty state,
  `?tab=keys&filter=expired|expiring` deep links, `alertApi` toasts.
- feat(budget): "Budget left" KPI from the user's own spend/cap and reset
  window; period chart relabelled "Spend in period".
- feat(widgets): responsive gauges with an MTD **spend** chart and cap line,
  `role="meter"` semantics and "Over cap" text, CTAs default to
  `['module','all-limits']` (`new-key` auto-added for users with no keys),
  redesigned home widget (summary line, themed sparkline with tooltip, route-ref
  footer link), route-ref based links, full-height cards.
- fix: editing a key sends only the fields that changed (a legacy budget above the new ceiling no longer blocks a rename); validation reasons from the server are shown; the profile cache really is cleared after writes.
- feat: shared `useLiteLLMProfile` (30 s promise cache, cleared after writes),
  catalog-backed member search, server-side prune, currency and local-date
  formatting fixes (`<$0.01`, local calendar days), usage model filter limited
  to models with usage.
- a11y: named icon buttons with tooltips, capability chips instead of emoji,
  colour-blind-safe success/failure series, decorative dots hidden from AT.
- refactor: `ui.tsx` split into `ui/*`, key snippets and form helpers extracted
  from `KeyFormDialog`; automatic JSX runtime and named React imports.
- test: jsdom component tests (KeysTable, KeyFormDialog, widgets), and a fix for
  nested test files that previously never ran.

## 0.28.0

### Minor Changes

- feat(`GenerateKeyButton`): new `fullWidth` / `disabled` props, so hosts
  with a full-width gated CTA (e.g. a homepage card that stays disabled
  until the account data loads) can use the shared button instead of their
  own inline copy. A disabled `to` renders inert rather than linking.

## 0.27.0

### Minor Changes

- feat(`LiteLLMBudgetGauges`): the card is now a fixed four-column row —
  `Key` · `User` · `Team` gauges plus a `Usage` mini-chart of daily token
  usage (stacked input/output sparkline with the month-to-date token total
  underneath). The usage period is frozen to month-to-date (1st of the
  month through today, local calendar days) — no period selector. Usage
  loads independently, so a failed usage fetch leaves the gauges untouched
  and the chart renders its empty state.
- feat(`GenerateKeyButton`): new shared "Generate New Key" CTA (contained +
  `Add` icon, `onClick` or deep-link `to` modes), used by the plugin page
  (`DashboardHeader`, `KeysTable` toolbar and empty state) and the homepage
  budget card's `new-key` CTA. Replaces the divergent `New key` /
  `Create LiteLLM key` copies — the gauges' `new-key` default label is now
  `Generate New Key`, identical to the plugin page.

### Patch Changes

- dev: the mock API's `getUsage` honours the requested window so frozen
  month-to-date periods render a realistic number of points.

## 0.26.0

### Minor Changes

- feat(`KeyFormDialog`): one shared key form for both creating and editing
  keys. Create mode keeps the previous behaviour (pre-filled alias, duration
  select, team-scoped model picker, budget estimate, post-generation screen
  with snippets). Edit mode now behaves like creation everywhere it used to
  differ: budget validation, inline error alerts (instead of console-only
  failures), duplicate-alias warning, team-scoped model filtering, and a
  gated "Unlimited budget" toggle that sends `max_budget: null` to clear the
  cap. Expiry is intentionally immutable after creation, and the team binding
  is read-only in edit mode.
- feat: `KeysTable` gains an `onEditKey(key)` callback and loses its inline
  edit dialog; editing opens the shared `KeyFormDialog` at page level.
  `onUpdateKey` / `onResetKeySpend` / `models` props are gone from
  `KeysTable` (the page wires them into the dialog instead).
- feat(`UpdateKeyRequest`): `max_budget` now accepts `null` to clear the
  budget.
- feat(`VirtualKey`): carries `team_id` from LiteLLM `/user/info`.
- deprecate(`GenerateKeyDialog`): kept as a thin wrapper around
  `KeyFormDialog mode="create"`; new hosts should import `KeyFormDialog`.

### Patch Changes

- dev: the mock API's `updateKey` now applies patches instead of returning
  the original key.

## 0.25.0

### Minor Changes

- feat(`LiteLLMBudgetGauges`): composable action bar and an in-place
  all-limits view. The bar is assembled from a `ctas` list — `new-key`
  (calls `onCreateKey`, else deep-links to `/litellm?generate=1`),
  `module` (`moduleHref`), and `all-limits` (expands a bounded, scrollable
  list of every limit; auto-hidden when none apply) — so hosts pick the
  actions and order they want. New props: `ctas`, `moduleHref`,
  `onCreateKey`, `maxExpandedKeys`, `expanded` / `defaultExpanded` /
  `onExpandedChange` (controlled or uncontrolled), alongside the existing
  `action` escape hatch. `LiteLLMPage` now honours `?generate=1`, opening
  the generate-key dialog on arrival.
- refactor: extract the shared limit card, tagged limit, and "+N more" note
  into `BudgetLimitList`, reused by both budget widgets; add
  `allBudgetLimits(summary)`.

## 0.24.0

### Minor Changes

- feat(`LiteLLMBudgetGauges`): condensed budget card for a homepage column.
  Renders one ring gauge per enforcement level — `Key` · `User` · `Team` —
  in a fixed order, each showing the limit at that level nearest its cap
  (percent in the centre, name, spend-vs-cap, and reset window below). When a
  level holds several limits the ring is the closest to its cap and a
  `+N more` link counts the rest through to the Keys tab; a level with no cap
  renders an empty ring with a short note, so the card keeps a stable
  three-ring shape. Props: `title`, `size`, `keysHref`, `action`. Backed by a
  new `buildBudgetGauges(summary)` helper and a reusable theme-aware `Gauge`
  primitive (clamps the arc at a full turn while the centre label keeps the
  real percent above 100%).

## 0.23.0

### Minor Changes

- feat: team budget hiding. When the backend redacts a team
  (`budget_hidden`, via `litellm.display.hideTeamBudgetFor*`), Teams cards
  show `Hidden` + `% used` meter + status pills instead of dollar figures,
  the team daily-spend chart is omitted, and TEAM budget meters render
  `% used` with a "Hidden by admin" note. The ManageTeamDialog budget field
  becomes write-only when `display.hideTeamBudgetForManagers` is set (blank
  keeps the current value).

## 0.22.0

### Minor Changes

- fix(`AuditLog`): stop the Audit Log tab's continuous reload / skeleton
  blink. `fetchParams` was built with an immediately-invoked `useCallback`
  (`useCallback(...)()`), producing a new object identity every render, which
  re-triggered the `useAsync` fetch on each render in an infinite loop. It is
  now memoized with `useMemo`, so the `/audit` request fires once per real
  page / page-size / filter change.

## 0.21.3

### Patch Changes

- feat(`ModelsTable`): all six columns (Model ID, Mode, Input Cost, Output
  Cost, Max Input, Max Output) are now sortable via `TableSortLabel`,
  matching the pattern used in `KeysTable`. (#84, thanks @AlexDevsTheWeb)

## 0.21.2

### Patch Changes

- feat(`LiteLLMBudgetWidget`): every view now carries a one-line cap
  hierarchy — `Order: key → personal → team → global`, first cap hit wins,
  team keys skip the personal cap — so the `compact` widget on the LiteLLM
  page isn't left unexplained.
- feat(`LiteLLMBudgetWidget`): the `+N more budgeted keys further from the
cap` note is now a link to `/litellm?tab=keys`.
- feat(`LiteLLMPage`): the active tab is read from and written to `?tab=`
  (`overview` / `keys` / `teams` / `models` / `audit`), so tab-specific
  links work and the URL is shareable.

## 0.21.1

### Patch Changes

- feat(`LiteLLMBudgetWidget`): the collapsed summary now names the level of
  the limit closest to its cap — `4 limits · closest: team 95%` instead of
  a bare `closest 95%` — so you can tell at a glance whether the binding
  budget is a key, your personal budget, or a team's. The header also
  breaks onto two lines (title, then summary) so the longer text fits.

## 0.21.0

### Minor Changes

- feat(`LiteLLMBudgetWidget`): new `compact` prop — drops the numbered
  key → personal → team → global rail and the policy footnote, rendering
  only the limits the signed-in user actually has as a tight `KEY` /
  `USER` / `TEAM`-tagged meter list. Sized for a secondary column.
- feat(`LiteLLMBudgetWidget`): new `collapsible` / `defaultExpanded` props —
  fold the body under a one-line header showing a tone dot and a summary
  (`3 limits · closest 95%`), toggled by a chevron. Expanded by default.
- feat(`LiteLLMBudgetWidget`): new `action` slot — a host-supplied node
  (e.g. a button) pinned below a divider at the card bottom, kept visible
  when the widget is collapsed.
- feat(`LiteLLMPage`): the Overview tab is now a two-column layout at `lg`
  and up — usage charts beside a `compact` + `collapsible`
  `LiteLLMBudgetWidget`; it stacks on narrower viewports.

## 0.20.0

### Minor Changes

- feat: new `LiteLLMBudgetWidget`, a homepage-friendly card that explains
  the LiteLLM budget hierarchy (key → personal → team → global) as a
  numbered flow and, for every limit the signed-in user actually has, shows
  a live spend-vs-cap meter with the reset window. Key budgets are ranked
  by how close they are to the cap and capped at 3 (the rest collapse into
  a "+N further from the cap" note). Turquoise-blue accent, theme-aware.
- feat(api): `UserInfo` and `VirtualKey` now carry `budget_duration`, the
  spend-reset window exposed by the backend, so the widget can tell a
  "resets every 30 days" budget apart from a "never resets" one.

## 0.19.0

### Minor Changes

- feat(ModelsTable): the model-name chip in the Models tab now shows the
  full, untruncated model name in a tooltip on hover and copies the model
  ID to the clipboard on click (with a pointer cursor and keyboard
  support), matching the adjacent copy-icon behaviour.
- feat(ModelsTable): the "Filter Models" input is now disabled until a team
  is selected, and a dedicated "No models match your search" empty state is
  shown when the filter hides every model of an otherwise non-empty team.
  The results subtitle switches to an `X of Y models` form while a filter
  is active.
- fix(dev): give the two mock API extensions in `dev/index.tsx` explicit
  names, resolving a `Plugin 'litellm' provided duplicate extensions:
api:litellm` crash that blocked `backstage-cli package start` locally.

## 0.18.1

### Patch Changes

- feat(ModelsTable): add text filter input to the Models tab, positioned next to the Team dropdown. Filter matches model names and access groups (case-insensitive). Follows the existing `KeysTable` filter pattern.

## 0.18.0

### Minor Changes

- feat(TeamUsage): the **Create Team** action moved from a standalone button
  above the Teams tab into the "Teams" section card's own header, alongside
  the team count — matching the placement of "Generate New Key" on the Keys
  tab. It now also renders in the empty state, not just once teams exist.
- feat(ManageTeamDialog): the **Members** section got a UX pass:
  - Adding a member is now a catalog-backed `Autocomplete` (search by name
    or email) instead of a free-text entity-ref field, using `catalogApiRef`
    to look up `User` entities — the same check the backend already runs on
    add. Typing a raw `user:namespace/name` ref still works as a fallback.
    Users already on the team are filtered out of the suggestions.
  - The member list itself is now a table (User / Role / Remove) styled like
    the read-only team card elsewhere in the app, replacing the plain
    bulleted list.
  - The **Models** field now explains, via helper text, why at least one
    model is required in this delegated-admin flow (it can only grant
    access to the configured `teamAdmin.allowedModels` allowlist, never to
    every proxy model) — clarifying it against teams shown elsewhere with no
    model restriction, which were configured directly in LiteLLM.
- New dependencies: `@backstage/plugin-catalog-react`, `@backstage/catalog-model`.

## 0.17.0

### Minor Changes

- feat(ManageTeamDialog): the **Max Budget** field is now bounded by the
  server ceiling (`teamManagement.maxBudgetCeiling`, default 1000) via a
  native `max` and a new team's budget pre-fills to that ceiling.
- feat(ManageTeamDialog): **Budget Duration** is now a dropdown
  (Daily / Weekly / Monthly / Quarterly / Yearly) instead of free text; an
  unusual existing value stays selectable. `TeamInfo` gains `budget_duration`
  so edit mode pre-selects the team's current period.

## 0.16.0

### Minor Changes

- feat: **delegated team management** UI for a `litellm-team-admins` group.
  - The **Teams** tab gains a "Create Team" button and per-team "Edit", each
    gated by `config.teamManagement.enabled` **and** the corresponding
    `usePermission` decision (`litellm.team.create` / `.manage`).
  - New `ManageTeamDialog` — alias, model multi-select, budget (with the
    server ceiling shown), plus edit-mode sections for **Members**
    (`litellm.team.members.manage`), **Knowledge Bases**
    (`litellm.team.knowledgebase.manage`), and **MCP Servers**
    (`litellm.team.mcp.manage`), the latter two shown only when
    `objectPermissionsEnabled`.
  - `LiteLlmApi` gains `createTeam`, `updateTeam`, `getManagedTeams`,
    `addTeamMember`, `removeTeamMember`, `getVectorStores`,
    `setTeamKnowledgeBases`, `getMcpServers`, `setTeamMcpServers`.
  - New exported permission refs (`litellmTeam*Permission`) mirroring the
    backend by name; `ManageTeamDialog` is exported.
  - Audit Log tab: added `Team member` and `Team access (KB / MCP)` table
    filters.
  - New peer/dep on `@backstage/plugin-permission-react` +
    `@backstage/plugin-permission-common`.

## 0.15.5

### Patch Changes

- release: litellm v0.15.5

## 0.15.4

### Patch Changes

- release: litellm v0.15.4

## 0.15.3

### Patch Changes

- fix: chart period filter — store preset explicitly instead of heuristic date detection
- docs: expand README gallery with all plugin surfaces

## 0.15.2

### Patch Changes

- fix: improve model and key controls
- feat: export GenerateKeyDialog from public entrypoint

## 0.15.0

### Minor Changes

- feat: add Models tab and Claude Code snippet

## 0.14.0

### Minor Changes

- feat: opencode/pi config snippets and public endpoint in key modal
- feat: comprehensive UI redesign for professional appearance

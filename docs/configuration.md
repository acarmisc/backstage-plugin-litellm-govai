# Configuration

All settings live under the `litellm` key of `app-config.yaml`. Only `baseUrl`
and `masterKey` are required; every feature beyond self-service keys is off
until you turn it on. The schema ships with the backend package
(`config.d.ts`), so `backstage-cli config:check` validates it.

## Environment Variables

Set these in your shell or deployment environment before starting Backstage. Backstage's config system supports `${ENV_VAR}` substitution in `app-config.yaml`:

```bash
LITELLM_BASE_URL=http://litellm-proxy:4000     # LiteLLM proxy URL
LITELLM_MASTER_KEY=sk-...                      # LiteLLM admin master key
```

## App Config Schema

Add to `app-config.yaml`. All keys live under the `litellm` top-level namespace:

```yaml
litellm:
  # Required — base URL of your LiteLLM proxy instance.
  # @visibility backend
  baseUrl: ${LITELLM_BASE_URL}

  # Optional — publicly reachable LiteLLM proxy URL, used to build
  # ready-to-paste snippets in the "Key Generated" dialog (tabs chosen and
  # ordered by litellm.display.keySnippets).
  # Served to the frontend via GET /config. When omitted the UI shows
  # "Endpoint not configured" — the internal baseUrl is never exposed.
  # publicBaseUrl: https://llm-gw.example.com

  # Required — LiteLLM master key for admin operations.
  # Never exposed to the frontend (marked @visibility secret).
  masterKey: ${LITELLM_MASTER_KEY}

  # Optional — email domain appended to the Backstage user entity name to form
  # the LiteLLM user_id. When set, a user entity "user:default/john.doe" maps
  # to "john.doe@example.com" in LiteLLM. Omit to use the bare entity name.
  # @visibility backend
  userIdDomain: example.com   # optional

  # Optional — autoprovisioning of LiteLLM users on first access.
  provisioning:
    # Whether to automatically create a LiteLLM user when the Backstage user
    # is not yet known to LiteLLM. Disabled by default.
    enabled: false   # default

    defaults:
      # Leave user budgets to LiteLLM's litellm_settings.max_internal_user_budget
      # and internal_user_budget_duration. When true, maxBudget and
      # budgetDuration have no fallback: each is sent only if set here or on
      # the matching roles[] entry. LiteLLM applies its defaults to
      # userRole internal_user only.
      useGatewayBudgetDefaults: false   # default

      # Max lifetime spend (USD) before the account is blocked.
      maxBudget: 10          # default: 10

      # Spend-reset period after which the spend counter resets.
      # Accepts LiteLLM duration strings: "30d", "7d", "1h", etc.
      budgetDuration: 30d    # default: "30d"

      # LiteLLM model IDs the new user is allowed to call.
      # An empty list means all models configured in the proxy are allowed.
      models: []             # default: [] (all models)

      # LiteLLM team IDs to enrol the new user in automatically.
      teams: []              # default: [] (no teams)

      # LiteLLM role assigned to every provisioned user.
      # Valid values: proxy_admin, proxy_admin_viewer, internal_user,
      #               internal_user_viewer, team.
      userRole: internal_user   # default: "internal_user"

      # Tokens per minute hard cap (omit for no per-user limit).
      # tpmLimit: 100000

      # Requests per minute hard cap (omit for no per-user limit).
      # rpmLimit: 1000

      # Arbitrary key-value metadata stored on the LiteLLM user record.
      # metadata:
      #   cost_centre: engineering

    # Optional — role-based provisioning overrides.
    # Evaluated in order; first matching group wins.
    # Fields omitted here fall back to defaults above.
    roles:
      - group: group:default/ai-power-users   # Backstage group entity ref
        maxBudget: 100
        budgetDuration: 30d
        models:
          - gpt-4o
          - claude-3-5-sonnet
        userRole: internal_user

  # Optional — controls for the "Generate New Key" form in the frontend and
  # the budget the CLI bridge applies to mints that send none.
  keyGeneration:
    # Show the "Unlimited budget" checkbox. When false, a positive max
    # budget is always required.
    allowUnlimitedBudget: false   # default

    # Require a team to be selected before a key can be generated.
    # Set to false to allow personal, team-less keys.
    teamRequired: true   # default

    # Optional — budget (USD) the CLI bridge applies when the CLI mints a key
    # without a max_budget and unlimited budgets are disallowed. Independent of
    # provisioning.defaults.maxBudget. Must be positive and no greater than
    # litellm.keys.maxBudget. Unset keeps the provisioning-default fallback.
    # defaultBudget: 10
    # Put every key in this LiteLLM team (a team_id). The form preselects it
    # and locks the team picker; the backend rejects any other team.
    # fixedTeam: 1f0c6a52-3d7e-4b9a-8c21-5e4f7a9b0d13   # default: unset
    # Every key is personal and Backstage shows no teams: the form has no
    # Team field and the backend rejects any team. Defaults teamRequired to
    # false, and startup fails while team settings are also set.
    # personalOnly: true   # default: false

  # Optional — hide real team budget dollars while still showing the level
  # of consumption (percent of cap, ok/near/over status, reset window).
  # The two flags are independent and enforced server-side (the backend
  # redacts max_budget/spend, including team usage spend so the budget
  # cannot be derived as spend / pct).
  display:
    # Hide dollars from regular team members (Teams cards, TEAM budget
    # meters, team daily-spend chart). Managers still see dollars unless
    # hideTeamBudgetForManagers is also set.
    hideTeamBudgetForMembers: false   # default

    # Optional — alias prefixes of system/service keys. The Keys table hides
    # matching keys behind a "Hide service keys" toggle that is on by default;
    # users can switch it off to see every key. Case-insensitive, display-only
    # (the API still returns these keys; nothing is enforced server-side).
    # serviceKeyPrefixes: ['svc-', 'system-']

    # Optional — starter-snippet tabs shown after a key is generated, in this
    # order. Allowed: office365, opencode, claude-code, pi, openai, curl. Omit
    # to show all six, Office365 first. Must not be empty, unknown or repeated.
    # keySnippets: [office365, opencode, claude-code, pi, openai, curl]

    # Hide dollars even from team managers (managed teams, write responses,
    # team usage). The ManageTeamDialog budget field becomes write-only:
    # blank keeps the current value, a new value overwrites it.
    hideTeamBudgetForManagers: false  # default

  # Optional — delegated team management (see "Team Management" below).
  # The whole feature is fail-closed: it stays dark unless `permission.enabled`
  # is true AND `group` is set. Every list below is an allowlist that starts
  # empty (nothing assignable) — you must populate it explicitly.
  teamAdmin:
    # REQUIRED to enable the feature. Backstage group whose members may manage
    # teams. The plugin ships an empty group at catalog/litellm-team-admins.yaml.
    group: group:default/litellm-team-admins

    # Models / access-groups a team admin may put on a team.
    allowedModels: [gpt-4o, claude-3-5-sonnet]   # default: []
    allowedModelAccessGroups: []                 # default: []

    # Hard USD ceiling a team admin may set as a team budget.
    maxBudgetCeiling: 500                         # default: unset (no budget settable)
    allowUnlimitedBudget: false                   # default: false

    # Allow DELETE /teams/:id (otherwise the route 403s — block the team in LiteLLM instead).
    allowTeamDelete: false                        # default: false

    # Refuse every team write, admins included (teams synced from an IdP).
    readOnly: false                               # default: false
    # When set, only members of one of these groups (on top of `group`) may create teams.
    createGroups: []                              # default: []
    # LiteLLM team roles that may add/remove members of their own team.
    memberManagerRoles: []                        # default: [] (off)

    # Knowledge-base (vector store) and MCP-server management. Highest-risk
    # surface — only enable with a real permission policy installed.
    objectPermissions:
      enabled: false                             # default: false
    allowedVectorStores: []                      # default: []  (vector store ids/names)
    allowedMcpServers: []                        # default: []  (MCP server ids/names)
    allowedMcpAccessGroups: []                   # default: []

  # Optional — Langfuse answer-quality scores for the Insights tab
  # ("Quality scores" card via GET /insights/quality). Disabled by default;
  # a disabled, unconfigured, or v3 server shows the "connect Langfuse"
  # empty state instead of erroring.
  langfuse:
    enabled: false   # default
    # baseUrl: https://langfuse.example.com
    # publicKey: ${LANGFUSE_PUBLIC_KEY}
    # secretKey: ${LANGFUSE_SECRET_KEY}
    # Observation field holding the LiteLLM user id (change when your agents
    # tag traces differently).
    # userIdField: userId   # default: "userId"
```

**Config key reference:**

| Key | Type | Required | Default | Description |
|-----|------|----------|---------|-------------|
| `litellm.baseUrl` | string | yes | — | LiteLLM proxy base URL |
| `litellm.publicBaseUrl` | string | no | — | Publicly reachable proxy URL for snippet generation |
| `litellm.masterKey` | string | yes | — | Admin master key (`@visibility secret`) |
| `litellm.userIdDomain` | string | no | — | Email domain for LiteLLM user IDs |
| `litellm.provisioning.enabled` | boolean | no | `false` | Enable autoprovisioning |
| `litellm.provisioning.defaults.useGatewayBudgetDefaults` | boolean | no | `false` | Drop the `10` / `"30d"` fallbacks below: unset budget fields are left out of `/user/new`, so LiteLLM's `max_internal_user_budget` / `internal_user_budget_duration` apply (LiteLLM applies them to `internal_user` only) |
| `litellm.provisioning.defaults.maxBudget` | number | no | `10` (unset with `useGatewayBudgetDefaults`) | Max spend (USD) per reset period |
| `litellm.provisioning.defaults.budgetDuration` | string | no | `"30d"` (unset with `useGatewayBudgetDefaults`) | Spend-reset period |
| `litellm.provisioning.defaults.models` | string[] | no | `[]` | Allowed model IDs (empty = all) |
| `litellm.provisioning.defaults.teams` | string[] | no | `[]` | Team IDs to join on creation |
| `litellm.provisioning.defaults.userRole` | string | no | `"internal_user"` | LiteLLM role |
| `litellm.provisioning.defaults.tpmLimit` | number | no | — | Tokens-per-minute cap |
| `litellm.provisioning.defaults.rpmLimit` | number | no | — | Requests-per-minute cap |
| `litellm.provisioning.defaults.metadata` | object | no | `{}` | Extra metadata on user record |
| `litellm.provisioning.roles[].group` | string | yes* | — | Backstage group entity ref |
| `litellm.provisioning.roles[].maxBudget` | number | no | — | Overrides default for group |
| `litellm.provisioning.roles[].budgetDuration` | string | no | — | Overrides default for group |
| `litellm.provisioning.roles[].models` | string[] | no | — | Overrides default for group |
| `litellm.provisioning.roles[].teams` | string[] | no | — | Overrides default for group |
| `litellm.provisioning.roles[].userRole` | string | no | — | Overrides default for group |
| `litellm.provisioning.roles[].tpmLimit` | number | no | — | Overrides default for group |
| `litellm.provisioning.roles[].rpmLimit` | number | no | — | Overrides default for group |
| `litellm.provisioning.roles[].metadata` | object | no | — | Merged over default metadata |
| `litellm.keyGeneration.allowUnlimitedBudget` | boolean | no | `false` | Show the "Unlimited budget" checkbox in the Generate New Key form |
| `litellm.keyGeneration.teamRequired` | boolean | no | `true` (`false` with `personalOnly`) | Require a team to be selected before a key can be generated |
| `litellm.keyGeneration.defaultBudget` | number | no | — | Budget (USD) the [CLI bridge](cli-bridge.md) applies when the CLI sends no `max_budget` and unlimited budgets are disallowed. Independent of `provisioning.defaults.maxBudget`; must be positive and no greater than `litellm.keys.maxBudget` (the bridge fails to start otherwise). Unset keeps the provisioning-default fallback |
| `litellm.keyGeneration.fixedTeam` | string | no | — | LiteLLM `team_id` every generated key must use. The form locks the team picker to it, and `POST /keys/generate` and `POST /bridge/keys` reject any other `team_id`, or none, with `400`. Users outside the team cannot generate keys. The OpenCode connect flow is not affected. The plugin fails to start if `personalOnly` is also true |
| `litellm.keyGeneration.personalOnly` | boolean | no | `false` | Make every key personal and hide teams. Key creation (`POST /keys/generate`, `POST /bridge/keys`, `/opencode/connect`) rejects a team with `400`, `GET /teams` returns `[]`, the team usage routes return `404`, and the UI drops the Teams tab and the Team field. The Models tab lists the models the user may use (no Team dropdown), and the budget widget's full view hides the Team level. The plugin fails to start if `keyGeneration.teamRequired: true`, `keyGeneration.fixedTeam`, `teamAdmin.group`, `provisioning.defaults.teams`, `provisioning.roles[].teams` or `opencode.requireTeam: true` is also set |
| `litellm.keys.maxBudget` | number | no | `100` | Server-side ceiling (USD) for a key's `max_budget` on generate/update |
| `litellm.keys.maxTpm` | number | no | `100000` | Server-side ceiling for a key's tokens-per-minute limit |
| `litellm.keys.maxRpm` | number | no | `1000` | Server-side ceiling for a key's requests-per-minute limit |
| `litellm.keys.allowedDurations` | string[] | no | `['1d','7d','30d','90d']` | Durations a key may be generated with, also the Duration options in the Generate New Key form (an empty list allows any `<n><s/m/h/d/w/y>`; the form then shows the defaults). Add `never` (e.g. `['30d','90d','never']`) to offer keys that never expire: LiteLLM then gets no `duration`. `never` is only accepted when listed and is never the default |
| `litellm.keys.allowedBudgetDurations` | string[] | no | `['1d','7d','30d','1mo']` | `budget_duration` values (budget reset period) a key may be generated with (an empty list allows any `<n><s/m/h/d/mo>`). Keys sent without one never reset |
| `litellm.keys.allowOwnerResetSpend` | boolean | no | `false` | Let key owners reset their own key's spend (still needs the `litellm.key.resetSpend` permission). Fails closed even under an allow-all policy |
| `litellm.cache.userInfoTtlSeconds` | number | no | `10` | TTL of the per-user LiteLLM profile cache (`0` disables) |
| `litellm.audit.group` | string | no | — | Backstage group whose members may call `/audit` and `/provisioning/preview` |
| `litellm.bridge.enabled` | boolean | no | `false` | Mount the [CLI bridge](cli-bridge.md) routes |
| `litellm.bridge.issuer` | string | when bridge enabled | — | Keycloak realm issuer URL |
| `litellm.bridge.clientId` | string | no | `abby-cli` | OIDC client the CLI tokens must be issued for (`azp` / `aud`) |
| `litellm.bridge.allowedEmailDomains` | string[] | no | `[userIdDomain]` | Verified email domains allowed to use the bridge |
| `litellm.supportContact` | string | no | — | Who users should contact when their account isn't set up (shown in the UI) |
| `litellm.opencode.enabled` | boolean | no | `false` | Mount `/opencode/connect` (see [Security model](../SECURITY.md#security-model)) |
| `litellm.opencode.keyDuration` / `maxBudget` / `requireTeam` / `metadata` | — | no | `30d` / `50` / `false` / `{}` | Defaults for keys created through the OpenCode connect flow |
| `litellm.langfuse.enabled` | boolean | no | `false` | Query Langfuse for the Insights "Quality scores" card (`GET /insights/quality`) |
| `litellm.langfuse.baseUrl` | string | when Langfuse enabled | — | Langfuse host, e.g. `https://langfuse.example.com` (`@visibility backend`) |
| `litellm.langfuse.publicKey` | string | when Langfuse enabled | — | Langfuse public key, Metrics API Basic-auth username (`@visibility backend`) |
| `litellm.langfuse.secretKey` | string | when Langfuse enabled | — | Langfuse secret key, Metrics API Basic-auth password (`@visibility secret`) |
| `litellm.langfuse.userIdField` | string | no | `"userId"` | Langfuse observation field holding the LiteLLM user id (change when agents tag traces differently) |
| `litellm.display.hideTeamBudgetForMembers` | boolean | no | `false` | Hide team budget dollars from members (percent + status still shown, enforced server-side) |
| `litellm.teamUsage.memberBreakdown.enabled` | boolean | no | `false` | Per-member usage breakdown of a team (see [Permissions](permissions.md#per-member-team-usage)) |
| `litellm.teamUsage.memberBreakdown.viewerRoles` | string[] | no | `[]` | LiteLLM team roles whose holders may see their own team's breakdown |
| `litellm.teamUsage.memberBreakdown.leadGroupSuffix` | string | no | unset | Members of the catalog group `<team_alias><suffix>` (e.g. `-leads` gives `group:default/abstrid-leads`) may see their team's breakdown; for teams without `metadata.owning_group`. Unset: no lead access. See [Permissions](permissions.md#per-member-team-usage) |
| `litellm.display.serviceKeyPrefixes` | string[] | no | `[]` | Key-alias prefixes treated as service keys. The Keys table hides them behind a "Hide service keys" toggle (on by default; users can turn it off to see all keys). Case-insensitive, display-only |
| `litellm.display.keySnippets` | string[] | no | all six, Office365 first | Starter-snippet tabs shown after a key is generated, in this order. Allowed: `office365`, `opencode`, `claude-code`, `pi`, `openai`, `curl`. Must not be empty, unknown or repeated (startup fails). Display-only |
| `litellm.display.hideTeamBudgetForManagers` | boolean | no | `false` | Hide team budget dollars even from managers (budget field becomes write-only) |
| `litellm.teamAdmin.group` | string | no† | — | Backstage group whose members may manage teams. Setting this + `permission.enabled` enables the feature |
| `litellm.teamAdmin.allowedModels` | string[] | no | `[]` | Models a team admin may assign to a team |
| `litellm.teamAdmin.allowedModelAccessGroups` | string[] | no | `[]` | Model access-group names a team admin may assign |
| `litellm.teamAdmin.maxBudgetCeiling` | number | no | — | Hard USD ceiling for an admin-set team budget |
| `litellm.teamAdmin.allowUnlimitedBudget` | boolean | no | `false` | Let an admin create a team with no budget cap |
| `litellm.teamAdmin.allowTeamDelete` | boolean | no | `false` | Enable `DELETE /teams/:id` |
| `litellm.teamAdmin.readOnly` | boolean | no | `false` | Refuse every team write, admins included; reads keep working |
| `litellm.teamAdmin.createGroups` | string[] | no | `[]` | Narrow team creation to members of these groups (in addition to `group`) |
| `litellm.teamAdmin.memberManagerRoles` | string[] | no | `[]` | LiteLLM team roles (e.g. `admin`) allowed to add/remove members of their own team |
| `litellm.teamAdmin.objectPermissions.enabled` | boolean | no | `false` | Enable knowledge-base / MCP management routes |
| `litellm.teamAdmin.allowedVectorStores` | string[] | no | `[]` | Vector stores a team admin may attach as knowledge bases |
| `litellm.teamAdmin.allowedMcpServers` | string[] | no | `[]` | MCP servers a team admin may attach |
| `litellm.teamAdmin.allowedMcpAccessGroups` | string[] | no | `[]` | MCP access-group names a team admin may attach |

**Group managers:** annotate a catalog Group with `govai.litellm/managers: user:default/alice, bob` (comma-separated user refs). Those users get the Users Monitoring tab scoped to that group's members (server-side); audit-group members still see everyone.

*Sync from Keycloak:* set a group attribute `managers` (usernames) in Keycloak and register the transformer in your backend so the Keycloak catalog provider writes the annotation on each sync:

```ts
import { managersGroupTransformer } from '@acarmisc/backstage-plugin-litellm-backend';
keycloakTransformer.setGroupTransformer(managersGroupTransformer()); // optional arg: attribute name
```

*required when the `roles` array is present
†required to enable team management

## Autoprovisioning

When `litellm.provisioning.enabled` is `true`, the backend automatically creates a LiteLLM user the first time a Backstage user hits any plugin endpoint (user info, keys, teams, or usage). The flow is:

1. The backend resolves the caller's Backstage identity from the request token (`user:default/<name>`).
2. It checks whether that identity already exists in LiteLLM via `/user/info`.
3. If not found, it looks up the user's Backstage catalog entity to fetch their profile (email, display name) and group memberships.
4. It applies any matching `provisioning.roles` override (first match wins), then calls `/user/new` on LiteLLM with the effective defaults.
5. A concurrent single-flight lock prevents duplicate `/user/new` calls when several endpoints fire in parallel on the same page load.

**Backstage catalog prerequisites:**

- The user **must exist as a `User` entity in the Backstage catalog**. The catalog is the source of truth for email, display name, and group memberships.
- Group memberships (used for role matching) are resolved from the `memberOf` relations on the user entity. These are typically populated by a catalog provider such as the LDAP, GitHub, or Microsoft Graph org provider.
- If `userIdDomain` is set, the entity name (e.g. `john.doe` from `user:default/john.doe`) is combined with the domain to produce the LiteLLM `user_id` (e.g. `john.doe@example.com`). Make sure LiteLLM users were created with matching IDs if you are migrating an existing deployment.
- If a user signs in without a catalog entity (e.g. `dangerouslyAllowSignInWithoutUserInCatalog` is set), provisioning still proceeds but the LiteLLM user record will lack email, display name, and team-role resolution — they will receive the default settings.

**Minimum working example with autoprovisioning enabled:**

```yaml
litellm:
  baseUrl: ${LITELLM_BASE_URL}
  masterKey: ${LITELLM_MASTER_KEY}
  provisioning:
    enabled: true
    defaults:
      maxBudget: 5
      budgetDuration: 30d
```

import { Config } from '@backstage/config';
import { AuthService, BackstageCredentials, LoggerService } from '@backstage/backend-plugin-api';
import { CatalogClient } from '@backstage/catalog-client';
import { Request } from 'express';
import { LiteLLMClient, LiteLLMUpstreamError } from './client';
import { UserInfo, ProvisioningDefaults, RoleConfig } from './types';
import { ClientFacingError, sanitizeUpstreamMessage } from './errors';

/**
 * Converts a Backstage user entity ref to a LiteLLM user_id.
 *
 * When userIdDomain is configured, the entity name is suffixed with the domain
 * so that LiteLLM user_ids match the organisation's email addresses:
 *   "user:default/andrea.carmisciano" + "example.com"
 *   → "andrea.carmisciano@example.com"
 *
 * Without a domain the bare entity name is returned unchanged, which works for
 * deployments where LiteLLM users were created with plain usernames.
 */
export function toLiteLLMUserId(
  userEntityRef: string,
  userIdDomain?: string,
): string {
  const name = userEntityRef.split('/').pop() ?? userEntityRef;
  // Defensive: if the entity name is already email-shaped (e.g. when the
  // Keycloak provider imports usernames as full emails without our
  // name-rewrite transformer running, or when a catalog change leaves
  // an entity ref like "user:default/foo@bar.it"), do NOT append the
  // userIdDomain — that produced "foo@bar.it@bar.it" in production.
  if (name.includes('@')) return name;
  return userIdDomain ? `${name}@${userIdDomain}` : name;
}

/**
 * Reads `litellm.provisioning.roles`: group-scoped overrides of the base
 * provisioning defaults, evaluated in order (first match wins). Returns an
 * empty list when none are configured. Fields omitted on a role fall back to
 * the base defaults at match time (see applyRoleOverrides).
 */
export function readRoleConfigs(config: Config): RoleConfig[] {
  const raw = config.getOptional<any[]>('litellm.provisioning.roles');
  if (!raw?.length) return [];
  return raw.map((r: any) => ({
    group: r.group as string,
    maxBudget: r.maxBudget,
    budgetDuration: r.budgetDuration,
    models: r.models,
    teams: r.teams,
    tpmLimit: r.tpmLimit,
    rpmLimit: r.rpmLimit,
    userRole: r.userRole,
    metadata: r.metadata,
  }));
}

/**
 * Merges role config over defaults. Role fields override defaults only when explicitly set.
 */
export function applyRoleOverrides(
  defaults: ProvisioningDefaults,
  role: RoleConfig,
): ProvisioningDefaults {
  return {
    maxBudget: role.maxBudget ?? defaults.maxBudget,
    budgetDuration: role.budgetDuration ?? defaults.budgetDuration,
    models: role.models ?? defaults.models,
    teams: role.teams ?? defaults.teams,
    tpmLimit: role.tpmLimit ?? defaults.tpmLimit,
    rpmLimit: role.rpmLimit ?? defaults.rpmLimit,
    userRole: role.userRole ?? defaults.userRole,
    metadata: { ...defaults.metadata, ...(role.metadata ?? {}) },
  };
}

/**
 * Reads the provisioning block from config, applying safe defaults for every
 * field so the feature works out-of-the-box without any YAML required.
 *
 * Safe defaults rationale:
 *   maxBudget:      $10  — prevents runaway spend on a forgotten test account
 *   budgetDuration: 30d  — monthly reset, aligns with typical billing cycles
 *   models:         []   — empty means all proxy models are allowed;
 *                          restrict here or at team level for tighter control
 *   teams:          []   — no automatic team assignment; add IDs to enrol users
 *   tpmLimit:       none — LiteLLM global / team limits still apply
 *   rpmLimit:       none — same
 *   metadata:       backstage source tag only
 *
 * With `useGatewayBudgetDefaults: true` the maxBudget / budgetDuration
 * fallbacks are dropped: an unset field stays undefined, provisionUser leaves
 * it out of /user/new, and LiteLLM's max_internal_user_budget /
 * internal_user_budget_duration apply instead (internal_user role only).
 */
export function readProvisioningDefaults(config: Config): {
  enabled: boolean;
  defaults: ProvisioningDefaults;
} {
  const enabled =
    config.getOptionalBoolean('litellm.provisioning.enabled') ?? false;
  const useGatewayBudgetDefaults =
    config.getOptionalBoolean(
      'litellm.provisioning.defaults.useGatewayBudgetDefaults',
    ) ?? false;
  const maxBudget = config.getOptionalNumber(
    'litellm.provisioning.defaults.maxBudget',
  );
  const budgetDuration = config.getOptionalString(
    'litellm.provisioning.defaults.budgetDuration',
  );
  const defaults: ProvisioningDefaults = {
    maxBudget: maxBudget ?? (useGatewayBudgetDefaults ? undefined : 10),
    budgetDuration:
      budgetDuration ?? (useGatewayBudgetDefaults ? undefined : '30d'),
    models:
      config.getOptionalStringArray('litellm.provisioning.defaults.models') ??
      [],
    teams:
      config.getOptionalStringArray('litellm.provisioning.defaults.teams') ??
      [],
    tpmLimit: config.getOptionalNumber(
      'litellm.provisioning.defaults.tpmLimit',
    ),
    rpmLimit: config.getOptionalNumber(
      'litellm.provisioning.defaults.rpmLimit',
    ),
    userRole:
      config.getOptionalString('litellm.provisioning.defaults.userRole') ??
      'internal_user',
    metadata:
      config.getOptional<Record<string, string>>(
        'litellm.provisioning.defaults.metadata',
      ) ?? {},
  };
  return { enabled, defaults };
}

/**
 * Extracts the authenticated Backstage user identity from the request token.
 * Returns the userEntityRef (e.g. "user:default/john.doe") or undefined when
 * the request carries no user credential (service-to-service calls).
 * Only accepts headers starting with 'Bearer ' (case-sensitive as Backstage sends it).
 */
export async function resolveUserId(
  req: Request,
  auth: AuthService,
): Promise<string | undefined> {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) return undefined;
  const rawToken = authHeader.slice(7);
  try {
    const credentials = await auth.authenticate(rawToken);
    const principal = credentials.principal as any;
    if (principal?.type === 'user') {
      return principal.userEntityRef as string;
    }
  } catch {
    // invalid or service token
  }
  return undefined;
}

/**
 * Like resolveUserId, but returns the raw BackstageCredentials object
 * (rather than just the entity ref) for passing into PermissionsService.authorize().
 * Only accepts headers starting with 'Bearer ' (case-sensitive as Backstage sends it).
 */
export async function resolveCredentials(
  req: Request,
  auth: AuthService,
): Promise<BackstageCredentials | undefined> {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) return undefined;
  const rawToken = authHeader.slice(7);
  try {
    return await auth.authenticate(rawToken);
  } catch {
    return undefined;
  }
}

/**
 * Profile data extracted from a Backstage Catalog User entity, used to
 * populate user_email / user_alias on the LiteLLM record.
 */
export interface BackstageUserProfile {
  email?: string;
  displayName?: string;
}

/**
 * Looks up the catalog User entity for the authenticated user and returns
 * the profile block. Returns an empty object when the user has no catalog
 * entity (e.g. dangerouslyAllowSignInWithoutUserInCatalog was used) — the
 * caller falls back to deriving identity from userIdDomain.
 */
export async function resolveUserProfile(
  userEntityRef: string,
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): Promise<BackstageUserProfile> {
  try {
    const { token } = await auth.getPluginRequestToken({
      onBehalfOf: await auth.getOwnServiceCredentials(),
      targetPluginId: 'catalog',
    });
    const entity = await catalogClient.getEntityByRef(userEntityRef, { token });
    const profile = (entity?.spec as any)?.profile ?? {};
    return {
      email: profile.email,
      displayName: profile.displayName,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(
      `Could not fetch catalog profile for ${userEntityRef}: ${message}`,
    );
    return {};
  }
}

/**
 * Creates a LiteLLM user for the given Backstage identity using the configured
 * defaults. Returns the UserInfo of the newly created account.
 */
export async function provisionUser(
  client: LiteLLMClient,
  userId: string,
  defaults: ProvisioningDefaults,
  profile: BackstageUserProfile,
  backstageEntity: string | undefined,
  logger: LoggerService,
): Promise<UserInfo | null> {
  const payload = {
    user_id: userId,
    ...(profile.email && { user_email: profile.email }),
    ...(profile.displayName && { user_alias: profile.displayName }),
    // Undefined = left out, so LiteLLM's internal-user defaults apply.
    ...(defaults.maxBudget !== undefined && { max_budget: defaults.maxBudget }),
    ...(defaults.budgetDuration !== undefined && {
      budget_duration: defaults.budgetDuration,
    }),
    models: defaults.models,
    teams: defaults.teams,
    ...(defaults.tpmLimit !== undefined && { tpm_limit: defaults.tpmLimit }),
    ...(defaults.rpmLimit !== undefined && { rpm_limit: defaults.rpmLimit }),
    ...(defaults.userRole && { user_role: defaults.userRole }),
    auto_create_key: false,
    metadata: {
      ...defaults.metadata,
      provisioned_by: 'backstage',
      provisioned_at: new Date().toISOString(),
      backstage_entity: backstageEntity ?? userId,
      ...(profile.email && { backstage_email: profile.email }),
      ...(profile.displayName && {
        backstage_display_name: profile.displayName,
      }),
    },
  };

  logger.debug(
    `Provisioning new LiteLLM user for Backstage identity: ${userId}${profile.email ? ` (email=${profile.email})` : ''}`,
  );
  try {
    await client.createUser(payload);
    // Defensive /user/update: LiteLLM's /user/new upsert path has been
    // observed to drop user_role under concurrent inserts (the first
    // call sets the field, a racing second call upserts and clears it).
    // Re-asserting the role-bearing fields immediately after creation
    // is cheap and makes the role guarantee robust.
    if (defaults.userRole) {
      try {
        await client.updateUser({
          user_id: userId,
          user_role: defaults.userRole,
          ...(profile.email && { user_email: profile.email }),
          ...(profile.displayName && { user_alias: profile.displayName }),
        });
      } catch (updateErr: unknown) {
        const message = updateErr instanceof Error ? updateErr.message : String(updateErr);
        logger.warn(
          `Defensive /user/update after provisioning ${userId} failed: ${message}`,
        );
      }
    }
    // Fetch the freshly-created user record to return consistent UserInfo shape
    return await client.getUserInfo(userId);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to provision LiteLLM user ${userId}: ${message}`);
    throw err;
  }
}

/**
 * Instance-scoped adoption and single-flight state. Adoptions are validated
 * against the current email, and only matching identities share a flight.
 * Flights are removed when they settle; adoptions use a small LRU bound.
 */
interface AdoptedUser {
  userId: string;
  email: string;
}

interface ProvisioningState {
  inFlight: Map<string, Promise<UserInfo>>;
  adoptedUserIds: Map<string, AdoptedUser>;
}

const MAX_ADOPTED_USERS = 1000;

const createProvisioningState = (): ProvisioningState => ({
  inFlight: new Map(),
  adoptedUserIds: new Map(),
});

const normalizeEmail = (email: string | undefined): string | undefined => {
  const normalized = email?.trim().toLowerCase();
  return normalized || undefined;
};

const recordEmail = (user: UserInfo): string | undefined =>
  normalizeEmail(user.user_email ?? user.email);

// Compatibility state for the exported function forms. Router instances use
// UserProvisioning below so their adoption and single-flight state stay isolated.
const legacyState = createProvisioningState();

export class ProvisioningError extends ClientFacingError {
  status: number;
  body: { error: string; hint: string; provisioning: boolean };

  constructor(
    message: string,
    hint: string,
    provisioning: boolean,
    status = 404,
  ) {
    super(message);
    this.status = status;
    this.body = { error: message, hint, provisioning };
  }
}

// Shared flights use internal error kinds so each identity adapter retains its
// own response semantics even when another adapter started the flight.
class MissingUserError extends ProvisioningError {}
class ReadBackError extends ProvisioningError {}

const BACKSTAGE_MISSING_USER_HINT =
  'Enable litellm.provisioning.enabled in app-config.yaml or create the user manually';
const READ_BACK_HINT = 'Provisioning attempted but returned no user — check LiteLLM logs';

function throwBackstageError(error: unknown): never {
  if (error instanceof MissingUserError) {
    throw new ProvisioningError(error.body.error, BACKSTAGE_MISSING_USER_HINT, false, 404);
  }
  if (error instanceof ReadBackError) {
    throw new ProvisioningError(error.body.error, READ_BACK_HINT, true, 404);
  }
  throw error;
}

function throwExternalError(error: unknown, missingUserHint: string): never {
  if (error instanceof MissingUserError) {
    throw new ProvisioningError(error.body.error, missingUserHint, false, 404);
  }
  if (error instanceof ReadBackError) {
    throw new ProvisioningError(error.body.error, READ_BACK_HINT, true, 500);
  }
  throw error;
}

/** Legacy function-form lookup; router code consumes the returned user ID directly. */
export function effectiveUserId(userId: string): string {
  return legacyState.adoptedUserIds.get(userId)?.userId ?? userId;
}

/** Returns a cached adoption only when its stored and fetched emails match. */
async function getAdoptedUser(
  client: LiteLLMClient,
  userId: string,
  email: string | undefined,
  state: ProvisioningState,
): Promise<UserInfo | null> {
  if (!email) return null;
  const adopted = state.adoptedUserIds.get(userId);
  if (!adopted || adopted.email !== email) return null;

  // Refresh recency only for an adoption usable by this identity.
  state.adoptedUserIds.delete(userId);
  state.adoptedUserIds.set(userId, adopted);
  const info = await client.getUserInfo(adopted.userId);
  if (info && recordEmail(info) === email) return info;

  // A concurrent conflicting adoption may have replaced this entry already.
  if (state.adoptedUserIds.get(userId) === adopted) {
    state.adoptedUserIds.delete(userId);
  }
  return null;
}

function rememberAdoption(
  state: ProvisioningState,
  userId: string,
  adoptedUserId: string,
  email: string,
): void {
  state.adoptedUserIds.delete(userId);
  state.adoptedUserIds.set(userId, { userId: adoptedUserId, email });
  if (state.adoptedUserIds.size > MAX_ADOPTED_USERS) {
    const oldest = state.adoptedUserIds.keys().next().value;
    if (oldest) state.adoptedUserIds.delete(oldest);
  }
}

/**
 * Finds an existing LiteLLM user with the given email and remembers it for
 * the computed id. Users created outside Backstage (or before
 * `userIdDomain` was set) often have the email as their id; LiteLLM then
 * refuses a second user with the same email, so the record must be adopted
 * rather than created. `getUserByEmail` only returns exact email matches.
 */
async function adoptUserByEmail(
  client: LiteLLMClient,
  userId: string,
  email: string | undefined,
  logger: LoggerService,
  state: ProvisioningState,
): Promise<UserInfo | null> {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return null;
  const byEmail = await client.getUserByEmail(normalizedEmail);
  if (!byEmail?.user_id) return null;
  if (byEmail.user_id !== userId) {
    logger.info(
      `Found existing LiteLLM user ${byEmail.user_id} by email ${normalizedEmail}, reusing for ${userId}`,
    );
    rememberAdoption(state, userId, byEmail.user_id, normalizedEmail);
  }
  return byEmail;
}

/**
 * Finds the LiteLLM user for a Backstage identity without creating it: by
 * the computed id first, then by the catalog email (see adoptUserByEmail).
 * Returns null when neither matches.
 */
async function findLiteLLMUserWithState(
  client: LiteLLMClient,
  tokenEntityRef: string | undefined,
  userId: string,
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
  state: ProvisioningState,
): Promise<UserInfo | null> {
  // A direct computed-ID match is authoritative and needs no catalog read.
  const direct = await client.getUserInfo(userId);
  if (direct) {
    state.adoptedUserIds.delete(userId);
    return direct;
  }
  if (!tokenEntityRef) return null;
  const profile = await resolveUserProfile(tokenEntityRef, catalogClient, auth, logger);
  const email = normalizeEmail(profile.email);
  const adopted = await getAdoptedUser(client, userId, email, state);
  if (adopted) return adopted;
  return adoptUserByEmail(client, userId, email, logger, state);
}

/** Legacy function-form lookup; new router instances use UserProvisioning. */
export async function findLiteLLMUser(
  client: LiteLLMClient,
  tokenEntityRef: string | undefined,
  userId: string,
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): Promise<UserInfo | null> {
  return findLiteLLMUserWithState(
    client,
    tokenEntityRef,
    userId,
    catalogClient,
    auth,
    logger,
    legacyState,
  );
}

interface ProvisionRequest {
  client: LiteLLMClient;
  userId: string | undefined;
  provisioningEnabled: boolean;
  loadProfile(): Promise<BackstageUserProfile>;
  resolveDefaults(): Promise<ProvisioningDefaults>;
  backstageEntity: string | undefined;
  logger: LoggerService;
}

function backstageProvisionRequest(
  client: LiteLLMClient,
  tokenEntityRef: string | undefined,
  userId: string | undefined,
  provisioningEnabled: boolean,
  provisioningDefaults: ProvisioningDefaults,
  roleConfigs: RoleConfig[],
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): ProvisionRequest {
  return {
    client,
    userId,
    provisioningEnabled,
    backstageEntity: tokenEntityRef,
    logger,
    loadProfile: () =>
      tokenEntityRef
        ? resolveUserProfile(tokenEntityRef, catalogClient, auth, logger)
        : Promise.resolve({}),
    resolveDefaults: async () => {
      if (!userId) return provisioningDefaults;
      const matchedRole = await resolveUserRole(
        tokenEntityRef ?? userId,
        roleConfigs,
        catalogClient,
        auth,
        logger,
      );
      if (!matchedRole) return provisioningDefaults;
      logger.info(
        `User ${userId} matched role group ${matchedRole.group} — using role-specific provisioning`,
      );
      return applyRoleOverrides(provisioningDefaults, matchedRole);
    },
  };
}

async function provisionWithState(
  state: ProvisioningState,
  request: ProvisionRequest,
): Promise<UserInfo> {
  const {
    client,
    userId,
    provisioningEnabled,
    backstageEntity,
    logger,
  } = request;
  if (!userId) {
    throw new ProvisioningError(
      'User not found in LiteLLM',
      'No user identity could be resolved from the request.',
      provisioningEnabled,
    );
  }

  // Never let an adoption hide a direct computed-ID match.
  const direct = await client.getUserInfo(userId);
  if (direct) {
    state.adoptedUserIds.delete(userId);
    return direct;
  }

  const profile = await request.loadProfile();
  const email = normalizeEmail(profile.email);
  const adopted = await getAdoptedUser(client, userId, email, state);
  if (adopted) return adopted;

  // Missing emails are scoped to the Backstage entity; conflicting emails
  // must never join each other's provisioning result.
  const flightKey = JSON.stringify([
    userId,
    email ?? null,
    email ? null : backstageEntity ?? null,
  ]);
  const pending = state.inFlight.get(flightKey);
  if (pending) {
    logger.info(
      `LiteLLM provisioning already in flight for ${userId} — joining`,
    );
    return pending;
  }

  const provisionPromise = (async () => {
    const byEmail = await adoptUserByEmail(client, userId, email, logger, state);
    if (byEmail) return byEmail;

    if (!provisioningEnabled) {
      throw new MissingUserError('User not found in LiteLLM', '', false);
    }

    const effectiveDefaults = await request.resolveDefaults();
    try {
      const created = await provisionUser(
        client,
        userId,
        effectiveDefaults,
        profile,
        backstageEntity,
        logger,
      );
      if (!created) {
        throw new ReadBackError('User not found in LiteLLM', READ_BACK_HINT, true);
      }
      return created;
    } catch (err: unknown) {
      // The single-flight cache should prevent the parallel-409 race,
      // but keep the recovery path: if /user/new still 409s (e.g.
      // multi-replica deploys where the lock is per-process), treat
      // it as "user exists" and re-fetch, by id and then by email
      // (LiteLLM also refuses a second user with the same email).
      if (
        (err instanceof LiteLLMUpstreamError && err.status === 409) ||
        (err instanceof Error && /already exists/i.test(err.message ?? ''))
      ) {
        logger.info(
          `LiteLLM user ${userId} already exists during provisioning — re-fetching`,
        );
        const refetched =
          (await client.getUserInfo(userId)) ??
          (await adoptUserByEmail(client, userId, email, logger, state));
        if (refetched) {
          return refetched;
        }
      }
      if (err instanceof ProvisioningError) {
        throw err;
      }
      // Map upstream LiteLLM status to a Backstage-safe gateway status.
      // 401/403/5xx from LiteLLM mean the gateway (this plugin) cannot
      // talk to LiteLLM — they MUST NOT propagate as 401/403 to the
      // browser, otherwise Backstage's fetch middleware treats the
      // user's Backstage session as expired and forces a re-login.
      // Only safe client-semantic codes pass through.
      const upstreamStatus = err instanceof LiteLLMUpstreamError ? err.status : undefined;
      const passThrough = (upstreamStatus && [400, 404, 409, 422].includes(upstreamStatus))
        ? upstreamStatus
        : 502;
      const errMessage = err instanceof Error ? err.message : String(err);
      throw new ProvisioningError(
        'LiteLLM auto-provisioning failed',
        `LiteLLM upstream ${
          upstreamStatus ?? 'error'
        }: ${sanitizeUpstreamMessage(errMessage)}`,
        true,
        passThrough,
      );
    }
  })();

  state.inFlight.set(flightKey, provisionPromise);
  try {
    return await provisionPromise;
  } finally {
    if (state.inFlight.get(flightKey) === provisionPromise) {
      state.inFlight.delete(flightKey);
    }
  }
}

/** Fail closed if an adopted Keycloak record does not match verified claims. */
function validateExternalUser(
  user: UserInfo,
  computedUserId: string,
  profile: BackstageUserProfile,
  provisioningEnabled: boolean,
): UserInfo {
  if (
    user.user_id !== computedUserId &&
    recordEmail(user) !== normalizeEmail(profile.email)
  ) {
    throw new ProvisioningError(
      'LiteLLM user identity mismatch',
      'The adopted LiteLLM record email does not match the verified Keycloak identity',
      provisioningEnabled,
      409,
    );
  }
  return user;
}

export interface UserProvisioningOptions {
  client: LiteLLMClient;
  provisioningEnabled: boolean;
  provisioningDefaults: ProvisioningDefaults;
  roleConfigs: RoleConfig[];
  catalogClient: CatalogClient;
  auth: AuthService;
  logger: LoggerService;
}

/** Instance-scoped identity reconciliation shared by Backstage and Keycloak adapters. */
export class UserProvisioning {
  private readonly state = createProvisioningState();

  constructor(private readonly options: UserProvisioningOptions) {}

  findBackstageUser(tokenEntityRef: string, userId: string): Promise<UserInfo | null> {
    const { client, catalogClient, auth, logger } = this.options;
    return findLiteLLMUserWithState(
      client,
      tokenEntityRef,
      userId,
      catalogClient,
      auth,
      logger,
      this.state,
    );
  }

  async getOrProvisionUser(
    tokenEntityRef: string | undefined,
    userId: string | undefined,
  ): Promise<UserInfo> {
    const o = this.options;
    try {
      return await provisionWithState(
        this.state,
        backstageProvisionRequest(
          o.client,
          tokenEntityRef,
          userId,
          o.provisioningEnabled,
          o.provisioningDefaults,
          o.roleConfigs,
          o.catalogClient,
          o.auth,
          o.logger,
        ),
      );
    } catch (error) {
      return throwBackstageError(error);
    }
  }

  async getOrProvisionExternalUser(
    userId: string,
    profile: BackstageUserProfile,
    missingUserHint: string,
  ): Promise<UserInfo> {
    const o = this.options;
    try {
      const user = await provisionWithState(this.state, {
        client: o.client,
        userId,
        provisioningEnabled: o.provisioningEnabled,
        loadProfile: () => Promise.resolve(profile),
        resolveDefaults: () => Promise.resolve(o.provisioningDefaults),
        backstageEntity: undefined,
        logger: o.logger,
      });
      return validateExternalUser(user, userId, profile, o.provisioningEnabled);
    } catch (error) {
      return throwExternalError(error, missingUserHint);
    }
  }
}

/** Compatibility form retained for package consumers. */
export async function getOrProvisionUser(
  client: LiteLLMClient,
  tokenEntityRef: string | undefined,
  userId: string | undefined,
  provisioningEnabled: boolean,
  provisioningDefaults: ProvisioningDefaults,
  roleConfigs: RoleConfig[],
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): Promise<UserInfo> {
  try {
    return await provisionWithState(
      legacyState,
      backstageProvisionRequest(
        client,
        tokenEntityRef,
        userId,
        provisioningEnabled,
        provisioningDefaults,
        roleConfigs,
        catalogClient,
        auth,
        logger,
      ),
    );
  } catch (error) {
    return throwBackstageError(error);
  }
}

/** Shared implementation for the legacy Keycloak function form. */
export async function getOrProvisionExternalUser(
  client: LiteLLMClient,
  userId: string,
  profile: BackstageUserProfile,
  provisioningEnabled: boolean,
  provisioningDefaults: ProvisioningDefaults,
  logger: LoggerService,
  missingUserHint: string,
): Promise<UserInfo> {
  try {
    const user = await provisionWithState(legacyState, {
      client,
      userId,
      provisioningEnabled,
      loadProfile: () => Promise.resolve(profile),
      resolveDefaults: () => Promise.resolve(provisioningDefaults),
      backstageEntity: undefined,
      logger,
    });
    return validateExternalUser(user, userId, profile, provisioningEnabled);
  } catch (error) {
    return throwExternalError(error, missingUserHint);
  }
}

/**
 * Returns true when the user is a member of the given Backstage group entity ref.
 * Used for RBAC gates (e.g. audit log visibility) without the role-config machinery.
 */
export async function isUserMemberOfGroup(
  userEntityRef: string,
  group: string,
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): Promise<boolean> {
  try {
    const { token } = await auth.getPluginRequestToken({
      onBehalfOf: await auth.getOwnServiceCredentials(),
      targetPluginId: 'catalog',
    });
    const entity = await catalogClient.getEntityByRef(userEntityRef, { token });
    const groups = (entity?.relations ?? [])
      .filter(r => r.type === 'memberOf')
      .map(r => r.targetRef);
    return groups.includes(group);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(`Could not check group membership for ${userEntityRef}: ${message}`);
    return false;
  }
}

/** Catalog Group annotation listing its managers (comma-separated user refs or bare names). */
export const GROUP_MANAGERS_ANNOTATION = 'govai.litellm/managers';

export interface ManagedGroup {
  ref: string;
  name: string;
  /** LiteLLM user ids of the group's direct members. */
  memberIds: string[];
}

/**
 * Groups the user manages: Group entities whose `govai.litellm/managers`
 * annotation lists them. Fails closed (no groups) when the catalog call errors.
 */
export async function getManagedGroups(
  userEntityRef: string,
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
  userIdDomain?: string,
): Promise<ManagedGroup[]> {
  try {
    const { token } = await auth.getPluginRequestToken({
      onBehalfOf: await auth.getOwnServiceCredentials(),
      targetPluginId: 'catalog',
    });
    const { items } = await catalogClient.getEntities({ filter: { kind: 'Group' } }, { token });
    const me = userEntityRef.toLowerCase();
    const bare = me.split('/').pop();
    return items
      .filter(g =>
        (g.metadata.annotations?.[GROUP_MANAGERS_ANNOTATION] ?? '')
          .split(',')
          .map(m => m.trim().toLowerCase())
          .some(m => m === me || m === bare),
      )
      .map(g => ({
        ref: `group:${g.metadata.namespace ?? 'default'}/${g.metadata.name}`,
        name: g.metadata.title ?? g.metadata.name,
        memberIds: (g.relations ?? [])
          .filter(r => r.type === 'hasMember')
          .map(r => toLiteLLMUserId(r.targetRef, userIdDomain)),
      }));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(`Could not resolve managed groups for ${userEntityRef}: ${message}`);
    return [];
  }
}

/**
 * Fetches the user's Backstage group memberships and returns the first matching
 * role config (priority order), or undefined when no role matches.
 */
export async function resolveUserRole(
  userEntityRef: string,
  roleConfigs: RoleConfig[],
  catalogClient: CatalogClient,
  auth: AuthService,
  logger: LoggerService,
): Promise<RoleConfig | undefined> {
  if (!roleConfigs.length) return undefined;
  try {
    const { token } = await auth.getPluginRequestToken({
      onBehalfOf: await auth.getOwnServiceCredentials(),
      targetPluginId: 'catalog',
    });
    const entity = await catalogClient.getEntityByRef(userEntityRef, { token });
    const groups = (entity?.relations ?? [])
      .filter(r => r.type === 'memberOf')
      .map(r => r.targetRef);
    return roleConfigs.find(rc => groups.includes(rc.group));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(
      `Could not resolve Backstage groups for ${userEntityRef}: ${message}`,
    );
    return undefined;
  }
}

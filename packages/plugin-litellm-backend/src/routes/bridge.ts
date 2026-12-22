import { Router, Request, Response } from 'express';
import { Config } from '@backstage/config';
import { ProvisioningError } from '../provisioning';
import {
  BridgeAuthError,
  BridgeIdentityError,
  BridgeClaims,
  TokenVerifier,
  getOrProvisionBridgeUser,
  newDefaultVerifier,
  readBridgeConfig,
  type BridgeIdentityOptions,
} from '../bridge';
import { isModelAllowed, ALL_PROXY_MODELS, type GenerateKeyInput } from '@acarmisc/backstage-plugin-litellm-common';
import { teamMcpServers } from '../services/mcpAccess';
import { createKeyForUser, KeyServiceError, type KeyCreateContext } from '../services/keyService';
import { PERSONAL_ONLY_TEAMS_DISABLED_ERROR } from '../personalOnly';
import { sendError } from '../errors';
import { createGenerateKeyInputSchema } from '@acarmisc/backstage-plugin-litellm-common';
import type { RouterContext } from './context';

export function registerBridgeRoutes(router: Router, ctx: RouterContext, bridgeOpts: { config: Config; tokenVerifier?: TokenVerifier }): void {
  const {
    client,
    logger,
    userIdDomain,
    provisioningDefaults,
    userProvisioning,
    allowUnlimitedBudget,
    personalOnly,
    teamRequired,
    fixedTeam,
    keyValidationConfig,
  } = ctx;
  const { config } = bridgeOpts;
  const generateKeyInputSchema = createGenerateKeyInputSchema(ctx.keyValidationConfig);

  // ---------------------------------------------------------------------------
  // Bridge endpoints (CLI / Abby)
  //
  // Authenticated by a Keycloak access token (JWKS-verified), NOT by Backstage's
  // own auth. Lets CLI clients list/mint virtual keys without holding the master
  // key. Gated by litellm.bridge.enabled; the verifier needs litellm.bridge.issuer.
  const bridgeCfg = readBridgeConfig(config);
  // Same userIdDomain rule as the UI; the trusted email domains gate who may use the bridge.
  const bridgeIdentity: BridgeIdentityOptions = {
    userIdDomain,
    trustedEmailDomains: bridgeCfg.allowedEmailDomains,
  };
  let tokenVerifier: TokenVerifier | undefined = bridgeOpts.tokenVerifier;
  if (bridgeCfg.enabled && !tokenVerifier) {
    try {
      tokenVerifier = newDefaultVerifier(bridgeCfg);
    } catch (e) {
      logger.error(
        `LiteLLM bridge enabled but misconfigured: ${(e as Error).message}`,
      );
    }
  }

  if (bridgeCfg.enabled && tokenVerifier) {
    const configuredDefaultBudget = config.getOptionalNumber(
      'litellm.keyGeneration.defaultBudget',
    );
    // Fail closed on a default that would grant budgets the UI cannot ask for.
    if (
      configuredDefaultBudget !== undefined &&
      (!Number.isFinite(configuredDefaultBudget) ||
        configuredDefaultBudget <= 0 ||
        configuredDefaultBudget > keyValidationConfig.maxBudget)
    ) {
      throw new Error(
        `litellm.keyGeneration.defaultBudget must be a positive number no greater than litellm.keys.maxBudget (${keyValidationConfig.maxBudget}); got ${configuredDefaultBudget}`,
      );
    }
    // Capture tokenVerifier in the closure to avoid non-null assertion
    const verifier = tokenVerifier;
    const requireClaims = async (req: Request): Promise<BridgeClaims> => {
      const header = req.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token) throw new BridgeAuthError('missing Bearer token');
      return verifier.verify(token);
    };

    const handleBridgeError = (error: unknown, res: Response) => {
      if (error instanceof BridgeAuthError) {
        // Log the jose error details server-side, send opaque 401 to client
        logger.warn(`Bridge auth error: ${error.message}`);
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (error instanceof BridgeIdentityError) {
        res.status(403).json({ error: 'forbidden', detail: error.message });
        return;
      }
      if (error instanceof KeyServiceError) {
        res.status(error.status).json(error.body);
        return;
      }
      if (error instanceof ProvisioningError) {
        res.status(error.status).json(error.body);
        return;
      }
      sendError(res, error, logger, 'bridge request');
    };

    router.get('/bridge/health', (_req: Request, res: Response) => {
      res.json({ status: 'ok', bridge: true, clientId: bridgeCfg.clientId });
    });

    router.get('/bridge/keys', async (req: Request, res: Response) => {
      try {
        const claims = await requireClaims(req);
        const user = await getOrProvisionBridgeUser(userProvisioning, claims, bridgeIdentity);
        const keys = await client.listKeys(user.user_id);
        res.json(keys);
      } catch (error: unknown) {
        handleBridgeError(error, res);
      }
    });

    router.post('/bridge/keys', async (req: Request, res: Response) => {
      try {
        const claims = await requireClaims(req);

        // ── Parse & validate input with strict schema ────────────────────────
        const parseResult = generateKeyInputSchema.safeParse(req.body);
        if (!parseResult.success) {
          const errorMessages = parseResult.error.errors
            .map(e => `${e.path.join('.')}: ${e.message}`)
            .join('; ');
          res.status(400).json({
            error: 'Invalid request body',
            details: errorMessages,
          });
          return;
        }
        const input: GenerateKeyInput = parseResult.data;

        // CLI clients don't know the budget policy. When unlimited budgets are
        // not allowed and the caller sent no max_budget, fall back to
        // litellm.keyGeneration.defaultBudget (when set) and then to the
        // provisioning default. An explicit value (including null) is left
        // alone and validated as usual.
        if (!allowUnlimitedBudget && input.max_budget === undefined) {
          input.max_budget =
            configuredDefaultBudget ?? provisioningDefaults.maxBudget;
        }

        // ── Resolve and provision user from verified claims ──────────────────
        const userInfo = await getOrProvisionBridgeUser(userProvisioning, claims, bridgeIdentity);

        // ── Create key via unified service ──────────────────────────────────
        const keyCreateCtx: KeyCreateContext = {
          client,
          config: {
            allowUnlimitedBudget,
            teamRequired,
            fixedTeam,
            personalOnly,
          },
          logger,
          keyValidationConfig,
        };
        const result = await createKeyForUser(
          { userInfo, createdVia: 'abby-cli' },
          input,
          keyCreateCtx,
        );
        res.json(result);
      } catch (error: unknown) {
        handleBridgeError(error, res);
      }
    });

    // Caller's LiteLLM identity: user id + team memberships. Lets CLI clients
    // offer a team picker and mint keys under a valid team.
    router.get('/bridge/user/info', async (req: Request, res: Response) => {
      try {
        const claims = await requireClaims(req);
        const user = await getOrProvisionBridgeUser(userProvisioning, claims, bridgeIdentity);

        // Enrich team list with metadata (display names, etc.) in parallel
        // Personal-only keys: report no teams, so CLI clients offer none.
        const teamIds = personalOnly ? [] : (user.teams ?? []);
        const teamMetadata = await Promise.all(
          teamIds.map(async (teamId) => {
            try {
              const teamInfo = await client.getTeamInfo(teamId);
              return {
                id: teamId,
                name: teamInfo.team_alias || teamId, // Use alias as display name, fallback to ID
              };
            } catch (e) {
              // If we can't fetch team info, just use the ID
              logger.debug(`Could not fetch team info for ${teamId}: ${(e as Error).message}`);
              return { id: teamId };
            }
          }),
        );

        res.json({ user_id: user.user_id, teams: teamIds, team_metadata: teamMetadata });
      } catch (error: unknown) {
        handleBridgeError(error, res);
      }
    });

    // Model catalogue. With ?team_id=X the list is narrowed to the models the
    // team may use (its `models` plus access groups); the caller must belong
    // to that team. Without it the full catalogue is returned, as before.
    router.get('/bridge/models', async (req: Request, res: Response) => {
      try {
        const claims = await requireClaims(req);
        const teamId = typeof req.query.team_id === 'string' ? req.query.team_id : '';
        if (personalOnly && teamId) {
          res.status(404).json({ error: PERSONAL_ONLY_TEAMS_DISABLED_ERROR });
          return;
        }
        const models = await client.listModels();
        if (!teamId) {
          res.json(models);
          return;
        }
        const user = await getOrProvisionBridgeUser(userProvisioning, claims, bridgeIdentity);
        if (!(user.teams ?? []).includes(teamId)) {
          res.status(403).json({ error: 'Access denied: team is not one of your teams', team_id: teamId });
          return;
        }
        const team = await client.getTeamInfo(teamId);
        const allowed = team.models;
        if (!allowed || allowed.length === 0 || allowed.includes(ALL_PROXY_MODELS)) {
          res.json(models);
          return;
        }
        res.json(models.filter(m => isModelAllowed(m, allowed)));
      } catch (error: unknown) {
        handleBridgeError(error, res);
      }
    });
    // MCP servers the caller's team may use, for CLI clients that let the user
    // pick which to attach to a new key. team_id is required: unlike models
    // there is no meaningful unscoped catalogue to hand out.
    router.get('/bridge/mcp', async (req: Request, res: Response) => {
      try {
        const claims = await requireClaims(req);
        if (personalOnly) {
          res.status(404).json({ error: PERSONAL_ONLY_TEAMS_DISABLED_ERROR });
          return;
        }
        const teamId = typeof req.query.team_id === 'string' ? req.query.team_id : '';
        if (!teamId) {
          res.status(400).json({ error: 'team_id is required' });
          return;
        }
        const user = await getOrProvisionBridgeUser(userProvisioning, claims, bridgeIdentity);
        if (!(user.teams ?? []).includes(teamId)) {
          res.status(403).json({ error: 'Access denied: team is not one of your teams', team_id: teamId });
          return;
        }
        const names = teamMcpServers(await client.getTeamInfo(teamId));
        // Display alias for each server; server_name stays the value sent back.
        const catalogue = await client.listMcpServers().catch(() => []);
        res.json(
          names.map(server_name => ({
            server_name,
            name: catalogue.find(s => s.id === server_name || s.name === server_name)?.name ?? server_name,
          })),
        );
      } catch (error: unknown) {
        handleBridgeError(error, res);
      }
    });

  } else if (bridgeCfg.enabled) {
    logger.warn(
      'litellm.bridge.enabled is true but no verifier could be built — bridge endpoints not mounted',
    );
  }

}

import { Router, Request, Response } from 'express';
import type { UsersMonitoringLogs } from '@acarmisc/backstage-plugin-litellm-common';
import { PaginatedSpendLogs } from '../types';
import { ProvisioningError } from '../provisioning';
import { canQuerySpendLogsForUser, resolveMonitoringScope } from '../monitoringScope';
import { sendError } from '../errors';
import type { RouterContext } from './context';
import { createRequireUser, getProvisionedUser } from './middleware/withUser';
import { isLangfuseConfigured } from '../langfuse';
import { getQualitySummary } from '../langfuseClient';

const MONITORING_TTL_MS = 5 * 60_000;

export function registerInsightsRoutes(router: Router, ctx: RouterContext): void {
  // shortcut: per-process cache, no invalidation; swap for a persisted rollup if ranges get heavy.
  const monitoringCache = new Map<string, { at: number; value: unknown }>();
  const { client, logger } = ctx;
  const requireUser = createRequireUser(ctx);

  router.get('/insights/spend-logs', requireUser, async (req: Request, res: Response) => {
    try {
      const { start_date, end_date, userId, teamId, page, page_size } =
        req.query as Record<string, string | undefined>;
      if (!start_date || !end_date) {
        res.status(400).json({ error: 'start_date and end_date are required' });
        return;
      }

      const tokenEntityRef = res.locals.tokenEntityRef as string;
      const userInfo = await getProvisionedUser(ctx, res);
      const callerId = userInfo.user_id;
      const scope = await resolveMonitoringScope(ctx, tokenEntityRef, {
        managedGroups: userId && userId !== callerId ? 'non-auditor' : 'never',
      });
      // Server-side scoping: only audit-group members may query other
      // users/teams; group managers may query their group's members; everyone
      // else is forced to their own user_id.
      const result: PaginatedSpendLogs = await client.getSpendLogs({
        startDate: start_date,
        endDate: end_date,
        userId: canQuerySpendLogsForUser(scope, callerId, userId) ? userId || callerId : callerId,
        teamId: scope.kind === 'auditor' ? teamId : undefined,
        page: page ? Number(page) : undefined,
        pageSize: page_size ? Number(page_size) : undefined,
      });
      res.json(result);
    } catch (error: unknown) {
      if (error instanceof ProvisioningError) {
        res.status(error.status).json(error.body);
        return;
      }
      sendError(res, error, logger, 'fetch spend logs');
    }
  });

  // Users Monitoring: all users' spend rows, audit-group members only.
  router.get('/insights/users-monitoring', requireUser, async (req: Request, res: Response) => {
    try {
      const { start_date, end_date } = req.query as Record<string, string | undefined>;
      if (!start_date || !end_date) {
        res.status(400).json({ error: 'start_date and end_date are required' });
        return;
      }
      const ref = res.locals.tokenEntityRef as string;
      const scope = await resolveMonitoringScope(ctx, ref, { managedGroups: 'non-auditor' });
      if (scope.kind === 'ordinary-user') {
        res.status(403).json({ error: 'Access denied: not a member of the audit group or a group manager' });
        return;
      }
      const scopeNames = [...scope.managedGroupNames].sort();
      const cacheKey = `${start_date}|${end_date}`;
      const hit = monitoringCache.get(cacheKey);
      let full = hit && Date.now() - hit.at < MONITORING_TTL_MS ? (hit.value as UsersMonitoringLogs) : undefined;
      if (!full) {
      // Team names are best effort: ids still render if the lookup fails.
      const [{ rows, truncated }, teamList] = await Promise.all([
        client.getUsersMonitoringRows({ startDate: start_date, endDate: end_date }),
        client.listTeams().catch(() => []),
      ]);
      const teams: Record<string, string> = {};
      for (const t of teamList) if (t.team_alias) teams[t.team_id] = t.team_alias;
      full = { rows, truncated, teams };
      monitoringCache.set(cacheKey, { at: Date.now(), value: full });
      }
      if (scope.kind === 'auditor') {
        res.json(full);
        return;
      }
      const ids = new Set(scope.memberIds.map(m => m.toLowerCase()));
      const rows = full.rows.filter(r => !!r.userId && ids.has(r.userId.toLowerCase()));
      const teamIds = new Set(rows.map(r => r.teamId));
      res.json({
        ...full,
        rows,
        teams: Object.fromEntries(Object.entries(full.teams).filter(([id]) => teamIds.has(id))),
        scope: { groups: scopeNames },
      });
    } catch (error: unknown) {
      sendError(res, error, logger, 'fetch users monitoring logs');
    }
  });

  router.get('/insights/quality', requireUser, async (req: Request, res: Response) => {
    try {
      const { start_date, end_date, userId } =
        req.query as Record<string, string | undefined>;
      if (!start_date || !end_date) {
        res.status(400).json({ error: 'start_date and end_date are required' });
        return;
      }

      const tokenEntityRef = res.locals.tokenEntityRef as string;
      const userInfo = await getProvisionedUser(ctx, res);
      const callerId = userInfo.user_id;
      const scope = await resolveMonitoringScope(ctx, tokenEntityRef, { managedGroups: 'never' });
      if (!isLangfuseConfigured(ctx.langfuseCfg)) {
        res.json({ configured: false });
        return;
      }
      // Quality remains caller-only for group managers; only auditors may query
      // another user. Unreachable / v3 servers degrade to {configured:false}, never a 500.
      const summary = await getQualitySummary(ctx.langfuseCfg, {
        from: start_date,
        to: end_date,
        userId: scope.kind === 'auditor' ? userId || callerId : callerId,
      });
      res.json(summary ?? { configured: false });
    } catch (error: unknown) {
      if (error instanceof ProvisioningError) {
        res.status(error.status).json(error.body);
        return;
      }
      sendError(res, error, logger, 'fetch quality summary');
    }
  });
}

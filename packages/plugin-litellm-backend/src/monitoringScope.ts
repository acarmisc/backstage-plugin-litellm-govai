import { getManagedGroups, isUserMemberOfGroup } from './provisioning';
import type { RouterContext } from './routes/context';

export interface MonitoringScope {
  kind: 'auditor' | 'group-manager' | 'ordinary-user';
  managedGroupNames: string[];
  memberIds: string[];
}

type MonitoringContext = Pick<
  RouterContext,
  'auditGroup' | 'auth' | 'catalogClient' | 'logger' | 'userIdDomain'
>;

/** Resolve catalog identity and management relationships once for monitoring routes. */
export async function resolveMonitoringScope(
  ctx: MonitoringContext,
  tokenEntityRef: string,
  options: { managedGroups?: 'always' | 'non-auditor' | 'never' } = {},
): Promise<MonitoringScope> {
  const isAuditor = ctx.auditGroup
    ? await isUserMemberOfGroup(
        tokenEntityRef,
        ctx.auditGroup,
        ctx.catalogClient,
        ctx.auth,
        ctx.logger,
      )
    : false;
  const managedGroups = options.managedGroups ?? 'always';
  const managed = managedGroups === 'always' || (managedGroups === 'non-auditor' && !isAuditor)
    ? await getManagedGroups(
        tokenEntityRef,
        ctx.catalogClient,
        ctx.auth,
        ctx.logger,
        ctx.userIdDomain,
      )
    : [];
  let kind: MonitoringScope['kind'] = 'ordinary-user';
  if (isAuditor) kind = 'auditor';
  else if (managed.length > 0) kind = 'group-manager';
  return {
    kind,
    managedGroupNames: managed.map(group => group.name),
    memberIds: managed.flatMap(group => group.memberIds),
  };
}

/** Spend Logs allows auditors arbitrary users and managers only their members. */
export function canQuerySpendLogsForUser(
  scope: MonitoringScope,
  callerId: string,
  requestedUserId: string | undefined,
): boolean {
  if (!requestedUserId || requestedUserId === callerId || scope.kind === 'auditor') return true;
  return scope.kind === 'group-manager' && scope.memberIds.includes(requestedUserId);
}

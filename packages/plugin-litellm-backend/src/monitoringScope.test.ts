import { describe, test } from 'node:test';
import assert from 'node:assert';
import { canQuerySpendLogsForUser, resolveMonitoringScope } from './monitoringScope';

const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any;
const auth = {
  getPluginRequestToken: async () => ({ token: 'catalog-token' }),
  getOwnServiceCredentials: async () => ({}),
} as any;

function managedGroup(members: string[] = []) {
  return {
    metadata: {
      name: 'team-a',
      namespace: 'default',
      title: 'Team A',
      annotations: { 'govai.litellm/managers': 'user:default/alice' },
    },
    relations: members.map(member => ({ type: 'hasMember', targetRef: member })),
  };
}

function context(opts: { memberOf?: string[]; groups?: any[]; userIdDomain?: string } = {}): any {
  return {
    auditGroup: 'group:default/auditors',
    auth,
    logger,
    userIdDomain: opts.userIdDomain,
    catalogClient: {
      getEntityByRef: async () => ({
        relations: (opts.memberOf ?? []).map(group => ({ type: 'memberOf', targetRef: group })),
      }),
      getEntities: async () => ({ items: opts.groups ?? [] }),
    },
  };
}

describe('monitoring scope', () => {
  test('auditor can query arbitrary member and outsider ids', async () => {
    const scope = await resolveMonitoringScope(
      context({ memberOf: ['group:default/auditors'] }),
      'user:default/alice',
    );
    assert.strictEqual(scope.kind, 'auditor');
    assert.deepStrictEqual(scope.managedGroupNames, []);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'bob'), true);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'outsider'), true);
  });

  test('group manager gets effective member ids and can query only those members', async () => {
    const scope = await resolveMonitoringScope(
      context({ groups: [managedGroup(['user:default/bob'])], userIdDomain: 'example.test' }),
      'user:default/alice',
    );
    assert.strictEqual(scope.kind, 'group-manager');
    assert.deepStrictEqual(scope.managedGroupNames, ['Team A']);
    assert.deepStrictEqual(scope.memberIds, ['bob@example.test']);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'bob@example.test'), true);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'outsider'), false);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'alice'), true);
  });

  test('non-manager with no groups is caller-only', async () => {
    const scope = await resolveMonitoringScope(context(), 'user:default/alice');
    assert.strictEqual(scope.kind, 'ordinary-user');
    assert.deepStrictEqual(scope.memberIds, []);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', undefined), true);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'alice'), true);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'bob'), false);
  });

  test('an empty managed group remains a group-manager scope without member access', async () => {
    const scope = await resolveMonitoringScope(
      context({ groups: [managedGroup()] }),
      'user:default/alice',
    );
    assert.strictEqual(scope.kind, 'group-manager');
    assert.deepStrictEqual(scope.managedGroupNames, ['Team A']);
    assert.deepStrictEqual(scope.memberIds, []);
    assert.strictEqual(canQuerySpendLogsForUser(scope, 'alice', 'bob'), false);
  });
});

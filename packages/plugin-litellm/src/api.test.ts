import { describe, test } from 'node:test';
import assert from 'node:assert';
import { LiteLlmApi, expiryStatus } from './api';

// window.location.origin is read inside LiteLlmApi.get() — set it before any
// test method calls (it's never read at module-load time, so this is safe).
(global as any).window = { location: { origin: 'http://localhost' } };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type FetchCall = { url: string; init?: RequestInit };

function makeFetch(status: number, body: unknown) {
  const calls: FetchCall[] = [];
  const fetchApi = {
    fetch: async (input: URL | RequestInfo, init?: RequestInit) => {
      calls.push({ url: input.toString(), init });
      return {
        ok: status >= 200 && status < 300,
        status,
        statusText: status === 200 ? 'OK' : 'Not Found',
        json: async () => body,
        text: async () => String(body),
      } as unknown as Response;
    },
  };
  return { fetchApi, calls };
}

function makeApi(status = 200, body: unknown = {}) {
  const { fetchApi, calls } = makeFetch(status, body);
  const api = new LiteLlmApi(fetchApi, 'http://localhost/api/litellm');
  return { api, calls };
}

// ---------------------------------------------------------------------------
// expiryStatus
// ---------------------------------------------------------------------------

describe('expiryStatus', () => {
  test('returns null for undefined', () => {
    assert.strictEqual(expiryStatus(undefined), null);
  });

  test('returns expired for a past date', () => {
    const past = new Date(Date.now() - 1000).toISOString();
    assert.strictEqual(expiryStatus(past), 'expired');
  });

  test('returns soon for a date < 7 days out', () => {
    const near = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    assert.strictEqual(expiryStatus(near), 'soon');
  });

  test('returns ok for a date >= 7 days out', () => {
    const far = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString();
    assert.strictEqual(expiryStatus(far), 'ok');
  });
});

// ---------------------------------------------------------------------------
// LiteLlmApi — HTTP routing
// ---------------------------------------------------------------------------

describe('LiteLlmApi routing', () => {
  test('getUserInfo → GET /user/info', async () => {
    const { api, calls } = makeApi(200, { user_id: 'alice', spend: 0 });
    await api.getUserInfo();
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/user/info'), calls[0].url);
    assert.strictEqual(calls[0].init, undefined);
  });

  test('listKeys → GET /keys', async () => {
    const { api, calls } = makeApi(200, []);
    await api.listKeys();
    assert.ok(calls[0].url.endsWith('/keys'), calls[0].url);
  });

  test('generateKey → POST /keys/generate with JSON body', async () => {
    const { api, calls } = makeApi(200, { key: 'sk-x' });
    await api.generateKey({ alias: 'test' });
    assert.ok(calls[0].url.endsWith('/keys/generate'));
    assert.strictEqual(calls[0].init?.method, 'POST');
    assert.strictEqual(JSON.parse(calls[0].init?.body as string).alias, 'test');
  });

  test('updateKey → POST /keys/:id/update with encodeURIComponent', async () => {
    const { api, calls } = makeApi(200, { key: 'sk-x', spend: 0, created_at: '' });
    await api.updateKey('sk-abc/xyz', { key_alias: 'new' });
    assert.ok(calls[0].url.includes('sk-abc%2Fxyz'), calls[0].url);
    assert.ok(calls[0].url.endsWith('/update'));
    assert.strictEqual(calls[0].init?.method, 'POST');
  });

  test('deleteKey → DELETE /keys/:id', async () => {
    const { api, calls } = makeApi(200, { success: true });
    await api.deleteKey('sk-abc');
    assert.ok(calls[0].url.endsWith('/keys/sk-abc'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'DELETE');
  });

  test('getUsage → GET /usage with date params', async () => {
    const { api, calls } = makeApi(200, {});
    await api.getUsage('2025-01-01', '2025-01-31');
    assert.ok(calls[0].url.includes('/usage'), calls[0].url);
    assert.ok(calls[0].url.includes('start_date=2025-01-01'), calls[0].url);
    assert.ok(calls[0].url.includes('end_date=2025-01-31'), calls[0].url);
  });

  test('getTeamUsage → GET /teams/:id/usage with date params', async () => {
    const { api, calls } = makeApi(200, {});
    await api.getTeamUsage('team/alpha', '2025-01-01', '2025-01-31');
    assert.ok(calls[0].url.includes('team%2Falpha'), calls[0].url);
    assert.ok(calls[0].url.includes('/usage'), calls[0].url);
    assert.ok(calls[0].url.includes('start_date='), calls[0].url);
  });

  test('getTeamMemberUsage → GET /teams/:id/usage/members with date params', async () => {
    const { api, calls } = makeApi(200, { team_id: 't', total_spend: 0, members: [] });
    await api.getTeamMemberUsage('team/alpha', '2025-01-01', '2025-01-31');
    assert.ok(calls[0].url.includes('/teams/team%2Falpha/usage/members?'), calls[0].url);
    assert.ok(calls[0].url.includes('start_date=2025-01-01'), calls[0].url);
    assert.ok(calls[0].url.includes('end_date=2025-01-31'), calls[0].url);
  });

  test('getTeamKeyUsage → GET /teams/:id/usage/keys with date params', async () => {
    const { api, calls } = makeApi(200, { team_id: 't', keys: [] });
    await api.getTeamKeyUsage('team/alpha', '2025-01-01', '2025-01-31');
    assert.ok(calls[0].url.includes('/teams/team%2Falpha/usage/keys?'), calls[0].url);
    assert.ok(calls[0].url.includes('start_date=2025-01-01'), calls[0].url);
    assert.ok(calls[0].url.includes('end_date=2025-01-31'), calls[0].url);
  });

  test('getManagedTeams → GET /teams/managed', async () => {
    const teams = [{ team_id: 't1', spend: 0 }];
    const { api, calls } = makeApi(200, teams);
    const result = await api.getManagedTeams();
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/teams/managed'), calls[0].url);
    assert.strictEqual(calls[0].init, undefined);
    assert.deepStrictEqual(result, teams);
  });

  test('getConfig → GET /config', async () => {
    const { api, calls } = makeApi(200, { baseUrl: 'https://llm-gw.example.com' });
    const config = await api.getConfig();
    assert.strictEqual(calls[0].url.endsWith('/config'), true, calls[0].url);
    assert.strictEqual(config.baseUrl, 'https://llm-gw.example.com');
  });
});

// ---------------------------------------------------------------------------
// LiteLlmApi — error handling
// ---------------------------------------------------------------------------

describe('LiteLlmApi errors', () => {
  test('throws on non-2xx with status and body', async () => {
    const { api } = makeApi(404, { message: 'not found' });
    await assert.rejects(
      () => api.getUserInfo(),
      (err: any) => {
        assert.strictEqual(err.status, 404);
        assert.deepStrictEqual(err.body, { message: 'not found' });
        return true;
      },
    );
  });

  test('uses body.error as the message when present', async () => {
    const { api } = makeApi(502, { error: 'LiteLLM rejected the key duration for this team.' });
    await assert.rejects(
      () => api.generateKey({ alias: 'x' }),
      (err: any) => {
        assert.strictEqual(err.message, 'LiteLLM rejected the key duration for this team.');
        return true;
      },
    );
  });

  test('falls back to status text when body has no error field', async () => {
    const { api } = makeApi(404, { message: 'not found' });
    await assert.rejects(
      () => api.getUserInfo(),
      (err: any) => {
        assert.strictEqual(err.message, '404 Not Found');
        return true;
      },
    );
  });
});

// ---------------------------------------------------------------------------
// LiteLlmApi — getAuditLogs param serialization
// ---------------------------------------------------------------------------

describe('getAuditLogs', () => {
  test('includes only defined params', async () => {
    const { api, calls } = makeApi(200, { audit_logs: [], total: 0, page: 1, page_size: 10, total_pages: 0 });
    await api.getAuditLogs({ page: 2, action: 'update' });
    const url = calls[0].url;
    assert.ok(url.includes('page=2'), url);
    assert.ok(url.includes('action=update'), url);
    assert.ok(!url.includes('page_size'), url);
    assert.ok(!url.includes('start_date'), url);
  });

  test('omits all params when none provided', async () => {
    const { api, calls } = makeApi(200, { audit_logs: [], total: 0, page: 1, page_size: 10, total_pages: 0 });
    await api.getAuditLogs({});
    assert.ok(!calls[0].url.includes('?'), calls[0].url);
  });
});

// ---------------------------------------------------------------------------
// LiteLlmApi — pruneExpiredKeys
// ---------------------------------------------------------------------------

describe('pruneExpiredKeys', () => {
  test('calls POST /keys/prune-expired and returns result', async () => {
    const { api, calls } = makeApi(200, { pruned: 3, failed: 1, failures: [{ keyId: 'sk-abc', error: 'deletion failed' }] });
    const result = await api.pruneExpiredKeys();
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/keys/prune-expired'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'POST');
    assert.strictEqual(result.pruned, 3);
    assert.strictEqual(result.failed, 1);
    assert.deepStrictEqual(result.failures, [{ keyId: 'sk-abc', error: 'deletion failed' }]);
  });

  test('returns 0 pruned, 0 failed when no expired keys', async () => {
    const { api } = makeApi(200, { pruned: 0, failed: 0 });
    const result = await api.pruneExpiredKeys();
    assert.strictEqual(result.pruned, 0);
    assert.strictEqual(result.failed, 0);
  });
});

describe('createTeam', () => {
  test('POST /teams with payload round-trip', async () => {
    const { api, calls } = makeApi(200, { team_id: 't123', team_alias: 'squad-a' });
    const req = { team_alias: 'squad-a', models: ['gpt-4o'], max_budget: 500 };
    const result = await api.createTeam(req);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/teams'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'POST');
    const body = JSON.parse(calls[0].init?.body as string);
    assert.deepStrictEqual(body, req);
    assert.strictEqual(result.team_id, 't123');
  });

  test('throws on non-2xx', async () => {
    const { api } = makeApi(400, { error: 'Invalid model' });
    await assert.rejects(
      () => api.createTeam({ team_alias: 'bad', models: [] }),
      /Invalid model/,
    );
  });
});

describe('updateTeam', () => {
  test('PATCH /teams/:id with payload round-trip', async () => {
    const { api, calls } = makeApi(200, { team_id: 't123', max_budget: 250 });
    const req = { max_budget: 250 };
    const result = await api.updateTeam('t123', req);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.includes('/teams/t123'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'PATCH');
    const body = JSON.parse(calls[0].init?.body as string);
    assert.deepStrictEqual(body, req);
    assert.strictEqual(result.team_id, 't123');
  });

  test('encodes teamId in URL', async () => {
    const { api, calls } = makeApi(200, { team_id: 'team/id' });
    await api.updateTeam('team/id', {});
    assert.ok(calls[0].url.includes('team%2Fid'), calls[0].url);
  });
});

describe('team members', () => {
  test('addTeamMember → POST /teams/:id/members with body round-trip', async () => {
    const { api, calls } = makeApi(200, { team_id: 't1', members_with_roles: [] });
    const body = { userEntityRef: 'user:default/alice', maxBudgetInTeam: 25 };
    const result = await api.addTeamMember('t1', body);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/teams/t1/members'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'POST');
    assert.deepStrictEqual(JSON.parse(calls[0].init?.body as string), body);
    assert.strictEqual(result.team_id, 't1');
  });

  test('removeTeamMember → DELETE with userEntityRef query param, encoded', async () => {
    const { api, calls } = makeApi(200, { team_id: 't1' });
    await api.removeTeamMember('t1', 'user:default/alice');
    assert.strictEqual(calls[0].init?.method, 'DELETE');
    assert.ok(
      calls[0].url.includes(
        '/teams/t1/members?userEntityRef=user%3Adefault%2Falice',
      ),
      calls[0].url,
    );
  });
});

describe('team knowledge bases', () => {
  test('getVectorStores → GET /vector-stores', async () => {
    const stores = [{ id: 'vs_1', name: 'HR' }];
    const { api, calls } = makeApi(200, stores);
    const result = await api.getVectorStores();
    assert.ok(calls[0].url.endsWith('/vector-stores'), calls[0].url);
    assert.strictEqual(calls[0].init, undefined);
    assert.deepStrictEqual(result, stores);
  });

  test('getObjectNames → GET /object-names', async () => {
    const names = { vector_stores: [{ id: 'vs_1', name: 'HR' }], mcp_servers: [] };
    const { api, calls } = makeApi(200, names);
    const result = await api.getObjectNames();
    assert.ok(calls[0].url.endsWith('/object-names'), calls[0].url);
    assert.deepStrictEqual(result, names);
  });

  test('setTeamKnowledgeBases → PUT /teams/:id/knowledge-bases with body', async () => {
    const { api, calls } = makeApi(200, { team_id: 't1' });
    await api.setTeamKnowledgeBases('t1', ['vs_1', 'vs_2']);
    assert.ok(
      calls[0].url.endsWith('/teams/t1/knowledge-bases'),
      calls[0].url,
    );
    assert.strictEqual(calls[0].init?.method, 'PUT');
    assert.deepStrictEqual(JSON.parse(calls[0].init?.body as string), {
      vector_stores: ['vs_1', 'vs_2'],
    });
  });

  test('getMcpServers → GET /mcp-servers', async () => {
    const servers = [{ id: 'mcp_1', name: 'GitHub' }];
    const { api, calls } = makeApi(200, servers);
    const result = await api.getMcpServers();
    assert.ok(calls[0].url.endsWith('/mcp-servers'), calls[0].url);
    assert.deepStrictEqual(result, servers);
  });

  test('setTeamMcpServers → PUT /teams/:id/mcp-servers with body', async () => {
    const { api, calls } = makeApi(200, { team_id: 't1' });
    await api.setTeamMcpServers('t1', ['mcp_1']);
    assert.ok(calls[0].url.endsWith('/teams/t1/mcp-servers'), calls[0].url);
    assert.strictEqual(calls[0].init?.method, 'PUT');
    assert.deepStrictEqual(JSON.parse(calls[0].init?.body as string), {
      mcp_servers: ['mcp_1'],
    });
  });
});

describe('base URL resolution', () => {
  test('resolves the base URL from DiscoveryApi per request', async () => {
    const { fetchApi, calls } = makeFetch(200, { user_id: 'alice' });
    let asked = '';
    const discoveryApi = {
      getBaseUrl: async (pluginId: string) => {
        asked = pluginId;
        return 'https://backstage.example.com/api/litellm';
      },
    };
    const api = new LiteLlmApi(fetchApi, discoveryApi);
    await api.getUserInfo();
    assert.strictEqual(asked, 'litellm');
    assert.ok(calls[0].url.startsWith('https://backstage.example.com/api/litellm/user/info'), calls[0].url);
  });

  test('POST also goes through the discovered base URL', async () => {
    const { fetchApi, calls } = makeFetch(200, {});
    const api = new LiteLlmApi(fetchApi, { getBaseUrl: async () => 'https://b.example.com/api/litellm' });
    await api.blockKey('k1');
    assert.strictEqual(calls[0].url, 'https://b.example.com/api/litellm/keys/k1/block');
  });
});

describe('profile cache invalidation on writes', () => {
  test('a successful write drops the cached profile for that API instance', async () => {
    const { profileCacheInstance } = await import('./profileCache');
    const { fetchApi } = makeFetch(200, {});
    const api = new LiteLlmApi(fetchApi, 'http://localhost/api/litellm');
    let loads = 0;
    const load = () => profileCacheInstance.memoize(api, 'profile', async () => ++loads);
    await load();
    await load();
    assert.strictEqual(loads, 1);
    await api.blockKey('k1');
    await load();
    assert.strictEqual(loads, 2);
  });

  test('a failed write keeps the cached profile', async () => {
    const { profileCacheInstance } = await import('./profileCache');
    const { fetchApi } = makeFetch(500, { error: 'boom' });
    const api = new LiteLlmApi(fetchApi, 'http://localhost/api/litellm');
    let loads = 0;
    const load = () => profileCacheInstance.memoize(api, 'profile', async () => ++loads);
    await load();
    await assert.rejects(() => api.blockKey('k1'));
    await load();
    assert.strictEqual(loads, 1);
  });
});

describe('validation error details', () => {
  test('the message includes the server-provided reason', async () => {
    const { api } = makeApi(400, { error: 'Invalid request body', details: 'max_budget: max_budget must not exceed 100' });
    await assert.rejects(
      () => api.blockKey('k'),
      (e: any) => e.message === 'Invalid request body: max_budget: max_budget must not exceed 100',
    );
  });
});

describe('listModels', () => {
  test('returns one entry per model_name when LiteLLM lists a model once per deployment', async () => {
    const { api } = makeApi(200, [
      { model_name: 'kimi', mode: 'chat', input_cost_per_token: 1, access_groups: ['a'] },
      { model_name: 'haiku', mode: 'chat' },
      { model_name: 'kimi', mode: 'chat', input_cost_per_token: 2, access_groups: ['b', 'a'] },
    ]);
    const models = await api.listModels();
    assert.deepStrictEqual(models.map(m => m.model_name), ['kimi', 'haiku']);
    assert.strictEqual(models[0].input_cost_per_token, 1);
    assert.deepStrictEqual(models[0].access_groups, ['a', 'b']);
  });
});

import { createApiRef, type FetchApi, type DiscoveryApi } from '@backstage/frontend-plugin-api';
import {
  UserInfo,
  VirtualKey,
  ModelInfo,
  UsageMetrics,
  TeamMemberUsage,
  TeamKeyUsage,
  TeamInfo,
  GenerateKeyRequest,
  GenerateKeyResponse,
  UpdateKeyRequest,
  AuditLogsParams,
  PaginatedAuditLogs,
  SpendLogsParams,
  PaginatedSpendLogs,
  UsersMonitoringLogs,
  LiteLlmConfig,
  QualityResponse,
  VectorStoreInfo,
  McpServerInfo,
  CreateTeamRequest,
  CreateTeamResponse,
  UpdateTeamRequest,
} from './types';
import { profileCacheInstance } from './profileCache';

export class ApiError extends Error {
  body: unknown;
  status: number;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export interface LiteLlmApiInterface {
  getUserInfo(): Promise<UserInfo>;
  listKeys(): Promise<VirtualKey[]>;
  generateKey(request: GenerateKeyRequest): Promise<GenerateKeyResponse>;
  updateKey(keyId: string, request: UpdateKeyRequest): Promise<VirtualKey>;
  deleteKey(keyId: string): Promise<{ success: boolean }>;
  blockKey(keyId: string): Promise<void>;
  unblockKey(keyId: string): Promise<void>;
  resetKeySpend(keyId: string): Promise<void>;
  pruneExpiredKeys(): Promise<{ pruned: number; failed: number; failures?: { keyId: string; error: string }[] }>;
  listModels(): Promise<ModelInfo[]>;
  getTeams(): Promise<TeamInfo[]>;
  connectLocalClient(redirectUri: string, team?: string): Promise<{ key: string; team: string | null }>;
  getManagedTeams(): Promise<TeamInfo[]>;
  addTeamMember(
    teamId: string,
    body: { userEntityRef: string; maxBudgetInTeam?: number },
  ): Promise<TeamInfo>;
  removeTeamMember(teamId: string, userEntityRef: string): Promise<TeamInfo>;
  getVectorStores(): Promise<VectorStoreInfo[]>;
  /** Id → name for every KB and MCP server, for labels only (not allowlist-filtered). */
  getObjectNames(): Promise<{ vector_stores: VectorStoreInfo[]; mcp_servers: McpServerInfo[] }>;
  setTeamKnowledgeBases(teamId: string, vectorStores: string[]): Promise<TeamInfo>;
  getMcpServers(): Promise<McpServerInfo[]>;
  setTeamMcpServers(teamId: string, mcpServers: string[]): Promise<TeamInfo>;
  getUsage(startDate: string, endDate: string): Promise<UsageMetrics>;
  getTeamUsage(teamId: string, startDate: string, endDate: string): Promise<UsageMetrics>;
  /** Per-member breakdown; rejects (403/404) when the caller may not see it. */
  getTeamMemberUsage(teamId: string, startDate: string, endDate: string): Promise<TeamMemberUsage>;
  /** A team's keys with per-key usage; same access rules as the per-member breakdown. */
  getTeamKeyUsage(teamId: string, startDate: string, endDate: string): Promise<TeamKeyUsage>;
  getAuditLogs(params: AuditLogsParams): Promise<PaginatedAuditLogs>;
  getSpendLogs(params: SpendLogsParams): Promise<PaginatedSpendLogs>;
  /** Langfuse quality summary; `{configured:false}` when Langfuse is off. */
  getQuality(params: SpendLogsParams): Promise<QualityResponse>;
  getUsersMonitoring(params: { startDate: string; endDate: string }): Promise<UsersMonitoringLogs>;
  getConfig(): Promise<LiteLlmConfig>;
  createTeam(request: CreateTeamRequest): Promise<CreateTeamResponse>;
  updateTeam(teamId: string, request: UpdateTeamRequest): Promise<TeamInfo>;
}

export const liteLlmApiRef = createApiRef<LiteLlmApiInterface>({
  id: 'plugin.litellm.api',
});

export type ExpiryStatus = 'expired' | 'soon' | 'ok';

export function expiryStatus(expiresAt?: string): ExpiryStatus | null {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  const days = diff / (1000 * 60 * 60 * 24);
  if (days < 0) return 'expired';
  if (days < 7) return 'soon';
  return 'ok';
}

export class LiteLlmApi implements LiteLlmApiInterface {
  private fetchApi: FetchApi;
  private base: string | DiscoveryApi;

  /**
   * @param base A DiscoveryApi (the plugin base URL is resolved per request via
   * `discoveryApi.getBaseUrl('litellm')`) or a fixed base URL/path string.
   */
  constructor(fetchApi: FetchApi, base: string | DiscoveryApi = '/api/litellm') {
    this.fetchApi = fetchApi;
    this.base = base;
  }

  private async basePath(): Promise<string> {
    return typeof this.base === 'string'
      ? this.base
      : this.base.getBaseUrl('litellm');
  }

  private async throwIfNotOk(response: Response): Promise<void> {
    if (!response.ok) {
      let body: unknown;
      try { body = await response.json(); } catch { body = await response.text().catch(() => ''); }
      const errorText =
        typeof body === 'object' && body && typeof (body as any).error === 'string'
          ? (body as any).error
          : undefined;
      // Validation failures carry the reason in `details` ("max_budget: must not
      // exceed 100"); without it the user would only see "Invalid request body".
      const details =
        typeof body === 'object' && body && typeof (body as any).details === 'string'
          ? (body as any).details
          : undefined;
      let message = `${response.status} ${response.statusText}`;
      if (errorText) {
        message = details ? `${errorText}: ${details}` : errorText;
      }
      throw new ApiError(message, response.status, body);
    }
  }

  private async get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const url = new URL(`${await this.basePath()}${path}`, window.location.origin);
    if (params) {
      Object.entries(params).forEach(([key, value]) => url.searchParams.append(key, value));
    }
    const response = await this.fetchApi.fetch(url.toString());
    await this.throwIfNotOk(response);
    return response.json();
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchApi.fetch(`${await this.basePath()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await this.throwIfNotOk(response);
    // Any successful write can change the profile (budget, keys, teams).
    profileCacheInstance.invalidateProfile(this);
    return response.json();
  }

  private async del<T>(path: string): Promise<T> {
    const response = await this.fetchApi.fetch(`${await this.basePath()}${path}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    await this.throwIfNotOk(response);
    // Any successful write can change the profile (budget, keys, teams).
    profileCacheInstance.invalidateProfile(this);
    return response.json();
  }

  private async patch<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchApi.fetch(`${await this.basePath()}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await this.throwIfNotOk(response);
    // Any successful write can change the profile (budget, keys, teams).
    profileCacheInstance.invalidateProfile(this);
    return response.json();
  }

  private async put<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchApi.fetch(`${await this.basePath()}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await this.throwIfNotOk(response);
    // Any successful write can change the profile (budget, keys, teams).
    profileCacheInstance.invalidateProfile(this);
    return response.json();
  }

  // User identity is resolved server-side from the Backstage Bearer token.
  // No user_id param needed on the frontend.
  async getUserInfo(): Promise<UserInfo> {
    return this.get<UserInfo>('/user/info');
  }

  async listKeys(): Promise<VirtualKey[]> {
    return this.get<VirtualKey[]>('/keys');
  }

  async generateKey(request: GenerateKeyRequest): Promise<GenerateKeyResponse> {
    return this.post<GenerateKeyResponse>('/keys/generate', request);
  }

  async updateKey(keyId: string, request: UpdateKeyRequest): Promise<VirtualKey> {
    return this.post<VirtualKey>(`/keys/${encodeURIComponent(keyId)}/update`, request);
  }

  async deleteKey(keyId: string): Promise<{ success: boolean }> {
    return this.del<{ success: boolean }>(`/keys/${encodeURIComponent(keyId)}`);
  }

  async blockKey(keyId: string): Promise<void> {
    await this.post(`/keys/${encodeURIComponent(keyId)}/block`, {});
  }

  async unblockKey(keyId: string): Promise<void> {
    await this.post(`/keys/${encodeURIComponent(keyId)}/unblock`, {});
  }

  async resetKeySpend(keyId: string): Promise<void> {
    await this.post(`/keys/${encodeURIComponent(keyId)}/reset_spend`, {});
  }

  async pruneExpiredKeys(): Promise<{ pruned: number; failed: number; failures?: { keyId: string; error: string }[] }> {
    return this.post<{ pruned: number; failed: number; failures?: { keyId: string; error: string }[] }>(
      '/keys/prune-expired',
      {},
    );
  }

  async getAuditLogs(params: AuditLogsParams): Promise<PaginatedAuditLogs> {
    const strParams: Record<string, string> = {};
    if (params.page !== undefined) strParams.page = String(params.page);
    if (params.page_size !== undefined) strParams.page_size = String(params.page_size);
    if (params.start_date) strParams.start_date = params.start_date;
    if (params.end_date) strParams.end_date = params.end_date;
    if (params.action) strParams.action = params.action;
    if (params.table_name) strParams.table_name = params.table_name;
    if (params.changed_by) strParams.changed_by = params.changed_by;
    return this.get<PaginatedAuditLogs>('/audit', strParams);
  }

  /**
   * LiteLLM lists a model once per deployment, and the UI keys its rows by
   * `model_name`, so keep one entry per name: the first deployment's fields,
   * with the access groups of all of them.
   */
  async listModels(): Promise<ModelInfo[]> {
    const byName = new Map<string, ModelInfo>();
    for (const m of await this.get<ModelInfo[]>('/models')) {
      const seen = byName.get(m.model_name);
      if (!seen) {
        byName.set(m.model_name, m);
      } else if (m.access_groups?.length) {
        seen.access_groups = [...new Set([...(seen.access_groups ?? []), ...m.access_groups])];
      }
    }
    return [...byName.values()];
  }

  /** Mints (or rotates) the caller's connect-flow key, optionally bound to one of their teams. */
  async connectLocalClient(redirectUri: string, team?: string): Promise<{ key: string; team: string | null }> {
    return this.post('/opencode/connect', { redirect_uri: redirectUri, team });
  }

  async getTeams(): Promise<TeamInfo[]> {
    return this.get<TeamInfo[]>('/teams');
  }

  // Teams whose owning_group the caller administers (server-scoped). Distinct
  // from getTeams(), which returns only the teams the caller is a member of.
  async getManagedTeams(): Promise<TeamInfo[]> {
    return this.get<TeamInfo[]>('/teams/managed');
  }

  async addTeamMember(
    teamId: string,
    body: { userEntityRef: string; maxBudgetInTeam?: number },
  ): Promise<TeamInfo> {
    return this.post<TeamInfo>(
      `/teams/${encodeURIComponent(teamId)}/members`,
      body,
    );
  }

  async removeTeamMember(
    teamId: string,
    userEntityRef: string,
  ): Promise<TeamInfo> {
    return this.del<TeamInfo>(
      `/teams/${encodeURIComponent(teamId)}/members?userEntityRef=${encodeURIComponent(
        userEntityRef,
      )}`,
    );
  }

  // Vector stores (knowledge bases) the caller may attach — already filtered
  // server-side to the operator's allowlist.
  async getVectorStores(): Promise<VectorStoreInfo[]> {
    return this.get<VectorStoreInfo[]>('/vector-stores');
  }

  // Names only, readable by any signed-in user; never used for the picker.
  async getObjectNames(): Promise<{ vector_stores: VectorStoreInfo[]; mcp_servers: McpServerInfo[] }> {
    return this.get<{ vector_stores: VectorStoreInfo[]; mcp_servers: McpServerInfo[] }>('/object-names');
  }

  async setTeamKnowledgeBases(
    teamId: string,
    vectorStores: string[],
  ): Promise<TeamInfo> {
    return this.put<TeamInfo>(
      `/teams/${encodeURIComponent(teamId)}/knowledge-bases`,
      { vector_stores: vectorStores },
    );
  }

  async getMcpServers(): Promise<McpServerInfo[]> {
    return this.get<McpServerInfo[]>('/mcp-servers');
  }

  async setTeamMcpServers(
    teamId: string,
    mcpServers: string[],
  ): Promise<TeamInfo> {
    return this.put<TeamInfo>(
      `/teams/${encodeURIComponent(teamId)}/mcp-servers`,
      { mcp_servers: mcpServers },
    );
  }

  async getUsage(startDate: string, endDate: string): Promise<UsageMetrics> {
    return this.get<UsageMetrics>('/usage', { start_date: startDate, end_date: endDate });
  }

  async getTeamUsage(teamId: string, startDate: string, endDate: string): Promise<UsageMetrics> {
    return this.get<UsageMetrics>(`/teams/${encodeURIComponent(teamId)}/usage`, {
      start_date: startDate,
      end_date: endDate,
    });
  }

  async getTeamMemberUsage(teamId: string, startDate: string, endDate: string): Promise<TeamMemberUsage> {
    return this.get<TeamMemberUsage>(`/teams/${encodeURIComponent(teamId)}/usage/members`, {
      start_date: startDate,
      end_date: endDate,
    });
  }

  async getTeamKeyUsage(teamId: string, startDate: string, endDate: string): Promise<TeamKeyUsage> {
    return this.get<TeamKeyUsage>(`/teams/${encodeURIComponent(teamId)}/usage/keys`, {
      start_date: startDate,
      end_date: endDate,
    });
  }

  async getSpendLogs(params: SpendLogsParams): Promise<PaginatedSpendLogs> {
    const strParams: Record<string, string> = {
      start_date: params.startDate,
      end_date: params.endDate,
    };
    if (params.userId) strParams.userId = params.userId;
    if (params.teamId) strParams.teamId = params.teamId;
    if (params.page !== undefined) strParams.page = String(params.page);
    if (params.pageSize !== undefined) strParams.page_size = String(params.pageSize);
    return this.get<PaginatedSpendLogs>('/insights/spend-logs', strParams);
  }

  async getUsersMonitoring(params: { startDate: string; endDate: string }): Promise<UsersMonitoringLogs> {
    return this.get<UsersMonitoringLogs>('/insights/users-monitoring', {
      start_date: params.startDate,
      end_date: params.endDate,
    });
  }

  async getQuality(params: SpendLogsParams): Promise<QualityResponse> {
    const strParams: Record<string, string> = {
      start_date: params.startDate,
      end_date: params.endDate,
    };
    if (params.userId) strParams.userId = params.userId;
    return this.get<QualityResponse>('/insights/quality', strParams);
  }

  async getConfig(): Promise<LiteLlmConfig> {
    return this.get<LiteLlmConfig>('/config');
  }

  async createTeam(request: CreateTeamRequest): Promise<CreateTeamResponse> {
    return this.post<CreateTeamResponse>('/teams', request);
  }

  async updateTeam(teamId: string, request: UpdateTeamRequest): Promise<TeamInfo> {
    return this.patch<TeamInfo>(`/teams/${encodeURIComponent(teamId)}`, request);
  }
}

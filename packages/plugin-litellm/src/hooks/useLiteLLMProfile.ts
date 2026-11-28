import { useEffect, useState, useCallback, useRef } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { liteLlmApiRef, LiteLlmApiInterface } from '../api';
import { UserInfo, TeamInfo, VirtualKey, ModelInfo, LiteLlmConfig } from '../types';
import { profileCacheInstance, ProfileCache } from '../profileCache';

interface ProfileData {
  userInfo: UserInfo | null;
  teams: TeamInfo[];
  keys: VirtualKey[];
  models: ModelInfo[];
  config: LiteLlmConfig | null;
}

type ProfileField = keyof ProfileData;

export interface LiteLLMProfileResult extends ProfileData {
  loading: boolean;
  error: string | null;
  errors: Partial<Record<ProfileField, Error>>;
  retry: () => void;
}

export interface UseLiteLLMProfileOptions {
  cache?: ProfileCache;
  /** Supplied records are a complete read source: no live profile reads are started. */
  supplied?: Partial<ProfileData>;
}

const emptyProfile = (): ProfileData => ({
  userInfo: null,
  teams: [],
  keys: [],
  models: [],
  config: null,
});

/** Live and supplied profile records share one snapshot interface. */
export function useLiteLLMProfile(
  options: UseLiteLLMProfileOptions = {},
): LiteLLMProfileResult {
  const cache = options.cache ?? profileCacheInstance;
  const supplied = options.supplied;
  const hasSupplied = supplied !== undefined;
  const api = useApi(liteLlmApiRef);
  const [data, setData] = useState<ProfileData>(emptyProfile);
  const [loading, setLoading] = useState(!hasSupplied);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ProfileField, Error>>>({});
  const requestIdRef = useRef(0);

  const fetchProfile = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    const requests = [
      cache.memoize(api, 'profile-userInfo', () => api.getUserInfo()),
      cache.memoize(api, 'profile-teams', () => api.getTeams()),
      cache.memoize(api, 'profile-keys', () => api.listKeys()),
      cache.memoize(api, 'profile-models', () => api.listModels()),
      cache.memoize(api, 'profile-config', () => api.getConfig()),
    ] as const;
    const results = await Promise.allSettled(requests);
    if (requestId !== requestIdRef.current) return;

    const fields: ProfileField[] = ['userInfo', 'teams', 'keys', 'models', 'config'];
    const nextErrors: Partial<Record<ProfileField, Error>> = {};
    setData(previous => {
      const next = { ...previous };
      results.forEach((result, index) => {
        const field = fields[index];
        if (result.status === 'fulfilled') {
          Object.assign(next, { [field]: result.value });
        } else {
          nextErrors[field] = result.reason instanceof Error
            ? result.reason
            : new Error(String(result.reason));
        }
      });
      return next;
    });
    setErrors(nextErrors);
    const firstError = results.find(result => result.status === 'rejected') as
      | PromiseRejectedResult
      | undefined;
    let nextError: string | null = null;
    if (firstError) {
      nextError = firstError.reason instanceof Error
        ? firstError.reason.message
        : String(firstError.reason);
    }
    setError(nextError);
    setLoading(false);
  }, [api, cache]);

  useEffect(() => {
    if (hasSupplied) return undefined;
    fetchProfile();
    return cache.subscribe(api, fetchProfile);
  }, [api, cache, fetchProfile, hasSupplied]);

  const retry = useCallback(() => {
    if (!hasSupplied) cache.invalidateProfile(api);
  }, [api, cache, hasSupplied]);

  if (supplied) {
    return {
      userInfo: supplied.userInfo ?? null,
      teams: supplied.teams ?? [],
      keys: supplied.keys ?? [],
      models: supplied.models ?? [],
      config: supplied.config ?? null,
      loading: false,
      error: null,
      errors: {},
      retry,
    };
  }

  return { ...data, loading, error, errors, retry };
}

/** Invalidate and notify every live snapshot for this API instance. */
export function invalidateLiteLLMProfile(
  api: LiteLlmApiInterface,
  cache: ProfileCache = profileCacheInstance,
): void {
  cache.invalidateProfile(api);
}

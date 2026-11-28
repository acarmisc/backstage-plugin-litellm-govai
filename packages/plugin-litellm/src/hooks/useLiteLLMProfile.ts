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
  loadingFields: Record<ProfileField, boolean>;
  error: string | null;
  errors: Partial<Record<ProfileField, Error>>;
  retry: () => void;
}

export interface UseLiteLLMProfileOptions {
  cache?: ProfileCache;
  /** Supplied records are a complete read source: no live profile reads are started. */
  supplied?: Partial<ProfileData>;
}

const PROFILE_FIELDS: ProfileField[] = ['userInfo', 'teams', 'keys', 'models', 'config'];

const emptyProfile = (): ProfileData => ({
  userInfo: null,
  teams: [],
  keys: [],
  models: [],
  config: null,
});

const fieldLoading = (loading: boolean): Record<ProfileField, boolean> => ({
  userInfo: loading,
  teams: loading,
  keys: loading,
  models: loading,
  config: loading,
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
  const [loadingFields, setLoadingFields] = useState(() => fieldLoading(!hasSupplied));
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ProfileField, Error>>>({});
  const requestIdRef = useRef(0);

  const fetchProfile = useCallback(() => {
    const requestId = ++requestIdRef.current;
    setLoadingFields(fieldLoading(true));
    setError(null);
    const requests = [
      cache.memoize(api, 'profile-userInfo', () => api.getUserInfo()),
      cache.memoize(api, 'profile-teams', () => api.getTeams()),
      cache.memoize(api, 'profile-keys', () => api.listKeys()),
      cache.memoize(api, 'profile-models', () => api.listModels()),
      cache.memoize(api, 'profile-config', () => api.getConfig()),
    ] as const;

    requests.forEach((request, index) => {
      const field = PROFILE_FIELDS[index];
      void request.then(
        value => {
          if (requestId !== requestIdRef.current) return;
          setData(previous => {
            const next = { ...previous };
            Object.assign(next, { [field]: value });
            return next;
          });
          setErrors(previous => {
            const next = { ...previous };
            delete next[field];
            return next;
          });
        },
        reason => {
          if (requestId !== requestIdRef.current) return;
          const nextError = reason instanceof Error
            ? reason
            : new Error(String(reason));
          setErrors(previous => ({ ...previous, [field]: nextError }));
          setError(nextError.message);
        },
      ).finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoadingFields(previous => ({ ...previous, [field]: false }));
      });
    });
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
      loadingFields: fieldLoading(false),
      error: null,
      errors: {},
      retry,
    };
  }

  const loading = Object.values(loadingFields).some(Boolean);
  return { ...data, loading, loadingFields, error, errors, retry };
}

/** Invalidate and notify every live snapshot for this API instance. */
export function invalidateLiteLLMProfile(
  api: LiteLlmApiInterface,
  cache: ProfileCache = profileCacheInstance,
): void {
  cache.invalidateProfile(api);
}

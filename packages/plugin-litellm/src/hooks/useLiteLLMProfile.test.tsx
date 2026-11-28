import { deferred } from '../testing/setupDom';
import { ReactNode } from 'react';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { liteLlmApiRef } from '../api';
import { ProfileCache } from '../profileCache';
import { useLiteLLMProfile } from './useLiteLLMProfile';

afterEach(() => cleanup());

function renderProfile(apiOverrides: Record<string, unknown> = {}, supplied?: any) {
  let calls = 0;
  const api = {
    getUserInfo: async () => { calls++; return { user_id: 'alice' }; },
    getTeams: async () => { calls++; return []; },
    listKeys: async () => { calls++; return []; },
    listModels: async () => { calls++; return []; },
    getConfig: async () => { calls++; return {}; },
    ...apiOverrides,
  } as any;
  const cache = new ProfileCache(30_000, { now: () => 0 });
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <TestApiProvider apis={[[liteLlmApiRef, api]]}>{children}</TestApiProvider>
  );
  return {
    api,
    cache,
    calls: () => calls,
    ...renderHook(() => useLiteLLMProfile({ cache, supplied }), { wrapper }),
  };
}

describe('useLiteLLMProfile', () => {
  test('supplied records start no live reads and have no live error state', () => {
    const profile = renderProfile({}, { userInfo: { user_id: 'supplied' }, teams: [], keys: [] });

    assert.strictEqual(profile.result.current.userInfo?.user_id, 'supplied');
    assert.strictEqual(profile.result.current.loading, false);
    assert.strictEqual(profile.result.current.error, null);
    assert.strictEqual(profile.calls(), 0);
  });

  test('write invalidation refreshes the subscribed live snapshot', async () => {
    let keyReads = 0;
    const profile = renderProfile({
      listKeys: async () => { keyReads++; return []; },
    });
    await waitFor(() => assert.strictEqual(profile.result.current.loading, false));
    assert.strictEqual(keyReads, 1);

    act(() => profile.cache.invalidateProfile(profile.api));

    await waitFor(() => assert.strictEqual(keyReads, 2));
  });

  test('userInfo settles while a deferred models read is still loading', async () => {
    const models = deferred<any[]>();
    const profile = renderProfile({ listModels: () => models.promise });

    await waitFor(() => {
      assert.strictEqual(profile.result.current.userInfo?.user_id, 'alice');
      assert.strictEqual(profile.result.current.loadingFields.userInfo, false);
    });
    assert.strictEqual(profile.result.current.loadingFields.models, true);
    assert.strictEqual(profile.result.current.loading, true);

    models.resolve([]);
    await waitFor(() => assert.strictEqual(profile.result.current.loading, false));
  });

  test('one failed record does not discard the rest of the snapshot', async () => {
    const profile = renderProfile({
      listModels: async () => { throw new Error('models down'); },
    });

    await waitFor(() => assert.ok(profile.result.current.errors.models));
    assert.strictEqual(profile.result.current.userInfo?.user_id, 'alice');
    assert.strictEqual(profile.result.current.error, 'models down');
    assert.strictEqual(profile.result.current.loading, false);
  });
});

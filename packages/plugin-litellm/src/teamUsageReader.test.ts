import { describe, test } from 'node:test';
import assert from 'node:assert';
import { ApiError } from './api';
import { createTeamUsageReader, TeamUsageReads } from './teamUsageReader';
import { DateRange, TeamKeyUsage, TeamMemberUsage, UsageMetrics } from './types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const range = (startDay: number, endDay: number): DateRange => ({
  start: new Date(2026, 8, startDay),
  end: new Date(2026, 9, endDay),
});
const usage = (spend: number): UsageMetrics => ({ total_spend: spend } as UsageMetrics);
const memberUsage = { team_id: 'team-a', members: [], total_spend: 0 } as TeamMemberUsage;
const keyUsage = { team_id: 'team-a', keys: [] } as TeamKeyUsage;

describe('team usage reader', () => {
  test('coalesces concurrent expansion reads and caches settled results', async () => {
    const usageRead = deferred<UsageMetrics>();
    const memberRead = deferred<TeamMemberUsage>();
    const keyRead = deferred<TeamKeyUsage>();
    const calls = { usage: 0, members: 0, keys: 0 };
    const reads: TeamUsageReads = {
      getTeamUsage: () => {
        calls.usage += 1;
        return usageRead.promise;
      },
      getTeamMemberUsage: () => {
        calls.members += 1;
        return memberRead.promise;
      },
      getTeamKeyUsage: () => {
        calls.keys += 1;
        return keyRead.promise;
      },
    };
    const reader = createTeamUsageReader(reads);
    const period = range(1, 1);

    const first = reader.load('team-a', period, true);
    const second = reader.load('team-a', period, true);
    assert.deepStrictEqual(calls, { usage: 1, members: 1, keys: 1 });
    assert.deepStrictEqual(
      {
        usage: reader.getState('team-a', period).usageLoading,
        members: reader.getState('team-a', period).memberUsageLoading,
        keys: reader.getState('team-a', period).keyUsageLoading,
      },
      { usage: true, members: true, keys: true },
    );

    usageRead.resolve(usage(12));
    memberRead.resolve(memberUsage);
    keyRead.resolve(keyUsage);
    await Promise.all([first, second]);

    assert.strictEqual(reader.getState('team-a', period).usage?.total_spend, 12);
    assert.strictEqual(reader.getState('team-a', period).memberUsage, memberUsage);
    assert.strictEqual(reader.getState('team-a', period).keyUsage, keyUsage);
    await reader.load('team-a', period, true);
    assert.deepStrictEqual(calls, { usage: 1, members: 1, keys: 1 });
  });

  test('keeps date ranges isolated when reads complete out of order', async () => {
    const requests: Array<ReturnType<typeof deferred<UsageMetrics>>> = [];
    const reads: TeamUsageReads = {
      getTeamUsage: () => {
        const request = deferred<UsageMetrics>();
        requests.push(request);
        return request.promise;
      },
      getTeamMemberUsage: () => Promise.resolve(memberUsage),
      getTeamKeyUsage: () => Promise.resolve(keyUsage),
    };
    const reader = createTeamUsageReader(reads);
    const oldRange = range(1, 1);
    const currentRange = range(2, 2);

    const oldLoad = reader.load('team-a', oldRange, false);
    const currentLoad = reader.load('team-a', currentRange, false);
    assert.strictEqual(requests.length, 2);

    requests[1].resolve(usage(20));
    await currentLoad;
    requests[0].resolve(usage(10));
    await oldLoad;

    assert.strictEqual(reader.getState('team-a', currentRange).usage?.total_spend, 20);
    assert.strictEqual(reader.getState('team-a', currentRange).usageLoading, false);
    assert.strictEqual(reader.getState('team-a', oldRange).usage?.total_spend, 10);
  });

  test('reset evicts entries and detaches old in-flight reads', async () => {
    const requests: Array<ReturnType<typeof deferred<UsageMetrics>>> = [];
    const reads: TeamUsageReads = {
      getTeamUsage: () => {
        const request = deferred<UsageMetrics>();
        requests.push(request);
        return request.promise;
      },
      getTeamMemberUsage: () => Promise.resolve(memberUsage),
      getTeamKeyUsage: () => Promise.resolve(keyUsage),
    };
    const reader = createTeamUsageReader(reads);
    const period = range(1, 1);

    const oldLoad = reader.load('team-a', period, false);
    reader.reset();
    assert.strictEqual(reader.getState('team-a', period).usageLoading, false);
    const currentLoad = reader.load('team-a', period, false);
    assert.strictEqual(requests.length, 2);

    requests[1].resolve(usage(20));
    await currentLoad;
    requests[0].resolve(usage(10));
    await oldLoad;

    assert.strictEqual(reader.getState('team-a', period).usage?.total_spend, 20);
  });

  test('hides refusals but reports other breakdown failures', async () => {
    const reads: TeamUsageReads = {
      getTeamUsage: () => Promise.resolve(usage(1)),
      getTeamMemberUsage: () => Promise.reject(new ApiError('Forbidden', 403, {})),
      getTeamKeyUsage: () => Promise.reject(new Error('upstream unavailable')),
    };
    const reader = createTeamUsageReader(reads);
    const period = range(1, 1);

    await reader.load('team-a', period, true);
    const state = reader.getState('team-a', period);
    assert.strictEqual(state.memberUsage, null);
    assert.strictEqual(state.memberUsageFailed, false);
    assert.strictEqual(state.memberUsageLoading, false);
    assert.strictEqual(state.keyUsage, null);
    assert.strictEqual(state.keyUsageFailed, true);
    assert.strictEqual(state.keyUsageLoading, false);
  });
});

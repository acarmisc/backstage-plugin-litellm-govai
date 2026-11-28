import { useSyncExternalStore } from 'react';
import { ApiError } from './api';
import { toLocalDay } from './dates';
import { DateRange, TeamKeyUsage, TeamMemberUsage, UsageMetrics } from './types';

export interface TeamUsageViewState {
  usage: UsageMetrics | null;
  usageLoading: boolean;
  memberUsage: TeamMemberUsage | null;
  memberUsageLoading: boolean;
  memberUsageFailed: boolean;
  keyUsage: TeamKeyUsage | null;
  keyUsageLoading: boolean;
  keyUsageFailed: boolean;
}

export const idleTeamUsageViewState: TeamUsageViewState = {
  usage: null,
  usageLoading: false,
  memberUsage: null,
  memberUsageLoading: false,
  memberUsageFailed: false,
  keyUsage: null,
  keyUsageLoading: false,
  keyUsageFailed: false,
};

export interface TeamUsageReads {
  getTeamUsage(teamId: string, startDate: string, endDate: string): Promise<UsageMetrics>;
  getTeamMemberUsage(teamId: string, startDate: string, endDate: string): Promise<TeamMemberUsage>;
  getTeamKeyUsage(teamId: string, startDate: string, endDate: string): Promise<TeamKeyUsage>;
}

export interface TeamUsageReader {
  getState(teamId: string, range: DateRange): TeamUsageViewState;
  load(teamId: string, range: DateRange, memberBreakdown: boolean): Promise<void>;
  reset(): void;
  subscribe(listener: () => void): () => void;
}

type UsagePart = 'usage' | 'members' | 'keys';
type CacheEntry = {
  state: TeamUsageViewState;
  inFlight: Partial<Record<UsagePart, Promise<void>>>;
  settled: Set<UsagePart>;
};

const isRefusal = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

export function createTeamUsageReader(reads: TeamUsageReads): TeamUsageReader {
  const entries = new Map<string, CacheEntry>();
  const listeners = new Set<() => void>();

  const emit = () => listeners.forEach(listener => listener());
  const update = (entry: CacheEntry, patch: Partial<TeamUsageViewState>) => {
    entry.state = { ...entry.state, ...patch };
    emit();
  };
  const entryFor = (teamId: string, range: DateRange): CacheEntry => {
    const startDate = toLocalDay(range.start);
    const endDate = toLocalDay(range.end);
    const key = `${teamId}\0${startDate}\0${endDate}`;
    let entry = entries.get(key);
    if (!entry) {
      entry = { state: idleTeamUsageViewState, inFlight: {}, settled: new Set() };
      entries.set(key, entry);
    }
    return entry;
  };

  return {
    getState(teamId, range) {
      const startDate = toLocalDay(range.start);
      const endDate = toLocalDay(range.end);
      return entries.get(`${teamId}\0${startDate}\0${endDate}`)?.state ?? idleTeamUsageViewState;
    },

    reset() {
      entries.clear();
      emit();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async load(teamId, range, memberBreakdown) {
      const entry = entryFor(teamId, range);
      const startDate = toLocalDay(range.start);
      const endDate = toLocalDay(range.end);
      const pending: Promise<void>[] = [];

      if (!entry.settled.has('usage')) {
        if (entry.inFlight.usage) {
          pending.push(entry.inFlight.usage);
        } else {
          update(entry, { usageLoading: true });
          const request = reads.getTeamUsage(teamId, startDate, endDate)
            .then(data => update(entry, { usage: data }))
            .catch(() => update(entry, { usage: null }))
            .finally(() => {
              entry.settled.add('usage');
              update(entry, { usageLoading: false });
            });
          entry.inFlight.usage = request;
          pending.push(request);
        }
      }

      if (memberBreakdown) {
        if (!entry.settled.has('members')) {
          if (entry.inFlight.members) {
            pending.push(entry.inFlight.members);
          } else {
            update(entry, { memberUsageLoading: true, memberUsageFailed: false });
            const request = reads.getTeamMemberUsage(teamId, startDate, endDate)
              .then(data => update(entry, { memberUsage: data }))
              .catch((error: unknown) => update(entry, {
                memberUsage: null,
                memberUsageFailed: !isRefusal(error),
              }))
              .finally(() => {
                entry.settled.add('members');
                update(entry, { memberUsageLoading: false });
              });
            entry.inFlight.members = request;
            pending.push(request);
          }
        }

        if (!entry.settled.has('keys')) {
          if (entry.inFlight.keys) {
            pending.push(entry.inFlight.keys);
          } else {
            update(entry, { keyUsageLoading: true, keyUsageFailed: false });
            const request = reads.getTeamKeyUsage(teamId, startDate, endDate)
              .then(data => update(entry, { keyUsage: data }))
              .catch((error: unknown) => update(entry, {
                keyUsage: null,
                keyUsageFailed: !isRefusal(error),
              }))
              .finally(() => {
                entry.settled.add('keys');
                update(entry, { keyUsageLoading: false });
              });
            entry.inFlight.keys = request;
            pending.push(request);
          }
        }
      }

      await Promise.all(pending);
    },
  };
}

export function useTeamUsageViewState(
  reader: TeamUsageReader,
  teamId: string,
  range: DateRange,
): TeamUsageViewState {
  return useSyncExternalStore(
    reader.subscribe,
    () => reader.getState(teamId, range),
  );
}

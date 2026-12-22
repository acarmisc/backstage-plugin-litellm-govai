import { describe, test } from 'node:test';
import assert from 'node:assert';
import { modelSpendByDate } from './modelSpend';
import type { UsageDailyModelPoint } from './types';

const point = (date: string, model: string, spend: number): UsageDailyModelPoint =>
  ({ date, model, spend, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } as UsageDailyModelPoint);

describe('modelSpendByDate', () => {
  test('gives every model a value on every day, with 0 where it had no spend', () => {
    const { rows, models } = modelSpendByDate([
      point('2026-01-02', 'haiku', 1),
      point('2026-01-01', 'sonnet', 62),
      point('2026-01-02', 'sonnet', 5),
    ], 6);
    assert.deepStrictEqual(models, ['sonnet', 'haiku']);
    assert.deepStrictEqual(rows, [
      { date: '2026-01-01', sonnet: 62, haiku: 0 },
      { date: '2026-01-02', sonnet: 5, haiku: 1 },
    ]);
  });

  test('groups models past the top N into Other', () => {
    const { rows, models } = modelSpendByDate([
      point('2026-01-01', 'a', 3),
      point('2026-01-01', 'b', 2),
      point('2026-01-01', 'c', 1),
    ], 1);
    assert.deepStrictEqual(models, ['a', 'Other']);
    assert.deepStrictEqual(rows, [{ date: '2026-01-01', a: 3, Other: 3 }]);
  });
});

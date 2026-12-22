import type { UsageDailyModelPoint } from './types';

export type ModelSpendRow = { date: string } & Record<string, number | string>;

/**
 * Per-day spend for the top `topN` models (the rest summed into `Other`). Every
 * row carries every model, with 0 for a day without spend, so the chart's hover
 * dot for that model sits at $0 instead of being left out.
 */
export function modelSpendByDate(
  rows: UsageDailyModelPoint[],
  topN: number,
): { rows: ModelSpendRow[]; models: string[] } {
  const modelTotals: Record<string, number> = {};
  for (const r of rows) modelTotals[r.model] = (modelTotals[r.model] ?? 0) + r.spend;
  const top = Object.entries(modelTotals)
    .sort(([, a], [, b]) => b - a)
    .slice(0, topN)
    .map(([m]) => m);
  const dateMap: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    if (!dateMap[r.date]) dateMap[r.date] = {};
    const bucket = top.includes(r.model) ? r.model : 'Other';
    dateMap[r.date][bucket] = (dateMap[r.date][bucket] ?? 0) + r.spend;
  }
  const hasOther = Object.values(dateMap).some(m => (m.Other ?? 0) > 0);
  const models = hasOther ? [...top, 'Other'] : top;
  const zeros = Object.fromEntries(models.map(m => [m, 0]));
  return {
    rows: Object.entries(dateMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, m]) => ({ date, ...zeros, ...m })),
    models,
  };
}

import type { IDashboardV2Performance } from '../../../models/IDashboardV2';
import { toPct } from './utils';

export interface AsicAnalysisRow {
  index: number;
  validGh: number | null;
  invalidGh: number | null;
  errorPct: number | null;
  validWidth: number;
  invalidWidth: number;
}

export interface AsicAnalysis {
  chips: AsicAnalysisRow[];
  totalErrorPct: number | null;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Preserve the original gauges' ranges and clamp progress bars to 0–100%. */
export function metricProgress(value: number | null | undefined, min: number | null | undefined, max: number | null | undefined): number | null {
  if (!finiteNumber(value) || !finiteNumber(min) || !finiteNumber(max) || max <= min) return null;
  return toPct(value, min, max);
}

/** Only a valid experimental request may change the expected hash target. */
export function expectedAsicCount(performance: Pick<IDashboardV2Performance, 'asicCount' | 'testAsicMask'>): number {
  const mask = performance.testAsicMask;
  if (performance.asicCount !== 4 || typeof mask !== 'number' ||
      !Number.isInteger(mask) || mask < 1 || mask > 15) return performance.asicCount;
  return [1, 2, 4, 8].filter(bit => (mask & bit) !== 0).length;
}

function measuredRate(value: unknown): number | null {
  return finiteNumber(value) && value >= 0 ? value : null;
}

function totalRate(valid: number | null, invalid: number | null): number | null {
  return valid !== null && invalid !== null && Number.isFinite(valid + invalid) ? valid + invalid : null;
}

function errorPercentage(valid: number | null, invalid: number | null): number | null {
  const total = totalRate(valid, invalid);
  return total !== null && total > 0 && invalid !== null ? invalid / total * 100 : null;
}

/**
 * Derive ASIC counter statistics from the existing dashboard payload. All
 * stacked bars share the same scale (largest ASIC's valid + error GH/s), so
 * their lengths show comparable total hashrates, not merely error fractions.
 */
export function analyzeAsics(performance: Pick<IDashboardV2Performance, 'chips' | 'asicCount' | 'testCounterFresh'>): AsicAnalysis {
  const reported = Array.isArray(performance.chips) ? performance.chips : [];
  const readings = reported.map((chip, i) => {
    const fresh = performance.testCounterFresh === undefined || performance.testCounterFresh[i] === true;
    const validGh = fresh ? measuredRate(chip?.hashRate) : null;
    const invalidGh = fresh ? measuredRate(chip?.errorHashRate) : null;
    return { index: i + 1, validGh, invalidGh, total: totalRate(validGh, invalidGh) };
  });
  const scale = readings.reduce((max, chip) => Math.max(max, chip.total ?? 0), 0);
  const chips = readings.map(({ index, validGh, invalidGh, total }): AsicAnalysisRow => ({
    index, validGh, invalidGh,
    errorPct: errorPercentage(validGh, invalidGh),
    validWidth: scale > 0 && total !== null && validGh !== null ? validGh / scale * 100 : 0,
    invalidWidth: scale > 0 && total !== null && invalidGh !== null ? invalidGh / scale * 100 : 0,
  }));

  // Do not present an incomplete snapshot as a whole-miner error rate.
  const complete = readings.length > 0 && readings.length === performance.asicCount && readings.every(chip => chip.total !== null);
  const valid = complete ? readings.reduce((sum, chip) => sum + (chip.validGh ?? 0), 0) : null;
  const invalid = complete ? readings.reduce((sum, chip) => sum + (chip.invalidGh ?? 0), 0) : null;
  return { chips, totalErrorPct: errorPercentage(valid, invalid) };
}

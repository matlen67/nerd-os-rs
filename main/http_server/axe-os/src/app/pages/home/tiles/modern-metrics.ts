import type { IDashboardV2Performance } from '../../../models/IDashboardV2';
import { toPct } from './utils';

export interface AsicAnalysisRow {
  index: number;
  validGh: number | null;
  invalidGh: number | null;
  errorPct: number | null;
  validWidth: number;
  invalidWidth: number;
  /** A counter sample that exceeds a generous physical plausibility bound. */
  implausible: boolean;
  rawTotalGh: number | null;
}

export interface AsicAnalysis {
  chips: AsicAnalysisRow[];
  totalErrorPct: number | null;
  implausibleCount: number;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Preserve the original gauges' ranges and clamp progress bars to 0–100%. */
export function metricProgress(value: number | null | undefined, min: number | null | undefined, max: number | null | undefined): number | null {
  if (!finiteNumber(value) || !finiteNumber(min) || !finiteNumber(max) || max <= min) return null;
  return toPct(value, min, max);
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

// A display-only sanity check, not a hardware limit. The current frequency is
// the target and measurements can straddle a ramp or have counter noise.
// Allow 50% headroom above nominal throughput before flagging a sample.
// Samples that straddle a frequency ramp can temporarily be flagged too.
// Do not silently clamp real error readings.
const COUNTER_SANITY_FACTOR = 1.5;
type AsicPerformance = Pick<IDashboardV2Performance, 'chips' | 'asicCount'>
  & Partial<Pick<IDashboardV2Performance, 'frequency' | 'smallCoreCount'>>;

function plausibleRateLimit(performance: AsicPerformance): number | null {
  const frequency = measuredRate(performance.frequency);
  const cores = measuredRate(performance.smallCoreCount);
  if (!frequency || !cores) return null;
  const limit = frequency * cores / 1000 * COUNTER_SANITY_FACTOR;
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

/**
 * Derive ASIC counter statistics from the existing dashboard payload. All
 * stacked bars share the largest plausible measured ASIC total. A bogus
 * counter must not flatten the other bars or corrupt the whole-miner error
 * rate. When only the error reading is implausible, still show the measured
 * valid GH/s but mark the error and the aggregate as unavailable.
 */
export function analyzeAsics(performance: AsicPerformance): AsicAnalysis {
  const reported = Array.isArray(performance.chips) ? performance.chips : [];
  const limit = plausibleRateLimit(performance);
  const readings = reported.map((chip, i) => {
    const rawValid = measuredRate(chip?.hashRate);
    const rawInvalid = measuredRate(chip?.errorHashRate);
    const rawTotalGh = totalRate(rawValid, rawInvalid);
    const implausible = limit !== null && (
      (rawValid !== null && rawValid > limit)
      || (rawInvalid !== null && rawInvalid > limit)
      || (rawTotalGh !== null && rawTotalGh > limit)
    );
    const validGh = limit !== null && rawValid !== null && rawValid > limit ? null : rawValid;
    const invalidGh = implausible ? null : rawInvalid;
    return {
      index: i + 1, validGh, invalidGh, implausible, rawTotalGh,
      total: totalRate(validGh, invalidGh),
    };
  });

  // Preserve the original scale for all normal samples. For a flagged row
  // only its independently plausible valid reading can affect the scale.
  const scale = readings.reduce((max, chip) =>
    Math.max(max, chip.total ?? (chip.implausible ? chip.validGh ?? 0 : 0)), 0);
  const chips = readings.map(({ index, validGh, invalidGh, total, implausible, rawTotalGh }): AsicAnalysisRow => ({
    index, validGh, invalidGh, implausible, rawTotalGh,
    errorPct: errorPercentage(validGh, invalidGh),
    validWidth: scale > 0 && (total !== null || implausible) && validGh !== null ? validGh / scale * 100 : 0,
    invalidWidth: scale > 0 && total !== null && invalidGh !== null ? invalidGh / scale * 100 : 0,
  }));

  // Do not present an incomplete snapshot as a whole-miner error rate.
  const complete = readings.length > 0 && readings.length === performance.asicCount && readings.every(chip => chip.total !== null);
  const valid = complete ? readings.reduce((sum, chip) => sum + (chip.validGh ?? 0), 0) : null;
  const invalid = complete ? readings.reduce((sum, chip) => sum + (chip.invalidGh ?? 0), 0) : null;
  return {
    chips,
    totalErrorPct: errorPercentage(valid, invalid),
    implausibleCount: readings.filter(chip => chip.implausible).length,
  };
}

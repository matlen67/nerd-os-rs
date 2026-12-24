import type { IDashboardV2Performance } from '../../../models/IDashboardV2';

export interface AsicAnalysisRow {
  index: number;
  validGh: number | null;
  invalidGh: number | null;
  errorPct: number | null;
}

export interface AsicAnalysis {
  chips: AsicAnalysisRow[];
  validTh: number | null;
  totalErrorPct: number | null;
  efficiency: number | null;
}

function measuredRate(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function errorPercentage(valid: number | null, invalid: number | null): number | null {
  if (valid === null || invalid === null || valid + invalid === 0) return null;
  return invalid / (valid + invalid) * 100;
}

/** Derive live ASIC-counter metrics from one existing dashboard snapshot.
 *  Do not substitute zero for missing or invalid readings.
 */
export function analyzeAsics(
  performance: Pick<IDashboardV2Performance, 'chips' | 'asicCount'>,
  watts: number,
): AsicAnalysis {
  const reported = Array.isArray(performance.chips) ? performance.chips : [];
  const chips = reported.map((chip, i): AsicAnalysisRow => {
    const validGh = measuredRate(chip?.hashRate);
    const invalidGh = measuredRate(chip?.errorHashRate);
    return { index: i + 1, validGh, invalidGh, errorPct: errorPercentage(validGh, invalidGh) };
  });

  // Incomplete snapshots must not look like the entire miner's statistics.
  const complete = chips.length > 0 && chips.length === performance.asicCount;
  const valid = complete && chips.every(chip => chip.validGh !== null)
    ? chips.reduce((sum, chip) => sum + (chip.validGh ?? 0), 0) : null;
  const invalid = complete && chips.every(chip => chip.invalidGh !== null)
    ? chips.reduce((sum, chip) => sum + (chip.invalidGh ?? 0), 0) : null;
  const validTh = valid === null ? null : valid / 1000;

  return {
    chips,
    validTh,
    totalErrorPct: errorPercentage(valid, invalid),
    // Watts / valid TH/s = J/TH (whole miner, not per-chip power).
    efficiency: validTh !== null && validTh > 0 && Number.isFinite(watts) && watts > 0
      ? watts / validTh : null,
  };
}

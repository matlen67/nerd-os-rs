import { analyzeAsics } from './asic-analysis';

describe('analyzeAsics', () => {
  it('uses the sum of valid and invalid ASIC rates, not an average of percentages', () => {
    const analysis = analyzeAsics({
      asicCount: 4,
      chips: [
        { hashRate: 1000, errorHashRate: 10 },
        { hashRate: 900, errorHashRate: 0 },
        { hashRate: 1100, errorHashRate: 20 },
        { hashRate: 1000, errorHashRate: 10 },
      ],
    }, 81);
    expect(analysis.validTh).toBe(4);
    expect(analysis.totalErrorPct).toBeCloseTo(40 / 4040 * 100, 8);
    expect(analysis.efficiency).toBeCloseTo(20.25, 8);
    expect(analysis.chips[1]).toEqual({ index: 2, validGh: 900, invalidGh: 0, errorPct: 0 });
    expect(analysis.chips[2].errorPct).toBeCloseTo(20 / 1120 * 100, 8);
  });

  it('supports a single ASIC and reports zero errors when there is valid work', () => {
    const analysis = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 500, errorHashRate: 0 }] }, 15);
    expect(analysis.validTh).toBe(0.5);
    expect(analysis.totalErrorPct).toBe(0);
    expect(analysis.efficiency).toBe(30);
  });

  it('does not divide by zero when mining has stopped', () => {
    const analysis = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 0, errorHashRate: 0 }] }, 6);
    expect(analysis.validTh).toBe(0);
    expect(analysis.totalErrorPct).toBeNull();
    expect(analysis.efficiency).toBeNull();
    expect(analysis.chips[0].errorPct).toBeNull();
  });

  it('reports 100 percent errors without inventing efficiency', () => {
    const analysis = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 0, errorHashRate: 12 }] }, 12);
    expect(analysis.totalErrorPct).toBe(100);
    expect(analysis.efficiency).toBeNull();
  });

  it('handles missing and incomplete chip arrays without inventing miner totals', () => {
    expect(analyzeAsics({ asicCount: 4 }, 81)).toEqual({
      chips: [], validTh: null, totalErrorPct: null, efficiency: null,
    });
    const analysis = analyzeAsics({ asicCount: 4, chips: [{ hashRate: 1000, errorHashRate: 0 }] }, 81);
    expect(analysis.validTh).toBeNull();
    expect(analysis.totalErrorPct).toBeNull();
    expect(analysis.efficiency).toBeNull();
    expect(analysis.chips[0].validGh).toBe(1000);
  });

  it('preserves valid readings but treats invalid measurements as unavailable', () => {
    const analysis = analyzeAsics({
      asicCount: 2,
      chips: [{ hashRate: 1000, errorHashRate: NaN }, { hashRate: -1, errorHashRate: 0 }],
    }, 81);
    expect(analysis.chips[0].invalidGh).toBeNull();
    expect(analysis.chips[1].validGh).toBeNull();
    expect(analysis.totalErrorPct).toBeNull();
    expect(analysis.efficiency).toBeNull();
    expect(analyzeAsics({ asicCount: 1, chips: [{ hashRate: 1000, errorHashRate: 0 }] }, NaN).efficiency).toBeNull();
  });
});

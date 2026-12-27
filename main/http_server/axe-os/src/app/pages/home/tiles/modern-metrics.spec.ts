import { analyzeAsics, metricProgress } from './modern-metrics';

describe('Modern metric progress', () => {
  it('uses the supplied gauge range and clamps readings outside it', () => {
    expect(metricProgress(12, 11, 13)).toBe(50);
    expect(metricProgress(25, 0, 100)).toBe(25);
    expect(metricProgress(10, 11, 13)).toBe(0);
    expect(metricProgress(14, 11, 13)).toBe(100);
  });

  it('does not present absent or invalid measurements as valid progress', () => {
    expect(metricProgress(null, 0, 100)).toBeNull();
    expect(metricProgress(NaN, 0, 100)).toBeNull();
    expect(metricProgress(1, null, 2)).toBeNull();
    expect(metricProgress(5, 5, 5)).toBeNull();
    expect(metricProgress(1, 2, 0)).toBeNull();
  });
});

describe('Modern ASIC analysis', () => {
  it('uses a common scale and a weighted total error percentage', () => {
    const analysis = analyzeAsics({ asicCount: 4, chips: [
      { hashRate: 1000, errorHashRate: 0 },
      { hashRate: 500, errorHashRate: 0 },
      { hashRate: 900, errorHashRate: 100 },
      { hashRate: 800, errorHashRate: 10 },
    ] });
    expect(analysis.totalErrorPct).toBeCloseTo(110 / 3310 * 100, 8);
    expect(analysis.chips[0].validWidth).toBe(100);
    expect(analysis.chips[1].validWidth).toBe(50);
    expect(analysis.chips[2].validWidth).toBe(90);
    expect(analysis.chips[2].invalidWidth).toBe(10);
    expect(analysis.chips[2].errorPct).toBe(10);
    expect(analysis.chips[3].index).toBe(4);
  });

  it('supports single and multi-ASIC boards without a hard-coded count', () => {
    const one = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 500, errorHashRate: 0 }] });
    expect(one.chips.length).toBe(1);
    expect(one.totalErrorPct).toBe(0);
    const eight = analyzeAsics({ asicCount: 8, chips: Array.from({ length: 8 }, () => ({ hashRate: 500, errorHashRate: 5 })) });
    expect(eight.chips.length).toBe(8);
    expect(eight.totalErrorPct).toBeCloseTo(5 / 505 * 100, 8);
  });

  it('handles zero hashrate and a chip producing only errors', () => {
    const idle = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 0, errorHashRate: 0 }] });
    expect(idle.totalErrorPct).toBeNull();
    expect(idle.chips[0].errorPct).toBeNull();
    expect(idle.chips[0].validWidth).toBe(0);
    expect(idle.chips[0].invalidWidth).toBe(0);
    const errors = analyzeAsics({ asicCount: 1, chips: [{ hashRate: 0, errorHashRate: 16 }] });
    expect(errors.totalErrorPct).toBe(100);
    expect(errors.chips[0].invalidWidth).toBe(100);
  });

  it('does not show false totals or draw a misleading bar for missing data', () => {
    expect(analyzeAsics({ asicCount: 4 })).toEqual({ chips: [], totalErrorPct: null, implausibleCount: 0 });
    const partial = analyzeAsics({ asicCount: 4, chips: [{ hashRate: 1000, errorHashRate: 0 }] });
    expect(partial.totalErrorPct).toBeNull();
    expect(partial.chips[0].validGh).toBe(1000);
    const invalid = analyzeAsics({ asicCount: 2, chips: [
      { hashRate: 1000, errorHashRate: null },
      { hashRate: -1, errorHashRate: NaN },
    ] });
    expect(invalid.totalErrorPct).toBeNull();
    expect(invalid.chips[0].validGh).toBe(1000);
    expect(invalid.chips[0].validWidth).toBe(0);
    expect(invalid.chips[1].validGh).toBeNull();
    expect(invalid.chips[1].invalidGh).toBeNull();
  });
  it('does not let the December screenshot counter spike flatten all other ASIC bars', () => {
    // Reconstructed from the rounded displayed percentages at reduced clock.
    const analysis = analyzeAsics({
      asicCount: 4, frequency: 200, smallCoreCount: 2040,
      chips: [
        { hashRate: 421.8, errorHashRate: 68.7221537 },
        { hashRate: 459.6, errorHashRate: 0.8749023 },
        { hashRate: 367.6, errorHashRate: 262203.82857 },
        { hashRate: 441.5, errorHashRate: 62.7256738 },
      ],
    });
    expect(analysis.implausibleCount).toBe(1);
    expect(analysis.totalErrorPct).toBeNull();
    expect(analysis.chips[0].errorPct).toBeCloseTo(14.01, 2);
    expect(analysis.chips[1].errorPct).toBeCloseTo(0.19, 2);
    expect(analysis.chips[3].errorPct).toBeCloseTo(12.44, 2);
    expect(analysis.chips[0].validWidth).toBeGreaterThan(80);
    expect(analysis.chips[1].validWidth).toBeGreaterThan(90);
    expect(analysis.chips[2].implausible).toBeTrue();
    expect(analysis.chips[2].validGh).toBe(367.6);
    expect(analysis.chips[2].validWidth).toBeGreaterThan(70);
    expect(analysis.chips[2].invalidWidth).toBe(0);
    expect(analysis.chips[2].errorPct).toBeNull();
    expect(analysis.chips[2].rawTotalGh).toBeGreaterThan(260000);
    expect(analysis.chips[3].validWidth + analysis.chips[3].invalidWidth).toBeCloseTo(100, 8);
  });

  it('preserves a real 100 percent error rate within a plausible throughput', () => {
    const analysis = analyzeAsics({
      asicCount: 1, frequency: 200, smallCoreCount: 2040,
      chips: [{ hashRate: 0, errorHashRate: 400 }],
    });
    expect(analysis.implausibleCount).toBe(0);
    expect(analysis.chips[0].invalidWidth).toBe(100);
    expect(analysis.totalErrorPct).toBe(100);
  });

  it('scales the plausibility guard using chip cores and current clock, not a fixed GH/s value', () => {
    const chips = [{ hashRate: 200, errorHashRate: 1000 }];
    expect(analyzeAsics({ asicCount: 1, frequency: 200, smallCoreCount: 2040, chips }).implausibleCount).toBe(1);
    expect(analyzeAsics({ asicCount: 1, frequency: 600, smallCoreCount: 2040, chips }).implausibleCount).toBe(0);
    expect(analyzeAsics({ asicCount: 1, frequency: 600, smallCoreCount: 894, chips }).implausibleCount).toBe(1);
  });

  it('flags the overcount at 240 MHz and 1.104 V without hiding other ASIC readings', () => {
    // The screenshot reports rounded percentages; reconstruct error GH/s.
    const errorRate = (valid: number, pct: number) => valid * pct / (100 - pct);
    const analysis = analyzeAsics({
      asicCount: 4, frequency: 240, smallCoreCount: 2040,
      chips: [
        { hashRate: 429.5, errorHashRate: errorRate(429.5, 11.35) },
        { hashRate: 487.1, errorHashRate: 0 },
        { hashRate: 359.1, errorHashRate: errorRate(359.1, 59.96) },
        { hashRate: 454.4, errorHashRate: errorRate(454.4, 12.56) },
      ],
    });
    expect(analysis.implausibleCount).toBe(1);
    expect(analysis.chips[2].implausible).toBeTrue();
    expect(analysis.chips[2].validGh).toBe(359.1);
    expect(analysis.chips[2].invalidWidth).toBe(0);
    expect(analysis.chips[2].errorPct).toBeNull();
    expect(analysis.chips[0].errorPct).toBeCloseTo(11.35, 2);
    expect(analysis.chips[3].errorPct).toBeCloseTo(12.56, 2);
    expect(analysis.totalErrorPct).toBeNull();
  });

  it('allows the 150 percent boundary and flags values beyond it at 240 MHz', () => {
    // 240 * 2040 / 1000 * 1.5 = 734.4 GH/s.
    const info = { asicCount: 1, frequency: 240, smallCoreCount: 2040 };
    const accepted = analyzeAsics({ ...info, chips: [{ hashRate: 400, errorHashRate: 334.4 }] });
    expect(accepted.implausibleCount).toBe(0);
    const flagged = analyzeAsics({ ...info, chips: [{ hashRate: 400, errorHashRate: 334.5 }] });
    expect(flagged.implausibleCount).toBe(1);
    expect(flagged.totalErrorPct).toBeNull();
  });

  it('also prevents an implausible valid counter from skewing the scale', () => {
    const analysis = analyzeAsics({
      asicCount: 2, frequency: 600, smallCoreCount: 2040,
      chips: [{ hashRate: 500000, errorHashRate: 0 }, { hashRate: 1200, errorHashRate: 24 }],
    });
    expect(analysis.implausibleCount).toBe(1);
    expect(analysis.totalErrorPct).toBeNull();
    expect(analysis.chips[0].validGh).toBeNull();
    expect(analysis.chips[0].validWidth).toBe(0);
    expect(analysis.chips[1].validWidth + analysis.chips[1].invalidWidth).toBeCloseTo(100, 8);
  });

});

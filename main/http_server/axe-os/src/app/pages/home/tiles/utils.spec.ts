import { normalizeHomeTileInfo } from './utils';

describe('Home tile core voltage precision', () => {
  function dashboard(coreVoltageActual: number) {
    return {
      power: { coreVoltageActual, voltage: 12.12, voltageMin: 11, voltageMax: 13,
        watts: 76.83, min: 52, max: 100, currentA: 6.33, currentAMax: 8 },
      thermal: { asicTemp: 43.94, vrTemp: 39.13 },
    };
  }

  it('preserves the unrounded API voltage when requested', () => {
    for (const voltage of [1.150, 1.153, 1.155, 1.15625]) {
      const info = dashboard(voltage);
      normalizeHomeTileInfo(info, { powerUsageAliases: {}, preserveCoreVoltagePrecision: true });
      expect(info.power.coreVoltageActual).toBe(voltage);
      expect(info.power.voltage).toBe(12.1);
      expect(info.thermal.asicTemp).toBe(43.9);
    }
  });

  it('keeps the existing two-decimal normalization by default', () => {
    const info = dashboard(1.153);
    normalizeHomeTileInfo(info, { powerUsageAliases: {} });
    expect(info.power.coreVoltageActual).toBe(1.15);
  });
});

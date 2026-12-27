import { HOME_CFG, createAxisPaddingCfg } from '../home.cfg';
import { computeHomeChartScales } from './home.axis-scale';
import { createHomeChartConfig } from './home.chart.factory';

describe('Modern temperature chart appearance', () => {
  const series = {
    labels: [1000, 2000, 3000],
    hr1m: [4.78e12, 4.8e12, 4.82e12],
    hr10m: [], hr1h: [], hr1d: [],
    vregTemp: [45, 45, 45],
    asicTemp: [50, 50, 50],
  };
  const makeChart = (temperatureLineWidth?: number) => createHomeChartConfig({
    series,
    translate: key => key,
    maxTicksLimit: 5,
    getTimeFormatIs12h: () => false,
    formatHashrate: value => String(value),
    persistLegendVisibility: () => {},
    temperatureLineWidth,
  });

  it('only makes the temperature datasets thinner when requested', () => {
    const original = makeChart().chartData.datasets;
    const modern = makeChart(0.8).chartData.datasets;
    expect(original[4].borderWidth).toBe(1.4);
    expect(original[5].borderWidth).toBe(1.3);
    expect(modern[4].borderWidth).toBe(0.8);
    expect(modern[5].borderWidth).toBe(0.8);
    expect(modern.slice(0, 4).map(ds => ds.borderWidth)).toEqual(original.slice(0, 4).map(ds => ds.borderWidth));
    expect(modern[4].data).toBe(series.vregTemp);
    expect(modern[5].data).toBe(series.asicTemp);
  });

  const scale = (axisMaxPadC: number, asicTemp = series.asicTemp) => computeHomeChartScales({
    labels: series.labels,
    xMinMs: 1000, xMaxMs: 3000,
    series: { ...series, asicTemp },
    visibility: { hr1m: true, hr10m: false, hr1h: false, hr1d: false },
    axisPadCfg: createAxisPaddingCfg(),
    maxTicks: 5,
    hashrateMinStepThs: HOME_CFG.yAxis.minTickSteps.hashrateMinStepThs,
    tempMinStepC: HOME_CFG.yAxis.minTickSteps.tempMinStepC,
    axisMinPadC: HOME_CFG.tempScale.axisMinPadC,
    axisMaxPadC,
  }).bounds;

  it('extends only the upper temperature bound by 20 degrees', () => {
    const standard = scale(2);
    const modern = scale(22);
    expect(standard.y_temp.min).toBe(44);
    expect(standard.y_temp.max).toBe(52);
    expect(modern.y_temp.min).toBe(44);
    expect(modern.y_temp.max).toBe(72);
    expect(modern.y).toEqual(standard.y);
    // Same 50 °C data, now much lower in the plot.
    expect((50 - modern.y_temp.min) / (modern.y_temp.max - modern.y_temp.min)).toBeCloseTo(6 / 28, 8);
  });

  it('keeps hotter values inside the dynamic temperature scale', () => {
    const modern = scale(22, [50, 65, 80]);
    expect(modern.y_temp.max).toBe(102);
    expect(modern.y_temp.min).toBe(44);
  });
});
